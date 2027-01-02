'use client';

/**
 * Proportional flex-spacer forecast bar layout.
 *
 * Personal fork customization — replaces the upstream "unified pill track"
 * (sandydargoport/prism@5cfa21c) with a layout where the low and high
 * temperature labels sit directly adjacent to the coloured bar at its
 * proportional position on the track.
 *
 * Kept in a separate file so upstream merges to WeatherWidget.tsx don't
 * conflict with this preference. If upstream changes DayHeader, update the
 * import in WeatherWidget.tsx to point back here rather than inlining.
 */

import * as React from 'react';
import * as SunCalc from 'suncalc';
import { Droplets } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ForecastDay, WeatherUnits, WeatherCondition } from './WeatherWidget';

// ---------------------------------------------------------------------------
// Helpers (duplicated from WeatherWidget.tsx to keep this file self-contained)
// ---------------------------------------------------------------------------

const TEMP_COLOR_STOPS: Array<{ temp: number; cssVar: string }> = [
  { temp:  0, cssVar: '--weather-forecast-very-cold' },
  { temp: 32, cssVar: '--weather-forecast-freezing' },
  { temp: 45, cssVar: '--weather-forecast-cold' },
  { temp: 55, cssVar: '--weather-forecast-cool' },
  { temp: 65, cssVar: '--weather-forecast-mild' },
  { temp: 75, cssVar: '--weather-forecast-warm' },
  { temp: 85, cssVar: '--weather-forecast-hot' },
  { temp: 95, cssVar: '--weather-forecast-very-hot' },
];

function tempToColor(fahrenheit: number): string {
  const stops = TEMP_COLOR_STOPS;
  const color = (cssVar: string) => `hsl(var(${cssVar}))`;
  if (fahrenheit <= stops[0]!.temp) return color(stops[0]!.cssVar);
  if (fahrenheit >= stops[stops.length - 1]!.temp) return color(stops[stops.length - 1]!.cssVar);
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (fahrenheit >= a.temp && fahrenheit <= b.temp) {
      const t = (fahrenheit - a.temp) / (b.temp - a.temp);
      if (t === 0) return color(a.cssVar);
      if (t === 1) return color(b.cssVar);
      return `color-mix(in srgb, ${color(a.cssVar)} ${(1 - t) * 100}%, ${color(b.cssVar)})`;
    }
  }
  return color(stops[stops.length - 1]!.cssVar);
}

function toFahrenheitForColor(value: number, units: WeatherUnits): number {
  return units.temperature === 'C' ? value * 9 / 5 + 32 : value;
}

// ---------------------------------------------------------------------------
// WeatherIcon (minimal copy — only the icons used in forecast rows)
// ---------------------------------------------------------------------------

import { Cloud, CloudRain, CloudSnow, Sun, CloudSun, Zap } from 'lucide-react';

function WeatherIcon({ condition, className }: { condition: WeatherCondition; className?: string }) {
  const icons: Record<WeatherCondition, React.ReactNode> = {
    'sunny':         <Sun className={className} />,
    'partly-cloudy': <CloudSun className={className} />,
    'cloudy':        <Cloud className={className} />,
    'rainy':         <CloudRain className={className} />,
    'snowy':         <CloudSnow className={className} />,
    'stormy':        <Zap className={className} />,
  };
  return <>{icons[condition] ?? <Cloud className={className} />}</>;
}

function conditionIconClass(condition: WeatherCondition): string {
  const classes: Record<WeatherCondition, string> = {
    sunny: 'weather-condition-icon-sunny',
    'partly-cloudy': 'weather-condition-icon-partly-cloudy',
    cloudy: 'weather-condition-icon-cloudy',
    rainy: 'weather-condition-icon-rainy',
    snowy: 'weather-condition-icon-snowy',
    stormy: 'weather-condition-icon-stormy',
  };
  return classes[condition];
}

// ---------------------------------------------------------------------------
// MoonGlyph
// ---------------------------------------------------------------------------

function moonPhasePath(cx: number, cy: number, r: number, phase: number): string {
  const ph = ((phase % 1) + 1) % 1;
  const rxAbs = Math.abs(Math.cos(2 * Math.PI * ph)) * r;
  const outerSweep = ph < 0.5 ? 1 : 0;
  const innerSweep = Math.floor(ph * 4) % 2 === 1 ? 1 : 0;
  return `M ${cx},${cy - r} A ${r},${r} 0 0 ${outerSweep} ${cx},${cy + r} A ${rxAbs},${r} 0 0 ${innerSweep} ${cx},${cy - r} Z`;
}

function MoonGlyph({ phase, size = 14, color = 'currentColor' }: { phase: number; size?: number; color?: string }) {
  const r = size / 2 - 0.5;
  const c = size / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle cx={c} cy={c} r={r} fill="none" stroke={color} strokeOpacity={0.5} strokeWidth={0.8} />
      <path d={moonPhasePath(c, c, r, phase)} fill={color} opacity={0.9} />
    </svg>
  );
}

