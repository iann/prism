'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  NEW_YEAR_SHOW_CANCEL_EVENT,
  NEW_YEAR_SHOW_EVENT,
  NEW_YEAR_WELCOME_DELAY_MS,
  getNewYearTargetYear,
  isNewYearAutoWindow,
  isNewYearManualWindow,
  msUntilNextNewYearCheck,
  selectNewYearAutoDelay,
  selectNewYearAutoMode,
  selectNewYearCameraMode,
  selectNewYearDroneShape,
  type NewYearCameraMode,
  type NewYearDroneShape,
  type NewYearShowMode,
} from '@/lib/newYearCelebration';
import type { RandomSource } from '@/lib/birthdayCelebration';
import { usePrefersReducedMotion } from '@/lib/hooks/usePrefersReducedMotion';
import { useDisplayToday } from '@/components/providers/TimeFormatProvider';
import { NEW_YEAR_SHOW_DURATIONS_MS, NewYear3DEngine } from './newYearEngine';

export type NewYearTriggerDetail = {
  mode?: NewYearShowMode;
  shape?: NewYearDroneShape;
  cameraMode?: NewYearCameraMode;
};

export function triggerNewYearShow(detail: NewYearTriggerDetail = {}): boolean {
  if (typeof window === 'undefined') return false;
  window.dispatchEvent(new CustomEvent(NEW_YEAR_SHOW_EVENT, { detail }));
  return true;
}

export function cancelNewYearShow(): boolean {
  if (typeof window === 'undefined') return false;
  window.dispatchEvent(new Event(NEW_YEAR_SHOW_CANCEL_EVENT));
  return true;
}

export type NewYearCelebrationProps = {
  random?: RandomSource;
  onComplete?: () => void;
};

type ActiveShow = {
  mode: NewYearShowMode;
  shape: NewYearDroneShape;
  cameraMode: NewYearCameraMode;
  year: number;
  durationMs: number;
  startedAt: number;
  confettiFired: boolean;
  blackoutClosing: boolean;
};

const CONFETTI_COLORS = ['#fde047', '#f59e0b', '#22d3ee', '#e879f9', '#f472b6', '#34d399', '#ffffff'];

