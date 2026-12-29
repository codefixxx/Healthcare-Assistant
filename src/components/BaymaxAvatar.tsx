import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { BaymaxExpression, CareSummary, ChestPanelMode } from '../types/baymax';
import { createBaymaxModel } from '../three/createBaymaxModel';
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
  const mountRef = useRef<HTMLDivElement | null>(null);

  // Store latest reactive props in a ref so the 60fps Three.js loop reads them without re-mounting WebGL
  const stateRef = useRef({
    expression,
    isListening,
    isSpeaking,
    isThinking,
    audioLevel,
  });
  stateRef.current = {
    expression,
    isListening,
    isSpeaking,
    isThinking,
    audioLevel,
  };

  const activeExpression: BaymaxExpression = isThinking
    ? 'thinking'
    : isListening
      ? 'listening'
      : isSpeaking && expression === 'neutral'
        ? 'speaking'
        : expression;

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

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();

    const width = container.clientWidth || 420;
    const height = container.clientHeight || 420;
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    // Frame waist-up half-body Baymax
    camera.position.set(0, 0.36, 5.15);
    camera.lookAt(0, 0.25, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);

    // Soft Studio 3-Point Lighting
    const ambient = new THREE.AmbientLight(0xdbeafe, 0.95);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
    keyLight.position.set(3.2, 4.5, 4.2);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x7dd3fc, 0.85);
    fillLight.position.set(-3.5, 1.5, 2.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.7);
    rimLight.position.set(0, 2.8, -4.0);
    scene.add(rimLight);

    const rig = createBaymaxModel(false);
    rig.root.position.set(0, -0.1, 0);
    scene.add(rig.root);

    // Subtle pointer tracking
    const pointer = { x: 0, y: 0 };
    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    // Blink scheduler
    let nextBlinkAt = performance.now() + 2600;
    let blinkProgress = -1;

    const clock = new THREE.Clock();
    let frameId = 0;

    const animate = () => {
      frameId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const now = performance.now();
      const s = stateRef.current;

      const expr: BaymaxExpression = s.isThinking
        ? 'thinking'
        : s.isListening
          ? 'listening'
          : s.isSpeaking && s.expression === 'neutral'
            ? 'speaking'
            : s.expression;

      // 1. Gentle breathing
      rig.bodyGroup.position.y = Math.sin(t * 1.6) * 0.028;
      const breathScale = 1 + Math.sin(t * 1.6) * 0.012;
      rig.bodyGroup.scale.set(breathScale, 1, breathScale);

      // 2. Natural Eye Blinking + Speaking micro-squint
      if (now >= nextBlinkAt && blinkProgress < 0) {
        blinkProgress = 0;
        nextBlinkAt = now + 2600 + Math.random() * 2800;
      }

      let eyeScaleY = s.isSpeaking ? Math.max(0.82, 1 - s.audioLevel * 0.18) : 1;
      if (blinkProgress >= 0) {
        blinkProgress += 0.16;
        const blinkCurve = Math.sin(blinkProgress * Math.PI);
        eyeScaleY = Math.max(0.08, 1 - blinkCurve * 0.92);
        if (blinkProgress >= 1) {
          blinkProgress = -1;
        }
      }
      rig.leftEye.scale.y = eyeScaleY;
      rig.rightEye.scale.y = eyeScaleY;

      // 3. Head Expression & Pointer Tracking
      let targetHeadX = -pointer.y * 0.07;
      let targetHeadY = pointer.x * 0.14;
      let targetHeadZ = 0;

      if (expr === 'listening') {
        targetHeadX += 0.06;
        targetHeadZ = 0.07;
      } else if (expr === 'thinking') {
        targetHeadX -= 0.09;
        targetHeadY += 0.1;
        targetHeadZ = -0.06;
      } else if (expr === 'empathetic') {
        targetHeadX += 0.07;
        targetHeadZ = 0.1;
      } else if (expr === 'concerned') {
        targetHeadZ = -0.07;
      } else if (expr === 'happy') {
        targetHeadX += Math.sin(t * 4) * 0.04;
      } else if (expr === 'scanning') {
        targetHeadY = Math.sin(t * 2.2) * 0.18;
      }

      rig.headGroup.rotation.x = THREE.MathUtils.lerp(rig.headGroup.rotation.x, targetHeadX, 0.08);
      rig.headGroup.rotation.y = THREE.MathUtils.lerp(rig.headGroup.rotation.y, targetHeadY, 0.08);
      rig.headGroup.rotation.z = THREE.MathUtils.lerp(rig.headGroup.rotation.z, targetHeadZ, 0.08);

      // 4. Arm gestures (gentle idle sway, slight friendly wave when happy)
      const targetRightArmZ = expr === 'happy' ? 0.36 + Math.sin(t * 4.5) * 0.12 : Math.sin(t * 1.4) * 0.03;
      const targetLeftArmZ = -Math.sin(t * 1.4) * 0.03;
      rig.rightArmGroup.rotation.z = THREE.MathUtils.lerp(rig.rightArmGroup.rotation.z, targetRightArmZ, 0.08);
      rig.leftArmGroup.rotation.z = THREE.MathUtils.lerp(rig.leftArmGroup.rotation.z, targetLeftArmZ, 0.08);

      // 5. Chest LED color & pulse by state
      const ledHex =
        expr === 'listening'
          ? 0x10b981
          : expr === 'concerned'
            ? 0xf59e0b
            : expr === 'scanning'
              ? 0x06b6d4
              : expr === 'thinking'
                ? 0x818cf8
                : 0x38bdf8;
      rig.ledMat.color.setHex(ledHex);
      rig.ledMat.emissive.setHex(ledHex);
      rig.ledMat.emissiveIntensity = s.isSpeaking
        ? 0.55 + s.audioLevel * 0.9
        : 0.5 + Math.sin(t * 3) * 0.2;

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      renderer.dispose();
    };
  }, []);

  return (
    <div className="relative flex flex-col items-center justify-center w-full select-none">
      {/* Ambient Aura */}
      <div
        className={`pointer-events-none absolute -inset-6 rounded-full bg-radial ${glowColor} blur-3xl transition-colors duration-700`}
      />

      {/* Listening pulse ring */}
      {isListening && (
        <div className="pointer-events-none absolute top-8 w-56 h-56 rounded-full border-2 border-emerald-400/40 animate-baymax-pulse" />
      )}

      {/* 3D Half-Body Baymax Stage + Docked Chest LCD */}
      <div className="relative w-full max-w-[440px] h-[390px] sm:h-[420px]">
        <div
          ref={mountRef}
          className="w-full h-full"
          aria-label={`3D Baymax avatar currently ${activeExpression}`}
        />

        {/* Interactive Chest LCD Screen docked over lower torso */}
        <div className="absolute left-1/2 bottom-2 -translate-x-1/2 w-[78%] sm:w-[74%] rounded-2xl bg-slate-950/92 border border-slate-700/80 shadow-[0_0_28px_rgba(56,189,248,0.22)] p-3 backdrop-blur-md">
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
