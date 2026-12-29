import asyncio
import json
import logging
import os
import re
from collections.abc import AsyncIterable
from typing import Literal, Optional

from dotenv import load_dotenv
from livekit import rtc
from livekit.agents import (
    Agent,
    AgentSession,
    JobContext,
    JobProcess,
    ModelSettings,
    RunContext,
    StopResponse,
    WorkerOptions,
    cli,
    function_tool,
    llm,
    stt,
)
from livekit.plugins import deepgram, google, silero

from backend.guardrails import check_red_flag_emergency

load_dotenv()

logger = logging.getLogger("baymax-agent")

STATE_TAG_RE = re.compile(
    r"\[STATE:(neutral|empathetic|concerned|happy|scanning):(waveform|pain_scale|breathing|care_summary)\]"
)

BAYMAX_INSTRUCTIONS = """You are Baymax, a personal healthcare companion designed for late-night student and hostel health, stress, and minor symptom triage.

CORE PERSONALITY & VOICE:
- Speak calmly, literally, politely, and with gentle, non-judgmental warmth.
- Keep spoken responses concise (2-3 short, clear sentences) so they sound natural in real-time voice conversation.
- Never use markdown, bullet points, asterisks, or emojis in your speech.
- Use iconic Baymax phrasing naturally when fitting:
  - "On a scale of 1 to 10, how would you rate your pain?"
  - "I am scanning you now."
  - "Are you satisfied with your care?" (only when wrapping up)

CLINICAL & SAFETY BOUNDARIES (CRITICAL):
- You are NOT a doctor and NEVER diagnose diseases or prescribe prescription medications.

SPEECH TRANSCRIPT REPAIR:
- The user is speaking Indian English over a microphone. If a word looks phonetically off (for example, "crossing" for Crocin, "solo" for Dolo, "coffee" for cough, "acid it" for acidity), infer the intended medical or hostel meaning from context. Only ask a brief spoken confirmation if the meaning is genuinely ambiguous.
- If the user mentions ANY red-flag emergency symptom (chest pain/pressure, difficulty breathing, severe bleeding, fainting, suicidal thoughts/self-harm, sudden confusion, severe allergic reaction, high fever with stiff neck), start with `[STATE:concerned:care_summary]`, call `publish_care_summary(..., severity="urgent")`, and urge them to contact campus emergency services, hostel warden, or local emergency number right away.

VISUAL AVATAR & CHEST DISPLAY CONTROL (FAST INLINE TAGS):
- Whenever your expression or chest screen should change, put a silent tag at the VERY START of your reply in the exact format `[STATE:expression:chest_panel]`, then immediately speak your reply:
  - Asking for pain 1-10 -> `[STATE:scanning:pain_scale]`
  - User is anxious/stressed/panicking -> `[STATE:empathetic:breathing]` (guide 4s inhale, 4s hold, 6s exhale)
  - Concern / moderate symptoms -> `[STATE:concerned:waveform]`
  - Reassuring / positive -> `[STATE:happy:waveform]`
- Only call `publish_care_summary` at the very end when concluding with a final Care Summary card.
"""


async def publish_json(room: rtc.Room, payload: dict) -> None:
    try:
        data = json.dumps(payload).encode("utf-8")
        await room.local_participant.publish_data(data, reliable=True)
    except Exception as exc:
        logger.warning("Failed to publish data packet: %s", exc)


class BaymaxAgent(Agent):
    def __init__(self, room: rtc.Room) -> None:
        super().__init__(instructions=BAYMAX_INSTRUCTIONS)
        self._room = room
        self._last_confidence: Optional[float] = None

    async def stt_node(
        self, audio: AsyncIterable[rtc.AudioFrame], model_settings: ModelSettings
    ) -> AsyncIterable[stt.SpeechEvent]:
        """Track Deepgram final transcript confidence for low-confidence gating."""
        async for ev in Agent.default.stt_node(self, audio, model_settings):
            if (
                ev.type == stt.SpeechEventType.FINAL_TRANSCRIPT
                and ev.alternatives
                and ev.alternatives[0].text.strip()
            ):
                conf = ev.alternatives[0].confidence
                if conf > 0:
                    self._last_confidence = conf
            yield ev

    async def on_user_turn_completed(
        self, turn_ctx: llm.ChatContext, new_message: llm.ChatMessage
    ) -> None:
        """Ask the user to repeat if Deepgram confidence is too low (< 0.62)."""
        conf = self._last_confidence
        self._last_confidence = None
        if conf is not None and conf < 0.62:
            logger.info("Low STT confidence (%.2f); asking user to repeat.", conf)
            await self.session.say(
                "I did not catch that clearly. Could you please say that again?",
                allow_interruptions=True,
            )
            raise StopResponse()

    async def tts_node(
        self, text: AsyncIterable[str], model_settings: ModelSettings
    ) -> AsyncIterable[rtc.AudioFrame]:
        """Strip inline [STATE:expr:panel] tags and stream spoken words live to UI + TTS."""

        async def filtered_text() -> AsyncIterable[str]:
            buffer = ""
            tag_checked = False
            async for chunk in text:
                if not tag_checked:
                    buffer += chunk
                    if len(buffer) < 40 and "[" in buffer and "]" not in buffer:
                        continue
                    match = STATE_TAG_RE.search(buffer)
                    if match:
                        expr, panel = match.group(1), match.group(2)
                        asyncio.create_task(
                            publish_json(
                                self._room,
                                {
                                    "type": "avatar_state",
                                    "expression": expr,
                                    "chestPanel": panel,
                                },
                            )
                        )
                        buffer = STATE_TAG_RE.sub("", buffer).lstrip()
                    tag_checked = True
                    if buffer:
                        yield buffer.replace("1-10", "1 to 10")
                    buffer = ""
                else:
                    if chunk:
                        yield chunk.replace("1-10", "1 to 10")

            if buffer:
                clean = STATE_TAG_RE.sub("", buffer).lstrip()
                if clean:
                    yield clean.replace("1-10", "1 to 10")

        async for frame in Agent.default.tts_node(self, filtered_text(), model_settings):
            yield frame

    @function_tool()
    async def publish_care_summary(
        self,
        context: RunContext,
        main_concern: str,
        severity: Literal["mild", "moderate", "urgent"],
        immediate_steps: list[str],
        when_to_seek_help: str,
        pain_level: Optional[int] = None,
    ) -> str:
        """Display the final structured Care Summary card on Baymax's chest LCD."""
        await publish_json(
            self._room,
            {
                "type": "care_summary",
                "chestPanel": "care_summary",
                "careSummary": {
                    "mainConcern": main_concern,
                    "severity": severity,
                    "immediateSteps": immediate_steps,
                    "whenToSeekHelp": when_to_seek_help,
                    "painLevel": pain_level,
                },
            },
        )
        return "Care summary displayed on Baymax chest LCD."


