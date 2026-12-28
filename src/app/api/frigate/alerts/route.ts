import { NextResponse } from 'next/server';
import { screenOrPerson } from '@/lib/auth/everydayAuth';
import { getFrigateConfig } from '@/lib/frigate/config';
import { getActiveAlerts } from '@/lib/frigate/alerts';
import { logError } from '@/lib/utils/logError';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const;

export async function GET() {
  // Only a signed-in person or one of this install's own screens (named or
  // trusted) may see camera alerts. Unnamed browser tabs stay locked out.
  const auth = await screenOrPerson();
  if (!auth) {
    return NextResponse.json(
      { error: 'Authentication required' },
      { status: 401, headers: NO_STORE }
    );
  }
  try {
    const config = await getFrigateConfig();
    if (!config || !config.enabled) {
      return NextResponse.json({ alerts: [] }, { headers: NO_STORE });
    }
    const alerts = await getActiveAlerts(config);
    return NextResponse.json({ alerts }, { headers: NO_STORE });
  } catch (error) {
    logError('Error fetching Frigate alerts:', error);
    return NextResponse.json(
      { error: 'Failed to fetch camera alerts' },
      { status: 500, headers: NO_STORE }
    );
  }
}
