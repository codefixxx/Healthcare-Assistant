import { useEffect, useState } from 'react';
import { Check, Copy, HeartPulse, Wind, Activity } from 'lucide-react';
import type { CareSummary, ChestPanelMode } from '../types/baymax';

interface ChestDisplayProps {
  mode: ChestPanelMode;
  isListening: boolean;
  isSpeaking: boolean;
  isThinking: boolean;
  audioLevel: number;
  selectedPain: number | null;
  careSummary: CareSummary | null;
  onSelectPain: (level: number) => void;
  onResetToWaveform: () => void;
}

const PAIN_FACES = [
  { level: 1, emoji: '😌', color: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200' },
  { level: 2, emoji: '🙂', color: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200' },
  { level: 3, emoji: '😐', color: 'bg-lime-500/20 border-lime-400/50 text-lime-200' },
  { level: 4, emoji: '😕', color: 'bg-yellow-500/20 border-yellow-400/50 text-yellow-200' },
  { level: 5, emoji: '😣', color: 'bg-amber-500/20 border-amber-400/50 text-amber-200' },
  { level: 6, emoji: '😖', color: 'bg-amber-500/20 border-amber-400/50 text-amber-200' },
  { level: 7, emoji: '😫', color: 'bg-orange-500/20 border-orange-400/50 text-orange-200' },
  { level: 8, emoji: '😩', color: 'bg-orange-500/20 border-orange-400/50 text-orange-200' },
  { level: 9, emoji: '😭', color: 'bg-rose-500/20 border-rose-400/50 text-rose-200' },
  { level: 10, emoji: '🆘', color: 'bg-red-500/25 border-red-400/60 text-red-200' },
];

export function ChestDisplay({
  mode,
  isListening,
  isSpeaking,
  isThinking,
  audioLevel,
  selectedPain,
  careSummary,
  onSelectPain,
  onResetToWaveform,
}: ChestDisplayProps) {
  const [breathPhase, setBreathPhase] = useState<'Inhale' | 'Hold' | 'Exhale'>('Inhale');
  const [breathSeconds, setBreathSeconds] = useState(4);
  const [copied, setCopied] = useState(false);

  // 4-4-6 calming breathing cycle when in breathing mode
  useEffect(() => {
    if (mode !== 'breathing') return;
    let phase: 'Inhale' | 'Hold' | 'Exhale' = 'Inhale';
    let remaining = 4;
    setBreathPhase(phase);
    setBreathSeconds(remaining);

    const interval = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (phase === 'Inhale') {
          phase = 'Hold';
          remaining = 4;
        } else if (phase === 'Hold') {
          phase = 'Exhale';
          remaining = 6;
        } else {
          phase = 'Inhale';
          remaining = 4;
        }
      }
      setBreathPhase(phase);
      setBreathSeconds(remaining);
    }, 1000);

    return () => window.clearInterval(interval);
  }, [mode]);

  if (mode === 'pain_scale') {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] font-medium text-sky-300">
          <span className="flex items-center gap-1.5">
            <HeartPulse className="w-3.5 h-3.5" />
            Pain / Discomfort Scale (1–10)
          </span>
          <button
            type="button"
            onClick={onResetToWaveform}
            className="text-slate-400 hover:text-slate-200 transition-colors"
          >
            Hide
          </button>
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {PAIN_FACES.map((item) => {
            const isSelected = selectedPain === item.level;
            return (
              <button
                key={item.level}
                type="button"
                onClick={() => onSelectPain(item.level)}
                className={`flex flex-col items-center justify-center rounded-lg border py-1 text-xs transition-all cursor-pointer ${
                  isSelected
                    ? 'ring-2 ring-sky-400 scale-105 bg-sky-500/30 border-sky-300 text-white'
                    : `${item.color} hover:scale-105`
                }`}
              >
                <span className="text-sm leading-none">{item.emoji}</span>
                <span className="text-[10px] font-semibold mt-0.5">{item.level}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (mode === 'breathing') {
    const scaleClass =
      breathPhase === 'Inhale'
        ? 'scale-110 bg-sky-400/30 border-sky-300'
        : breathPhase === 'Hold'
          ? 'scale-110 bg-indigo-400/30 border-indigo-300'
          : 'scale-90 bg-emerald-400/20 border-emerald-300';

    return (
      <div className="flex flex-col items-center justify-center py-1 space-y-2">
        <div className="flex items-center justify-between w-full text-[11px] font-medium text-sky-300">
          <span className="flex items-center gap-1.5">
            <Wind className="w-3.5 h-3.5" />
            4-4-6 Calm Breathing
          </span>
          <button
            type="button"
            onClick={onResetToWaveform}
            className="text-slate-400 hover:text-slate-200"
          >
            Done
          </button>
        </div>
        <div
          className={`flex flex-col items-center justify-center w-20 h-20 rounded-full border-2 transition-all duration-1000 ${scaleClass}`}
        >
          <span className="text-xs font-semibold text-white">{breathPhase}</span>
          <span className="text-lg font-bold text-sky-200">{breathSeconds}s</span>
        </div>
      </div>
    );
  }

  if (mode === 'care_summary' && careSummary) {
    const badgeColor =
      careSummary.severity === 'urgent'
        ? 'bg-red-500/20 text-red-200 border-red-400/50'
        : careSummary.severity === 'moderate'
          ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
          : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50';

    const copyText = `Baymax Care Summary\nConcern: ${careSummary.mainConcern}\nSeverity: ${careSummary.severity.toUpperCase()}${
      careSummary.painLevel ? `\nPain Level: ${careSummary.painLevel}/10` : ''
    }\nImmediate Steps:\n- ${careSummary.immediateSteps.join('\n- ')}\nWhen to seek help: ${careSummary.whenToSeekHelp}`;

    const handleCopy = async () => {
      try {
        await navigator.clipboard.writeText(copyText);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      } catch {
        // Ignore clipboard errors in restricted contexts
      }
    };

    return (
      <div className="space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-sky-300">Care Summary</span>
          <div className="flex items-center gap-1.5">
            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold uppercase ${badgeColor}`}>
              {careSummary.severity}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="p-1 rounded hover:bg-slate-800 text-slate-300"
              title="Copy care summary"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
        <p className="text-slate-200 font-medium leading-snug">{careSummary.mainConcern}</p>
        <ul className="space-y-0.5 text-[11px] text-slate-300 list-disc list-inside max-h-16 overflow-y-auto">
          {careSummary.immediateSteps.map((step, idx) => (
            <li key={idx}>{step}</li>
          ))}
        </ul>
        <p className="text-[10px] text-amber-300/90 leading-tight">{careSummary.whenToSeekHelp}</p>
      </div>
    );
  }

  // Default: Real-time audio waveform
  const bars = [0.35, 0.65, 0.9, 1.0, 0.8, 0.95, 0.7, 0.5, 0.85, 0.6, 0.4];
  const activeColor = isListening
    ? 'bg-emerald-400'
    : isSpeaking
      ? 'bg-sky-400'
      : isThinking
        ? 'bg-amber-400'
        : 'bg-slate-600';

  return (
    <div className="flex flex-col items-center justify-center py-1.5 space-y-2">
      <div className="flex items-center justify-between w-full text-[11px] text-slate-400">
        <span className="flex items-center gap-1.5 text-sky-300 font-medium">
          <Activity className="w-3.5 h-3.5" />
          Baymax Care Monitor
        </span>
        <span>
          {isListening
            ? 'Mic Active'
            : isSpeaking
              ? 'Voice Output'
              : isThinking
                ? 'Processing'
                : 'Standby'}
        </span>
      </div>
      <div className="flex items-center justify-center gap-1.5 h-9">
        {bars.map((base, idx) => {
          const dynamicHeight =
            isSpeaking || isListening
              ? Math.max(20, Math.min(100, Math.round((base * 0.45 + audioLevel * 0.75) * 100)))
              : isThinking
                ? 25 + ((idx % 3) * 15)
                : 18;
          return (
            <span
              key={idx}
              className={`w-1.5 rounded-full transition-all duration-150 ${activeColor}`}
              style={{ height: `${dynamicHeight}%` }}
            />
          );
        })}
      </div>
    </div>
  );
}
