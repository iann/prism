'use client';

import * as React from 'react';
import { X } from 'lucide-react';
import type { WeatherData } from './WeatherWidget';
import { hasPrecipitationInRadarWindow } from '@/lib/weather/precipitation';
import { buildWindyEmbedUrl } from '@/lib/weather/windy';
import { useDisplayIdle } from '@/lib/hooks/useDisplayIdle';
import { FLOATING_CARD_SIZE } from '@/components/dashboard/floatingCardSize';

export type WeatherRadarWidgetProps = {
  data?: WeatherData | null;
  /** Retained for callers from the pre-stack API; positioning is stack-owned. */
  bottomOffset?: number;
};

const RADAR_DISMISSED_UNTIL_KEY = 'prism:weather-radar-dismissed-until';
const RADAR_FORCE_KEY = 'prism:weather-radar-force';
const RADAR_DISMISS_DURATION_MS = 2 * 60 * 60 * 1000;

/**
 * Test/diagnostic override: `?radar=1` forces the radar on even when the
 * weather window has no precipitation, and `?radar=0` clears it. The choice
 * is persisted so it survives dashboard navigation and browser restarts.
 */
function readRadarForce(): boolean {
  if (typeof window === 'undefined') return false;

  try {
    const query = new URLSearchParams(window.location.search).get('radar');
    if (query === '1') {
      localStorage.setItem(RADAR_FORCE_KEY, '1');
      localStorage.removeItem(RADAR_DISMISSED_UNTIL_KEY);
      return true;
    }
    if (query === '0') {
      localStorage.removeItem(RADAR_FORCE_KEY);
      return false;
    }
    return localStorage.getItem(RADAR_FORCE_KEY) === '1';
  } catch {
    return false;
  }
}

function readRadarDismissedUntil(): number | null {
  if (typeof window === 'undefined') return null;

  try {
    const stored = localStorage.getItem(RADAR_DISMISSED_UNTIL_KEY);
    if (!stored) return null;

    const dismissedUntil = Number(stored);
    if (Number.isFinite(dismissedUntil) && dismissedUntil > Date.now()) {
      return dismissedUntil;
    }

    localStorage.removeItem(RADAR_DISMISSED_UNTIL_KEY);
  } catch {
    // Storage can be unavailable in private or restricted browsing modes.
  }

  return null;
}

function hasCoordinates(data: WeatherData): data is WeatherData & { lat: number; lon: number } {
  return Number.isFinite(data.lat) && Number.isFinite(data.lon);
}

/** Conditionally surfaces a Windy map over the dashboard when precipitation is nearby. */
export const WeatherRadarWidget = React.memo(function WeatherRadarWidget({
  data,
}: WeatherRadarWidgetProps) {
  const [dismissalReady, setDismissalReady] = React.useState(false);
  const [dismissedUntil, setDismissedUntil] = React.useState<number | null>(null);
  const [forceRadar, setForceRadar] = React.useState(false);
  const displayIdle = useDisplayIdle();

  React.useEffect(() => {
    const force = readRadarForce();
    setForceRadar(force);
    setDismissedUntil(force ? null : readRadarDismissedUntil());
    setDismissalReady(true);
  }, []);

  React.useEffect(() => {
    if (dismissedUntil === null) return;

    const remainingMs = dismissedUntil - Date.now();
    if (remainingMs <= 0) {
      setDismissedUntil(null);
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setDismissedUntil(null);
      try {
        if (Number(localStorage.getItem(RADAR_DISMISSED_UNTIL_KEY)) === dismissedUntil) {
          localStorage.removeItem(RADAR_DISMISSED_UNTIL_KEY);
        }
      } catch {
        // Storage can be unavailable in private or restricted browsing modes.
      }
    }, remainingMs);

    return () => window.clearTimeout(timeoutId);
  }, [dismissedUntil]);

  const dismissRadar = React.useCallback(() => {
    const nextDismissedUntil = Date.now() + RADAR_DISMISS_DURATION_MS;
    try {
      localStorage.setItem(RADAR_DISMISSED_UNTIL_KEY, String(nextDismissedUntil));
    } catch {
      // Keep the current session dismissed even if persistent storage fails.
    }
    setDismissedUntil(nextDismissedUntil);
  }, []);

  // The screensaver is an opaque overlay on top of the dashboard. Keeping
  // the Windy iframe alive underneath keeps SwiftShader rendering radar
  // frames on the wall display for as long as the screen is idle.
  if (!dismissalReady || dismissedUntil !== null || displayIdle) return null;
  if (!data || !hasCoordinates(data)) return null;
  if (!forceRadar && !hasPrecipitationInRadarWindow(data)) return null;

  return (
    <div
      className={`relative z-[10000] ${FLOATING_CARD_SIZE} min-w-0 overflow-hidden rounded-xl`}
      data-testid="weather-radar-widget"
    >
      <div className="h-full min-h-0 w-full overflow-clip" data-testid="weather-radar-map">
        <iframe
          title="Windy precipitation map"
          src={buildWindyEmbedUrl(data.lat, data.lon)}
          className="block h-full w-full flex-none border-0"
          loading="lazy"
          allowFullScreen
        />
      </div>
      <button
        type="button"
        aria-label="Close weather radar"
        title="Hide weather radar for 2 hours"
        onClick={dismissRadar}
        className="absolute right-2 top-2 z-10 flex h-12 w-12 items-center justify-center bg-transparent text-white drop-shadow-lg transition-opacity hover:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
        data-testid="weather-radar-dismiss"
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  );
});
