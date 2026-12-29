import { useCallback, useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track, type RemoteTrack } from 'livekit-client';
import type { BaymaxExpression, CareSummary, ChatTurn, ChestPanelMode } from '../types/baymax';

export interface LatencyMetrics {
  sttMs?: number;
  llmMs?: number;
  ttsMs?: number;
}

interface UseLiveKitBaymaxOptions {
  onExpression: (expr: BaymaxExpression) => void;
  onChestPanel: (panel: ChestPanelMode) => void;
  onPainLevel: (level: number) => void;
  onCareSummary: (summary: CareSummary) => void;
  onTranscript: (turn: ChatTurn) => void;
  onBaymaxStreamChunk: (chunk: string) => void;
  onBaymaxStreamEnd: () => void;
}

export function useLiveKitBaymax({
  onExpression,
  onChestPanel,
  onPainLevel,
  onCareSummary,
  onTranscript,
  onBaymaxStreamChunk,
  onBaymaxStreamEnd,
}: UseLiveKitBaymaxOptions) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [isMicEnabled, setIsMicEnabled] = useState(false);
  const [agentState, setAgentState] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [metrics, setMetrics] = useState<LatencyMetrics>({});
  const [error, setError] = useState<string | null>(null);

  const roomRef = useRef<Room | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const callbacksRef = useRef({
    onExpression,
    onChestPanel,
    onPainLevel,
    onCareSummary,
    onTranscript,
    onBaymaxStreamChunk,
    onBaymaxStreamEnd,
  });
  callbacksRef.current = {
    onExpression,
    onChestPanel,
    onPainLevel,
    onCareSummary,
    onTranscript,
    onBaymaxStreamChunk,
    onBaymaxStreamEnd,
  };

  const cleanupAudioAnalyser = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.srcObject = null;
      audioElRef.current.remove();
      audioElRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const attachRemoteAudio = useCallback(
    (track: RemoteTrack) => {
      cleanupAudioAnalyser();
      const el = track.attach() as HTMLAudioElement;
      el.autoplay = true;
      document.body.appendChild(el);
      audioElRef.current = el;

      try {
        const mediaStream = new MediaStream([track.mediaStreamTrack]);
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
        const source = ctx.createMediaStreamSource(mediaStream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        const data = new Uint8Array(analyser.frequencyBinCount);
        source.connect(analyser);

        const tick = () => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) sum += data[i];
          setAudioLevel(Math.min(1, sum / (data.length * 120)));
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch {
        // Audio element still plays even if Web Audio analyser fails
      }
    },
    [cleanupAudioAnalyser]
  );

  const disconnect = useCallback(async () => {
    cleanupAudioAnalyser();
    if (roomRef.current) {
      await roomRef.current.disconnect();
      roomRef.current = null;
    }
    setConnected(false);
    setConnecting(false);
    setIsMicEnabled(false);
    setAgentState('idle');
  }, [cleanupAudioAnalyser]);

  const connect = useCallback(async () => {
    if (connected || connecting) return false;
    setConnecting(true);
    setError(null);

    try {
      const res = await fetch('/api/livekit-token');
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Failed to fetch LiveKit token');
      }
      const { url, token } = (await res.json()) as { url: string; token: string };

      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      room.on(RoomEvent.TranscriptionReceived, (segments, participant) => {
        if (!participant || participant.isLocal) return;
        const rawText = segments.map((s) => s.text).join(' ').trim();
        if (!rawText) return;
        // Strip inline [STATE:expr:panel] tags (including partial "[STATE:..." while streaming)
        const text = rawText
          .replace(/\[STATE:[^\]]*\]/g, '')
          .replace(/\[STATE:[^\]]*$/g, '')
          .trim();
        const isFinal = segments.every((s) => s.final);
        if (text) {
          callbacksRef.current.onBaymaxStreamChunk(text);
        }
        if (isFinal) {
          callbacksRef.current.onBaymaxStreamEnd();
        }
      });

      room.on(RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === Track.Kind.Audio) {
          attachRemoteAudio(track);
        }
      });

      room.on(RoomEvent.DataReceived, (payload) => {
        try {
          const msg = JSON.parse(new TextDecoder().decode(payload)) as {
            type: string;
            expression?: BaymaxExpression;
            chestPanel?: ChestPanelMode;
            detectedPainLevel?: number | null;
            careSummary?: CareSummary;
            role?: 'user' | 'baymax';
            text?: string;
            chunk?: string;
            state?: string;
            sttMs?: number;
            llmMs?: number;
            ttsMs?: number;
          };

          if (msg.type === 'avatar_state') {
            if (msg.expression) callbacksRef.current.onExpression(msg.expression);
            if (msg.chestPanel) callbacksRef.current.onChestPanel(msg.chestPanel);
            if (typeof msg.detectedPainLevel === 'number') {
              callbacksRef.current.onPainLevel(msg.detectedPainLevel);
            }
          } else if (msg.type === 'care_summary' && msg.careSummary) {
            callbacksRef.current.onChestPanel('care_summary');
            callbacksRef.current.onCareSummary(msg.careSummary);
          } else if (msg.type === 'interim_transcript') {
            setInterimTranscript(msg.text ?? '');
          } else if (msg.type === 'baymax_stream' && msg.chunk) {
            callbacksRef.current.onBaymaxStreamChunk(msg.chunk);
          } else if (msg.type === 'baymax_stream_end') {
            callbacksRef.current.onBaymaxStreamEnd();
          } else if (msg.type === 'transcript' && msg.role && msg.text) {
            callbacksRef.current.onTranscript({
              role: msg.role,
              text: msg.text,
              timestamp: Date.now(),
            });
          } else if (msg.type === 'metrics') {
            setMetrics((prev) => ({
              sttMs: msg.sttMs ?? prev.sttMs,
              llmMs: msg.llmMs ?? prev.llmMs,
              ttsMs: msg.ttsMs ?? prev.ttsMs,
            }));
          } else if (msg.type === 'agent_state' && msg.state) {
            const s = msg.state.toLowerCase();
            if (s.includes('listen')) setAgentState('listening');
            else if (s.includes('think')) setAgentState('thinking');
            else if (s.includes('speak')) setAgentState('speaking');
            else setAgentState('idle');
          }
        } catch {
          // Ignore malformed data packets
        }
      });

      room.on(RoomEvent.Disconnected, () => {
        cleanupAudioAnalyser();
        setConnected(false);
        setIsMicEnabled(false);
        setAgentState('idle');
      });

      await room.connect(url, token);
      await room.localParticipant.setMicrophoneEnabled(true);

      roomRef.current = room;
      setConnected(true);
      setIsMicEnabled(true);
      setConnecting(false);
      return true;
    } catch (err) {
      setConnecting(false);
      setError(err instanceof Error ? err.message : 'LiveKit connection failed');
      return false;
    }
  }, [connected, connecting, attachRemoteAudio, cleanupAudioAnalyser]);

  const toggleMic = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !isMicEnabled;
    await room.localParticipant.setMicrophoneEnabled(next);
    setIsMicEnabled(next);
  }, [isMicEnabled]);

  const sendTextMessage = useCallback(async (text: string) => {
    const room = roomRef.current;
    if (!room || !text.trim()) return;
    const payload = new TextEncoder().encode(
      JSON.stringify({ type: 'user_text', text: text.trim() })
    );
    await room.localParticipant.publishData(payload, { reliable: true });
  }, []);

  useEffect(() => {
    return () => {
      void disconnect();
    };
  }, [disconnect]);

  return {
    connected,
    connecting,
    isMicEnabled,
    agentState,
    interimTranscript,
    audioLevel,
    metrics,
    error,
    connect,
    disconnect,
    toggleMic,
    sendTextMessage,
  };
}
