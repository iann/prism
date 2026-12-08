/**
 * POST /api/displays/heartbeat
 *
 * A named screen says it is still on, so Settings > Screens can show
 * "online 2 min ago" (#690). The signed display cookie is the only credential:
 * all a caller can do is touch the timestamp of the screen it already is.
 *
 * Writes at most once a minute per screen, however often it is called. A
 * screen whose row was removed is told so, and its cookies are cleared, so it
 * goes back to being an unnamed browser and stops calling.
 *
 * REQUEST BODY (optional): { width: number, height: number }, the screen's
 * size in CSS pixels, kept so a phone editing it can show it at its own size
 * and shape (#1153). Stored with the once-a-minute write, or at once when it
 * changed.
 *
 * RESPONSE: { display: { id, name, settingsUpdatedAt, editing } | null }. The
 * screen compares settingsUpdatedAt with what it last synced to notice an
 * edit made from another device; `editing` is true while another device is
 * editing it, so it can say so.
 */
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { and, eq, isNull, lt, ne, or } from 'drizzle-orm';
import { cleanScreenSide, currentDisplayId, isBeingEdited, setDisplayCookies } from '@/lib/auth/displayIdentity';
import { db } from '@/lib/db/client';
import { displays } from '@/lib/db/schema';
import { APP_VERSION } from '@/lib/constants';
import { appendRumEvent } from '@/lib/rum/store';
import { logError } from '@/lib/utils/logError';

const WRITE_EVERY_MS = 60 * 1000;

/** Mirrors the session cookies: secure only when the request arrived over TLS. */
function requestIsSecure(request: NextRequest): boolean {
  return (
    request.nextUrl.protocol === 'https:' ||
    request.headers.get('x-forwarded-proto') === 'https'
  );
}

export async function POST(request: NextRequest) {
  const id = await currentDisplayId();
  if (!id) return NextResponse.json({ display: null });

  const body = await request.json().catch(() => null);
  const width = cleanScreenSide(body?.width);
  const height = cleanScreenSide(body?.height);

  // Front-end diagnostics from a named screen. These are best-effort and
  // never affect the heartbeat response; the server journal is the record.
  const clientEvent = body?.clientEvent;
  if (clientEvent && typeof clientEvent === 'object') {
    try {
      const event = clientEvent as Record<string, unknown>;
      const metrics = event.metrics && typeof event.metrics === 'object'
        ? JSON.stringify(event.metrics).slice(0, 2000)
        : null;
      console.error('[client-monitor]', JSON.stringify({
        at: typeof event.at === 'string' ? event.at.slice(0, 40) : new Date().toISOString(),
        type: String(event.type ?? 'unknown').slice(0, 64),
        message: String(event.message ?? '').slice(0, 500),
        metrics,
        path: typeof event.path === 'string' ? event.path.slice(0, 200) : null,
        displayId: id,
        version: APP_VERSION,
      }));
      await appendRumEvent({
        at: typeof event.at === 'string' ? event.at.slice(0, 40) : new Date().toISOString(),
        kind: 'client',
        name: String(event.type ?? 'unknown').slice(0, 64),
        message: typeof event.message === 'string' ? event.message.slice(0, 500) : undefined,
        path: typeof event.path === 'string' ? event.path.slice(0, 200) : undefined,
        metrics: event.metrics && typeof event.metrics === 'object'
          ? event.metrics as Record<string, unknown>
          : undefined,
        displayId: id,
        version: APP_VERSION,
      });
    } catch {
      // A malformed diagnostic must never break the heartbeat.
    }
  }

  // Web Vitals from the named screen's browser. Stored in the same capped
  // ring buffer; the Settings > About health card reads it.
  const rumEvent = body?.rumEvent;
  if (rumEvent && typeof rumEvent === 'object') {
    try {
      const event = rumEvent as Record<string, unknown>;
      await appendRumEvent({
        at: typeof event.at === 'string' ? event.at.slice(0, 40) : new Date().toISOString(),
        kind: 'vital',
        name: String(event.name ?? 'unknown').slice(0, 64),
        value: typeof event.value === 'number' ? event.value : undefined,
        rating: typeof event.rating === 'string' ? event.rating : undefined,
        path: typeof event.path === 'string' ? event.path.slice(0, 200) : undefined,
        sessionId: typeof event.sessionId === 'string' ? event.sessionId.slice(0, 64) : undefined,
        metrics: event.metrics && typeof event.metrics === 'object'
          ? event.metrics as Record<string, unknown>
          : undefined,
        displayId: id,
        version: APP_VERSION,
      });
    } catch (error) {
      console.error('[client-monitor] rum store failed:', error);
    }
  }
  const size = width && height ? { screenWidth: width, screenHeight: height } : null;

  try {
    const now = new Date();
    const stale = or(isNull(displays.lastSeenAt), lt(displays.lastSeenAt, new Date(now.getTime() - WRITE_EVERY_MS)));
    await db
      .update(displays)
      .set({ lastSeenAt: now, ...(size ?? {}) })
      .where(and(
        eq(displays.id, id),
        size
          ? or(stale, isNull(displays.screenWidth), ne(displays.screenWidth, size.screenWidth), ne(displays.screenHeight, size.screenHeight))
          : stale,
      ));
    const [row] = await db.select().from(displays).where(eq(displays.id, id));
    if (!row) {
      setDisplayCookies(await cookies(), null, requestIsSecure(request));
      return NextResponse.json({ display: null });
    }
    return NextResponse.json({
      display: {
        id: row.id,
        name: row.name,
        settingsUpdatedAt: row.settingsUpdatedAt?.toISOString() ?? null,
        editing: isBeingEdited(row.editingAt ?? null, now.getTime()),
      },
    });
  } catch (error) {
    logError('Display heartbeat failed:', error);
    return NextResponse.json({ error: 'Heartbeat failed' }, { status: 500 });
  }
}
