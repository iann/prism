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
  confettiArmed: boolean;
  confettiFired: boolean;
  blackoutClosing: boolean;
};

const CONFETTI_COLORS = ['#fde047', '#f59e0b', '#22d3ee', '#e879f9', '#f472b6', '#34d399', '#ffffff'];
// Target ~880K pixels on Pi 5 (approx 704x1252 on a 1440x2560 portrait wall):
// crisp glowing neon lines at ~4.2x lower GPU fill rate than native 1440p.
const BASE_MAX_PIXELS = 880_000;
const LOW_MAX_PIXELS = 540_000;

function computeCanvasSize(vw: number, vh: number, maxPixels: number): [number, number] {
  const safeW = Math.max(1, vw);
  const safeH = Math.max(1, vh);
  const cap = safeW * safeH > maxPixels ? Math.sqrt(maxPixels / (safeW * safeH)) : 1;
  return [Math.max(1, Math.round(safeW * cap)), Math.max(1, Math.round(safeH * cap))];
}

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
  const [confettiMounted, setConfettiMounted] = useState(false);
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
    setConfettiMounted(false);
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
        confettiArmed: false,
        confettiFired: false,
        blackoutClosing: false,
      };
      setConfettiMounted(false);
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
    if (!confettiMounted || skipMotion || !confettiCanvasRef.current) return;
    const canvas = confettiCanvasRef.current;
    const [cw, ch] = computeCanvasSize(window.innerWidth, window.innerHeight, BASE_MAX_PIXELS);
    canvas.width = cw;
    canvas.height = ch;
    const instance = confetti.create(canvas, {
      resize: false,
      useWorker: true,
      disableForReducedMotion: true,
    });
    confettiRef.current = instance;
    return () => {
      instance.reset();
      confettiRef.current = null;
    };
  }, [confettiMounted, skipMotion]);

  // Animation loop — opaque single-layer canvas with adaptive pixel budget for Pi 5.
  useEffect(() => {
    if (!running || skipMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    // alpha: false lets Chromium blit RGB straight to screen without blending the dashboard behind it.
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let maxPixels = BASE_MAX_PIXELS;
    let lastFrameAt = 0;
    let emaFrameMs = 16.7;
    let slowFrames = 0;
    let steppedDown = false;

    const resize = () => {
      const [cw, ch] = computeCanvasSize(window.innerWidth, window.innerHeight, maxPixels);
      canvas.width = cw;
      canvas.height = ch;
    };
    resize();
    window.addEventListener('resize', resize);

    const tick = (now: number) => {
      const show = activeRef.current;
      const engine = engineRef.current;
      if (!show || !engine) return;

      // Adaptive safety net: if a busy Pi averages >28ms/frame, step buffer down once to stay smooth.
      if (lastFrameAt > 0 && !steppedDown) {
        const dt = now - lastFrameAt;
        if (dt > 0 && dt < 200) {
          emaFrameMs = emaFrameMs * 0.8 + dt * 0.2;
          if (emaFrameMs > 28) {
            slowFrames += 1;
            if (slowFrames >= 8) {
              steppedDown = true;
              maxPixels = LOW_MAX_PIXELS;
              resize();
            }
          } else {
            slowFrames = 0;
          }
        }
      }
      lastFrameAt = now;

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

      const progress = elapsed / show.durationMs;
      const confettiTrigger =
        show.mode === 'full' ? 0.78 :
        show.mode === 'combo' ? 0.72 :
        show.mode === 'fireworks' ? 0.62 : 2;
      if (!show.confettiArmed && progress >= confettiTrigger - 0.14) {
        show.confettiArmed = true;
        setConfettiMounted(true);
      }
      if (!show.confettiFired && progress >= confettiTrigger && confettiRef.current) {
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
      {/* Single opaque 3D canvas — fades smoothly over Light or Dark mode, then occludes dashboard */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full bg-[#020510] transition-opacity duration-700 ease-out"
        style={{ opacity: blackoutOn ? 1 : 0, willChange: 'opacity' }}
      />

      {/* Off-thread confetti worker mounted only for the finale burst */}
      {confettiMounted ? (
        <canvas ref={confettiCanvasRef} className="absolute inset-0 h-full w-full" />
      ) : null}

      {actLabel ? (
        <div
          className="absolute bottom-4 right-4 rounded-full border border-cyan-300/40 bg-slate-950/90 px-3 py-1 font-mono text-xs font-bold uppercase tracking-[0.12em] text-cyan-100 transition-opacity duration-300"
          style={{ opacity: blackoutOn ? 1 : 0 }}
        >
          {actLabel}
        </div>
      ) : null}
    </div>
  );
}
