'use client';

import { useEffect, useRef, useState } from 'react';
import {
  getTodaysFamilyCelebrations,
  type BirthdayCelebrationRecord,
} from '@/lib/birthdayCelebration';
import {
  isNewYearManualWindow,
  msUntilNextNewYearCheck,
  type NewYearShowMode,
} from '@/lib/newYearCelebration';
import { useDisplayToday } from '@/components/providers/TimeFormatProvider';
import {
  isNewYearSoundEnabled,
  setNewYearSoundEnabled,
  triggerNewYearShow,
} from './NewYearCelebration';

const PICKER_MODES: ReadonlyArray<{ mode: NewYearShowMode; label: string }> = [
  { mode: 'full', label: 'Full Show' },
  { mode: 'fireworks', label: 'Fireworks' },
  { mode: 'drones', label: '3D Drones' },
  { mode: 'lasers', label: 'Lasers' },
];

const LONG_PRESS_MS = 450;

/**
 * Manual trigger button for the 3D New Year arena spectacle.
 * Visible starting Dec 31 at 7:00 PM through all of Jan 1 in the display
 * timezone. Quick tap fires the full 20s multi-act show; long-press (or
 * right-click) opens a compact mode & sound picker.
 */
export function NewYearButton({
  celebrations = [],
}: {
  celebrations?: readonly BirthdayCelebrationRecord[];
}) {
  const { today, timeZone } = useDisplayToday();
  const [visible, setVisible] = useState(() => isNewYearManualWindow(new Date(), timeZone));
  const [menuOpen, setMenuOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isNewYearSoundEnabled());
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const syncAndSchedule = () => {
      const now = new Date();
      setVisible(isNewYearManualWindow(now, timeZone));
      timer = setTimeout(syncAndSchedule, msUntilNextNewYearCheck(now, timeZone));
    };
    syncAndSchedule();
    const onWake = () => setVisible(isNewYearManualWindow(new Date(), timeZone));
    document.addEventListener('visibilitychange', onWake);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [timeZone]);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    return () => {
      if (pressTimerRef.current) clearTimeout(pressTimerRef.current);
    };
  }, []);

  if (!visible) return null;

  const hasBirthdayToday = getTodaysFamilyCelebrations(celebrations, today).length > 0;

  const clearPress = () => {
    if (pressTimerRef.current) {
      clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  const launch = (mode: NewYearShowMode) => {
    setMenuOpen(false);
    triggerNewYearShow({ mode, sound: soundOn });
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setNewYearSoundEnabled(next);
  };

  return (
    <div
      ref={containerRef}
      data-auto-hide-keep
      className={`fixed left-0 z-[80] ${hasBirthdayToday ? 'bottom-[72px]' : 'bottom-0'}`}
    >
      {menuOpen ? (
        <div
          role="menu"
          aria-label="New Year show options"
          className="mb-1 ml-4 flex w-40 flex-col gap-1 rounded-2xl border border-amber-200/35 bg-slate-950/92 p-2 shadow-2xl"
        >
          {PICKER_MODES.map((item) => (
            <button
              key={item.mode}
              type="button"
              role="menuitem"
              onClick={() => launch(item.mode)}
              className="rounded-xl px-3 py-2 text-left font-mono text-xs font-semibold text-amber-50 transition-colors hover:bg-amber-400/20 active:bg-amber-400/30"
            >
              {item.label}
            </button>
          ))}
          <div className="my-0.5 h-px bg-white/10" />
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={soundOn}
            onClick={toggleSound}
            className="flex items-center justify-between rounded-xl px-3 py-2 font-mono text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-400/15"
          >
            <span>Sound</span>
            <span className={soundOn ? 'text-emerald-300' : 'text-slate-400'}>
              {soundOn ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>
      ) : null}

      <button
        type="button"
        aria-label="Start New Year celebration"
        data-auto-hide-keep
        className="group flex h-[88px] w-[88px] items-end justify-start bg-transparent p-4 focus-visible:outline-none"
        onPointerDown={() => {
          longPressedRef.current = false;
          clearPress();
          pressTimerRef.current = setTimeout(() => {
            pressTimerRef.current = null;
            longPressedRef.current = true;
            setMenuOpen(true);
          }, LONG_PRESS_MS);
        }}
        onPointerUp={clearPress}
        onPointerCancel={clearPress}
        onPointerLeave={clearPress}
        onContextMenu={(e) => {
          e.preventDefault();
          clearPress();
          setMenuOpen((prev) => !prev);
        }}
        onClick={() => {
          if (longPressedRef.current) {
            longPressedRef.current = false;
            return;
          }
          launch('full');
        }}
      >
        <span
          aria-hidden="true"
          className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-amber-100/90 bg-gradient-to-br from-yellow-200 via-amber-400 to-amber-600 p-0 text-amber-950 shadow-lg transition-transform duration-150 group-hover:scale-105 group-active:scale-95 group-focus-visible:ring-2 group-focus-visible:ring-cyan-400"
          style={{ boxShadow: '0 4px 16px rgba(245, 158, 11, 0.55)' }}
        >
          <svg viewBox="0 0 24 24" className="h-7 w-7" fill="currentColor" aria-hidden="true">
            <path d="M12 2l2.1 6.4L20.5 10.5l-6.4 2.1L12 19l-2.1-6.4L3.5 10.5l6.4-2.1L12 2z" />
            <circle cx="18.5" cy="5.5" r="1.6" />
          </svg>
        </span>
      </button>
    </div>
  );
}
