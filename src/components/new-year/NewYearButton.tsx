'use client';

import { useEffect, useState } from 'react';
import {
  getTodaysFamilyCelebrations,
  type BirthdayCelebrationRecord,
} from '@/lib/birthdayCelebration';
import {
  isNewYearManualWindow,
  msUntilNextNewYearCheck,
} from '@/lib/newYearCelebration';
import { useDisplayToday } from '@/components/providers/TimeFormatProvider';
import { triggerNewYearShow } from './NewYearCelebration';

/**
 * Manual trigger button for the full 3D New Year arena spectacle.
 * Visible starting Dec 31 at 7:00 PM through all of Jan 1 in the display
 * timezone. Keeps the same generous 88px hit box as PartyModeButton so kids
 * can tap it cleanly without hitting the bottom navigation bar.
 */
export function NewYearButton({
  celebrations = [],
}: {
  celebrations?: readonly BirthdayCelebrationRecord[];
}) {
  const { today, timeZone } = useDisplayToday();
  const [visible, setVisible] = useState(() => isNewYearManualWindow(new Date(), timeZone));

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

  if (!visible) return null;

  // Stack neatly above PartyModeButton if a birthday/anniversary falls on Dec 31 or Jan 1.
  const hasBirthdayToday = getTodaysFamilyCelebrations(celebrations, today).length > 0;

  return (
    <button
      type="button"
      aria-label="Start New Year celebration"
      data-auto-hide-keep
      className={`group fixed left-0 z-[80] flex h-[88px] w-[88px] items-end justify-start bg-transparent p-4 focus-visible:outline-none ${
        hasBirthdayToday ? 'bottom-[72px]' : 'bottom-0'
      }`}
      onClick={() => triggerNewYearShow({ mode: 'full' })}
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
  );
}
