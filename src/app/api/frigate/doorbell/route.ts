import { NextRequest, NextResponse } from 'next/server';
import {
  getFrigateConfig,
  isFrigateCameraAllowed,
  validateFrigateCameraName,
  verifyDoorbellToken,
  FrigateConfigError,
} from '@/lib/frigate/config';
import { triggerDoorbell } from '@/lib/frigate/alerts';
import { logError } from '@/lib/utils/logError';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const;
const MAX_BODY_BYTES = 1024;

function bearerToken(request: NextRequest): string | null {
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

/**
 * Doorbell relay webhook. The Homebridge doorbell relay posts
 * `{ "camera": "front_door" }` with the integration's bearer token when a
 * physical doorbell is pressed.
 */
export async function POST(request: NextRequest) {
  let body: { camera?: unknown };
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: 'Request body is too large' }, { status: 413, headers: NO_STORE });
    }
    const parsed: unknown = JSON.parse(raw);
    body = parsed && typeof parsed === 'object' ? (parsed as { camera?: unknown }) : {};
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers: NO_STORE });
  }

  let camera: string;
  try {
    camera = validateFrigateCameraName(body.camera);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof FrigateConfigError ? error.message : 'Invalid camera' },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    const config = await getFrigateConfig();
    if (!config || !config.enabled) {
      return NextResponse.json({ error: 'Frigate alerts are not enabled' }, { status: 404, headers: NO_STORE });
    }
    if (!verifyDoorbellToken(config, bearerToken(request))) {
      return NextResponse.json({ error: 'Invalid doorbell token' }, { status: 401, headers: NO_STORE });
    }
    if (!isFrigateCameraAllowed(config, camera)) {
      return NextResponse.json({ error: 'Unknown camera' }, { status: 404, headers: NO_STORE });
    }
    const alert = triggerDoorbell(config, camera);
    if (!alert) {
      return NextResponse.json({ error: 'Doorbell alert not recorded' }, { status: 404, headers: NO_STORE });
    }
    return NextResponse.json({ success: true, alert }, { status: 202, headers: NO_STORE });
  } catch (error) {
    logError('Error recording Frigate doorbell:', error);
    return NextResponse.json(
      { error: 'Failed to record doorbell' },
      { status: 500, headers: NO_STORE }
    );
  }
}