function localizeDayName(dayName: string, locale: string): string {
  const dayIndex = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(dayName);
  if (dayIndex < 0) return dayName;
  return new Date(Date.UTC(2024, 0, 7 + dayIndex)).toLocaleDateString(locale, {
    weekday: 'short',
    timeZone: 'UTC',
  });
}

// ---------------------------------------------------------------------------
// DayHeader — the exported component
// ---------------------------------------------------------------------------

type StoredRange = {
  low: number;
  high: number;
};
type StoredRangeMap = Record<string, StoredRange>;

const RANGE_STORAGE_PREFIX = 'prism-weather-observed-range';
const EMPTY_STORED_RANGES: StoredRangeMap = {};
const fallbackStoredRaw = new Map<string, string>();

const storedRangeListeners = new Set<() => void>();
let cachedStorageKey: string | null = null;
let cachedStorageRaw: string | null = null;
let cachedStoredRanges: StoredRangeMap = EMPTY_STORED_RANGES;

function parseStoredRanges(raw: string | null): StoredRangeMap {
  if (!raw) return EMPTY_STORED_RANGES;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return EMPTY_STORED_RANGES;
    const ranges: StoredRangeMap = {};
    for (const [dayKey, value] of Object.entries(parsed as Record<string, unknown>)) {
      const range = value as { low?: unknown; high?: unknown } | null;
      if (
        typeof range?.low === 'number' &&
        Number.isFinite(range.low) &&
        typeof range.high === 'number' &&
        Number.isFinite(range.high) &&
        range.low <= range.high
      ) {
        ranges[dayKey] = { low: range.low, high: range.high };
      }
    }
    return Object.keys(ranges).length > 0 ? ranges : EMPTY_STORED_RANGES;
  } catch {
    return EMPTY_STORED_RANGES;
  }
}

function getStoredRangesSnapshot(storageKey: string): StoredRangeMap {
  let raw: string | null = null;
  try {
    if (typeof window !== 'undefined') raw = window.localStorage.getItem(storageKey);
  } catch {
    raw = fallbackStoredRaw.get(storageKey) ?? null;
  }
  if (storageKey === cachedStorageKey && raw === cachedStorageRaw) return cachedStoredRanges;
  cachedStorageKey = storageKey;
  cachedStorageRaw = raw;
  cachedStoredRanges = parseStoredRanges(raw);
  return cachedStoredRanges;
}

function getEmptyStoredRanges(): StoredRangeMap {
  return EMPTY_STORED_RANGES;
}

function notifyStoredRangeListeners(): void {
  for (const listener of storedRangeListeners) listener();
}

function handleStoredRangeStorage(event: StorageEvent): void {
  if (event.key != null && !event.key.startsWith(RANGE_STORAGE_PREFIX)) return;
  cachedStorageKey = null;
  cachedStorageRaw = null;
  cachedStoredRanges = EMPTY_STORED_RANGES;
  notifyStoredRangeListeners();
}

function subscribeStoredRanges(listener: () => void): () => void {
  storedRangeListeners.add(listener);
  if (storedRangeListeners.size === 1 && typeof window !== 'undefined') {
    window.addEventListener('storage', handleStoredRangeStorage);
  }
  return () => {
    storedRangeListeners.delete(listener);
    if (storedRangeListeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStoredRangeStorage);
    }
  };
}

function writeStoredRanges(storageKey: string, ranges: StoredRangeMap): void {
  const raw = JSON.stringify(ranges);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(storageKey, raw);
    } else {
      fallbackStoredRaw.set(storageKey, raw);
    }
  } catch {
    fallbackStoredRaw.set(storageKey, raw);
  }
  cachedStorageKey = storageKey;
  cachedStorageRaw = raw;
  cachedStoredRanges = ranges;
  notifyStoredRangeListeners();
}

/**
 * Expand today's range by whole degrees until it contains the current
 * reading. Each degree outside the forecast extreme moves that end by 1°.
 */
function rangeIncludingCurrent(
  low: number,
  high: number,
  currentTemperature?: number | null
): { low: number; high: number } {
  if (currentTemperature == null || !Number.isFinite(currentTemperature)) {
    return { low, high };
  }
  if (currentTemperature > high) {
    return { low, high: high + Math.ceil(currentTemperature - high) };
  }
  if (currentTemperature < low) {
    return { low: low - Math.ceil(low - currentTemperature), high };
  }
  return { low, high };
}

function currentTickPct(
  low: number,
  high: number,
  currentTemperature?: number | null
): number | null {
  if (currentTemperature == null || !Number.isFinite(currentTemperature)) return null;
  const range = high - low;
  if (range <= 0) return 50;
  return Math.min(100, Math.max(0, ((currentTemperature - low) / range) * 100));
}

