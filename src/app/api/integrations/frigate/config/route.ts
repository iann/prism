import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireRole } from '@/lib/auth';
import {
  deleteFrigateConfig,
  getFrigateConfig,
  newDoorbellToken,
  saveFrigateConfig,
  toPublicFrigateStatus,
  validateFrigateConfigInput,
  FrigateConfigError,
} from '@/lib/frigate/config';
import {
  clearFrigateTokenCache,
  FrigateClientError,
  testFrigateConnection,
} from '@/lib/frigate/client';
import { resetFrigateRuntimeState } from '@/lib/frigate/alerts';
import { logError } from '@/lib/utils/logError';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const;

async function requireSettingsWriter(): Promise<NextResponse | null> {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  return requireRole(auth, 'canModifySettings');
}

function failureResponse(error: unknown): NextResponse {
  if (error instanceof FrigateConfigError) {
    return NextResponse.json({ error: error.message }, { status: 400, headers: NO_STORE });
  }
  if (error instanceof FrigateClientError) {
    const status =
      error.code === 'auth' ? 401 : error.code === 'invalid' ? 400 : 502;
    return NextResponse.json({ error: error.message }, { status, headers: NO_STORE });
  }
  logError('Frigate config request failed:', error);
  return NextResponse.json(
    { error: 'Unable to reach Frigate.' },
    { status: 502, headers: NO_STORE }
  );
}

export async function GET() {
  const forbidden = await requireSettingsWriter();
  if (forbidden) return forbidden;
  try {
    return NextResponse.json(toPublicFrigateStatus(await getFrigateConfig()), {
      headers: NO_STORE,
    });
  } catch (error) {
    logError('Error loading Frigate configuration:', error);
    return NextResponse.json(
      { error: 'Failed to load Frigate configuration' },
      { status: 500, headers: NO_STORE }
    );
  }
}

export async function POST(request: NextRequest) {
  const forbidden = await requireSettingsWriter();
  if (forbidden) return forbidden;

  try {
    const body = await request.json().catch(() => null);
    const input = validateFrigateConfigInput(body);
    const existing = await getFrigateConfig();
    const password = input.password || existing?.password || '';
    const candidate = {
      baseUrl: input.baseUrl,
      username: input.username,
      password,
      enabled: input.enabled,
      cameras: input.cameras,
      availableCameras: existing?.availableCameras ?? [],
      doorbellToken: existing?.doorbellToken || newDoorbellToken(),
    };

    let discoveredCameras = existing?.availableCameras ?? [];
    try {
      const connection = await testFrigateConnection(candidate);
      discoveredCameras = connection.cameras;
    } catch (error) {
      // Turning alerts off while Frigate is unreachable should still be possible.
      if (input.enabled || !existing) throw error;
      if (error instanceof FrigateClientError && error.code === 'auth') throw error;
    }

    if (discoveredCameras.length > 0) {
      const available = new Set(discoveredCameras);
      const unknown = input.cameras.find((camera) => !available.has(camera));
      if (unknown) {
        return NextResponse.json(
          { error: `Frigate has no camera named "${unknown}".` },
          { status: 400, headers: NO_STORE }
        );
      }
    } else if (input.cameras.length > 0) {
      return NextResponse.json(
        { error: 'Discover Frigate cameras before choosing them.' },
        { status: 400, headers: NO_STORE }
      );
    }

    const saved = {
      ...candidate,
      availableCameras: discoveredCameras,
    };
    await saveFrigateConfig(saved);
    clearFrigateTokenCache();
    resetFrigateRuntimeState();
    return NextResponse.json(
      { success: true, ...toPublicFrigateStatus(saved) },
      { headers: NO_STORE }
    );
  } catch (error) {
    return failureResponse(error);
  }
}

export async function DELETE() {
  const forbidden = await requireSettingsWriter();
  if (forbidden) return forbidden;
  try {
    await deleteFrigateConfig();
    clearFrigateTokenCache();
    resetFrigateRuntimeState();
    return NextResponse.json({ success: true }, { headers: NO_STORE });
  } catch (error) {
    logError('Error deleting Frigate configuration:', error);
    return NextResponse.json(
      { error: 'Failed to disconnect Frigate' },
      { status: 500, headers: NO_STORE }
    );
  }
}
