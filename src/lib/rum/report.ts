import { isNamedScreen } from '@/lib/displays/namedScreen';

const SESSION_KEY = 'prism:rum-session';

/**
 * A random id that also works on a plain-http wall screen.
 *
 * `crypto.randomUUID` only exists in a secure context, and the Kitchen kiosk
 * loads Prism over `http://10.0.1.105:3000`; `crypto.getRandomValues` is
 * available there. Falls back to time/random so RUM never throws.
 */
export function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6]! & 0x0f) | 0x40;
      bytes[8] = (bytes[8]! & 0x3f) | 0x80;
      const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  } catch {
    // Fall through to the timestamp fallback.
  }
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function sessionId(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const id = randomId();
    sessionStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    // Private mode or storage disabled: still report, just without a stable id.
    return randomId();
  }
}

export type RumVital = {
  kind: 'vital';
  name: string;
  value: number;
  rating?: string;
  metrics?: Record<string, unknown>;
};

/** Send one body to the display heartbeat. Best-effort; never throws. */
function send(body: string): void {
  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon('/api/displays/heartbeat', blob)) return;
    }

    void fetch('/api/displays/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {
      // RUM is best-effort; never affect the dashboard.
    });
  } catch {
    // RUM is best-effort; never affect the dashboard.
  }
}

/**
 * Send one browser RUM event through the display heartbeat. Only named wall
 * screens report; the heartbeat route has the display credential and logs the
 * event into the capped RUM ring buffer.
 */
export function reportRum(event: RumVital): void {
  if (typeof window === 'undefined' || !isNamedScreen()) return;

  try {
    send(
      JSON.stringify({
        width: window.innerWidth,
        height: window.innerHeight,
        rumEvent: {
          ...event,
          path: window.location.pathname,
          at: new Date().toISOString(),
          sessionId: sessionId(),
        },
      }),
    );
  } catch {
    // RUM is best-effort; never affect the dashboard.
  }
}

/**
 * Report a client event (for example a chunk that failed to load) even though
 * it was caught by an error boundary and never reached window.onerror.
 */
export function reportRumClient(
  type: string,
  message: string,
  metrics: Record<string, unknown> = {},
): void {
  if (typeof window === 'undefined' || !isNamedScreen()) return;

  try {
    send(
      JSON.stringify({
        width: window.innerWidth,
        height: window.innerHeight,
        clientEvent: {
          type,
          message: message.slice(0, 500),
          metrics,
          path: window.location.pathname,
          at: new Date().toISOString(),
        },
      }),
    );
  } catch {
    // RUM is best-effort; never affect the dashboard.
  }
}
