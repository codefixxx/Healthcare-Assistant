import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { GoogleGenAI, Type } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { BAYMAX_SYSTEM_INSTRUCTION } from './baymaxPrompt.js';
import type { BaymaxResponse } from '../src/types/baymax.js';

const app = express();
const port = Number(process.env.PORT) || 3001;
const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

app.use(cors());
app.use(express.json({ limit: '1mb' }));

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    speech: {
      type: Type.STRING,
      description: 'Plain spoken response for TTS. No markdown, asterisks, or emojis.',
    },
    expression: {
      type: Type.STRING,
      enum: ['neutral', 'empathetic', 'concerned', 'happy', 'scanning'],
    },
    chestPanel: {
      type: Type.STRING,
      enum: ['waveform', 'pain_scale', 'breathing', 'care_summary'],
    },
    detectedPainLevel: {
      type: Type.INTEGER,
      nullable: true,
    },
    isClosing: {
      type: Type.BOOLEAN,
    },
    careSummary: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        mainConcern: { type: Type.STRING },
        painLevel: { type: Type.INTEGER, nullable: true },
        severity: { type: Type.STRING, enum: ['mild', 'moderate', 'urgent'] },
        immediateSteps: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        whenToSeekHelp: { type: Type.STRING },
      },
      required: ['mainConcern', 'severity', 'immediateSteps', 'whenToSeekHelp'],
    },
  },
  required: ['speech', 'expression', 'chestPanel', 'isClosing'],
};

interface ClientHistoryItem {
  role: 'user' | 'baymax';
  text: string;
}

function buildFallbackResponse(userMessage: string): BaymaxResponse {
  const lower = userMessage.toLowerCase();
  if (lower.includes('stress') || lower.includes('anxious') || lower.includes('panic')) {
    return {
      speech:
        'I hear that you are feeling overwhelmed. Let us take one slow breath together using the breathing guide on my chest.',
      expression: 'empathetic',
      chestPanel: 'breathing',
      detectedPainLevel: null,
      isClosing: false,
      careSummary: null,
    };
  }
  if (lower.includes('pain') || lower.includes('headache') || lower.includes('hurt')) {
    return {
      speech:
        'I am scanning you now. On a scale of 1 to 10, how would you rate your pain? You can tell me or tap a face on my chest.',
      expression: 'scanning',
      chestPanel: 'pain_scale',
      detectedPainLevel: null,
      isClosing: false,
      careSummary: null,
    };
  }
  return {
    speech:
      'I am currently running in offline demo mode because GEMINI_API_KEY is not configured yet. Please add your Gemini key to the .env file so I can assist you fully.',
    expression: 'neutral',
    chestPanel: 'waveform',
    detectedPainLevel: null,
    isClosing: false,
    careSummary: null,
  };
}

app.get('/api/health', (_req, res) => {
  const hasElevenLabs = Boolean(
    process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID
  );
  res.json({
    ok: true,
    hasApiKey: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here'),
    model: modelName,
    ttsMode: hasElevenLabs ? 'elevenlabs' : 'edge-neural',
  });
});

app.post('/api/tts', async (req, res) => {
  const { text } = req.body as { text?: string };
  if (!text || typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ error: 'Text is required for TTS.' });
    return;
  }

  const cleanText = text.trim().slice(0, 1200);
  const elevenKey = process.env.ELEVENLABS_API_KEY;
  const elevenVoiceId = process.env.ELEVENLABS_VOICE_ID;

  // 1. Custom ElevenLabs voice (if configured)
  if (elevenKey && elevenVoiceId) {
    try {
      const elRes = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${elevenVoiceId}`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': elevenKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text: cleanText,
            model_id: 'eleven_turbo_v2_5',
            voice_settings: {
              stability: 0.78,
              similarity_boost: 0.8,
              style: 0.1,
              use_speaker_boost: true,
            },
          }),
        }
      );

      if (elRes.ok) {
        const arrayBuf = await elRes.arrayBuffer();
        res.setHeader('Content-Type', 'audio/mpeg');
        res.send(Buffer.from(arrayBuf));
        return;
      }
      console.warn('ElevenLabs TTS failed, falling back to Edge Neural TTS:', elRes.status);
    } catch (err) {
      console.warn('ElevenLabs TTS error, falling back to Edge Neural TTS:', err);
    }
  }

  // 2. Free Microsoft Edge Neural TTS tuned for Baymax's calm, warm cadence
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(
      'en-US-AndrewNeural',
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3
    );
    const { audioStream } = tts.toStream(cleanText, {
      rate: '-12%',
      pitch: '-6Hz',
    });

    const chunks: Buffer[] = [];
    audioStream.on('data', (chunk: Buffer) => chunks.push(chunk));
    audioStream.on('end', () => {
      tts.close();
      res.setHeader('Content-Type', 'audio/mpeg');
      res.send(Buffer.concat(chunks));
    });
    audioStream.on('error', (err: Error) => {
      tts.close();
      console.error('Edge TTS stream error:', err);
      if (!res.headersSent) {
        res.status(502).json({ error: 'TTS stream failed' });
      }
    });
  } catch (err) {
    tts.close();
    console.error('Edge TTS error:', err);
    res.status(502).json({ error: 'Failed to synthesize voice' });
  }
});

app.post('/api/chat', async (req, res) => {
  const { message, history = [] } = req.body as {
    message?: string;
    history?: ClientHistoryItem[];
  };

  if (!message || typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'Message is required.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    res.json({
      ...buildFallbackResponse(message),
      demoMode: true,
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const contents = [
      ...history.slice(-12).map((item) => ({
        role: item.role === 'baymax' ? ('model' as const) : ('user' as const),
        parts: [{ text: item.text }],
      })),
      {
        role: 'user' as const,
        parts: [{ text: message.trim() }],
      },
    ];

    const result = await ai.models.generateContent({
      model: modelName,
      contents,
      config: {
        systemInstruction: BAYMAX_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema,
        temperature: 0.5,
      },
    });

    const rawText = result.text?.trim();
    if (!rawText) {
      throw new Error('Empty response from Gemini');
    }

    const parsed = JSON.parse(rawText) as BaymaxResponse;
    res.json(parsed);
  } catch (error) {
    console.error('Gemini API error:', error);
    res.status(502).json({
      error: 'Failed to reach Baymax reasoning engine.',
      speech:
        'I experienced a brief diagnostic interruption. Could you please repeat what you just said?',
      expression: 'concerned',
      chestPanel: 'waveform',
      isClosing: false,
    });
  }
});

app.listen(port, () => {
  console.log(`Baymax backend listening on http://localhost:${port}`);
});
