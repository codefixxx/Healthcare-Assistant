from collections import OrderedDict
import json
import os
import random
import time
from typing import Literal, Optional

import edge_tts
import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from google import genai
from google.genai import types
from livekit import api as lk_api
from pydantic import BaseModel

from backend.baymax_prompt import BAYMAX_SYSTEM_INSTRUCTION
from backend.guardrails import check_red_flag_emergency, sanitize_user_input

load_dotenv()

MODEL_NAME = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
TTS_CACHE: OrderedDict[str, bytes] = OrderedDict()
TTS_CACHE_MAX = 64

app = FastAPI(title="Baymax Healthcare Companion API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class HistoryItem(BaseModel):
    role: Literal["user", "baymax"]
    text: str


class ChatRequest(BaseModel):
    message: str
    history: list[HistoryItem] = []


class TTSRequest(BaseModel):
    text: str


class CareSummaryModel(BaseModel):
    mainConcern: str
    painLevel: Optional[int] = None
    severity: Literal["mild", "moderate", "urgent"]
    immediateSteps: list[str]
    whenToSeekHelp: str


class BaymaxChatSchema(BaseModel):
    speech: str
    expression: Literal["neutral", "empathetic", "concerned", "happy", "scanning"]
    chestPanel: Literal["waveform", "pain_scale", "breathing", "care_summary"]
    detectedPainLevel: Optional[int] = None
    isClosing: bool = False
    careSummary: Optional[CareSummaryModel] = None


def build_fallback_response(message: str) -> dict:
    lower = message.lower()
    if any(word in lower for word in ("stress", "anxious", "panic")):
        return {
            "speech": "I hear that you are feeling overwhelmed. Let us take one slow breath together using the breathing guide on my chest.",
            "expression": "empathetic",
            "chestPanel": "breathing",
            "detectedPainLevel": None,
            "isClosing": False,
            "careSummary": None,
            "demoMode": True,
        }
    if any(word in lower for word in ("pain", "headache", "hurt")):
        return {
            "speech": "I am scanning you now. On a scale of 1 to 10, how would you rate your pain? You can tell me or tap a face on my chest.",
            "expression": "scanning",
            "chestPanel": "pain_scale",
            "detectedPainLevel": None,
            "isClosing": False,
            "careSummary": None,
            "demoMode": True,
        }
    return {
        "speech": "I am currently running in offline demo mode because GEMINI_API_KEY is not configured yet. Please add your Gemini key to the .env file so I can assist you fully.",
        "expression": "neutral",
        "chestPanel": "waveform",
        "detectedPainLevel": None,
        "isClosing": False,
        "careSummary": None,
        "demoMode": True,
    }


@app.get("/api/health")
def health():
    gemini_key = os.getenv("GEMINI_API_KEY", "")
    has_gemini = bool(gemini_key and gemini_key != "your_gemini_api_key_here")
    has_elevenlabs = bool(os.getenv("ELEVENLABS_API_KEY") and os.getenv("ELEVENLABS_VOICE_ID"))
    livekit_enabled = bool(
        os.getenv("LIVEKIT_URL")
        and os.getenv("LIVEKIT_API_KEY")
        and os.getenv("LIVEKIT_API_SECRET")
    )
    return {
        "ok": True,
        "backend": "python-fastapi",
        "hasApiKey": has_gemini,
        "model": MODEL_NAME,
        "ttsMode": "elevenlabs" if has_elevenlabs else "edge-neural",
        "livekitEnabled": livekit_enabled,
    }


@app.get("/api/livekit-token")
def livekit_token(
    room: Optional[str] = Query(default=None),
    identity: Optional[str] = Query(default=None),
):
    url = os.getenv("LIVEKIT_URL")
    api_key = os.getenv("LIVEKIT_API_KEY")
    api_secret = os.getenv("LIVEKIT_API_SECRET")
    if not url or not api_key or not api_secret:
        raise HTTPException(
            status_code=503,
            detail="LiveKit is not configured. Add LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET to .env.",
        )

    room_name = room.strip() if room and room.strip() else f"baymax-care-{int(time.time())}"
    user_id = (
        identity.strip()
        if identity and identity.strip()
        else f"student-{random.randint(1000, 9999)}"
    )

    token = (
        lk_api.AccessToken(api_key, api_secret)
        .with_identity(user_id)
        .with_grants(
            lk_api.VideoGrants(
                room_join=True,
                room=room_name,
                can_publish=True,
                can_subscribe=True,
                can_publish_data=True,
            )
        )
        .to_jwt()
    )

    return {
        "url": url,
        "roomName": room_name,
        "identity": user_id,
        "token": token,
    }


@app.post("/api/chat")
def chat(req: ChatRequest):
    message = sanitize_user_input(req.message)
    if not message:
        raise HTTPException(status_code=400, detail="Message is required.")

    urgent_override = check_red_flag_emergency(message)
    if urgent_override is not None:
        return urgent_override

    api_key = os.getenv("GEMINI_API_KEY", "")
    if not api_key or api_key == "your_gemini_api_key_here":
        return build_fallback_response(message)

    try:
        client = genai.Client(api_key=api_key)
        contents = [
            types.Content(
                role="model" if item.role == "baymax" else "user",
                parts=[types.Part.from_text(text=item.text)],
            )
            for item in req.history[-12:]
        ]
        contents.append(
            types.Content(
                role="user",
                parts=[types.Part.from_text(text=message)],
            )
        )

        try:
            response = client.models.generate_content(
                model=MODEL_NAME,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=BAYMAX_SYSTEM_INSTRUCTION,
                    response_mime_type="application/json",
                    response_schema=BaymaxChatSchema,
                    temperature=0.5,
                ),
            )
        except Exception as model_exc:
            if "404" in str(model_exc) and MODEL_NAME != "gemini-3.5-flash-lite":
                response = client.models.generate_content(
                    model="gemini-3.5-flash-lite",
                    contents=contents,
                    config=types.GenerateContentConfig(
                        system_instruction=BAYMAX_SYSTEM_INSTRUCTION,
                        response_mime_type="application/json",
                        response_schema=BaymaxChatSchema,
                        temperature=0.5,
                    ),
                )
            else:
                raise

        raw_text = (response.text or "").strip()
        if not raw_text:
            raise ValueError("Empty response from Gemini")
        return json.loads(raw_text)
    except Exception as exc:
        print(f"Gemini API error: {exc}")
        return JSONResponse(
            status_code=502,
            content={
                "error": "Failed to reach Baymax reasoning engine.",
                "speech": "I experienced a brief diagnostic interruption. Could you please repeat what you just said?",
                "expression": "concerned",
                "chestPanel": "waveform",
                "isClosing": False,
            },
        )


