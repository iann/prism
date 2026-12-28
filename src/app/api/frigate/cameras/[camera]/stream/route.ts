import { NextRequest, NextResponse } from 'next/server';
import { screenOrPerson } from '@/lib/auth/everydayAuth';
import {
  getFrigateConfig,
  isFrigateCameraAllowed,
  FRIGATE_CAMERA_PATTERN,
} from '@/lib/frigate/config';
import { openFrigateFrameStream, FrigateClientError } from '@/lib/frigate/client';
import { logError } from '@/lib/utils/logError';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export async function GET(
  request: NextRequest,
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
    const stream = await openFrigateFrameStream(config, camera, request.signal);
    return new NextResponse(stream.body, {
      status: 200,
      headers: {
        'Content-Type': stream.contentType,
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (error) {
    if (!(error instanceof FrigateClientError)) {
      logError('Error opening Frigate camera stream:', error);
    }
    return NextResponse.json(
      { error: 'Camera feed unavailable' },
      { status: 502, headers: NO_STORE }
    );
  }
}