export function NewYearCelebration({
  random = Math.random,
  onComplete,
}: NewYearCelebrationProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const confettiCanvasRef = useRef<HTMLCanvasElement>(null);
  const confettiRef = useRef<ReturnType<typeof confetti.create> | null>(null);
  const engineRef = useRef<NewYear3DEngine | null>(null);
  const activeRef = useRef<ActiveShow | null>(null);
  const rafRef = useRef(0);
  const blackoutRafRef = useRef(0);
  const scheduleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const randomRef = useRef(random);
  const onCompleteRef = useRef(onComplete);
  const shapeIndexRef = useRef(0);
  const labelRef = useRef('');
  const [running, setRunning] = useState(false);
  const [blackoutOn, setBlackoutOn] = useState(false);
  const [actLabel, setActLabel] = useState('');
  // Match BirthdayCelebration: respect OS prefers-reduced-motion, but do not
  // let Prism's backdrop-filter perf-mode silence a zero-blur canvas show
  // (the Kitchen Pi runs with prism-perf-mode="true").
  const skipMotion = usePrefersReducedMotion();
  const { timeZone } = useDisplayToday();
  const timeZoneRef = useRef(timeZone);

  useEffect(() => {
    randomRef.current = random;
    onCompleteRef.current = onComplete;
    timeZoneRef.current = timeZone;
  }, [onComplete, random, timeZone]);

  const clearSchedule = useCallback(() => {
    if (scheduleTimerRef.current) {
      clearTimeout(scheduleTimerRef.current);
      scheduleTimerRef.current = null;
    }
  }, []);

  const stopShow = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (blackoutRafRef.current) {
      cancelAnimationFrame(blackoutRafRef.current);
      blackoutRafRef.current = 0;
    }
    confettiRef.current?.reset();
    activeRef.current = null;
    labelRef.current = '';
    setBlackoutOn(false);
    setRunning(false);
    setActLabel('');
  }, []);

  const fireConfettiVolley = useCallback((mode: NewYearShowMode) => {
    const instance = confettiRef.current;
    if (!instance) return;
    const count = mode === 'full' ? 54 : 36;
    const origins = [
      { x: 0.02, y: 0.88, angle: 62 },
      { x: 0.98, y: 0.88, angle: 118 },
    ];
    for (const o of origins) {
      void instance({
        particleCount: count,
        spread: 68,
        startVelocity: mode === 'full' ? 52 : 42,
        decay: 0.9,
        gravity: 0.96,
        ticks: 185,
        scalar: 0.95,
        colors: CONFETTI_COLORS,
        shapes: ['square', 'circle', 'star'],
        origin: { x: o.x, y: o.y },
        angle: o.angle,
        disableForReducedMotion: true,
        zIndex: 86,
      });
    }
  }, []);

  const scheduleNextAutoRef = useRef<() => void>(() => {});

  const startShow = useCallback(
    (detail: NewYearTriggerDetail = {}, isManual = false) => {
      if (skipMotion || activeRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      const now = new Date();
      const tz = timeZoneRef.current;
      const allowed = isManual ? isNewYearManualWindow(now, tz) : isNewYearAutoWindow(now, tz);
      if (!allowed) return;

      const mode: NewYearShowMode = detail.mode ?? (isManual ? 'full' : selectNewYearAutoMode(randomRef.current));
      const shape: NewYearDroneShape = detail.shape ?? selectNewYearDroneShape(shapeIndexRef.current);
      const cameraMode: NewYearCameraMode = detail.cameraMode ?? selectNewYearCameraMode(randomRef.current);
      if (!detail.shape) shapeIndexRef.current += 1;

      const durationMs = NEW_YEAR_SHOW_DURATIONS_MS[mode];
      activeRef.current = {
        mode,
        shape,
        cameraMode,
        year: getNewYearTargetYear(now, tz),
        durationMs,
        startedAt: performance.now(),
        confettiFired: false,
        blackoutClosing: false,
      };
      setRunning(true);
      setBlackoutOn(false);
      // Let the scrim mount at opacity 0 first so CSS smoothly fades to dark
      // over 700ms even when starting from bright Light Mode.
      if (blackoutRafRef.current) cancelAnimationFrame(blackoutRafRef.current);
      blackoutRafRef.current = requestAnimationFrame(() => {
        blackoutRafRef.current = 0;
        if (activeRef.current) setBlackoutOn(true);
      });
    },
    [skipMotion]
  );

  // Schedule random 8–15 min portions only throughout Jan 1.
  const scheduleNextAuto = useCallback(() => {
    clearSchedule();
    if (skipMotion || activeRef.current) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    const now = new Date();
    const tz = timeZoneRef.current;
    if (isNewYearAutoWindow(now, tz)) {
      const delay = selectNewYearAutoDelay(randomRef.current);
      scheduleTimerRef.current = setTimeout(() => {
        scheduleTimerRef.current = null;
        startShow({}, false);
      }, delay);
      return;
    }

    // Wake up at the next hour/midnight boundary so an always-on wall display
    // automatically begins on Jan 1 without requiring a reload.
    scheduleTimerRef.current = setTimeout(() => {
      scheduleTimerRef.current = null;
      if (isNewYearAutoWindow(new Date(), timeZoneRef.current)) {
        startShow({}, false);
      } else {
        scheduleNextAutoRef.current();
      }
    }, msUntilNextNewYearCheck(now, tz));
  }, [clearSchedule, skipMotion, startShow]);

  useEffect(() => {
    scheduleNextAutoRef.current = scheduleNextAuto;
  }, [scheduleNextAuto]);

  // Create/dispose reusable 3D engine and off-thread confetti worker while mounted.
  useEffect(() => {
    if (skipMotion) return;
    engineRef.current = new NewYear3DEngine();
    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [skipMotion]);

  useEffect(() => {
    if (!running || skipMotion || !confettiCanvasRef.current) return;
    const instance = confetti.create(confettiCanvasRef.current, {
      resize: true,
      useWorker: true,
      disableForReducedMotion: true,
    });
    confettiRef.current = instance;
    return () => {
      instance.reset();
      confettiRef.current = null;
    };
  }, [running, skipMotion]);

  // Animation loop — deliberately 1x DPR for silky 60fps on Raspberry Pi 5.
  useEffect(() => {
    if (!running || skipMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      // Deliberately 1x DPR capped to ~1.55M pixels so even a 1440x2560 portrait
      // Pi 5 kiosk stays locked near 60fps with crisp additive neon visuals.
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const maxPixels = 1_550_000;
      const cap = vw * vh > maxPixels ? Math.sqrt(maxPixels / (vw * vh)) : 1;
      canvas.width = Math.max(1, Math.round(vw * cap));
      canvas.height = Math.max(1, Math.round(vh * cap));
    };
    resize();
    window.addEventListener('resize', resize);

    const tick = (now: number) => {
      const show = activeRef.current;
      const engine = engineRef.current;
      if (!show || !engine) return;

      const elapsed = now - show.startedAt;
      if (elapsed >= show.durationMs) {
        stopShow();
        onCompleteRef.current?.();
        scheduleNextAutoRef.current();
        return;
      }

      if (!show.blackoutClosing && elapsed >= show.durationMs - 700) {
        show.blackoutClosing = true;
        setBlackoutOn(false);
      }

      const confettiTrigger =
        show.mode === 'full' ? 0.78 :
        show.mode === 'combo' ? 0.72 :
        show.mode === 'fireworks' ? 0.62 : 2;
      if (!show.confettiFired && elapsed / show.durationMs >= confettiTrigger) {
        show.confettiFired = true;
        fireConfettiVolley(show.mode);
      }

      engine.render({
        ctx,
        width: canvas.width,
        height: canvas.height,
        mode: show.mode,
        shape: show.shape,
        cameraMode: show.cameraMode,
        year: show.year,
        elapsedMs: elapsed,
        durationMs: show.durationMs,
        onLabel: (next) => {
          if (labelRef.current !== next) {
            labelRef.current = next;
            setActLabel(next);
          }
        },
      });

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener('resize', resize);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [fireConfettiVolley, running, skipMotion, stopShow]);

  // Listen for manual button trigger and cancel events.
  useEffect(() => {
    const handleTrigger = (event: Event) => {
      const detail = (event as CustomEvent<NewYearTriggerDetail>).detail;
      startShow(detail, true);
    };
    const handleCancel = () => {
      clearSchedule();
      stopShow();
    };
    window.addEventListener(NEW_YEAR_SHOW_EVENT, handleTrigger);
    window.addEventListener(NEW_YEAR_SHOW_CANCEL_EVENT, handleCancel);
    return () => {
      window.removeEventListener(NEW_YEAR_SHOW_EVENT, handleTrigger);
      window.removeEventListener(NEW_YEAR_SHOW_CANCEL_EVENT, handleCancel);
    };
  }, [clearSchedule, startShow, stopShow]);

  // Welcome highlight on Jan 1 + visibility pause/resume.
  useEffect(() => {
    clearSchedule();
    if (skipMotion) {
      // Defer state reset so reduced-motion toggling never triggers a cascading
      // render; the overlay is already hidden by `if (skipMotion || !running)`.
      const resetTimer = setTimeout(stopShow, 0);
      return () => clearTimeout(resetTimer);
    }

    const now = new Date();
    if (isNewYearAutoWindow(now, timeZone) && document.visibilityState !== 'hidden') {
      scheduleTimerRef.current = setTimeout(() => {
        scheduleTimerRef.current = null;
        startShow({}, false);
      }, NEW_YEAR_WELCOME_DELAY_MS);
    } else {
      scheduleNextAuto();
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        clearSchedule();
        stopShow();
      } else {
        scheduleNextAutoRef.current();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      clearSchedule();
      stopShow();
    };
  }, [clearSchedule, scheduleNextAuto, skipMotion, startShow, stopShow, timeZone]);

  if (skipMotion || !running) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[85] overflow-hidden"
      style={{ isolation: 'isolate' }}
    >
      {/* Smooth theater blackout wipe — forces pitch-dark arena even in Light Mode */}
      <div
        className="absolute inset-0 transition-opacity duration-700 ease-out"
        style={{
          opacity: blackoutOn ? 0.985 : 0,
          background:
            'radial-gradient(92% 42% at 50% 62%, rgba(34, 211, 238, 0.14) 0%, rgba(192, 38, 211, 0.09) 34%, rgba(2, 4, 14, 0) 68%), radial-gradient(125% 100% at 50% 42%, rgba(2, 5, 16, 0.975) 0%, rgba(1, 2, 7, 0.996) 100%)',
        }}
      />

      {/* Overhead physical laser projector truss aligned to 16%, 50%, 84% */}
      <div
        className="absolute inset-x-0 top-0 h-3 transition-opacity duration-500"
        style={{ opacity: blackoutOn ? 0.96 : 0 }}
      >
        <span
          className="absolute top-0 h-1.5 w-5 -translate-x-1/2 rounded-b-md border border-white/35 bg-slate-950"
          style={{ left: '16%', boxShadow: '0 2px 14px #e879f9' }}
        />
        <span
          className="absolute top-0 h-1.5 w-5 -translate-x-1/2 rounded-b-md border border-white/35 bg-slate-950"
          style={{ left: '50%', boxShadow: '0 2px 14px #22d3ee' }}
        />
        <span
          className="absolute top-0 h-1.5 w-5 -translate-x-1/2 rounded-b-md border border-white/35 bg-slate-950"
          style={{ left: '84%', boxShadow: '0 2px 14px #34d399' }}
        />
      </div>

      {/* Main 1x DPR 3D canvas: Tron grid, lasers, 3D drones, 3D fireworks */}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

      {/* Off-thread foil confetti worker layer */}
      <canvas ref={confettiCanvasRef} className="absolute inset-0 h-full w-full" />

      {/* Subtle scanline texture (zero runtime JS cost) */}
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{
          opacity: blackoutOn ? 0.36 : 0,
          backgroundImage:
            'repeating-linear-gradient(to bottom, rgba(255,255,255,0) 0px, rgba(255,255,255,0) 3px, rgba(2,6,23,0.18) 4px)',
        }}
      />

      {actLabel ? (
        <div
          className="absolute bottom-4 right-4 rounded-full border border-cyan-300/40 bg-slate-950/80 px-3 py-1 font-mono text-xs font-bold uppercase tracking-[0.12em] text-cyan-100 transition-opacity duration-300"
          style={{
            opacity: blackoutOn ? 1 : 0,
            boxShadow: '0 0 14px rgba(34,211,238,0.22)',
          }}
        >
          {actLabel}
        </div>
      ) : null}
    </div>
  );
}