@app.post("/api/tts")
async def tts(req: TTSRequest):
    clean_text = sanitize_user_input(req.text, max_len=1200)
    if not clean_text:
        raise HTTPException(status_code=400, detail="Text is required for TTS.")

    eleven_key = os.getenv("ELEVENLABS_API_KEY")
    eleven_voice = os.getenv("ELEVENLABS_VOICE_ID")
    voice_mode = f"el:{eleven_voice}" if (eleven_key and eleven_voice) else "edge:andrew"
    cache_key = f"{voice_mode}:{clean_text.lower()}"

    if cache_key in TTS_CACHE:
        TTS_CACHE.move_to_end(cache_key)
        return Response(
            content=TTS_CACHE[cache_key],
            media_type="audio/mpeg",
            headers={"X-Baymax-Cache": "HIT"},
        )

    def store_cache(audio_bytes: bytes) -> None:
        TTS_CACHE[cache_key] = audio_bytes
        TTS_CACHE.move_to_end(cache_key)
        if len(TTS_CACHE) > TTS_CACHE_MAX:
            TTS_CACHE.popitem(last=False)

    if eleven_key and eleven_voice:
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                el_res = await client.post(
                    f"https://api.elevenlabs.io/v1/text-to-speech/{eleven_voice}",
                    headers={
                        "xi-api-key": eleven_key,
                        "Content-Type": "application/json",
                        "Accept": "audio/mpeg",
                    },
                    json={
                        "text": clean_text,
                        "model_id": "eleven_turbo_v2_5",
                        "voice_settings": {
                            "stability": 0.78,
                            "similarity_boost": 0.8,
                            "style": 0.1,
                            "use_speaker_boost": True,
                        },
                    },
                )
                if el_res.status_code == 200:
                    store_cache(el_res.content)
                    return Response(
                        content=el_res.content,
                        media_type="audio/mpeg",
                        headers={"X-Baymax-Cache": "MISS"},
                    )
        except Exception as exc:
            print(f"ElevenLabs fallback triggered: {exc}")

    try:
        communicate = edge_tts.Communicate(
            clean_text,
            voice="en-US-AndrewNeural",
            rate="-12%",
            pitch="-6Hz",
        )
        audio_chunks: list[bytes] = []
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_chunks.append(chunk["data"])
        audio_bytes = b"".join(audio_chunks)
        store_cache(audio_bytes)
        return Response(
            content=audio_bytes,
            media_type="audio/mpeg",
            headers={"X-Baymax-Cache": "MISS"},
        )
    except Exception as exc:
        print(f"Edge TTS error: {exc}")
        raise HTTPException(status_code=502, detail="Failed to synthesize voice")
