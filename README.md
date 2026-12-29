# Baymax — Late-Night Student & Hostel Healthcare Companion (Option 2: Avatar Agent)

An interactive, real-time talking **Baymax** healthcare triage & stress-relief avatar built for students living in hostels/dorms who need calm, non-judgmental late-night check-ins.

## Why Seeing a Face Matters (Option 2 Requirement)
Voice or a chat window alone is not enough for late-night health and anxiety triage:
- **Visual empathy reduces panic**: Baymax's soft inflatable silhouette, gentle breathing idle animation, blinking eyes, head tilts (`listening`, `empathetic`, `concerned`, `happy`, `scanning`), and diagnostic scan beam create immediate calm.
- **Interactive Chest LCD Display**: Projects a clickable **1–10 Facial Pain Scale**, a **4-4-6 Calming Breathing Pacer** synced with his guidance, a live **voice waveform**, and a **Care Summary Card** you can copy for a campus clinic or parent.

## Tech Stack
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, **Three.js** (half-body 3D Baymax rig + studio lighting)
- **Real-Time Voice Architecture (Industry-Standard LiveKit Mode)**:
  - **Transport**: LiveKit Cloud WebRTC (`livekit-client` + `livekit-server-sdk`) with built-in echo cancellation, noise suppression, and data channels for 3D facial/chest sync
  - **Agent Worker**: Python `livekit-agents` (`agent/baymax_agent.py`) with **Silero VAD** (voice activity detection & barge-in), **Deepgram Nova-2** (STT), **Google Gemini 2.5 Flash** (LLM + `@function_tool` avatar control), and **Deepgram Aura** (`aura-orion-en` calm voice TTS)
- **Backend API (100% Python)**: FastAPI + Uvicorn (`backend/api.py`) handling LiveKit token minting, Gemini structured triage, and neural TTS (`edge-tts` / ElevenLabs).
- **Zero-Key Fallback Mode**: If LiveKit/Deepgram keys are not set in `.env`, the app automatically runs via Python FastAPI + Gemini + Microsoft Edge Neural TTS (`edge-tts`) + Browser Web Speech API.

## Setup & Run
1. Copy `.env.example` to `.env` and add your keys:
   - `GEMINI_API_KEY` (required for full AI triage)
   - `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, and `DEEPGRAM_API_KEY` (optional — enables LiveKit WebRTC + Deepgram mode)
2. Install Node & Python dependencies:
   ```bash
   npm install
   python -m venv agent/.venv
   agent/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
   ```
3. Start the web app (Frontend + Token/API Server):
   ```bash
   npm run dev
   ```
4. If using LiveKit mode, start the Python Baymax Agent worker in a second terminal:
   ```bash
   npm run dev:agent
   ```
5. Open `http://localhost:5173` in Chrome or Edge.