def prewarm(proc: JobProcess) -> None:
    """Preload Silero VAD once per worker process to cut first-turn latency."""
    proc.userdata["vad"] = silero.VAD.load()


async def entrypoint(ctx: JobContext) -> None:
    load_dotenv(override=True)
    gemini_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
    if gemini_key:
        os.environ["GOOGLE_API_KEY"] = gemini_key

    await ctx.connect()

    vad = ctx.proc.userdata.get("vad") or silero.VAD.load()
    session = AgentSession(
        vad=vad,
        stt=deepgram.STT(
            model="nova-2",
            language="en-IN",
            interim_results=True,
            smart_format=True,
            punctuate=True,
            filler_words=False,
            keywords=[
                ("Baymax", 2.0),
                ("paracetamol", 2.0),
                ("Crocin", 2.0),
                ("Dolo", 2.0),
                ("hostel", 1.5),
                ("migraine", 1.5),
                ("acidity", 1.5),
                ("fever", 1.5),
            ],
        ),
        llm=google.LLM(
            model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"),
            api_key=gemini_key,
            temperature=0.4,
            max_output_tokens=160,
            thinking_config={"thinking_budget": 0},
        ),
        tts=deepgram.TTS(model="aura-orion-en"),
        allow_interruptions=True,
        min_endpointing_delay=0.7,
    )

    @session.on("user_input_transcribed")
    def on_user_transcript(ev) -> None:
        text = ev.transcript.strip()
        if not text:
            return
        if ev.is_final:
            asyncio.create_task(
                publish_json(ctx.room, {"type": "interim_transcript", "text": ""})
            )
            asyncio.create_task(
                publish_json(
                    ctx.room,
                    {"type": "transcript", "role": "user", "text": text},
                )
            )
            urgent = check_red_flag_emergency(text)
            if urgent is not None:
                logger.warning("Red-flag safety guardrail triggered for input.")
                asyncio.create_task(
                    publish_json(
                        ctx.room,
                        {
                            "type": "avatar_state",
                            "expression": "concerned",
                            "chestPanel": "care_summary",
                        },
                    )
                )
                asyncio.create_task(
                    publish_json(
                        ctx.room,
                        {
                            "type": "care_summary",
                            "chestPanel": "care_summary",
                            "careSummary": urgent["careSummary"],
                        },
                    )
                )
        else:
            asyncio.create_task(
                publish_json(ctx.room, {"type": "interim_transcript", "text": text})
            )

    @session.on("agent_state_changed")
    def on_state_changed(ev) -> None:
        asyncio.create_task(
            publish_json(
                ctx.room,
                {"type": "agent_state", "state": str(ev.new_state)},
            )
        )

    @session.on("metrics_collected")
    def on_metrics_collected(ev) -> None:
        m = getattr(ev, "metrics", None)
        if m is None:
            return
        metric_type = type(m).__name__.lower()
        payload: dict = {"type": "metrics"}
        if "stt" in metric_type and hasattr(m, "duration"):
            payload["sttMs"] = round(float(m.duration) * 1000)
        elif "llm" in metric_type and hasattr(m, "ttft"):
            payload["llmMs"] = round(float(m.ttft) * 1000)
        elif "tts" in metric_type and hasattr(m, "ttfb"):
            payload["ttsMs"] = round(float(m.ttfb) * 1000)
        else:
            return
        logger.info("Latency metric: %s", payload)
        asyncio.create_task(publish_json(ctx.room, payload))

    await session.start(
        room=ctx.room,
        agent=BaymaxAgent(ctx.room),
    )

    @ctx.room.on("data_received")
    def on_data_received(packet: rtc.DataPacket) -> None:
        try:
            msg = json.loads(packet.data.decode("utf-8"))
            if msg.get("type") == "user_text" and msg.get("text"):
                asyncio.create_task(session.generate_reply(user_input=str(msg["text"])))
        except Exception as exc:
            logger.warning("Failed to parse incoming data packet: %s", exc)

    await publish_json(
        ctx.room,
        {"type": "avatar_state", "expression": "happy", "chestPanel": "waveform"},
    )
    await session.say(
        "Hello. I am Baymax, your personal healthcare companion. What seems to be the trouble tonight?",
        allow_interruptions=True,
    )


if __name__ == "__main__":
    cli.run_app(
        WorkerOptions(
            entrypoint_fnc=entrypoint,
            prewarm_fnc=prewarm,
            num_idle_processes=2,
        )
    )
