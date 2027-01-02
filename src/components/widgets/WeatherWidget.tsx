/**
 *
 * Displays current weather conditions, a multi-day forecast summary,
 * and an 8-hour hourly forecast (one card per hour with icon, temp, and
 * chance-of-precipitation).
 *
 * FEATURES:
 * - Current temperature and conditions
 * - "Feels like" temperature, humidity, wind
 * - Multi-day forecast summary (day name, hi/lo, icon)
 * - Hourly forecast cards (Apple/Google-Weather style)
 * - Configurable number of days in the summary (forecastDays prop)
 * - Celsius/Fahrenheit toggle
 * - Responsive layout
 *
 * DATA SOURCE:
 * Uses OpenWeatherMap API (configured in .env).
 * Falls back to demo data when no external data is provided.
 *
 * USAGE:
 *   <WeatherWidget />
 *   <WeatherWidget location="Chicago, IL" forecastDays={7} />
 *
 */

'use client';

import * as React from 'react';
import {
  Cloud,
  CloudRain,
  CloudSnow,
  Sun,
  CloudSun,
  Wind,
  Droplets,
  Zap,
  Thermometer,
  Eye,
  AlertTriangle,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { DAYS_SHORT_ARRAY } from '@/lib/constants/days';
import type { ForecastPeriod } from '@/lib/weather/forecastPeriods';
import { getTemperatureTrend } from '@/lib/weather/temperatureTrend';
import { formatWeatherSummary } from '@/lib/weather/weatherSummary';
import { getUvIndexTrend, type UvIndexTrend } from '@/lib/weather/uvIndexTrend';
import { WidgetContainer } from './WidgetContainer';
import {
  COMPACT_SOLAR_MAP_ASPECT_RATIO,
  COMPACT_SOLAR_RULER_HEIGHT,
  SolarWorldMap,
  type SolarSunTimesLayout,
} from './SolarWorldMap';
import { DayHeader } from './WeatherForecastBar';
import { useLocale, useTranslations } from 'next-intl';

const MILLIMETERS_PER_INCH = 25.4;
// Use the NWS heavy-rain boundary as the visual ceiling, then apply a
// square-root curve so light and moderate rain remain legible without making
// a strong shower look maxed out too early.
const PRECIPITATION_FULL_SCALE_MM_PER_HOUR = 7.62;
const PRECIPITATION_VARIATION_FRACTION = 0.05;
const PRECIPITATION_WAVE_UNDULATION_PX = 4;
const PRECIPITATION_WAVE_PRIMARY_FREQUENCY = 0.36;
const PRECIPITATION_WAVE_SECONDARY_FREQUENCY = 0.14;
const RAIN_THRESHOLD_MM_PER_HOUR = 0.1;
import { useTimeFormat } from '@/components/providers';
import { useNow } from '@/lib/hooks/useNow';
import { formatDisplayHour } from '@/lib/utils/timeFormat';
import type { Eclipse } from '@/lib/integrations/eclipse';

/**
 * WEATHER DATA TYPES
 */

export type WeatherCondition =
  | 'sunny'
  | 'partly-cloudy'
  | 'cloudy'
  | 'rainy'
  | 'snowy'
  | 'stormy';

export type { ForecastPeriod } from '@/lib/weather/forecastPeriods';

export interface AirQuality {
  pm25?: number;
  pm10?: number;
  co2?: number;
  tvocIndex?: number;
  noxIndex?: number;
}

export interface CurrentWeather {
  temperature: number;
  feelsLike: number;
  condition: WeatherCondition;
  humidity: number;
  windSpeed: number;
  /** Optional gust speed in the same units as windSpeed. */
  windGust?: number;
  /** Optional UV index for the current hour. */
  uvIndex?: number;
  /** Optional dew point in the configured temperature units. */
  dewPoint?: number;
  /** Optional visibility in miles (imperial) or kilometers (metric). */
  visibility?: number;
  description: string;
  /** Stable i18n key when the provider supplies generated condition text. */
  descriptionKey?: string;
  airQuality?: AirQuality;
}

export type WeatherCurrentSource = 'airgradient' | 'pirate' | 'provider';

export type WeatherAlertSeverity = 'extreme' | 'severe' | 'moderate' | 'minor' | 'unknown';

export interface WeatherAlert {
  id: string;
  /** Short event name, such as "Heat Advisory" or "Tornado Warning". */
  title: string;
  /** Issuer-provided headline, when it adds context beyond the event name. */
  headline?: string;
  /** Optional LLM summary of the NWS report, shown in the alert banner. */
  summary?: string;
  /** True when an enabled LLM could not produce a usable report summary. */
  summaryFailed?: boolean;
  description?: string;
  instruction?: string;
  severity: WeatherAlertSeverity;
  source?: string;
  start?: Date;
  end?: Date;
  url?: string;
}

/**
 * One day of the human-written forecast outlook. Populated from the National
 * Weather Service where it is available; otherwise the widget falls back to
 * its generated summary.
 */
export type WeatherOutlookDay = {
  /** Period label from the provider, such as "Today" or "Saturday". */
  day: string;
  /** Start of the period as an ISO 8601 timestamp. */
  start: string;
  /** Brief phrase, such as "Light Rain Likely then Patchy Fog". */
  short: string;
  /** First sentence of the provider's detailed narrative. */
  detail: string;
  /** Full provider narrative, used as input for the optional LLM rewrite. */
  detailedForecast?: string;
};

export interface ForecastDay {
  /**
   * UTC midnight of the forecast's calendar date at the weather location
   * ("floating"): read it with the UTC getters or floatingUtcToDateKey, never
   * the local ones, which put it on the previous day west of UTC.
   */
  date: Date;
  dayName: string;
  high: number;
  low: number;
  condition: WeatherCondition;
  precipProbability?: number; // 0–100
}

/** One hour of forecast data for the 24-hour timeline. */
export interface HourlyForecast {
  time: Date;
  condition: WeatherCondition;
  temp: number; // In WeatherUnits.temperature
  feelsLike: number; // In WeatherUnits.temperature
  /** Optional sustained wind speed in WeatherUnits.windSpeed. */
  windSpeed?: number;
  /** Optional wind gust speed in WeatherUnits.windSpeed. */
  windGust?: number;
  uvIndex?: number;
  precipProbability?: number; // 0–100
  precipIntensity?: number;   // in/hr or mm/hr, according to WeatherUnits
}

/** One minute of precipitation data from the minutely forecast. */
export interface MinutelyData {
  time: number;           // unix timestamp
  precipIntensity: number;  // in/hr or mm/hr, according to WeatherUnits
  precipProbability: number; // 0–1
}

/**
 * Display units carried in every weather response. Determined by the user's
 * Display settings (Imperial vs Metric); falls back to imperial on legacy
 * installs that don't have the setting saved. Each field controls which
 * suffix the display components render — components don't convert values
 * themselves, so what you see is what the provider returned.
 */
export interface WeatherUnits {
  /** 'F' (default) or 'C'. Affects current.temperature, forecast hi/lo, hourly.temp, periods.temp, feelsLike. */
  temperature: 'F' | 'C';
  /** 'mph' (default) or 'km/h'. Affects current.windSpeed. */
  windSpeed: 'mph' | 'km/h';
  /** 'in' (default) or 'mm'. Affects current.precipitation, hourly.precipIntensity, minutely.precipIntensity. */
  precipitation: 'in' | 'mm';
}

function precipitationToMillimeters(value: number, units: WeatherUnits): number {
  return units.precipitation === 'in' ? value * MILLIMETERS_PER_INCH : value;
}

export type AirQualityCategory =
  | 'Good'
  | 'Moderate'
  | 'Unhealthy for Sensitive Groups'
  | 'Unhealthy'
  | 'Very Unhealthy'
  | 'Hazardous';

export type AirQualityStatus = {
  label: AirQualityCategory;
  badgeClassName: string;
  dotClassName: string;
};

/**
 * EPA/AirNow PM2.5 concentration breakpoints. These are the familiar AQI
 * category bands, applied to the current monitor reading for a quick glance;
 * an official AQI is based on a time-averaged concentration.
 */
export function getAirQualityStatus(pm25: number): AirQualityStatus | null {
  if (!Number.isFinite(pm25) || pm25 < 0) return null;

  if (pm25 <= 9.0) {
    return {
      label: 'Good',
      badgeClassName:
        'border-emerald-500/80 bg-emerald-200 text-emerald-950 dark:border-emerald-300/80 dark:bg-emerald-400/35 dark:text-emerald-50',
      dotClassName: 'bg-emerald-700 dark:bg-emerald-300',
    };
  }
  if (pm25 <= 35.4) {
    return {
      label: 'Moderate',
      badgeClassName:
        'border-yellow-500/80 bg-yellow-200 text-yellow-950 dark:border-yellow-300/80 dark:bg-yellow-400/35 dark:text-yellow-50',
      dotClassName: 'bg-yellow-700 dark:bg-yellow-300',
    };
  }
  if (pm25 <= 55.4) {
    return {
      label: 'Unhealthy for Sensitive Groups',
      badgeClassName:
        'border-orange-500/80 bg-orange-200 text-orange-950 dark:border-orange-300/80 dark:bg-orange-400/35 dark:text-orange-50',
      dotClassName: 'bg-orange-700 dark:bg-orange-300',
    };
  }
  if (pm25 <= 125.4) {
    return {
      label: 'Unhealthy',
      badgeClassName:
        'border-red-500/80 bg-red-200 text-red-950 dark:border-red-300/80 dark:bg-red-400/35 dark:text-red-50',
      dotClassName: 'bg-red-700 dark:bg-red-300',
    };
  }
  if (pm25 <= 225.4) {
    return {
      label: 'Very Unhealthy',
      badgeClassName:
        'border-purple-500/80 bg-purple-200 text-purple-950 dark:border-purple-300/80 dark:bg-purple-400/35 dark:text-purple-50',
      dotClassName: 'bg-purple-700 dark:bg-purple-300',
    };
  }
  return {
    label: 'Hazardous',
    badgeClassName:
      'border-rose-500/80 bg-rose-200 text-rose-950 dark:border-rose-300/80 dark:bg-rose-400/35 dark:text-rose-50',
    dotClassName: 'bg-rose-700 dark:bg-rose-300',
  };
}
export type UvIndexCategory = 'Low' | 'Moderate' | 'High' | 'Very High' | 'Extreme';

export type UvIndexStatus = {
  label: UvIndexCategory;
  dotClassName: string;
  chevronClassName: string;
};

/** WHO/EPA UV Index bands, kept in one place so the indicator and its label agree. */
export function getUvIndexStatus(uvIndex: number): UvIndexStatus | null {
  if (!Number.isFinite(uvIndex) || uvIndex < 0) return null;

  if (uvIndex <= 2) {
    return {
      label: 'Low',
      dotClassName: 'bg-emerald-500 dark:bg-emerald-300',
      chevronClassName: 'text-emerald-500 dark:text-emerald-300',
    };
  }
  if (uvIndex <= 5) {
    return {
      label: 'Moderate',
      dotClassName: 'bg-yellow-500 dark:bg-yellow-300',
      chevronClassName: 'text-yellow-500 dark:text-yellow-300',
    };
  }
  if (uvIndex <= 7) {
    return {
      label: 'High',
      dotClassName: 'bg-orange-500 dark:bg-orange-300',
      chevronClassName: 'text-orange-500 dark:text-orange-300',
    };
  }
  if (uvIndex <= 10) {
    return {
      label: 'Very High',
      dotClassName: 'bg-red-500 dark:bg-red-300',
      chevronClassName: 'text-red-500 dark:text-red-300',
    };
  }
  return {
    label: 'Extreme',
    dotClassName: 'bg-purple-500 dark:bg-purple-300',
    chevronClassName: 'text-purple-500 dark:text-purple-300',
  };
}

function isSunAboveHorizon(sunrise?: Date, sunset?: Date, nowMs = Date.now()): boolean {
  if (!sunrise || !sunset) return true;

  const sunriseMs = new Date(sunrise).getTime();
  const sunsetMs = new Date(sunset).getTime();
  if (!Number.isFinite(sunriseMs) || !Number.isFinite(sunsetMs)) return true;

  return nowMs >= sunriseMs && nowMs <= sunsetMs;
}

const WEEKDAY_ABBREVIATIONS: Record<string, string> = {
  Sunday: 'Sun',
  Monday: 'Mon',
  Tuesday: 'Tue',
  Wednesday: 'Wed',
  Thursday: 'Thu',
  Friday: 'Fri',
  Saturday: 'Sat',
};

type WeatherOutlookLine = { label: string; text: string; dayName: string };

/**
 * NWS writes short forecasts as Title Case fragments ("Light Rain Likely then
 * Patchy Fog"). Soften them into sentence-style prose for the readout while
 * keeping the provider's wording.
 */
function naturalizeClause(clause: string): string {
  let text = clause.toLowerCase();

  // NWS drops the article from chance phrasing: "Chance Rain Showers",
  // "Slight Chance Of Thunderstorms", including after "and".
  text = text
    .replace(/^chance of /, 'a chance of ')
    .replace(/^chance /, 'a chance of ')
    .replace(/^slight chance of /, 'a slight chance of ')
    .replace(/^slight chance /, 'a slight chance of ')
    .replace(/\band chance of /g, 'and a chance of ')
    .replace(/\band chance /g, 'and a chance of ')
    .replace(/\band slight chance of /g, 'and a slight chance of ')
    .replace(/\band slight chance /g, 'and a slight chance of ');

  // "Rain showers" is redundant — showers already imply rain.
  text = text
    .replace(/\brain showers\b/g, 'showers')
    .replace(/\brain shower\b/g, 'shower');

  // Mass nouns read better with an article: "A wintry mix".
  text = text
    .replace(/\band wintry mix\b/g, 'and a wintry mix')
    .replace(/^wintry mix\b/, 'a wintry mix');

  // "Periods of rain" → "Rain at times".
  const periods = text.match(/^periods of (.+)$/);
  if (periods) text = `${periods[1]} at times`;

  return text;
}

function naturalizeOutlookText(value: string): string {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';

  // Naturalize each side of "then" independently so "then chance showers"
  // gets its article too, then join with a comma pause.
  const clauses = trimmed.split(/\s+then\s+/i).map(naturalizeClause);
  const joined = clauses.join(', then ');

  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

/** YYYY-MM-DD for an instant in the weather location's zone. */
function locationDateKey(date: Date, timeZone?: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const part = (type: string) => parts.find((value) => value.type === type)?.value ?? '';
    return `${part('year')}-${part('month')}-${part('day')}`;
  } catch {
    return '';
  }
}

/**
 * Turn the provider outlook into one line per day, labelled Today then the
 * weekday abbreviations ("Sat", "Sun"). Returns null when there is no usable
 * text so the caller can fall back to the generated summary.
 */
function formatOutlookLines(
  outlook: WeatherOutlookDay[] | undefined,
  timeZone?: string,
  now: Date = new Date(),
): WeatherOutlookLine[] | null {
  if (!outlook?.length) return null;

  const todayKey = locationDateKey(now, timeZone);
  const first = outlook[0]!;
  const firstIsToday =
    first.day.trim().toLowerCase() === 'today' || first.start.slice(0, 10) === todayKey;

  const lines = outlook
    .slice(0, 3)
    .map((day, index) => {
      const text = day.short ? naturalizeOutlookText(day.short) : day.detail;
      if (!text) return null;

      const weekday = WEEKDAY_ABBREVIATIONS[day.day] ?? day.day;
      const label = index === 0 && firstIsToday ? 'Today' : weekday;

      return { label, text, dayName: day.day };
    })
    .filter((line): line is WeatherOutlookLine => line !== null);

  return lines.length > 0 ? lines : null;
}

/** Join the per-day outlook into a short forecast narrative. */
const OUTLOOK_CONNECTORS = [
  { key: 'then', join: ', then ', afterFirst: false },
  { key: 'followed by', join: ', followed by ', afterFirst: false },
  { key: 'after that', join: ', and after that ', afterFirst: true },
] as const;

type OutlookConnector = (typeof OUTLOOK_CONNECTORS)[number];

function stableHash(value: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

/**
 * Pick a connector deterministically, avoiding the one just used. "After
 * that" is held back for a later transition; "Rain today, and after that ..."
 * reads worse than "then" or "followed by" as the first step.
 */
function pickOutlookConnector(
  seed: string,
  transitionIndex: number,
  previous?: OutlookConnector,
): OutlookConnector {
  const options = OUTLOOK_CONNECTORS.filter(
    (connector) =>
      (!connector.afterFirst || transitionIndex > 1) &&
      (!previous || connector.key !== previous.key),
  );
  return options[stableHash(seed) % options.length]!;
}

function formatOutlookProse(lines: WeatherOutlookLine[]): string {
  const [first, ...rest] = lines;
  if (!first) return '';

  const lowerFirst = (value: string) =>
    value.charAt(0).toLocaleLowerCase() + value.slice(1);
  // The daily phrase can already contain "then" for its own two halves. Once
  // a day-level connector is added, use "and" inside the day so the sentence
  // does not stack connectives.
  const joinDayParts = (value: string) => value.replace(/,\s*then\s+/gi, ' and ');

  const firstText =
    first.label === 'Today'
      ? `${first.text} today`
      : `On ${first.dayName || first.label}, ${lowerFirst(first.text)}`;

  const parts = [joinDayParts(firstText)];
  for (const line of rest) {
    parts.push(`${joinDayParts(lowerFirst(line.text))} ${line.dayName || line.label}`);
  }

  const seed = lines.map((line) => `${line.dayName}:${line.text}`).join('|');
  let prose = parts[0]!;
  let previous: OutlookConnector | undefined;
  for (let index = 1; index < parts.length; index += 1) {
    const connector = pickOutlookConnector(`${seed}:${index}`, index, previous);
    prose += `${connector.join}${parts[index]}`;
    previous = connector;
  }

  return `${prose}.`;
}


export interface WeatherData {
  location: string;
  /** IANA timezone of the weather location, when supplied by the provider. */
  timezone?: string;
  /** Fixed UTC offset for providers that do not supply an IANA timezone. */
  timezoneOffsetSeconds?: number;
  current: CurrentWeather;
  forecast: ForecastDay[];
  /** Currently active watches, warnings, advisories, or similar alerts. */
  alerts?: WeatherAlert[];
  /** Next few days of human-written forecast text, when the provider offers it. */
  outlook?: WeatherOutlookDay[];
  /** LLM-polished prose for the outlook, when OpenCode Go is configured. */
  outlookProse?: string;
  /** True when a key is configured but no usable prose was produced. */
  outlookProseFailed?: boolean;
  /** Next 24 hours of hourly forecast data for the timeline. */
  hourly?: HourlyForecast[];
  periods?: ForecastPeriod[];
  /** Next 60 minutes of minute-by-minute precipitation data. */
  minutely?: MinutelyData[];
  sunrise?: Date;
  sunset?: Date;
  /** Moonrise for today in the location's timezone (computed locally via suncalc). */
  moonrise?: Date;
  /** Moonset for today in the location's timezone (computed locally via suncalc). */
  moonset?: Date;
  /** Phase angle 0..1 — 0 = new, 0.25 = first quarter, 0.5 = full, 0.75 = last quarter. */
  moonPhase?: number;
  /** Illuminated fraction 0..1 — independent of waxing vs waning. */
  moonIllumination?: number;
  /** Human-readable phase label, e.g. "Waning Gibbous". */
  moonPhaseName?: string;
  /** An eclipse seen from the location today (computed locally via astronomy-engine). */
  eclipse?: Eclipse;
  /** Latitude of the weather location, used to render its solar path on the world map. */
  lat?: number;
  /** Longitude of the weather location. Pair with lat. */
  lon?: number;
  /** Units that the temperature/wind/precip fields are reported in. */
  units: WeatherUnits;
  /** Source of current readings; Pirate means the local sensor fallback is active. */
  currentSource?: WeatherCurrentSource;
  lastUpdated: Date;
}


/**
 * WEATHER WIDGET PROPS
 */
export interface WeatherWidgetProps {
  location?: string;
  /**
   * @deprecated Display units are now driven by `data.units` (server-side,
   * from the user's Display setting). The prop is still accepted for backward
   * compatibility but ignored. To show Celsius, change the Display setting.
   */
  useCelsius?: boolean;
  showForecast?: boolean;
  /** Number of upcoming days to display in the multi-day summary (1–7, default 5) */
  forecastDays?: number;
  data?: WeatherData;
  loading?: boolean;
  error?: string | null;
  gridW?: number;
  gridH?: number;
  className?: string;
}


/**
 * ABSOLUTE TEMPERATURE COLOR SCALE
 * Maps a Fahrenheit value to a color on a fixed scale.
 * Since ForecastDay temps are always stored in °F, this works for both
 * display units — pass the raw °F value regardless of useCelsius.
 */
const TEMP_COLOR_STOPS: Array<{ temp: number; rgb: [number, number, number] }> = [
  { temp:  0, rgb: [147, 197, 253] }, // blue-300    — very cold
  { temp: 32, rgb: [ 96, 165, 250] }, // blue-400    — freezing
  { temp: 45, rgb: [103, 232, 249] }, // cyan-300    — cold
  { temp: 55, rgb: [134, 239, 172] }, // green-300   — cool
  { temp: 65, rgb: [253, 230, 138] }, // amber-200   — mild
  { temp: 75, rgb: [252, 211,  77] }, // amber-300   — warm
  { temp: 85, rgb: [249, 115,  22] }, // orange-500  — hot
  { temp: 95, rgb: [239,  68,  68] }, // red-500     — very hot
];

function tempToColor(fahrenheit: number): string {
  const stops = TEMP_COLOR_STOPS;
  if (fahrenheit <= stops[0]!.temp) {
    const [r, g, b] = stops[0]!.rgb;
    return `rgb(${r},${g},${b})`;
  }
  if (fahrenheit >= stops[stops.length - 1]!.temp) {
    const [r, g, b] = stops[stops.length - 1]!.rgb;
    return `rgb(${r},${g},${b})`;
  }
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (fahrenheit >= a.temp && fahrenheit <= b.temp) {
      const t = (fahrenheit - a.temp) / (b.temp - a.temp);
      const r = Math.round(a.rgb[0] + t * (b.rgb[0] - a.rgb[0]));
      const g = Math.round(a.rgb[1] + t * (b.rgb[1] - a.rgb[1]));
      const bl = Math.round(a.rgb[2] + t * (b.rgb[2] - a.rgb[2]));
      return `rgb(${r},${g},${bl})`;
    }
  }
  const [r, g, b] = stops[stops.length - 1]!.rgb;
  return `rgb(${r},${g},${b})`;
}


/**
 * MOON PHASE GLYPH GEOMETRY (shared)
 *
 * Returns an SVG path string for the illuminated portion of the moon at the
 * given phase: a half-circle on the lit side plus an elliptical arc whose
 * x-radius shrinks toward zero at the quarter phases. At new moon (phase=0)
 * the two arcs overlap and the closed path has zero area — caller should
 * combine with an outlined disc so new moon reads as an empty circle.
 */
function moonPhasePath(cx: number, cy: number, r: number, phase: number): string {
  const ph = ((phase % 1) + 1) % 1;
  const rxAbs = Math.abs(Math.cos(2 * Math.PI * ph)) * r;
  const outerSweep = ph < 0.5 ? 1 : 0;
  const innerSweep = Math.floor(ph * 4) % 2 === 1 ? 1 : 0;
  return `M ${cx},${cy - r} A ${r},${r} 0 0 ${outerSweep} ${cx},${cy + r} A ${rxAbs},${r} 0 0 ${innerSweep} ${cx},${cy - r} Z`;
}

/**
 * Small standalone moon glyph — outlined disc + lit fraction. Used by Today's
 * night arc and forecast day rows to show the moon phase at a glance.
 */
export function MoonGlyph({
  phase,
  size = 14,
  color = '#60A5FA',
}: {
  phase: number;
  size?: number;
  color?: string;
}) {
  const r = size / 2 - 0.5;
  const c = size / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <circle cx={c} cy={c} r={r} fill="none" stroke={color}
        strokeOpacity={0.5} strokeWidth={0.8} />
      <path d={moonPhasePath(c, c, r, phase)} fill={color} opacity={0.9} />
    </svg>
  );
}

