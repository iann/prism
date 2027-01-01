import { selectWeighted, type RandomSource } from './birthdayCelebration';
import { getWallClockFormatter } from './utils/timeFormat';

export const NEW_YEAR_SHOW_EVENT = 'prism:new-year-show';
export const NEW_YEAR_SHOW_CANCEL_EVENT = 'prism:new-year-show-cancel';

/** Manual trigger unlocks on Dec 31 at 7:00 PM local/display time. */
export const NEW_YEAR_MANUAL_START_HOUR = 19;

/** Random automatic segments fire every 8–15 minutes throughout Jan 1. */
export const NEW_YEAR_MIN_AUTO_DELAY_MS = 8 * 60_000;
export const NEW_YEAR_MAX_AUTO_DELAY_MS = 15 * 60_000;
export const NEW_YEAR_WELCOME_DELAY_MS = 1_500;

/**
 * - `full`: Complete multi-act spectacle triggered manually from the button.
 * - `fireworks` / `drones` / `lasers` / `combo`: Shorter distinct segments
 *   selected randomly throughout New Year's Day.
 */
export type NewYearShowMode = 'full' | 'fireworks' | 'drones' | 'lasers' | 'combo';

export type NewYearDroneShape = 'year' | 'star' | 'flutes' | 'clock' | 'prism';

/** Controls whether the subject rotates, the camera orbits 3D space, or both. */
export type NewYearCameraMode = 'subject' | 'orbit' | 'both';

export const NEW_YEAR_CAMERA_MODES: readonly NewYearCameraMode[] = ['subject', 'orbit', 'both'];

export const NEW_YEAR_DRONE_SHAPES: readonly NewYearDroneShape[] = [
  'year',
  'star',
  'flutes',
  'clock',
  'prism',
];

export const NEW_YEAR_AUTO_MODES = [
  { value: 'fireworks' as const, weight: 30 },
  { value: 'drones' as const, weight: 30 },
  { value: 'lasers' as const, weight: 25 },
  { value: 'combo' as const, weight: 15 },
];

export type WallParts = {
  year: number;
  month: number; // 1–12
  day: number; // 1–31
  hour: number; // 0–23
  minute: number;
  second: number;
};

/** Reads wall-clock fields in `timeZone`, falling back to device local time. */
export function getNewYearWallClock(now: Date = new Date(), timeZone?: string): WallParts {
  if (timeZone) {
    try {
      const parts = getWallClockFormatter(timeZone).formatToParts(now);
      const num = (type: Intl.DateTimeFormatPartTypes) =>
        Number(parts.find((p) => p.type === type)?.value);
      return {
        year: num('year'),
        month: num('month'),
        day: num('day'),
        hour: num('hour') % 24,
        minute: num('minute'),
        second: num('second'),
      };
    } catch {
      // Unknown timezone string: fall through to device clock.
    }
  }
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes(),
    second: now.getSeconds(),
  };
}

/** True from Dec 31 19:00 through Jan 1 23:59:59 in the display timezone. */
export function isNewYearManualWindow(now: Date = new Date(), timeZone?: string): boolean {
  const w = getNewYearWallClock(now, timeZone);
  if (w.month === 1 && w.day === 1) return true;
  if (w.month === 12 && w.day === 31 && w.hour >= NEW_YEAR_MANUAL_START_HOUR) return true;
  return false;
}

/** True throughout all of New Year's Day (Jan 1, 00:00–23:59:59). */
export function isNewYearAutoWindow(now: Date = new Date(), timeZone?: string): boolean {
  const w = getNewYearWallClock(now, timeZone);
  return w.month === 1 && w.day === 1;
}

/** Year celebrated by the show: `year + 1` on Dec 31 evening, `year` on Jan 1. */
export function getNewYearTargetYear(now: Date = new Date(), timeZone?: string): number {
  const w = getNewYearWallClock(now, timeZone);
  return w.month === 12 ? w.year + 1 : w.year;
}

/** Returns ms until the next window boundary (top of next hour or midnight + 1s). */
export function msUntilNextNewYearCheck(now: Date = new Date(), timeZone?: string): number {
  const w = getNewYearWallClock(now, timeZone);
  const secsIntoHour = w.minute * 60 + w.second;
  const secsToNextHour = Math.max(1, 3600 - secsIntoHour);
  return secsToNextHour * 1000 + 1000;
}

/** Selects a random automatic portion for New Year's Day, avoiding repeats when possible. */
export function selectNewYearAutoMode(
  random: RandomSource = Math.random,
  excludeMode?: Exclude<NewYearShowMode, 'full'> | null
): Exclude<NewYearShowMode, 'full'> {
  const pool = excludeMode
    ? NEW_YEAR_AUTO_MODES.filter((item) => item.value !== excludeMode)
    : NEW_YEAR_AUTO_MODES;
  return selectWeighted(pool.length > 0 ? pool : NEW_YEAR_AUTO_MODES, random) ?? 'fireworks';
}

/** Selects a random delay between 8 and 15 minutes inclusive. */
export function selectNewYearAutoDelay(random: RandomSource = Math.random): number {
  const value = Math.min(Math.max(random(), 0), 1);
  return Math.round(
    NEW_YEAR_MIN_AUTO_DELAY_MS + value * (NEW_YEAR_MAX_AUTO_DELAY_MS - NEW_YEAR_MIN_AUTO_DELAY_MS)
  );
}

export function selectNewYearDroneShape(
  index: number,
  random?: RandomSource
): NewYearDroneShape {
  if (random) {
    const i = Math.min(
      Math.floor(Math.max(random(), 0) * NEW_YEAR_DRONE_SHAPES.length),
      NEW_YEAR_DRONE_SHAPES.length - 1
    );
    return NEW_YEAR_DRONE_SHAPES[i] ?? 'year';
  }
  return NEW_YEAR_DRONE_SHAPES[Math.abs(index) % NEW_YEAR_DRONE_SHAPES.length] ?? 'year';
}

export function selectNewYearCameraMode(random: RandomSource = Math.random): NewYearCameraMode {
  return (
    selectWeighted(
      [
        { value: 'both' as const, weight: 40 },
        { value: 'orbit' as const, weight: 30 },
        { value: 'subject' as const, weight: 30 },
      ],
      random
    ) ?? 'both'
  );
}
