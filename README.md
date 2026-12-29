# Baymax — Late-Night Student & Hostel Healthcare Companion (Option 2: Avatar Agent)

An interactive, real-time talking **Baymax** healthcare triage & stress-relief avatar built for students living in hostels/dorms who need calm, non-judgmental late-night check-ins.

## Why Seeing a Face Matters (Option 2 Requirement)
Voice or a chat window alone is not enough for late-night health and anxiety triage:
- **Visual empathy reduces panic**: Baymax's soft inflatable silhouette, gentle breathing idle animation, blinking eyes, head tilts (`listening`, `empathetic`, `concerned`, `happy`, `scanning`), and diagnostic scan beam create immediate calm.
- **Interactive Chest LCD Display**: Projects a clickable **1–10 Facial Pain Scale**, a **4-4-6 Calming Breathing Pacer** synced with his guidance, a live **voice waveform**, and a **Care Summary Card** you can copy for a campus clinic or parent.

## Tech Stack
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, custom expressive SVG Avatar
- **Voice Loop**: Browser Web Speech API (`SpeechRecognition` + tuned `speechSynthesis` with calm cadence) + Web Audio chimes
- **Backend**: Node.js + Express + `@google/genai` (`gemini-2.5-flash` with structured JSON schema output controlling speech, facial expressions, and chest LCD panels)

## Setup & Run
1. Copy `.env.example` to `.env` and add your free Google Gemini API key:
   ```bash
   cp .env.example .env
   ```
   Get a key at https://aistudio.google.com/apikey
2. Install & start both frontend and backend:
   ```bash
   npm install
   npm run dev
   ```
3. Open `http://localhost:5173` in Chrome or Edge (recommended for Web Speech API).

> Note: Even without `GEMINI_API_KEY`, the app runs in **Demo Mode** for basic pain/stress flows so you can test the avatar and voice loop immediately.
