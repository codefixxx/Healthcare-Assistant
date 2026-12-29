import asyncio
import json
import logging
import os
from typing import Literal, Optional

from dotenv import load_dotenv
from livekit import rtc
from livekit.agents import (
    Agent,
    AgentSession,
    JobContext,
    RunContext,
    WorkerOptions,
    cli,
    function_tool,
)
from livekit.plugins import deepgram, google, silero

load_dotenv()

logger = logging.getLogger("baymax-agent")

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
- If the user mentions ANY red-flag emergency symptom (chest pain/pressure, difficulty breathing, severe bleeding, fainting, suicidal thoughts/self-harm, sudden confusion, severe allergic reaction, high fever with stiff neck), immediately call `set_avatar_state(expression="concerned", chest_panel="care_summary")`, call `publish_care_summary(..., severity="urgent")`, and urge them to contact campus emergency services, hostel warden, or local emergency number right away.

VISUAL AVATAR & CHEST DISPLAY TOOLS:
- Always call `set_avatar_state` when your emotional tone or chest display should change:
  - Asking for pain 1-10 -> `expression="scanning"`, `chest_panel="pain_scale"`
  - User is anxious/stressed/panicking -> `expression="empathetic"`, `chest_panel="breathing"` (guide 4s inhale, 4s hold, 6s exhale)
  - Wrapping up -> call `publish_care_summary` and `set_avatar_state(expression="happy", chest_panel="care_summary")`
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

    @function_tool()
    async def set_avatar_state(
        self,
        context: RunContext,
        expression: Literal["neutral", "empathetic", "concerned", "happy", "scanning"],
        chest_panel: Literal["waveform", "pain_scale", "breathing", "care_summary"],
        pain_level: Optional[int] = None,
    ) -> str:
        """Update Baymax's 3D facial expression and chest LCD panel in real time."""
        await publish_json(
            self._room,
            {
                "type": "avatar_state",
                "expression": expression,
                "chestPanel": chest_panel,
                "detectedPainLevel": pain_level,
            },
        )
        return f"Updated avatar expression to {expression} and chest panel to {chest_panel}."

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


async def entrypoint(ctx: JobContext) -> None:
    load_dotenv(override=True)
    gemini_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
    if gemini_key:
        os.environ["GOOGLE_API_KEY"] = gemini_key

    await ctx.connect()

    session = AgentSession(
        vad=silero.VAD.load(),
        stt=deepgram.STT(model="nova-2", language="en"),
        llm=google.LLM(
            model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"),
            api_key=gemini_key,
        ),
        tts=deepgram.TTS(model="aura-orion-en"),
        allow_interruptions=True,
    )

    @session.on("user_input_transcribed")
    def on_user_transcript(ev) -> None:
        if ev.is_final and ev.transcript.strip():
            asyncio.create_task(
                publish_json(
                    ctx.room,
                    {"type": "transcript", "role": "user", "text": ev.transcript.strip()},
                )
            )

    @session.on("conversation_item_added")
    def on_item_added(ev) -> None:
        item = ev.item
        if getattr(item, "role", None) == "assistant":
            text = getattr(item, "text_content", None) or ""
            if text.strip():
                asyncio.create_task(
                    publish_json(
                        ctx.room,
                        {"type": "transcript", "role": "baymax", "text": text.strip()},
                    )
                )

    @session.on("agent_state_changed")
    def on_state_changed(ev) -> None:
        asyncio.create_task(
            publish_json(
                ctx.room,
                {"type": "agent_state", "state": str(ev.new_state)},
            )
        )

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

    await session.generate_reply(
        instructions="Greet the student warmly: 'Hello. I am Baymax, your personal healthcare companion. I heard you might not be feeling your best tonight. What seems to be the trouble?'"
    )


if __name__ == "__main__":
    cli.run_app(WorkerOptions(entrypoint_fnc=entrypoint))
