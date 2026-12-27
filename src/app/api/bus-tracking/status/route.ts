import { NextResponse } from 'next/server';
import { screenOrPerson } from '@/lib/auth/everydayAuth';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { busRoutes } from '@/lib/db/schema';
import { getCached } from '@/lib/cache/redis';
import { getRedisClient } from '@/lib/cache/getRedisClient';
import { predictArrival } from '@/lib/services/bus-arrival-predictor';
import { isGmailConnected, syncBusEmails } from '@/lib/services/bus-tracking-sync';
import { logError } from '@/lib/utils/logError';

/**
 * Fire-and-forget: sync Gmail emails at most once per client poll window.
 * The Redis key is a short cooldown, not an in-flight-only mutex, so several
 * displays polling at once (or a 5-second active-tracking poll) cannot each
 * trigger a Gmail list + message pass. Five seconds preserves the previous
 * ~5s freshness during active tracking; the status poll itself is cached for
 * five seconds as well.
 */
const SYNC_COOLDOWN_SECONDS = 5;

async function triggerSyncIfNeeded() {
  const client = await getRedisClient();
  if (client) {
    // NX = only set if absent; EX = cooldown and crash safety TTL. Do not
    // delete on completion: the next allowed sync is one cooldown later.
    const acquired = await client.set('bus:sync-cooldown', '1', { NX: true, EX: SYNC_COOLDOWN_SECONDS });
    if (!acquired) return; // another sync ran recently or is in progress
  }
  const result = await syncBusEmails({ onlyWhenActive: true });
  if (result.skippedReasons.length > 0) {
    // Count only. Each reason quotes an email subject, which names a child and
    // a school; the reasons themselves still reach the family's own UI.
    console.warn(`Bus sync: ${result.skippedReasons.length} email(s) skipped`);
  }
}

export async function GET() {
  // Like the live bus: a signed-in person or one of this install's screens,
  // not any browser (#1222).
  const auth = await screenOrPerson();
  if (!auth) {
    return NextResponse.json({ routes: [], connected: false });
  }

  // Trigger background email sync (debounced, non-blocking)
  triggerSyncIfNeeded().catch(err =>
    console.error('Background bus sync failed:', err instanceof Error ? err.message : err)
  );

  try {
    const data = await getCached('bus:status', async () => {
      const routes = await db.select().from(busRoutes).where(eq(busRoutes.enabled, true));
      const connected = await isGmailConnected();

      const routesWithStatus = await Promise.all(
        routes.map(async (route) => {
          const prediction = await predictArrival(route.id);
          return {
            id: route.id,
            label: route.label,
            studentName: route.studentName,
            direction: route.direction,
            scheduledTime: route.scheduledTime,
            activeDays: route.activeDays,
            checkpoints: route.checkpoints,
            stopName: route.stopName,
            schoolName: route.schoolName,
            walkMinutes: route.walkMinutes,
            prediction,
          };
        })
      );

      return { routes: routesWithStatus, connected };
    }, 5); // 5s cache — matches fastest polling interval during active tracking

    return NextResponse.json(data);
  } catch (error) {
    logError('Failed to get bus status:', error);
    return NextResponse.json({ error: 'Failed to get bus status' }, { status: 500 });
  }
}
