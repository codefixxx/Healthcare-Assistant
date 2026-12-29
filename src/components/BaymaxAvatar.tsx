import { useEffect, useState } from 'react';
import type { BaymaxExpression, CareSummary, ChestPanelMode } from '../types/baymax';
import { ChestDisplay } from './ChestDisplay';

interface BaymaxAvatarProps {
  expression: BaymaxExpression;
  chestPanel: ChestPanelMode;
  isListening: boolean;
  isSpeaking: boolean;
  isThinking: boolean;
  audioLevel: number;
  selectedPain: number | null;
  careSummary: CareSummary | null;
  onSelectPain: (level: number) => void;
  onResetChestToWaveform: () => void;
}

export function BaymaxAvatar({
  expression,
  chestPanel,
  isListening,
  isSpeaking,
  isThinking,
  audioLevel,
  selectedPain,
  careSummary,
  onSelectPain,
  onResetChestToWaveform,
}: BaymaxAvatarProps) {
  const [isBlinking, setIsBlinking] = useState(false);

  // Natural periodic eye blinking
  useEffect(() => {
    let timeoutId: number;
    const scheduleBlink = () => {
      const delay = 2600 + Math.random() * 2800;
      timeoutId = window.setTimeout(() => {
        setIsBlinking(true);
        window.setTimeout(() => {
          setIsBlinking(false);
          scheduleBlink();
        }, 140);
      }, delay);
    };
    scheduleBlink();
    return () => window.clearTimeout(timeoutId);
  }, []);

  const activeExpression: BaymaxExpression = isThinking
    ? 'thinking'
    : isListening
      ? 'listening'
      : isSpeaking && expression === 'neutral'
        ? 'speaking'
        : expression;

  const headTransform = (() => {
    switch (activeExpression) {
      case 'listening':
        return 'rotate(-3deg) translateY(2px)';
      case 'thinking':
        return 'rotate(3deg) translateY(-3px)';
      case 'empathetic':
        return 'rotate(-5deg) translateY(3px)';
      case 'concerned':
        return 'rotate(2deg) translateY(2px)';
      case 'happy':
        return 'translateY(-4px) scale(1.015)';
      case 'scanning':
        return 'translateY(-1px)';
      default:
        return 'rotate(0deg)';
    }
  })();

  const glowColor = (() => {
    switch (activeExpression) {
      case 'listening':
        return 'from-emerald-400/25 via-sky-400/15 to-transparent';
      case 'concerned':
        return 'from-amber-400/25 via-rose-400/15 to-transparent';
      case 'scanning':
        return 'from-cyan-400/30 via-sky-400/20 to-transparent';
      case 'happy':
        return 'from-sky-300/30 via-emerald-300/15 to-transparent';
      case 'empathetic':
        return 'from-indigo-400/25 via-sky-400/15 to-transparent';
      default:
        return 'from-sky-400/20 via-slate-400/10 to-transparent';
    }
  })();

  const renderEyes = () => {
    if (isBlinking) {
      return (
        <g stroke="#111827" strokeWidth="4.5" strokeLinecap="round">
          <line x1="154" y1="112" x2="178" y2="112" />
          <line x1="222" y1="112" x2="246" y2="112" />
          <line x1="178" y1="112" x2="222" y2="112" strokeWidth="3.5" />
        </g>
      );
    }

    if (activeExpression === 'happy') {
      return (
        <g fill="none" stroke="#111827" strokeWidth="4.5" strokeLinecap="round">
          <path d="M 154 116 Q 166 98 178 116" />
          <path d="M 222 116 Q 234 98 246 116" />
          <line x1="178" y1="114" x2="222" y2="114" strokeWidth="3.2" />
        </g>
      );
    }

    const eyeScaleY = isSpeaking
      ? Math.max(0.85, 1 - audioLevel * 0.15)
      : activeExpression === 'empathetic'
        ? 0.88
        : 1;

    const eyeOffsetY = activeExpression === 'thinking' ? -3 : 0;
    const eyeOffsetX = activeExpression === 'thinking' ? 4 : 0;

    return (
      <g>
        {/* Connecting line */}
        <line
          x1="166"
          y1={112 + eyeOffsetY}
          x2="234"
          y2={112 + eyeOffsetY}
          stroke="#111827"
          strokeWidth="3.6"
          strokeLinecap="round"
        />
        {/* Left & Right Eyes */}
        <ellipse
          cx={166 + eyeOffsetX}
          cy={112 + eyeOffsetY}
          rx="11.5"
          ry={11.5 * eyeScaleY}
          fill="#111827"
        />
        <ellipse
          cx={234 + eyeOffsetX}
          cy={112 + eyeOffsetY}
          rx="11.5"
          ry={11.5 * eyeScaleY}
          fill="#111827"
        />
        {/* Subtle eye shine */}
        <circle cx={162 + eyeOffsetX} cy={107 + eyeOffsetY} r="2.6" fill="#ffffff" opacity="0.7" />
        <circle cx={230 + eyeOffsetX} cy={107 + eyeOffsetY} r="2.6" fill="#ffffff" opacity="0.7" />

        {/* Concerned / Empathetic subtle upper lid angles */}
        {activeExpression === 'concerned' && (
          <g stroke="#e2e8f0" strokeWidth="5" strokeLinecap="round">
            <line x1="150" y1="100" x2="176" y2="105" />
            <line x1="250" y1="100" x2="224" y2="105" />
          </g>
        )}
        {activeExpression === 'empathetic' && (
          <g stroke="#e2e8f0" strokeWidth="4" strokeLinecap="round">
            <line x1="152" y1="102" x2="176" y2="104" />
            <line x1="248" y1="102" x2="224" y2="104" />
          </g>
        )}
      </g>
    );
  };

  return (
    <div className="relative flex flex-col items-center justify-center w-full select-none">
      {/* Ambient Aura */}
      <div
        className={`pointer-events-none absolute -inset-6 rounded-full bg-radial ${glowColor} blur-3xl transition-colors duration-700`}
      />

      {/* Listening pulse ring */}
      {isListening && (
        <div className="pointer-events-none absolute top-10 w-56 h-56 rounded-full border-2 border-emerald-400/40 animate-baymax-pulse" />
      )}

      {/* Baymax Body & Head SVG */}
      <div className="relative w-full max-w-[420px] animate-baymax-breathe">
        <svg
          viewBox="0 0 400 410"
          className="w-full h-auto drop-shadow-[0_24px_48px_rgba(15,23,42,0.75)]"
          aria-label={`Baymax avatar currently ${activeExpression}`}
        >
          <defs>
            <radialGradient id="baymaxBodyGrad" cx="42%" cy="32%" r="72%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="58%" stopColor="#f1f5f9" />
              <stop offset="88%" stopColor="#cbd5e1" />
              <stop offset="100%" stopColor="#94a3b8" />
            </radialGradient>

            <radialGradient id="baymaxHeadGrad" cx="40%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="65%" stopColor="#f8fafc" />
              <stop offset="92%" stopColor="#cbd5e1" />
              <stop offset="100%" stopColor="#94a3b8" />
            </radialGradient>

            <linearGradient id="baymaxArmGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="65%" stopColor="#e2e8f0" />
              <stop offset="100%" stopColor="#94a3b8" />
            </linearGradient>

            <clipPath id="headClip">
              <ellipse cx="200" cy="112" rx="92" ry="68" />
            </clipPath>
          </defs>

          {/* Left & Right Inflatable Arms */}
          <path
            d="M 88 205 C 32 230, 18 320, 48 395 L 106 395 C 94 330, 98 265, 114 235 Z"
            fill="url(#baymaxArmGrad)"
          />
          <path
            d="M 312 205 C 368 230, 382 320, 352 395 L 294 395 C 306 330, 302 265, 286 235 Z"
            fill="url(#baymaxArmGrad)"
          />

          {/* Inflatable Torso */}
          <path
            d="M 96 200 C 66 255, 62 340, 82 405 L 318 405 C 338 340, 334 255, 304 200 C 278 168, 122 168, 96 200 Z"
            fill="url(#baymaxBodyGrad)"
          />

          {/* Neck Shadow */}
          <ellipse cx="200" cy="178" rx="64" ry="16" fill="#94a3b8" opacity="0.35" />

          {/* Iconic Baymax Chest Port Badge (Top Right of Chest) */}
          <g transform="translate(272, 224)">
            <circle cx="0" cy="0" r="14" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1.5" />
            <circle
              cx="0"
              cy="0"
              r="7"
              fill={
                isListening
                  ? '#10b981'
                  : activeExpression === 'concerned'
                    ? '#f59e0b'
                    : activeExpression === 'scanning'
                      ? '#06b6d4'
                      : '#38bdf8'
              }
              opacity="0.85"
            />
            <line x1="-10" y1="0" x2="10" y2="0" stroke="#94a3b8" strokeWidth="1.4" />
          </g>

          {/* Animated Head Group */}
          <g
            style={{
              transform: headTransform,
              transformOrigin: '200px 140px',
              transition: 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <ellipse cx="200" cy="112" rx="92" ry="68" fill="url(#baymaxHeadGrad)" />

            {/* Scanning beam overlay */}
            {activeExpression === 'scanning' && (
              <g clipPath="url(#headClip)">
                <rect
                  x="100"
                  y="40"
                  width="200"
                  height="26"
                  fill="#22d3ee"
                  opacity="0.35"
                  className="animate-baymax-scan"
                />
              </g>
            )}

            {renderEyes()}
          </g>
        </svg>

        {/* Interactive Chest LCD Screen overlaid on Torso */}
        <div className="absolute left-1/2 bottom-4 -translate-x-1/2 w-[72%] sm:w-[68%] rounded-2xl bg-slate-950/95 border border-slate-700/80 shadow-[0_0_28px_rgba(56,189,248,0.18)] p-3 backdrop-blur-md">
          <ChestDisplay
            mode={chestPanel}
            isListening={isListening}
            isSpeaking={isSpeaking}
            isThinking={isThinking}
            audioLevel={audioLevel}
            selectedPain={selectedPain}
            careSummary={careSummary}
            onSelectPain={onSelectPain}
            onResetToWaveform={onResetChestToWaveform}
          />
        </div>
      </div>

      {/* Expression Status Pill */}
      <div className="mt-2 flex items-center gap-2 rounded-full bg-slate-900/90 border border-slate-800 px-3.5 py-1 text-xs font-medium text-slate-300">
        <span
          className={`h-2 w-2 rounded-full ${
            isListening
              ? 'bg-emerald-400 animate-pulse'
              : isSpeaking
                ? 'bg-sky-400 animate-pulse'
                : isThinking
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-slate-400'
          }`}
        />
        <span className="capitalize">
          {isListening
            ? 'Listening to you...'
            : isThinking
              ? 'Analyzing symptoms...'
              : isSpeaking
                ? 'Speaking'
                : `State: ${activeExpression}`}
        </span>
      </div>
    </div>
  );
}