export function DayHeader({
  days,
  units,
  currentTemperature,
  location,
}: {
  days: ForecastDay[];
  units: WeatherUnits;
  /** Current temperature in the same units as `days`; renders a tick on today's bar. */
  currentTemperature?: number | null;
  /** Weather location used to scope persisted observed ranges. */
  location?: string;
}) {
  const t = useTranslations('weather');
  const locale = useLocale();
  const now = new Date();
  const todayLocalStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const storageKey = `${RANGE_STORAGE_PREFIX}:${units.temperature}:${location ?? ''}`;
  const getStoredSnapshot = React.useCallback(
    () => getStoredRangesSnapshot(storageKey),
    [storageKey]
  );
  const storedRanges = React.useSyncExternalStore(
    subscribeStoredRanges,
    getStoredSnapshot,
    getEmptyStoredRanges
  );

  const resolvedDays = days.map((day) => {
    const d = new Date(day.date);
    const dayKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    const isToday = dayKey === todayLocalStr;
    const stored = isToday ? storedRanges[dayKey] : undefined;
    const baseLow = stored ? Math.min(day.low, stored.low) : day.low;
    const baseHigh = stored ? Math.max(day.high, stored.high) : day.high;
    const range = rangeIncludingCurrent(baseLow, baseHigh, isToday ? currentTemperature : null);
    return {
      day,
      dayKey,
      isToday,
      low: range.low,
      high: range.high,
      expanded: range.low !== baseLow || range.high !== baseHigh,
    };
  });

  const todayExpanded = resolvedDays.find((d) => d.isToday && d.expanded);
  const persistDayKey = todayExpanded?.dayKey;
  const persistLow = todayExpanded?.low;
  const persistHigh = todayExpanded?.high;

  React.useEffect(() => {
    if (persistDayKey == null || persistLow == null || persistHigh == null) return;
    const existing = storedRanges[persistDayKey];
    if (existing && existing.low === persistLow && existing.high === persistHigh) return;
    writeStoredRanges(storageKey, {
      [persistDayKey]: { low: persistLow, high: persistHigh },
    });
  }, [storageKey, persistDayKey, persistLow, persistHigh, storedRanges]);

  const globalMin = Math.min(...resolvedDays.map((d) => d.low));
  const globalMax = Math.max(...resolvedDays.map((d) => d.high));
  const span = globalMax - globalMin || 1;

  const fmt = (v: number) => Math.round(v);
  const colorFor = (v: number) => tempToColor(toFahrenheitForColor(v, units));

  return (
    <div className="flex flex-col mt-1">
      {resolvedDays.map(({ day, isToday, low, high }, i) => {
        const label = isToday ? t('today') : localizeDayName(day.dayName, locale).toUpperCase();

        const leftPct  = ((low - globalMin) / span) * 100;
        const widthPct = ((high - low)   / span) * 100;
        const rightPct = ((high - globalMin) / span) * 100;

        const dayNoon = new Date(day.date);
        dayNoon.setHours(12, 0, 0, 0);
        const dayPhase = SunCalc.getMoonIllumination(dayNoon).phase;
        const tickPct = isToday ? currentTickPct(low, high, currentTemperature) : null;

        return (
          <div key={i} data-day-row className="flex items-center gap-2.5 py-1.5">

            {/* Day label + precip % + weather icon + moon phase glyph */}
            <div className="flex items-center gap-1.5 w-28 flex-shrink-0">
              <div className="w-12 flex-shrink-0 h-8 flex flex-col justify-center">
                <div className="text-[15px] font-semibold tracking-[0.01em] text-foreground leading-tight whitespace-nowrap">
                  {label}
                </div>
                {day.precipProbability !== undefined && (
                  <div className="flex items-center gap-0.5 text-[14px] font-medium text-[hsl(var(--weather-forecast-precipitation))] leading-tight">
                    <Droplets className="h-2.5 w-2.5 flex-shrink-0" />
                    <span>{day.precipProbability}%</span>
                  </div>
                )}
              </div>
              <WeatherIcon condition={day.condition} className={`h-5 w-5 flex-shrink-0 ${conditionIconClass(day.condition)}`} />
              <span className="text-sky-500/80 dark:text-sky-300/80">
                <MoonGlyph phase={dayPhase} size={14} />
              </span>
            </div>

            {/* Proportional flex-spacer track: low and high labels sit directly
                adjacent to the bar at its position within the week's range. */}
            <div className="flex-1 flex items-center min-w-0">
              <div style={{ flex: leftPct }} />
              <span className="flex-none text-[15px] text-muted-foreground tabular-nums pr-1">
                {fmt(low)}°
              </span>
              <div className="relative h-3.5" style={{ flex: Math.max(widthPct, 4) }}>
                <div
                  className="h-3.5 w-full rounded-full ring-1 ring-inset ring-foreground/10"
                  data-weather-temperature-range
                  style={{
                    background: `linear-gradient(to right, ${colorFor(low)}, ${colorFor(high)})`,
                    filter: 'saturate(1.22) brightness(1.03)',
                  }}
                />
                {tickPct !== null && (
                  <span
                    aria-hidden="true"
                    data-weather-current-temp-tick
                    data-tick-pct={tickPct}
                    className="pointer-events-none absolute top-1/2 z-10 h-5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground shadow-[0_0_0_1.5px_hsl(var(--card))]"
                    style={{ left: `clamp(4px, ${tickPct}%, calc(100% - 4px))` }}
                  />
                )}
              </div>
              <span className="flex-none text-[15px] font-semibold tabular-nums pl-1">
                {fmt(high)}°
              </span>
              <div style={{ flex: Math.max(100 - rightPct, 0) }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
