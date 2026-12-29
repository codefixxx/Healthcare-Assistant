# Comsync Assessment — Submission Notes (Option 2: Avatar Agent)

Fill in the bracketed sections after having **at least one other person** try Baymax live!

## 1. Who it is for and why I picked this use case
- **Target user**: College students living in hostels/dorms late at night dealing with minor symptoms (headache, fever, sore throat, screen fatigue) or exam stress/anxiety.
- **Why an avatar (not just voice/chat)**: Late-night health worry or panic is emotional. Seeing Baymax's calm blinking face, compassionate head tilt, 1–10 facial pain scale on his chest, and the live 4-4-6 breathing pacer makes the interaction grounding and intuitive—especially when someone is too stressed to read a wall of text.

## 2. What broke, and what I did about it
- **Browser STT reliability & noisy rooms**: Web Speech API (`SpeechRecognition`) can fail in Firefox or noisy hostel rooms. I added live interim transcripts, clear error banners, and a seamless text + clickable 1–10 pain-scale fallback so the conversation never deadlocks.
- **Voice turn-taking**: Without echo cancellation or turn gating, the mic could pick up Baymax's own TTS voice. I gated `startListening()` to trigger only in the `speechSynthesis` `onend` callback when Hands-Free mode is on, and cancelled TTS immediately if the user taps "Tap to Speak".

## 3. What the other person said or did when they tried it
- [Write 2–4 honest sentences about who tested it, what symptom/stress scenario they tried, where they smiled or got confused, and any failure you observed.]

## 4. What I would build next if I had one more week
- Replace browser `speechSynthesis` with a neural streaming TTS (e.g., ElevenLabs / Cartesia) for an even warmer Baymax voice, add Whisper/Deepgram STT for non-Chrome browsers and Indian-English accent robustness, and add campus-specific clinic hours/emergency contacts.

## 5. Tools and AI systems used
- Google Gemini (`gemini-2.5-flash` via `@google/genai` with structured JSON output)
- Browser Web Speech API (`SpeechRecognition` & `speechSynthesis`) + Web Audio API
- React, TypeScript, Vite, Tailwind CSS, Express
- AI coding assistant used to scaffold and iterate faster (all code reviewed and tested).
