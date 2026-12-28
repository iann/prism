import { NextRequest, NextResponse } from 'next/server';
import { screenOrPerson } from '@/lib/auth/everydayAuth';
import {
  getFrigateConfig,
  isFrigateCameraAllowed,
  FRIGATE_CAMERA_PATTERN,
} from '@/lib/frigate/config';
import { fetchFrigateFrame, FrigateClientError } from '@/lib/frigate/client';
import { logError } from '@/lib/utils/logError';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0' } as const;

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ camera: string }> }
) {
  const auth = await screenOrPerson();
  if (!auth) {
    return NextResponse.json(
      { error: 'Authentication required' },
      { status: 401, headers: NO_STORE }
    );
  }
  const { camera } = await params;
  if (!FRIGATE_CAMERA_PATTERN.test(camera)) {
    return NextResponse.json({ error: 'Camera not found' }, { status: 404, headers: NO_STORE });
  }
  try {
    const config = await getFrigateConfig();
    if (!config || !config.enabled || !isFrigateCameraAllowed(config, camera)) {
      return NextResponse.json({ error: 'Camera not found' }, { status: 404, headers: NO_STORE });
    }
    const frame = await fetchFrigateFrame(config, camera);
    return new NextResponse(Buffer.from(frame.bytes), {
      status: 200,
      headers: {
        'Content-Type': frame.contentType,
        'Content-Length': String(frame.bytes.byteLength),
        'Cache-Control': 'private, no-store, max-age=0',
      },
    });
  } catch (error) {
    if (!(error instanceof FrigateClientError)) {
      logError('Error fetching Frigate camera frame:', error);
    }
    return NextResponse.json(
      { error: 'Camera feed unavailable' },
      { status: 502, headers: NO_STORE }
    );
  }
}
