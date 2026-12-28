'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { sortFrigateAlerts, type FrigateAlert } from '@/lib/frigate/types';

const POLL_MS = 2_000;
const UNAUTHORIZED_RETRY_MS = 15_000;
const ERROR_RETRY_MS = 5_000;
const CLOCK_MS = 1_000;

export type UseFrigateAlertsResult = {
  alerts: FrigateAlert[];
  dismiss: (id: string) => void;
};

/**
 * Poll Prism's Frigate alert route while the camera overlay is allowed to
 * show. Unlike the ordinary dashboard polling hooks this deliberately keeps
 * running while the screensaver is up: a doorbell ring or detection is
 * exactly when the screen is most likely to be idle.
 */
export function useFrigateAlerts(enabled: boolean): UseFrigateAlertsResult {
  const [rawAlerts, setRawAlerts] = useState<FrigateAlert[]>([]);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let delay = POLL_MS;

    const poll = async () => {
      try {
        const response = await fetch('/api/frigate/alerts', { cache: 'no-store' });
        if (response.status === 401) {
          delay = UNAUTHORIZED_RETRY_MS;
          if (!cancelled) setRawAlerts([]);
        } else if (response.ok) {
          const body = (await response.json().catch(() => null)) as { alerts?: unknown } | null;
          if (!cancelled) {
            const incoming = body && Array.isArray(body.alerts) ? body.alerts : [];
            setRawAlerts(
              incoming.filter(
                (item): item is FrigateAlert =>
                  !!item &&
                  typeof item === 'object' &&
                  typeof (item as FrigateAlert).id === 'string' &&
                  typeof (item as FrigateAlert).camera === 'string' &&
                  typeof (item as FrigateAlert).expiresAt === 'string'
              )
            );
            setNow(Date.now());
          }
          delay = POLL_MS;
        } else {
          delay = ERROR_RETRY_MS;
        }
      } catch {
        delay = ERROR_RETRY_MS;
      }
      if (!cancelled) timer = setTimeout(() => void poll(), delay);
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [enabled]);

  const dismiss = useCallback((id: string) => {
    setDismissed((previous) => {
      const next = new Set(previous);
      next.add(id);
      return next;
    });
  }, []);

  const alerts = useMemo(() => {
    if (!enabled) return [];
    const visible = rawAlerts.filter(
      (alert) => Date.parse(alert.expiresAt) > now && !dismissed.has(alert.id)
    );
    return sortFrigateAlerts(visible);
  }, [enabled, rawAlerts, dismissed, now]);

  return { alerts, dismiss };
}
