import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

interface UseBaymaxVoiceOptions {
  onFinalTranscript: (transcript: string) => void;
}

export function useBaymaxVoice({ onFinalTranscript }: UseBaymaxVoiceOptions) {
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const currentSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const speakAbortRef = useRef<AbortController | null>(null);

  const onFinalRef = useRef(onFinalTranscript);
  onFinalRef.current = onFinalTranscript;

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  // Fallback pulse when listening (or using browser speechSynthesis fallback)
  useEffect(() => {
    if (!isListening) {
      if (!isSpeaking) setAudioLevel(0);
      return;
    }
    const id = window.setInterval(() => {
      setAudioLevel(0.25 + Math.random() * 0.65);
    }, 110);
    return () => window.clearInterval(id);
  }, [isListening, isSpeaking]);

  const stopSpeaking = useCallback(() => {
    speakAbortRef.current?.abort();
    speakAbortRef.current = null;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (currentSourceRef.current) {
      try {
        currentSourceRef.current.stop();
        currentSourceRef.current.disconnect();
      } catch {
        // Ignore if already stopped
      }
      currentSourceRef.current = null;
    }

    if (ttsSupported) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setAudioLevel(0);
  }, [ttsSupported]);

  const speakWithBrowserFallback = useCallback(
    (text: string, onEnd?: () => void) => {
      if (!ttsSupported) {
        onEnd?.();
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const preferred = ['Microsoft Guy', 'Microsoft David', 'Google US English', 'Daniel'];
      for (const name of preferred) {
        const match = voices.find((v) => v.name.includes(name));
        if (match) {
          utterance.voice = match;
          break;
        }
      }
      utterance.rate = 0.9;
      utterance.pitch = 0.92;

      let fallbackTimer: number | null = null;
      utterance.onstart = () => {
        setIsSpeaking(true);
        fallbackTimer = window.setInterval(() => {
          setAudioLevel(0.3 + Math.random() * 0.6);
        }, 110);
      };
      const cleanup = () => {
        if (fallbackTimer !== null) window.clearInterval(fallbackTimer);
        setIsSpeaking(false);
        setAudioLevel(0);
        onEnd?.();
      };
      utterance.onend = cleanup;
      utterance.onerror = cleanup;

      window.speechSynthesis.speak(utterance);
    },
    [ttsSupported]
  );

  const speak = useCallback(
    async (text: string, onEnd?: () => void) => {
      if (isMuted) {
        onEnd?.();
        return;
      }

      stopSpeaking();
      const controller = new AbortController();
      speakAbortRef.current = controller;

      try {
        const response = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`TTS HTTP ${response.status}`);
        }

        const arrayBuffer = await response.arrayBuffer();
        if (controller.signal.aborted) return;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }

        const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
        if (controller.signal.aborted) return;

        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        source.connect(analyser);
        analyser.connect(ctx.destination);
        currentSourceRef.current = source;

        setIsSpeaking(true);

        const updateAmplitude = () => {
          analyser.getByteFrequencyData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i += 1) {
            sum += dataArray[i];
          }
          const normalized = Math.min(1, sum / (dataArray.length * 140));
          setAudioLevel(normalized);
          rafRef.current = requestAnimationFrame(updateAmplitude);
        };
        rafRef.current = requestAnimationFrame(updateAmplitude);

        source.onended = () => {
          if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
          currentSourceRef.current = null;
          setIsSpeaking(false);
          setAudioLevel(0);
          if (!controller.signal.aborted) {
            onEnd?.();
          }
        };

        source.start(0);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.warn('Backend TTS unavailable, falling back to browser speechSynthesis:', err);
        speakWithBrowserFallback(text, onEnd);
      }
    },
    [isMuted, stopSpeaking, speakWithBrowserFallback]
  );

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore if already stopped
    }
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  const startListening = useCallback(() => {
    if (!speechSupported) {
      setMicError(
        'Speech recognition is not supported in this browser. Please use Chrome/Edge or type below.'
      );
      return;
    }

    stopSpeaking();
    setMicError(null);
    setInterimTranscript('');

    const RecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!RecognitionCtor) return;

    const recognition = new RecognitionCtor();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    let finalBuffer = '';

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const piece = result[0].transcript;
        if (result.isFinal) {
          finalBuffer += `${piece} `;
        } else {
          interim += piece;
        }
      }
      setInterimTranscript(interim.trim());

      if (finalBuffer.trim()) {
        const completed = finalBuffer.trim();
        finalBuffer = '';
        setInterimTranscript('');
        setIsListening(false);
        onFinalRef.current(completed);
      }
    };

    recognition.onerror = (event: { error: string }) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setMicError('Microphone permission denied. Please allow mic access or type your message.');
      } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
        setMicError(`Voice input error: ${event.error}`);
      }
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
      setInterimTranscript('');
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setIsListening(false);
    }
  }, [speechSupported, stopSpeaking]);

  const playChime = useCallback((kind: 'activate' | 'fistbump') => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const notes = kind === 'activate' ? [440, 554.37, 659.25] : [523.25, 659.25, 783.99];

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.09);
        gain.gain.setValueAtTime(0.001, now + idx * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.09 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.09);
        osc.stop(now + idx * 0.09 + 0.3);
      });
    } catch {
      // Ignore if AudioContext is blocked
    }
  }, []);

  useEffect(() => {
    return () => {
      stopSpeaking();
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [stopSpeaking]);

  return {
    isListening,
    isSpeaking,
    interimTranscript,
    audioLevel,
    micError,
    isMuted,
    speechSupported,
    setIsMuted,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    playChime,
  };
}
