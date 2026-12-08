import { isNamedScreen } from '@/lib/displays/namedScreen';

const SESSION_KEY = 'prism:rum-session';

function sessionId(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const id = crypto.randomUUID();
    sessionStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

export type RumVital = {
  kind: 'vital';
  name: string;
  value: number;
  rating?: string;
  metrics?: Record<string, unknown>;
};

/**
 * Send one browser RUM event through the display heartbeat. Only named wall
 * screens report; the heartbeat route has the display credential and logs the
 * event into the capped RUM ring buffer.
 */
export function reportRum(event: RumVital): void {
  if (typeof window === 'undefined' || !isNamedScreen()) return;

  const body = JSON.stringify({
    width: window.innerWidth,
    height: window.innerHeight,
    rumEvent: {
      ...event,
      path: window.location.pathname,
      at: new Date().toISOString(),
      sessionId: sessionId(),
    },
  });

  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon('/api/displays/heartbeat', blob)) return;
    }
  } catch {
    // Fall through to fetch.
  }

  void fetch('/api/displays/heartbeat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  }).catch(() => {
    // RUM is best-effort; never affect the dashboard.
  });
}