/** "Sunny" + "high 79°" -> "Sunny, high 79°". Either part may be missing. */
export function weatherSentence(condition: string | undefined, high: string | undefined): string {
  return [condition?.trim(), high].filter(Boolean).join(', ');
}

export function formatTemp(value: number, units: WeatherUnits): string {
  return units.temperature === 'C'
    ? `${Math.round(value)}°C`
    : `${Math.round(value)}°`;
}

function formatCompactNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatVisibility(value: number, units: WeatherUnits): string {
  const unit = units.temperature === 'C' ? 'km' : 'mi';
  return `${formatCompactNumber(value)} ${unit}`;
}

/** Convert a temperature value (in either F or C) to the F scale tempToColor expects. */
function toFahrenheitForColor(value: number, units: WeatherUnits): number {
  return units.temperature === 'C' ? value * 9 / 5 + 32 : value;
}

function formatTempDisplay(fahrenheit: number, useCelsius: boolean): string {
  if (useCelsius) {
    return `${Math.round((fahrenheit - 32) * 5 / 9)}°C`;
  }
  return `${Math.round(fahrenheit)}°F`;
}


/**
 * WEATHER WIDGET COMPONENT
 */
export const WeatherWidget = React.memo(function WeatherWidget({
  location = '',
  useCelsius = false,
  showForecast = true,
  forecastDays,
  data: externalData,
  loading = false,
  error = null,
  gridW = 12,
  gridH = 12,
  className,
}: WeatherWidgetProps) {
  const weatherData = externalData || getDemoWeatherData(location);
  const units = weatherData.units;
  const { timeFormat } = useTimeFormat();

  const isVertical = gridH > gridW;

  // Auto-fit the content to the widget's height so it never overflows/clips in a
  // short cell: reveal sections densest-first (current conditions → hourly
  // timeline → N-day forecast) as more rows are available. An explicit
  // forecastDays prop (a user setting) overrides the automatic day count, and
  // the thresholds are deliberately conservative so it fits even on shorter
  // (laptop-height) rows. Give it more rows in the editor to see more days.
  const autoDays =
    gridH >= 20 ? 7 :
    gridH >= 16 ? 5 :
    gridH >= 13 ? 4 :
    gridH >= 10 ? 3 :
    gridH >= 8 ? 2 : 0;
  const resolvedDays = Math.max(0, forecastDays ?? autoDays);
  const canShowHourly = showForecast && gridH >= 12;
  const [hideHourlyForSpace, setHideHourlyForSpace] = React.useState(false);
  const hourlySectionRef = React.useRef<HTMLDivElement>(null);
  const hourlyHeightRef = React.useRef(0);
  const hasDays = weatherData.forecast.length > 0;

  // Provider stores forecast.date as UTC-midnight of the location's calendar
  // day (see openmeteo.ts comment), so read via getUTC* to compare against
  // the viewer's local-today calendar string.
  const now = new Date();
  const todayLocalStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const visibleForecast = weatherData.forecast.slice(0, resolvedDays).filter((day) => {
    const d = new Date(day.date);
    const s = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    return s >= todayLocalStr;
  });
  const hasActiveAlert = Boolean(weatherData.alerts?.length);
  // Active alerts protect at least five daily rows; without an alert, preserve
  // the full requested forecast. Optional hourly detail yields space first.
  const requiredDayRows = hasActiveAlert
    ? Math.min(5, visibleForecast.length)
    : visibleForecast.length;
  const showHourly = canShowHourly && !hideHourlyForSpace;

  // The daily forecast is a vertical list of fixed-height rows. Measure the space
  // it actually has and render only WHOLE rows, so a day is never cut in half at
  // the bottom (which looks broken on a kiosk). Keep the forecast section
  // mounted even when zero rows fit so a later brief/alert or widget resize can
  // give it room again.
  const dayListRef = React.useRef<HTMLDivElement>(null);
  const dayRowHeightRef = React.useRef(44);
  const [maxDayRows, setMaxDayRows] = React.useState(7);
  const [sunTimesLayout, setSunTimesLayout] = React.useState<SolarSunTimesLayout>('ruler');
  React.useEffect(() => {
    const el = dayListRef.current;
    if (!el) return;
    let active = true;
    const measure = () => {
      if (!active) return;
      // Measure the REAL row height instead of a hardcoded 44 — the row is a
      // hair taller than that, and the widget's height differs between the
      // editor's square cells and the display's stretched 1fr rows, so a fixed
      // estimate over-counts and half-clips the last row in view mode only.
      // getBoundingClientRect keeps container + row in one coordinate space so
      // any dashboard transform-scale cancels. -6 absorbs the list's small top
      // margin + sub-pixel rounding so we round DOWN to whole rows.
      // No width means no layout yet (SSR, tests): keep the default. A real
      // list squeezed to no height by the rows above it fits no day at all.
      const box = el.getBoundingClientRect();
      if (box.width <= 0) return;
      const h = box.height;
      if (h <= 0) {
        setMaxDayRows(0);
        setSunTimesLayout('on-map');
        return;
      }
      // The solar map now shares this flexible area with the forecast rows.
      // Reserve its natural 5:2 height plus the row/map gap when deciding how
      // many complete days fit; any extra height belongs to the map below.
      const mapSlot = el.querySelector<HTMLElement>('[data-weather-map-fill]');
      const mapHeight = mapSlot
        ? (mapSlot.getBoundingClientRect().width || box.width) / COMPACT_SOLAR_MAP_ASPECT_RATIO
        : 0;
      const mapSpace = mapSlot ? mapHeight + 12 : 0; // gap-3 between forecast and map
      const row = el.querySelector('[data-day-row]');
      const measuredRowH = row?.getBoundingClientRect().height;
      if (measuredRowH && measuredRowH > 0) dayRowHeightRef.current = measuredRowH;
      const rowH = dayRowHeightRef.current;
      if (rowH <= 0) return;
      // Zero when not even one whole row fits: the section then shows nothing
      // rather than half a day.
      const rowsThatFit = Math.max(0, Math.floor((h - mapSpace - 6) / rowH));
      // The map footer is the first thing to give up space: use the compact
      // on-map axis labels whenever the ruler would cost a visible forecast
      // row. Only after that fallback do forecast days drop to what fits.
      const rowsWithRuler = mapSlot
        ? Math.floor((h - mapSpace - COMPACT_SOLAR_RULER_HEIGHT - 6) / rowH)
        : rowsThatFit;
      const visibleRowsWithoutRuler = mapSlot ? Math.min(rowsThatFit, visibleForecast.length) : rowsThatFit;
      setSunTimesLayout(
        mapSlot && rowsWithRuler >= visibleRowsWithoutRuler ? 'ruler' : 'on-map'
      );
      setMaxDayRows(rowsThatFit);

      const hourlyHeight = hourlySectionRef.current?.getBoundingClientRect().height;
      if (hourlyHeight && hourlyHeight > 0) hourlyHeightRef.current = hourlyHeight;
      if (requiredDayRows === 0 || !canShowHourly) return;

      if (!hideHourlyForSpace && rowsThatFit < requiredDayRows) {
        setHideHourlyForSpace(true);
      } else if (hideHourlyForSpace) {
        // Restore the hourly timeline only when it can return without taking
        // away a required whole forecast day. The extra 12px is the parent's
        // flex gap around the timeline.
        const projectedRows = Math.max(0, Math.floor(
          (h - mapSpace - hourlyHeightRef.current - 12 - 6) / rowH,
        ));
        if (projectedRows >= requiredDayRows) setHideHourlyForSpace(false);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const mapSlot = el.querySelector('[data-weather-map-fill]');
    if (mapSlot) ro.observe(mapSlot);
    const hourlySection = hourlySectionRef.current;
    if (hourlySection) ro.observe(hourlySection);
    // The display fonts can load after the first layout. The list box may keep
    // the same height while its rows get taller, so observing only the box
    // leaves the initial day count stale and clips the final row. Observe a
    // rendered row too, and remeasure when the browser finishes loading fonts.
    const row = el.querySelector('[data-day-row]');
    if (row) ro.observe(row);
    if (document.fonts?.status === 'loading') {
      void document.fonts.ready.then(measure);
    }
    return () => {
      active = false;
      ro.disconnect();
    };
  }, [
    showForecast,
    resolvedDays,
    gridH,
    hasDays,
    visibleForecast.length,
    requiredDayRows,
    canShowHourly,
    hideHourlyForSpace,
  ]);
  // Only the days that fit as whole rows (see maxDayRows above).
  const shownForecast = visibleForecast.slice(0, maxDayRows);
  // Compact corner tiles with no forecast rows have only current conditions;
  // use the available tile height to centre that summary beside a clock.
  const currentOnly =
    !(showHourly && weatherData.hourly && weatherData.hourly.length > 0) &&
    !(showForecast && shownForecast.length > 0);
  // A short widget (the clock-and-weather corner tiles are five rows) has no
  // room for the stats column, so the header collapses to icon + temperature +
  // one-line condition. Height decides this, not width: the same tile can be
  // rendered narrow by contain/letterbox scaling yet still be tall enough for
  // the full two-column header (a portrait kitchen display, for example).
  const compactHeader = gridH < 8;

  // The solar map is part of the weather panel. The precipitation chart yields
  // space to requested forecasts of at least five days.
  // Show the precipitation chart only for real rain (≥ 0.1 mm/hr); convert
  // first because Pirate Weather returns inches/hour for imperial installs.
  const hasImminentRain = (weatherData.minutely ?? []).some((m) =>
    precipitationToMillimeters(m.precipIntensity, units) >= RAIN_THRESHOLD_MM_PER_HOUR
  );
  const reserveFiveDaySpace = showForecast && resolvedDays >= 5;
  const showPrecipChart = !reserveFiveDaySpace && hasImminentRain && !!weatherData.minutely?.length;
  const showSolarMap = gridH >= 12;

  return (
    <WidgetContainer
      widgetType="Weather"
      icon={<Cloud className="h-4 w-4" />}
      size="medium"
      loading={loading}
      error={error}
      className={className}
    >
      <div className={cn(
        '@container flex flex-col gap-3 h-full overflow-hidden',
        isVertical ? 'pb-2' : '',
        currentOnly && 'justify-center in-data-[align-y=top]:justify-start in-data-[align-y=bottom]:justify-end',
      )}>

        {/* CURRENT CONDITIONS */}
        <CurrentConditions
          weather={weatherData.current}
          units={units}
          hourly={weatherData.hourly}
          periods={weatherData.periods}
          timezone={weatherData.timezone}
          timezoneOffsetSeconds={weatherData.timezoneOffsetSeconds}
          currentSource={weatherData.currentSource}
          sunrise={weatherData.sunrise}
          sunset={weatherData.sunset}
          compact={compactHeader}
          alerts={weatherData.alerts}
          outlook={weatherData.outlook}
          outlookProse={weatherData.outlookProse}
          outlookProseFailed={weatherData.outlookProseFailed}
        />

        {/* HOURLY FORECAST */}
        {showHourly && weatherData.hourly && weatherData.hourly.length > 0 && (
          <div ref={hourlySectionRef} data-testid="weather-hourly-section" className="border-t border-border/45 pt-4">
            <HourlyTimeline hourly={weatherData.hourly} units={units} timezone={weatherData.timezone} />
          </div>
        )}

        {/* FORECAST SECTION */}
        {showForecast && hasDays && (
          <div
            className={cn(
              'wall-weather-forecast border-t border-border/45 pt-4 flex-1 min-h-0 flex flex-col gap-3',
              gridH < 16 && 'wall-weather-forecast-compact',
              shownForecast.length === 0 && 'invisible',
            )}
            aria-hidden={shownForecast.length === 0 || undefined}
          >

            {/* Multi-day summary — the day list fills the remaining space and
                clips to WHOLE rows (maxDayRows) so a day is never half-cut. */}
            <div className="flex-1 min-h-0 flex flex-col">
              {shownForecast.length > 0 && (
                <span className="shrink-0 text-[13px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  {shownForecast.length}-Day Forecast
                </span>
              )}
              <div
                ref={dayListRef}
                data-testid="weather-day-list"
                className={cn('flex-1 min-h-0 overflow-hidden', showSolarMap && 'flex flex-col gap-3')}
              >
                {shownForecast.length > 0 && (
                  <div className="shrink-0">
                    <DayHeader
                      days={shownForecast}
                      units={units}
                      currentTemperature={weatherData.current.temperature}
                      location={weatherData.location}
                    />
                  </div>
                )}
                {/* The map starts immediately after the forecast and absorbs
                    leftover height, instead of leaving a blank band above it. */}
                {showSolarMap && (
                  <div className="flex-1 min-h-0" data-weather-map-fill>
                    <SolarWorldMap
                      compact
                      fill
                      lat={weatherData.lat}
                      lon={weatherData.lon}
                      locationName={weatherData.location}
                      sunTimes={sunTimesLayout}
                      timeFormat={timeFormat}
                      timeZone={weatherData.timezone}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Precipitation chart — replaces sunrise/sunset arc when rain is coming in the next hour */}
            {showPrecipChart && (
              <div className="shrink-0 flex flex-col gap-1">
                <PrecipitationChart
                  minutely={weatherData.minutely!}
                  units={units}
                />
              </div>
            )}

          </div>
        )}
      </div>
    </WidgetContainer>
  );
});


function getWeatherAlertTone(severity: WeatherAlertSeverity) {
  switch (severity) {
    case 'extreme':
    case 'severe':
      return {
        container: 'border-l-red-600 bg-red-500/10 text-red-950 dark:border-l-red-300 dark:bg-red-500/10 dark:text-red-50',
        icon: 'text-red-600 dark:text-red-300',
      };
    case 'moderate':
      return {
        container: 'border-l-orange-600 bg-orange-500/10 text-orange-950 dark:border-l-orange-300 dark:bg-orange-500/10 dark:text-orange-50',
        icon: 'text-orange-600 dark:text-orange-300',
      };
    case 'minor':
      return {
        container: 'border-l-yellow-600 bg-yellow-400/15 text-yellow-950 dark:border-l-yellow-300 dark:bg-yellow-400/10 dark:text-yellow-50',
        icon: 'text-yellow-600 dark:text-yellow-300',
      };
    default:
      return {
        container: 'border-l-amber-600 bg-amber-400/10 text-amber-950 dark:border-l-amber-300 dark:bg-amber-400/10 dark:text-amber-50',
        icon: 'text-amber-600 dark:text-amber-300',
      };
  }
}

function formatAlertEnd(end?: Date): string {
  if (!end || !Number.isFinite(new Date(end).getTime())) return 'Active now';

  const now = new Date();
  const endDate = new Date(end);
  const sameDay = now.toDateString() === endDate.toDateString();
  const time = endDate.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  return sameDay
    ? `Until ${time}`
    : `Through ${endDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}

function WeatherAlerts({ alerts }: { alerts: WeatherAlert[] }) {
  const visibleAlerts = alerts.slice(0, 2);

  return (
    <div
      data-testid="weather-alerts"
      aria-label={`${alerts.length} active weather alert${alerts.length === 1 ? '' : 's'}`}
      className="flex flex-col gap-1.5"
    >
      {visibleAlerts.map((alert) => {
        const tone = getWeatherAlertTone(alert.severity);
        const details = alert.description || alert.instruction || alert.headline;
        const message = alert.summary || alert.headline;

        return (
          <div
            key={alert.id}
            role="alert"
            aria-label={`${alert.title} active weather alert`}
            title={details}
            className={cn(
              'flex min-w-0 items-start gap-2.5 rounded-md border-l-[3px] px-2.5 py-2',
              tone.container,
            )}
          >
            <AlertTriangle className={cn('h-4 w-4 shrink-0 self-center', tone.icon)} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-baseline justify-between gap-2">
                <span className="truncate text-[13px] font-semibold">{alert.title}</span>
                <span className="shrink-0 text-xs font-medium opacity-75">{formatAlertEnd(alert.end)}</span>
              </div>
              {message && (
                <div
                  data-testid={alert.summary ? 'weather-alert-summary' : undefined}
                  className={cn(
                    'text-[13px] opacity-90',
                    alert.summary ? 'whitespace-normal leading-[1.4]' : 'truncate leading-[1.4]',
                  )}
                >
                  {message}
                  {alert.summaryFailed && (
                    <span
                      data-testid="weather-alert-summary-fallback-indicator"
                      role="img"
                      aria-label="LLM alert summary unavailable; showing the NWS headline"
                      title="LLM alert summary unavailable; showing the NWS headline"
                      className="ml-1 inline-block h-2 w-2 rounded-full bg-red-500 align-middle"
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}

      {alerts.length > visibleAlerts.length && (
        <span className="px-1 text-xs font-medium text-muted-foreground">
          +{alerts.length - visibleAlerts.length} more active alert{alerts.length - visibleAlerts.length === 1 ? '' : 's'}
        </span>
      )}
    </div>
  );
}


/**
 * CURRENT CONDITIONS SECTION
 */
function CurrentConditions({
  weather,
  units,
  hourly,
  periods,
  timezone,
  timezoneOffsetSeconds,
  currentSource,
  sunrise,
  sunset,
  compact = false,
  alerts,
  outlook,
  outlookProse,
  outlookProseFailed = false,
}: {
  weather: CurrentWeather;
  units: WeatherUnits;
  hourly?: HourlyForecast[];
  periods?: ForecastPeriod[];
  timezone?: string;
  timezoneOffsetSeconds?: number;
  currentSource?: WeatherCurrentSource;
  sunrise?: Date;
  sunset?: Date;
  /** Short tiles keep the header to icon + temperature + one condition line. */
  compact?: boolean;
  alerts?: WeatherAlert[];
  outlook?: WeatherOutlookDay[];
  /** Server-generated prose from OpenCode Go, when configured. */
  outlookProse?: string;
  /** True when the LLM was configured but the rewrite failed. */
  outlookProseFailed?: boolean;
}) {
  const t = useTranslations('weather');
  const locale = useLocale();
  const temp  = formatTemp(weather.temperature, units);
  const feels = formatTemp(weather.feelsLike, units);
  const showFeelsLike = temp !== feels;
  // The NWS narrative is English-only, so non-English locales keep the
  // generated summary instead of mixing languages on the dashboard.
  const outlookLines = locale.startsWith('en') ? formatOutlookLines(outlook, timezone) : null;
  const outlookTitle =
    locale.startsWith('en') && outlook?.length
      ? outlook
          .slice(0, 3)
          .map((day) => `${day.day}: ${day.detailedForecast || day.detail || day.short}`)
          .join('\n')
      : undefined;
  const weatherSummary = formatWeatherSummary(
    {
      currentCondition: weather.condition,
      periods,
      hourly,
      windSpeedUnit: units.windSpeed,
      temperatureUnit: units.temperature,
      timeZone: timezone,
      utcOffsetSeconds: timezoneOffsetSeconds,
    },
    (key, values) => t(key, values),
  );
  const daySummary = showFeelsLike
    ? `${weatherSummary} ${t('summary.feelsLikeNow', { temperature: feels })}`
    : weatherSummary;
  const temperatureTrend = getTemperatureTrend(hourly);
  const uvIndexTrend = weather.uvIndex === undefined
    ? null
    : getUvIndexTrend(weather.uvIndex, hourly);
  const sunIsAboveHorizon = isSunAboveHorizon(sunrise, sunset);
  // Below 1 the WHO band is still "Low", but the reading is effectively nil,
  // so keep the stat row quiet instead of spending a slot on it.
  const showUvIndex =
    weather.uvIndex !== undefined && weather.uvIndex >= 1 && sunIsAboveHorizon;
  const airQualityStatus = weather.airQuality?.pm25 !== undefined
    ? getAirQualityStatus(weather.airQuality.pm25)
    : null;

  const outlookProseText = outlookLines ? formatOutlookProse(outlookLines) : null;
  const serverProse = locale.startsWith('en') ? outlookProse : undefined;
  const summaryText = serverProse ?? outlookProseText ?? daySummary;
  const llmFailed = outlookProseFailed;

  return (
    <div data-weather-current className="flex flex-col gap-2">
      <div
        data-testid="weather-current-header"
        data-compact={compact || undefined}
        className={cn(
          'grid grid-cols-1 items-start gap-x-3',
          !compact && '@min-[22rem]:grid-cols-[minmax(0,1fr)_auto]',
        )}
      >
        {/* Keep the icon aligned with the temperature line, not centred against
            the air quality and forecast prose that sit below it. */}
        <div className="flex min-w-0 items-start gap-3 in-data-[corner=right]:justify-end">
          <WeatherIcon
            condition={weather.condition}
            className={`mt-1 h-10 w-10 shrink-0 ${conditionIconClass(weather.condition)}`}
          />
          <div className="min-w-0">
            <div
              data-testid="weather-current-temperature"
              aria-label={`${temp}${temperatureTrend ? ` & ${temperatureTrend}` : ''}`}
              className="flex items-baseline gap-2"
            >
              <div className="flex items-center gap-2">
                <div
                  className="text-5xl font-bold leading-none"
                  style={{ fontFamily: 'var(--font-display)' }}
                  data-weather-temp
                >
                  {temp}
                </div>
                {currentSource === 'pirate' && (
                  <span
                    data-testid="weather-fallback-indicator"
                    role="img"
                    aria-label="Using Pirate Weather fallback data"
                    title="Using Pirate Weather fallback data"
                    className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500"
                  />
                )}
              </div>
              {temperatureTrend && (
                <span
                  data-testid="weather-temperature-trend"
                  className="whitespace-nowrap text-lg font-semibold leading-none text-muted-foreground"
                >
                  &amp; {temperatureTrend}
                </span>
              )}
            </div>

            {/* Air quality stays in the temperature column so it sits right
                under the reading instead of below the taller stats column.
                The forecast text still follows below the whole header. */}
            {airQualityStatus && weather.airQuality?.pm25 !== undefined && (
              <div
                className="mt-2 flex items-center gap-1.5 text-[13px] text-muted-foreground"
                title="PM2.5 category based on EPA AQI breakpoints; current reading, not a 24-hour average"
              >
                <span
                  data-testid="air-quality-badge"
                  aria-label={`Air quality: ${airQualityStatus.label}`}
                  title={airQualityStatus.label}
                  className={cn(
                    'inline-flex max-w-[150px] items-center gap-1.5 truncate rounded-full border px-2 py-1 text-[13px] font-semibold leading-none',
                    airQualityStatus.badgeClassName,
                  )}
                >
                  <span className={cn('h-2 w-2 rounded-full', airQualityStatus.dotClassName)} />
                  Air: {airQualityStatus.label}
                </span>
                <span className="text-[13px] tabular-nums">{weather.airQuality.pm25} µg/m³</span>
              </div>
            )}
          </div>
        </div>

        {/* Right: current stats */}
        <div
          data-weather-details
          data-testid="weather-current-stats"
          className={cn(
            'hidden flex-col items-end gap-1.5 pt-0.5 text-right text-[14px] leading-5 text-muted-foreground',
            !compact && '@min-[22rem]:flex',
          )}
        >
          <div data-testid="weather-humidity-dewpoint" className="flex items-center justify-end gap-2">
            <div className="flex items-center gap-1">
              <Droplets className="h-3 w-3" />
              <span>{weather.humidity}%</span>
            </div>
            {weather.dewPoint !== undefined && (
              <div className="flex items-center gap-1">
                <Thermometer className="h-3 w-3" />
                <span>Dew point {formatTemp(weather.dewPoint, units)}</span>
              </div>
            )}
          </div>
          <div className="flex items-center justify-end gap-1">
            <Wind className="h-3 w-3" />
            <span>
              {weather.windSpeed} {units.windSpeed}
              {weather.windGust !== undefined && ` · Gusts ${weather.windGust} ${units.windSpeed}`}
            </span>
          </div>
          {(showUvIndex || weather.visibility !== undefined) && (
            <div
              data-testid="weather-uv-visibility"
              className="flex items-center justify-end gap-2"
            >
              {showUvIndex && weather.uvIndex !== undefined && (
                <UvIndexLine uvIndex={weather.uvIndex} trend={uvIndexTrend} />
              )}
              {weather.visibility !== undefined && (
                <div className="flex items-center gap-1">
                  <Eye className="h-3 w-3" />
                  <span>Visibility {formatVisibility(weather.visibility, units)}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {alerts && alerts.length > 0 && <WeatherAlerts alerts={alerts} />}

      {/* The condition line sits below the whole header, including air quality,
          so a long outlook is not squeezed into the left column. */}
      <div
        data-weather-condition
        data-testid="weather-day-summary"
        title={serverProse ?? outlookTitle}
        className={cn(
          'text-muted-foreground',
          compact
            ? 'truncate whitespace-nowrap text-sm leading-5'
            : 'text-sm leading-5 @min-[22rem]:whitespace-normal @min-[22rem]:break-words @min-[22rem]:text-lg @min-[22rem]:leading-6',
        )}
      >
        {summaryText}
        {llmFailed && (
          <span
            data-testid="weather-outlook-fallback-indicator"
            role="img"
            aria-label="LLM outlook unavailable; using the built-in summary"
            title="LLM outlook unavailable; using the built-in summary"
            className="ml-1 inline-block h-2 w-2 rounded-full bg-red-500 align-middle"
          />
        )}
      </div>
    </div>
  );
}


/** Keep UV as a single compact stat, with a warning indicator at UV 5 and above. */
function UvIndexLine({ uvIndex, trend }: { uvIndex: number; trend: UvIndexTrend }) {
  const status = getUvIndexStatus(uvIndex);
  if (!status) return null;

  const displayValue = formatCompactNumber(uvIndex);
  const showWarningIndicator = uvIndex >= 5;
  const shouldPulse = uvIndex > 5;
  const trendDescription = trend === 'rising'
    ? 'increasing'
    : trend === 'falling'
      ? 'decreasing'
      : null;
  const trendSuffix = trendDescription ? `, ${trendDescription}` : '';
  const chevronClassName = cn(
    'h-3 w-3',
    status.chevronClassName,
    shouldPulse && 'uv-index-dot--pulse',
  );

  return (
    <div
      data-testid="uv-index-line"
      className="flex items-center justify-end gap-1"
      title={`UV index ${displayValue}: ${status.label}${trendSuffix}`}
      aria-label={`UV index ${displayValue}, ${status.label}${trendSuffix}`}
    >
      {showWarningIndicator && trend === 'rising' && (
        <ChevronUp
          data-testid="uv-index-up-chevron"
          className={chevronClassName}
          aria-hidden="true"
        />
      )}
      {showWarningIndicator && trend === 'falling' && (
        <ChevronDown
          data-testid="uv-index-down-chevron"
          className={chevronClassName}
          aria-hidden="true"
        />
      )}
      {showWarningIndicator && !trend && (
        <span
          data-testid="uv-index-dot"
          className={cn(
            'h-2 w-2 rounded-full',
            status.dotClassName,
            shouldPulse && 'uv-index-dot--pulse',
          )}
          aria-hidden="true"
        />
      )}
      <span>UV {displayValue}</span>
    </div>
  );
}

/**
 * WEATHER ICON
 */
function WeatherIcon({
  condition,
  className,
}: {
  condition: WeatherCondition;
  className?: string;
}) {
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


/**
 * CONDITION HELPERS
 */

/** Map a WeatherCondition (+ optional precipIntensity) to a concise label. */
function conditionLabel(condition: WeatherCondition, precipIntensity?: number): string {
  if (condition === 'rainy' && precipIntensity !== undefined) {
    if (precipIntensity < 0.1) return 'Drizzle';
    if (precipIntensity < 2.5) return 'Light Rain';
    if (precipIntensity < 10)  return 'Rain';
    return 'Heavy Rain';
  }
  const map: Record<WeatherCondition, string> = {
    'sunny':         'Clear',
    'partly-cloudy': 'Partly Cloudy',
    'cloudy':        'Cloudy',
    'rainy':         'Rain',
    'snowy':         'Snow',
    'stormy':        'Thunderstorm',
  };
  return map[condition] ?? 'Cloudy';
}

/** Short labels keep narrow condition bands legible without losing meaning. */
function conditionBandShortLabel(condition: WeatherCondition, precipIntensity?: number): string {
  if (condition === 'partly-cloudy') return 'Partly';
  if (condition === 'stormy') return 'Storms';
  return conditionLabel(condition, precipIntensity);
}

function conditionBandClass(condition: WeatherCondition): string {
  const classes: Record<WeatherCondition, string> = {
    'sunny': 'weather-condition-band-sunny',
    'partly-cloudy': 'weather-condition-band-partly-cloudy',
    'cloudy': 'weather-condition-band-cloudy',
    'rainy': 'weather-condition-band-rainy',
    'snowy': 'weather-condition-band-snowy',
    'stormy': 'weather-condition-band-stormy',
  };
  return classes[condition];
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

function ConditionBandLabel({
  condition,
  precipIntensity,
  className,
  style,
}: {
  condition: WeatherCondition;
  precipIntensity?: number;
  className: string;
  style: React.CSSProperties;
}) {
  const fullLabel = conditionLabel(condition, precipIntensity);
  const shortLabel = conditionBandShortLabel(condition, precipIntensity);
  const bandRef = React.useRef<HTMLDivElement>(null);
  const fullLabelRef = React.useRef<HTMLSpanElement>(null);
  const [fullLabelFits, setFullLabelFits] = React.useState(fullLabel === shortLabel);

  React.useEffect(() => {
    if (fullLabel === shortLabel) return;

    const band = bandRef.current;
    const fullLabelElement = fullLabelRef.current;
    if (!band || !fullLabelElement) return;

    const updateLabel = () => {
      const computedStyle = window.getComputedStyle(band);
      const horizontalPadding = parseFloat(computedStyle.paddingLeft || '0')
        + parseFloat(computedStyle.paddingRight || '0');
      const availableWidth = band.clientWidth - horizontalPadding;
      setFullLabelFits(fullLabelElement.getBoundingClientRect().width <= availableWidth);
    };

    updateLabel();
    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(updateLabel);
    observer.observe(band);
    return () => observer.disconnect();
  }, [fullLabel, shortLabel]);

  return (
    <div
      ref={bandRef}
      className={className}
      style={style}
      data-condition-band={condition}
    >
      {fullLabel !== shortLabel && (
        <span
          ref={fullLabelRef}
          className="pointer-events-none absolute invisible w-max whitespace-nowrap text-[15px] font-medium"
          aria-hidden="true"
          data-condition-measure="true"
        >
          {fullLabel}
        </span>
      )}
      <span
        className="truncate text-[15px] font-medium text-foreground"
        data-condition-label={condition}
      >
        {fullLabel === shortLabel || fullLabelFits ? fullLabel : shortLabel}
      </span>
    </div>
  );
}


/**
 * HOURLY FORECAST
 * Five evenly sampled moments from the next nine hours. A quiet, theme-aware
 * panel reads more naturally on pale widget surfaces than a saturated stripe,
 * while retaining the useful at-a-glance time, condition, temperatures, and
 * precipitation chance.
 */
function HourlyTimeline({ hourly, units, timezone }: { hourly: HourlyForecast[]; units: WeatherUnits; timezone?: string }) {
  const { timeFormat } = useTimeFormat();
  const nowMs = useNow().getTime();

  const upcoming = React.useMemo(
    () =>
      hourly
        .filter((h) => h.time.getTime() + 60 * 60_000 >= nowMs)
        .slice(0, 9),
    [hourly, nowMs]
  );

  if (upcoming.length === 0) return null;

  const sampleIndexes = Array.from(new Set([0, 2, 4, 6, upcoming.length - 1]))
    .filter((index) => index < upcoming.length)
    .sort((a, b) => a - b);
  const samples = sampleIndexes.map((index) => upcoming[index]!);

  const conditionBands = upcoming.reduce<Array<{
    condition: WeatherCondition;
    precipIntensity?: number;
    hours: number;
  }>>((bands, hour) => {
    const previous = bands[bands.length - 1];
    const label = conditionLabel(hour.condition, hour.precipIntensity);
    if (previous && conditionLabel(previous.condition, previous.precipIntensity) === label) {
      previous.hours += 1;
    } else {
      bands.push({
        condition: hour.condition,
        precipIntensity: hour.precipIntensity,
        hours: 1,
      });
    }
    return bands;
  }, []);

  const formatHour = (date: Date) => formatDisplayHour(
    date,
    timeFormat,
    { compact: true },
    timezone,
  ).toLowerCase();
  const formatTemperature = (temperature: number) => units.temperature === 'C'
    ? Math.round((temperature - 32) * 5 / 9)
    : Math.round(temperature);

  return (
    <div className="flex flex-col gap-1">
      <span className="text-[13px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        Next 9 Hours
      </span>
      <div
        className="overflow-hidden rounded-2xl border border-border/40 bg-background/20 shadow-none"
        data-keep-bg=""
      >
        <div className="flex min-h-8 border-b border-border/35" aria-label="Hourly conditions">
          {conditionBands.map((band, index) => (
            <ConditionBandLabel
              key={`${band.condition}-${index}`}
              className={cn(
                'relative flex min-w-0 items-center justify-center border-r border-border/35 px-1.5 py-1.5 last:border-r-0',
                conditionBandClass(band.condition)
              )}
              style={{ flex: band.hours }}
              condition={band.condition}
              precipIntensity={band.precipIntensity}
            />
          ))}
        </div>

        <div
          className="grid"
          style={{ gridTemplateColumns: `repeat(${samples.length}, minmax(0, 1fr))` }}
        >
          {samples.map((hour, index) => {
            const label = conditionLabel(hour.condition, hour.precipIntensity);
            const temperature = formatTemperature(hour.temp);
            const feelsLike = formatTemperature(hour.feelsLike);
            const showFeelsLike = temperature !== feelsLike;

            return (
              <div
                key={hour.time.getTime()}
                data-testid="hourly-sample"
                className={cn(
                  'relative flex min-w-0 flex-col items-center gap-1.5 px-1 py-3 text-center',
                  index > 0 && 'border-l border-border/35',
                  index === 0 && 'bg-foreground/[0.05]'
                )}
                aria-label={`${index === 0 ? 'Now' : formatHour(hour.time)}, ${label}, ${temperature} degrees${showFeelsLike ? `, feels like ${feelsLike} degrees` : ''}${hour.precipProbability !== undefined ? `, ${Math.round(hour.precipProbability)} percent chance of rain` : ''}`}
              >
                {index === 0 && (
                  <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-amber-400 dark:bg-amber-300" aria-hidden />
                )}
                <span className="text-[15px] font-semibold text-muted-foreground">
                  {index === 0 ? 'Now' : formatHour(hour.time)}
                </span>
                <WeatherIcon condition={hour.condition} className={`my-0.5 h-5 w-5 ${conditionIconClass(hour.condition)}`} />
                <span
                  className="text-[15px] font-semibold leading-none tabular-nums text-foreground"
                  title={showFeelsLike ? 'Actual temperature | feels-like temperature' : 'Temperature'}
                >
                  {temperature}°
                  {showFeelsLike && (
                    <> <span className="text-muted-foreground/70" aria-hidden>|</span> {feelsLike}°</>
                  )}
                </span>
                {hour.precipProbability !== undefined && (
                  <span
                    className="pt-0.5 text-[13px] leading-none tabular-nums text-muted-foreground"
                    title="Chance of precipitation"
                  >
                    {Math.round(hour.precipProbability)}%
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}


/**
 * PRECIPITATION CHART
 * Dark Sky-inspired smooth SVG area chart showing minute-by-minute
 * precipitation intensity over the next 60 minutes. Y-axis shows HEAVY / MED
 * / LIGHT intensity bands with dotted reference lines; x-axis shows 10-minute
 * interval labels. The curve is intentionally smooth and gently animated so
 * it reads as a living rain wave rather than a stack of bars.
 */
function PrecipitationChart({
  minutely,
  units,
}: {
  minutely: MinutelyData[];
  units: WeatherUnits;
}) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(220);
  const gradientId = `precip-gradient-${React.useId().replace(/:/g, '')}`;

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const PAD_LEFT  = 4;
  const PAD_RIGHT = 4;
  const PAD_TOP   = 4;
  const AXIS_H    = 22;
  // Keep the rain state in the same 5:2 footprint as the compact solar map.
  // The chart plot grows with the available width after reserving space for
  // the header, axis labels, and top padding.
  const CHART_H   = Math.max(24, width / COMPACT_SOLAR_MAP_ASPECT_RATIO - PAD_TOP - AXIS_H - 24);
  const totalH    = PAD_TOP + CHART_H + AXIS_H;
  const chartW    = Math.max(1, width - PAD_LEFT - PAD_RIGHT);
  const baseY     = PAD_TOP + CHART_H;

  // The provider gives a physical rate, not a display percentage. A
  // square-root mapping keeps the low end readable while reserving headroom
  // for genuinely heavy rain: 0.0583 in/hr ≈ 44% and 0.1343 in/hr ≈ 67%.
  const MAX_MM = PRECIPITATION_FULL_SCALE_MM_PER_HOUR;
  const intensityToY = (intensity: number) => {
    const normalized = Math.min(precipitationToMillimeters(intensity, units), MAX_MM) / MAX_MM;
    return baseY - Math.sqrt(normalized) * CHART_H;
  };

  // The guides are a visual intensity grid, independent of the nonlinear
  // rain-rate mapping. Keeping the three rows evenly spaced makes the chart
  // easy to scan even though the data-to-height curve is not linear.
  const GUIDE_STEP    = CHART_H / 3;
  const HEAVY_LINE_Y  = PAD_TOP;
  const MED_LINE_Y    = PAD_TOP + GUIDE_STEP;
  const LIGHT_LINE_Y  = PAD_TOP + GUIDE_STEP * 2;
  const HEAVY_LABEL_Y = HEAVY_LINE_Y + 8;
  const MED_LABEL_Y   = MED_LINE_Y + 8;
  const LIGHT_LABEL_Y = LIGHT_LINE_Y + 8;

  // Convert the provider values to points in the calibrated mm/hr scale, then
  // smooth short-lived spikes before the spline is generated. This keeps the
  // curve responsive to real changes without drawing every noisy sample.
  const n = minutely.length;
  const points = minutely.map((m, i) => ({
    x: PAD_LEFT + (i / Math.max(n - 1, 1)) * chartW,
    y: intensityToY(m.precipIntensity),
  }));
  const smoothedPoints = smoothPrecipitationPoints(points);
  const undulationPoints = precipitationUndulationPoints(
    smoothedPoints,
    0.35,
    PRECIPITATION_WAVE_UNDULATION_PX,
    PAD_TOP,
    baseY
  );
  const alternateUndulationPoints = precipitationUndulationPoints(
    smoothedPoints,
    2.45,
    PRECIPITATION_WAVE_UNDULATION_PX,
    PAD_TOP,
    baseY
  );
  const linePath = precipitationWavePath(undulationPoints, PAD_TOP, baseY);
  const alternateLinePath = precipitationWavePath(alternateUndulationPoints, PAD_TOP, baseY);
  // Keep the provider's forecast as the primary signal, then add a stable,
  // symmetric ±5% companion trace. It gives the wall display the organic
  // Dark Sky feel while honestly suggesting that minute-by-minute rain timing
  // is an estimate rather than a perfectly certain line.
  const variationPoints = smoothedPoints.map((point, i) => {
    const variation =
      (Math.sin(i * PRECIPITATION_WAVE_PRIMARY_FREQUENCY + 0.8) * 0.7 +
        Math.sin(i * PRECIPITATION_WAVE_SECONDARY_FREQUENCY) * 0.3) *
      CHART_H *
      PRECIPITATION_VARIATION_FRACTION;
    return {
      ...point,
      y: Math.max(PAD_TOP, Math.min(baseY, point.y + variation)),
    };
  });
  const variationPath = precipitationWavePath(variationPoints, PAD_TOP, baseY);
  const areaPath = linePath
    ? `${linePath} L ${(PAD_LEFT + chartW).toFixed(1)} ${baseY} L ${PAD_LEFT.toFixed(1)} ${baseY} Z`
    : '';
  const alternateAreaPath = alternateLinePath
    ? `${alternateLinePath} L ${(PAD_LEFT + chartW).toFixed(1)} ${baseY} L ${PAD_LEFT.toFixed(1)} ${baseY} Z`
    : '';

  const xTicks = [10, 20, 30, 40, 50].map((min) => ({
    min,
    x: PAD_LEFT + (min / 60) * chartW,
  }));

  const firstRainMinute = minutely.findIndex((m) =>
    precipitationToMillimeters(m.precipIntensity, units) >= RAIN_THRESHOLD_MM_PER_HOUR
  );
  const currentlyRaining = firstRainMinute === 0;

  const rainMessage = (() => {
    if (currentlyRaining) {
      const stopMinute = minutely.findIndex((m, i) =>
        i > 0 && precipitationToMillimeters(m.precipIntensity, units) < RAIN_THRESHOLD_MM_PER_HOUR
      );
      if (stopMinute === -1) return 'Raining through the hour';
      const resumeMinute = minutely.findIndex((m, i) =>
        i > stopMinute && precipitationToMillimeters(m.precipIntensity, units) >= RAIN_THRESHOLD_MM_PER_HOUR
      );
      return resumeMinute === -1
        ? `Stops in ${stopMinute} min`
        : `Stops in ${stopMinute} min · returns in ${resumeMinute} min`;
    }
    return firstRainMinute > 0 ? `Rain expected in ${firstRainMinute} min` : 'Rain starting now';
  })();

  return (
    <div
      className="flex w-full flex-col gap-2"
      data-testid="precipitation-chart-slot"
      style={{ aspectRatio: COMPACT_SOLAR_MAP_ASPECT_RATIO }}
    >
      <div
        className="flex items-center justify-between gap-4"
        data-precipitation-header
      >
        <span className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
          Next hour
        </span>
        <span className="precipitation-wave-message shrink-0 text-right text-[12px] font-medium">
          {rainMessage}
        </span>
      </div>
      <div ref={containerRef} className="w-full">
        <svg
          width={width}
          height={totalH}
          style={{ display: 'block' }}
          role="img"
          aria-label="Rain intensity forecast for the next hour"
          data-precipitation-scale={MAX_MM}
          data-precipitation-baseline={baseY}
          data-precipitation-undulation-px={PRECIPITATION_WAVE_UNDULATION_PX}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor="hsl(var(--weather-precipitation))" stopOpacity="0.92" />
              <stop offset="100%" stopColor="hsl(var(--weather-precipitation))" stopOpacity="0.58" />
            </linearGradient>
          </defs>

          {/* Evenly spaced visual intensity guides. */}
          <line x1={PAD_LEFT} y1={HEAVY_LINE_Y} x2={PAD_LEFT + chartW} y2={HEAVY_LINE_Y}
            stroke="currentColor" strokeOpacity={0.25} strokeWidth={0.75} strokeDasharray="3 3"
            data-precipitation-guide="heavy" />
          <line x1={PAD_LEFT} y1={MED_LINE_Y} x2={PAD_LEFT + chartW} y2={MED_LINE_Y}
            stroke="currentColor" strokeOpacity={0.25} strokeWidth={0.75} strokeDasharray="3 3"
            data-precipitation-guide="medium" />
          <line x1={PAD_LEFT} y1={LIGHT_LINE_Y} x2={PAD_LEFT + chartW} y2={LIGHT_LINE_Y}
            stroke="currentColor" strokeOpacity={0.25} strokeWidth={0.75} strokeDasharray="3 3"
            data-precipitation-guide="light" />

          {/* Zone labels */}
          <text x={PAD_LEFT + 8} y={HEAVY_LABEL_Y} textAnchor="start" fontSize={9}
            fill="currentColor" fillOpacity={0.62} dominantBaseline="middle">Heavy</text>
          <text x={PAD_LEFT + 8} y={MED_LABEL_Y} textAnchor="start" fontSize={9}
            fill="currentColor" fillOpacity={0.62} dominantBaseline="middle">Med</text>
          <text x={PAD_LEFT + 8} y={LIGHT_LABEL_Y} textAnchor="start" fontSize={9}
            fill="currentColor" fillOpacity={0.62} dominantBaseline="middle">Light</text>

          {/* Filled wave — the soft area is the primary Dark Sky-style signal. */}
          {areaPath && (
            <path
              d={areaPath}
              fill={`url(#${gradientId})`}
              className="precipitation-wave-area"
              data-precipitation-area
            >
              {alternateAreaPath && (
                <animate
                  attributeName="d"
                  values={`${areaPath};${alternateAreaPath};${areaPath}`}
                  dur="3.2s"
                  repeatCount="indefinite"
                  calcMode="spline"
                  keyTimes="0;0.5;1"
                  keySplines="0.42 0 0.58 1;0.42 0 0.58 1"
                  className="precipitation-wave-jitter-morph"
                  data-precipitation-jitter-morph
                />
              )}
            </path>
          )}

          {/* A restrained companion trace communicates forecast uncertainty. */}
          {variationPath && (
            <path
              d={variationPath}
              fill="none"
              stroke="hsl(var(--weather-precipitation))"
              strokeOpacity={0.46}
              strokeWidth={1.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="precipitation-wave-variation"
              data-precipitation-variation
              data-precipitation-variation-percent={PRECIPITATION_VARIATION_FRACTION * 100}
            />
          )}

          {/* Top edge — a smooth, gently morphing line. */}
          {linePath && (
            <>
              <path
                d={linePath}
                fill="none"
                stroke="hsl(var(--weather-precipitation))"
                strokeWidth={2.25}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="precipitation-wave-line"
                data-precipitation-line
              >
                {alternateLinePath && (
                  <animate
                    attributeName="d"
                    values={`${linePath};${alternateLinePath};${linePath}`}
                    dur="3.2s"
                    repeatCount="indefinite"
                    calcMode="spline"
                    keyTimes="0;0.5;1"
                    keySplines="0.42 0 0.58 1;0.42 0 0.58 1"
                    className="precipitation-wave-jitter-morph"
                    data-precipitation-jitter-morph
                  />
                )}
              </path>
            </>
          )}

          {/* Baseline */}
          <line x1={PAD_LEFT} y1={baseY} x2={PAD_LEFT + chartW} y2={baseY}
            stroke="currentColor" strokeOpacity={0.15} strokeWidth={1} />

          {/* X-axis labels */}
          {xTicks.map(({ min, x }) => (
            <text key={min} x={x} y={baseY + 11} textAnchor="middle" fontSize={7.5}
              fill="currentColor" fillOpacity={0.5}>{min} min</text>
          ))}
        </svg>
      </div>
    </div>
  );
}

/** Apply a short weighted moving average without moving the endpoints. */
function smoothPrecipitationPoints(
  points: { x: number; y: number }[],
  passes = 2
): { x: number; y: number }[] {
  let smoothed = points;
  for (let pass = 0; pass < passes; pass++) {
    smoothed = smoothed.map((point, index) => {
      if (index === 0 || index === smoothed.length - 1) return point;
      const previous = smoothed[index - 1]!;
      const next = smoothed[index + 1]!;
      return {
        x: point.x,
        y: (previous.y + point.y * 2 + next.y) / 4,
      };
    });
  }
  return smoothed;
}

/** Add a broad, low-amplitude undulation without changing the endpoints. */
function precipitationUndulationPoints(
  points: { x: number; y: number }[],
  phase: number,
  amplitude = PRECIPITATION_WAVE_UNDULATION_PX,
  minY = 4,
  maxY = 64
): { x: number; y: number }[] {
  const lastIndex = Math.max(points.length - 1, 1);
  return points.map((point, index) => {
    if (index === 0 || index === points.length - 1) {
      return {
        ...point,
        y: Math.max(minY, Math.min(maxY, point.y)),
      };
    }

    const edgeWeight = Math.sin((index / lastIndex) * Math.PI);
    const undulation =
      (Math.sin(index * PRECIPITATION_WAVE_PRIMARY_FREQUENCY + phase) * 0.7 +
        Math.sin(index * PRECIPITATION_WAVE_SECONDARY_FREQUENCY + phase * 0.9) * 0.3) *
      amplitude *
      edgeWeight;
    return {
      ...point,
      y: Math.max(minY, Math.min(maxY, point.y + undulation)),
    };
  });
}

/** Catmull-Rom spline → cubic Bézier path for a smooth, data-faithful wave. */
function precipitationWavePath(
  points: { x: number; y: number }[],
  minY = 0,
  maxY = Number.POSITIVE_INFINITY
): string {
  const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0]!.x.toFixed(1)} ${clampY(points[0]!.y).toFixed(1)}`;

  const path = [`M ${points[0]!.x.toFixed(1)} ${clampY(points[0]!.y).toFixed(1)}`];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);
    path.push(
      `C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)} ${cp2x.toFixed(1)} ${cp2y.toFixed(1)} ${p2.x.toFixed(1)} ${clampY(p2.y).toFixed(1)}`
    );
  }
  return path.join(' ');
}


function getDemoWeatherData(location: string): WeatherData {
  const today = new Date();
  const dayNames = DAYS_SHORT_ARRAY;

  const conditions: WeatherCondition[] = [
    'partly-cloudy',
    'sunny',
    'cloudy',
    'rainy',
    'stormy',
    'snowy',
    'sunny',
  ];

  const highs   = [52, 61, 47, 44, 39, 34, 58];
  const lows    = [38, 45, 36, 31, 27, 22, 40];
  const precips = [78,  0,  0, 86, 97,  2, 20];

  const forecast: ForecastDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(today);
    date.setDate(date.getDate() + i);
    return {
      date,
      dayName:          dayNames[date.getDay()] ?? 'Day',
      high:             highs[i] ?? 55,
      low:              lows[i] ?? 40,
      condition:        conditions[i] ?? 'sunny',
      precipProbability: precips[i] ?? 0,
    };
  });

  const sunrise = new Date(today);
  sunrise.setHours(6, 27, 0, 0);
  const sunset = new Date(today);
  sunset.setHours(19, 48, 0, 0);

  // Demo hourly data: 24 hours starting now
  const hourlyConditions: WeatherCondition[] = [
    'partly-cloudy', 'partly-cloudy', 'cloudy', 'rainy', 'rainy',
    'rainy', 'cloudy', 'cloudy', 'partly-cloudy', 'sunny',
    'sunny', 'sunny', 'partly-cloudy', 'cloudy', 'rainy',
    'rainy', 'cloudy', 'cloudy', 'partly-cloudy', 'partly-cloudy',
    'cloudy', 'cloudy', 'rainy', 'rainy',
  ];
  const hourlyTemps = [
    52, 51, 50, 49, 48, 47, 47, 48, 50, 53,
    55, 57, 57, 56, 54, 52, 51, 50, 49, 48,
    47, 47, 46, 46,
  ];
  const hourlyPrecips = [
    20, 25, 35, 65, 80, 75, 55, 40, 20, 5,
    0, 0, 10, 30, 70, 85, 60, 40, 25, 15,
    20, 30, 60, 75,
  ];
  const hourly: HourlyForecast[] = Array.from({ length: 24 }, (_, i) => {
    const t = new Date(today);
    t.setMinutes(0, 0, 0);
    t.setHours(t.getHours() + i);
    return {
      time: t,
      condition: hourlyConditions[i] ?? 'cloudy',
      temp: hourlyTemps[i] ?? 50,
      feelsLike: (hourlyTemps[i] ?? 50) - 2,
      precipProbability: hourlyPrecips[i] ?? 0,
    };
  });

  // Demo minutely: trace → light rain starting ~20 min in, plateaus, matches screenshot
  const nowSec = Math.floor(Date.now() / 1000);
  const minutely: MinutelyData[] = Array.from({ length: 61 }, (_, i) => {
    let intensity = 0;
    if (i >= 16 && i < 22) {
      intensity = 2.5 * ((i - 16) / 6);   // ramp up to LIGHT
    } else if (i >= 22 && i <= 55) {
      intensity = 2.2 + 0.5 * Math.sin((i - 22) / 8); // plateau near LIGHT
    } else if (i > 55) {
      intensity = 2.5 * ((61 - i) / 6);   // taper off
    }
    return {
      time: nowSec + i * 60,
      // The demo curve is authored in mm/hr; keep the demo's imperial units
      // contract by converting it to inches before it enters WeatherData.
      precipIntensity: parseFloat((intensity / MILLIMETERS_PER_INCH).toFixed(4)),
      precipProbability: intensity > 0 ? 0.8 : 0,
    };
  });

  return {
    location:    location || 'Melrose, MA',
    units: { temperature: 'F', windSpeed: 'mph', precipitation: 'in' },
    current: {
      temperature: 52,
      feelsLike:   48,
      condition:   'partly-cloudy',
      humidity:    62,
      windSpeed:   9,
      uvIndex:     4.8,
      description: 'Partly cloudy',
    },
    forecast,
    hourly,
    minutely,
    sunrise,
    sunset,
    // Synthetic moon fixture: waning gibbous — easy to eyeball in dev.
    moonrise: (() => { const d = new Date(today); d.setHours(20, 14, 0, 0); return d; })(),
    moonset:  (() => { const d = new Date(today); d.setHours(8, 47, 0, 0); d.setDate(d.getDate() + 1); return d; })(),
    moonPhase: 0.62,
    moonIllumination: 0.78,
    moonPhaseName: 'Waning Gibbous',
    // Default to the same Chicago coords used by the server providers so
    // suncalc can plot real altitude curves in demo mode.
    lat: 41.8781,
    lon: -87.6298,
    lastUpdated: new Date(),
  };
}
