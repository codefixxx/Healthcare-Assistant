import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
  RotateCcw,
  Sparkles,
  Hand,
  AlertTriangle,
} from 'lucide-react';
import { BaymaxAvatar } from './components/BaymaxAvatar';
import { useBaymaxVoice } from './hooks/useBaymaxVoice';
import { useLiveKitBaymax } from './hooks/useLiveKitBaymax';
import type {
  BaymaxExpression,
  BaymaxResponse,
  CareSummary,
  ChatTurn,
  ChestPanelMode,
} from './types/baymax';

const QUICK_PROMPTS = [
  'I have a headache and I have been staring at my laptop all night',
  'I am feeling really anxious about my exams tomorrow',
  'I think I have a mild fever and sore throat in my hostel',
  'I am satisfied with my care',
];

export function App() {
  const [isActivated, setIsActivated] = useState(false);
  const [handsFree, setHandsFree] = useState(true);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [inputText, setInputText] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [expression, setExpression] = useState<BaymaxExpression>('neutral');
  const [chestPanel, setChestPanel] = useState<ChestPanelMode>('waveform');
  const [selectedPain, setSelectedPain] = useState<number | null>(null);
  const [careSummary, setCareSummary] = useState<CareSummary | null>(null);
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null);
  const [livekitEnabled, setLivekitEnabled] = useState(false);

  const isStreamingBaymaxRef = useRef(false);

  const turnsRef = useRef<ChatTurn[]>([]);
  turnsRef.current = turns;

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data: { hasApiKey?: boolean; livekitEnabled?: boolean }) => {
        setHasApiKey(Boolean(data.hasApiKey));
        setLivekitEnabled(Boolean(data.livekitEnabled));
      })
      .catch(() => setHasApiKey(false));
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, isThinking]);

  const sendToBaymaxRef = useRef<(text: string) => void>(() => {});

  const voice = useBaymaxVoice({
    onFinalTranscript: (transcript) => {
      sendToBaymaxRef.current(transcript);
    },
  });

  const livekit = useLiveKitBaymax({
    onExpression: (expr) => setExpression(expr),
    onChestPanel: (panel) => setChestPanel(panel),
    onPainLevel: (lvl) => setSelectedPain(lvl),
    onCareSummary: (summary) => setCareSummary(summary),
    onTranscript: (turn) => {
      isStreamingBaymaxRef.current = false;
      setTurns((prev) => [...prev, turn]);
    },
    onBaymaxStreamChunk: (chunk) => {
      setTurns((prev) => {
        if (isStreamingBaymaxRef.current && prev.length > 0 && prev[prev.length - 1].role === 'baymax') {
          const updated = [...prev];
          updated[updated.length - 1] = {
            ...updated[updated.length - 1],
            text: chunk,
          };
          return updated;
        }
        isStreamingBaymaxRef.current = true;
        return [...prev, { role: 'baymax', text: chunk, timestamp: Date.now() }];
      });
    },
    onBaymaxStreamEnd: () => {
      isStreamingBaymaxRef.current = false;
    },
  });

  const isUsingLiveKit = livekitEnabled && livekit.connected;
  const activeIsListening = isUsingLiveKit
    ? livekit.isMicEnabled && livekit.agentState === 'listening'
    : voice.isListening;
  const activeIsSpeaking = isUsingLiveKit ? livekit.agentState === 'speaking' : voice.isSpeaking;
  const activeIsThinking = isUsingLiveKit ? livekit.agentState === 'thinking' : isThinking;
  const activeAudioLevel = isUsingLiveKit ? livekit.audioLevel : voice.audioLevel;
  const activeInterim = isUsingLiveKit ? livekit.interimTranscript : voice.interimTranscript;

  const sendToBaymax = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || activeIsThinking) return;

      if (!isActivated) setIsActivated(true);

      if (isUsingLiveKit) {
        setTurns((prev) => [...prev, { role: 'user', text, timestamp: Date.now() }]);
        setInputText('');
        await livekit.sendTextMessage(text);
        return;
      }

      const userTurn: ChatTurn = {
        role: 'user',
        text,
        timestamp: Date.now(),
      };

      const updatedHistory = [...turnsRef.current, userTurn];
      setTurns(updatedHistory);
      setInputText('');
      setIsThinking(true);

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            history: turnsRef.current.map((t) => ({ role: t.role, text: t.text })),
          }),
        });

        const data = (await res.json()) as BaymaxResponse;
        setExpression(data.expression ?? 'neutral');
        setChestPanel(data.chestPanel ?? 'waveform');

        if (typeof data.detectedPainLevel === 'number') {
          setSelectedPain(data.detectedPainLevel);
        }
        if (data.careSummary) {
          setCareSummary(data.careSummary);
        }

        const baymaxTurn: ChatTurn = {
          role: 'baymax',
          text: data.speech,
          timestamp: Date.now(),
          expression: data.expression,
        };
        setTurns((prev) => [...prev, baymaxTurn]);
        setIsThinking(false);

        voice.speak(data.speech, () => {
          if (handsFree && !data.isClosing && voice.speechSupported) {
            voice.startListening();
          }
        });
      } catch {
        const fallbackText =
          'I could not reach my diagnostic server. Please check that the backend is running.';
        setExpression('concerned');
        setTurns((prev) => [
          ...prev,
          { role: 'baymax', text: fallbackText, timestamp: Date.now(), expression: 'concerned' },
        ]);
        setIsThinking(false);
        voice.speak(fallbackText);
      }
    },
    [activeIsThinking, isActivated, isUsingLiveKit, livekit, handsFree, voice]
  );

  sendToBaymaxRef.current = sendToBaymax;

  const handleActivate = async () => {
    setIsActivated(true);
    voice.playChime('activate');

    if (livekitEnabled) {
      const ok = await livekit.connect();
      if (ok) return;
    }

    const greeting =
      'Hello. I am Baymax, your personal healthcare companion. I heard you might not be feeling your best tonight. What seems to be the trouble?';
    setExpression('happy');
    setChestPanel('waveform');
    setTurns([{ role: 'baymax', text: greeting, timestamp: Date.now(), expression: 'happy' }]);
    voice.speak(greeting, () => {
      if (handsFree && voice.speechSupported) {
        voice.startListening();
      }
    });
  };

  const handleFistBump = () => {
    voice.playChime('fistbump');
    setExpression('happy');
    const line = 'Balalala. I am always here if you need a check-in.';
    setTurns((prev) => [...prev, { role: 'baymax', text: line, timestamp: Date.now(), expression: 'happy' }]);
    voice.speak(line);
  };

  const handleReset = () => {
    void livekit.disconnect();
    voice.stopListening();
    voice.stopSpeaking();
    setIsActivated(false);
    setTurns([]);
    setExpression('neutral');
    setChestPanel('waveform');
    setSelectedPain(null);
    setCareSummary(null);
  };

  const handlePainSelect = (level: number) => {
    setSelectedPain(level);
    sendToBaymax(`My pain or discomfort level is ${level} out of 10.`);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-white flex items-center justify-center shadow-sm">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-slate-900" />
                <span className="h-0.5 w-2 bg-slate-900 -mx-2" />
                <span className="h-2 w-2 rounded-full bg-slate-900" />
              </div>
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-semibold tracking-tight text-white">
                Baymax Care Companion
              </h1>
              <p className="text-xs text-slate-400">
                Late-night student &amp; hostel wellness triage avatar
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isUsingLiveKit &&
              (livekit.metrics.llmMs !== undefined || livekit.metrics.ttsMs !== undefined) && (
                <span
                  className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-slate-900 border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300"
                  title="Live per-turn pipeline latency"
                >
                  {livekit.metrics.sttMs !== undefined && `STT ${livekit.metrics.sttMs}ms`}
                  {livekit.metrics.llmMs !== undefined && ` • LLM ${livekit.metrics.llmMs}ms`}
                  {livekit.metrics.ttsMs !== undefined && ` • TTS ${livekit.metrics.ttsMs}ms`}
                </span>
              )}
            {livekitEnabled && (
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-sky-500/15 border border-sky-400/30 px-2.5 py-1 text-[11px] text-sky-200">
                LiveKit WebRTC {livekit.connected ? '• Connected' : '• Ready'}
              </span>
            )}
            {hasApiKey === false && (
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-400/30 px-2.5 py-1 text-[11px] text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5" />
                Demo mode (add GEMINI_API_KEY in .env)
              </span>
            )}

            <button
              type="button"
              onClick={() => setHandsFree((v) => !v)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
                handsFree
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
              title="Automatically listen again after Baymax finishes speaking"
            >
              Hands-Free: {handsFree ? 'On' : 'Off'}
            </button>

            <button
              type="button"
              onClick={() => {
                if (!voice.isMuted) voice.stopSpeaking();
                voice.setIsMuted(!voice.isMuted);
              }}
              className="p-2 rounded-full bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 cursor-pointer"
              title={voice.isMuted ? 'Unmute Baymax' : 'Mute Baymax'}
            >
              {voice.isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            {isActivated && (
              <button
                type="button"
                onClick={handleReset}
                className="p-2 rounded-full bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 cursor-pointer"
                title="Reset session"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left/Center: Expressive Baymax Avatar */}
        <section className="lg:col-span-6 flex flex-col items-center justify-center">
          <BaymaxAvatar
            expression={expression}
            chestPanel={chestPanel}
            isListening={activeIsListening}
            isSpeaking={activeIsSpeaking}
            isThinking={activeIsThinking}
            audioLevel={activeAudioLevel}
            selectedPain={selectedPain}
            careSummary={careSummary}
            onSelectPain={handlePainSelect}
            onResetChestToWaveform={() => setChestPanel('waveform')}
          />

          {/* Quick Interactive Controls under Avatar */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            {!isActivated ? (
              <button
                type="button"
                onClick={handleActivate}
                className="inline-flex items-center gap-2 rounded-full bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold px-6 py-2.5 text-sm shadow-lg shadow-sky-500/25 transition-all cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                Activate Baymax
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (isUsingLiveKit) {
                      void livekit.toggleMic();
                    } else if (voice.isListening) {
                      voice.stopListening();
                    } else {
                      voice.startListening();
                    }
                  }}
                  className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition-all cursor-pointer ${
                    (isUsingLiveKit ? livekit.isMicEnabled : voice.isListening)
                      ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25'
                      : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
                  }`}
                >
                  {(isUsingLiveKit ? livekit.isMicEnabled : voice.isListening) ? (
                    <>
                      <MicOff className="w-4 h-4" />
                      {isUsingLiveKit ? 'Mute Mic' : 'Stop Listening'}
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4" />
                      {isUsingLiveKit ? 'Unmute Mic' : 'Tap to Speak'}
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleFistBump}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700 px-4 py-2.5 text-sm text-slate-200 transition-colors cursor-pointer"
                >
                  <Hand className="w-4 h-4 text-sky-400" />
                  Fist Bump
                </button>
              </>
            )}
          </div>

          {activeInterim && (
            <p className="mt-3 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-full px-4 py-1.5 max-w-md text-center">
              “{activeInterim}”
            </p>
          )}

          {voice.micError && (
            <p className="mt-3 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3.5 py-2 max-w-md text-center">
              {voice.micError}
            </p>
          )}
        </section>

        {/* Right: Live Conversation & Fallback Input */}
        <section className="lg:col-span-6 flex flex-col h-[520px] rounded-3xl bg-slate-900/70 border border-slate-800/90 backdrop-blur-md overflow-hidden shadow-xl">
          <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Live Consultation Transcript
            </span>
            <span className="text-[11px] text-slate-500">
              Not a medical diagnosis • For triage &amp; comfort
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {turns.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-4">
                <p className="text-sm text-slate-300 max-w-sm">
                  Click <span className="text-sky-400 font-medium">Activate Baymax</span> or try
                  one of these late-night student check-ins:
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => sendToBaymax(prompt)}
                      className="text-left text-xs rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 px-3 py-2 text-slate-200 transition-colors cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              turns.map((turn, idx) => (
                <div
                  key={`${turn.timestamp}-${idx}`}
                  className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      turn.role === 'user'
                        ? 'bg-sky-500 text-slate-950 font-medium rounded-br-sm'
                        : 'bg-slate-800/90 text-slate-100 border border-slate-700/70 rounded-bl-sm'
                    }`}
                  >
                    {turn.text}
                  </div>
                </div>
              ))
            )}

            {activeIsThinking && (
              <div className="flex justify-start">
                <div className="bg-slate-800/90 border border-slate-700/70 rounded-2xl rounded-bl-sm px-4 py-2.5 text-xs text-slate-300">
                  Baymax is scanning your symptoms...
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Text Input Fallback */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendToBaymax(inputText);
            }}
            className="p-3 border-t border-slate-800/80 bg-slate-950/50 flex items-center gap-2"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                voice.speechSupported
                  ? 'Speak with the mic or type here...'
                  : 'Type your symptoms or feelings here...'
              }
              className="flex-1 bg-slate-900 border border-slate-700/80 rounded-full px-4 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isThinking}
              className="p-2.5 rounded-full bg-sky-500 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 transition-colors cursor-pointer"
              title="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}

export default App;
