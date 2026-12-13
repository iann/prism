'use client';

import { useFetch } from './useFetch';
import type { WeatherData } from '@/components/widgets/WeatherWidget';

interface UseWeatherOptions {
  location?: string;
  refreshInterval?: number;
  refreshOffsetMs?: number;
  enabled?: boolean;
}

const WEATHER_REFRESH_INTERVAL_MS = 60 * 1000;

/** The API response with its date strings turned back into Dates. */
export function transformWeather(json: unknown): WeatherData {
  const raw = json as {
    lastUpdated: string;
    forecast: Array<{
      date: string;
      dayName: string;
      high: number;
      low: number;
      condition: string;
    }>;
    hourly?: Array<{ time: string; condition: string; temp: number }>;
    alerts?: Array<{
      start?: string;
      end?: string;
      summary?: string;
      summaryFailed?: boolean;
    }>;
    sunrise?: string;
    sunset?: string;
    moonrise?: string;
    moonset?: string;
    eclipse?: { begin: string; peak: string; end: string };
    [key: string]: unknown;
  };
  return {
    ...raw,
    lastUpdated: new Date(raw.lastUpdated),
    forecast: raw.forecast.map((day) => ({
      ...day,
      date: new Date(day.date),
    })),
    hourly: raw.hourly?.map((h) => ({
      ...h,
      time: new Date(h.time),
    })),
    alerts: raw.alerts?.map((alert) => ({
      ...alert,
      start: alert.start ? new Date(alert.start) : undefined,
      end: alert.end ? new Date(alert.end) : undefined,
    })),
    sunrise: raw.sunrise ? new Date(raw.sunrise) : undefined,
    sunset: raw.sunset ? new Date(raw.sunset) : undefined,
    moonrise: raw.moonrise ? new Date(raw.moonrise) : undefined,
    moonset: raw.moonset ? new Date(raw.moonset) : undefined,
    eclipse: raw.eclipse
      ? {
          ...raw.eclipse,
          begin: new Date(raw.eclipse.begin),
          peak: new Date(raw.eclipse.peak),
          end: new Date(raw.eclipse.end),
        }
      : undefined,
  } as unknown as WeatherData;
}

export function useWeather(options: UseWeatherOptions = {}) {
  const {
    location,
    refreshInterval = WEATHER_REFRESH_INTERVAL_MS,
    refreshOffsetMs,
    enabled,
  } = options;

  const url = location ? `/api/weather?location=${encodeURIComponent(location)}` : '/api/weather';

  const { data, loading, error, refresh } = useFetch<WeatherData | null>({
    url,
    initialData: null,
    transform: transformWeather,
    refreshInterval,
    refreshOffsetMs,
    label: 'weather',
    // Weather stays on its one-minute cadence even in Performance Mode so
    // local AirGradient readings stay current on the wall.
    respectPerformanceMode: false,
    enabled,
  });

  return { data, loading, error, refresh };
}
