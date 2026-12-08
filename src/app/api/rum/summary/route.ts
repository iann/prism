import { NextResponse } from 'next/server';
import { requireAuth, requireRole } from '@/lib/auth';
import { readRumEvents } from '@/lib/rum/store';
import { summarizeRum } from '@/lib/rum/summary';
import { logError } from '@/lib/utils/logError';

export const dynamic = 'force-dynamic';

/** Parent-only summary for the Settings > About dashboard health card. */
export async function GET() {
  const authResult = await requireAuth();
  if (authResult instanceof NextResponse) return authResult;

  const forbidden = requireRole(authResult, 'canModifySettings');
  if (forbidden) return forbidden;

  try {
    return NextResponse.json(summarizeRum(await readRumEvents()));
  } catch (error) {
    logError('RUM summary failed:', error);
    return NextResponse.json({ error: 'Failed to read RUM summary' }, { status: 500 });
  }
}
