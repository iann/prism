import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireRole } from '@/lib/auth';
import {
  getFrigateConfig,
  validateFrigateConnectionInput,
  FrigateConfigError,
} from '@/lib/frigate/config';
import { FrigateClientError, testFrigateConnection } from '@/lib/frigate/client';
import { logError } from '@/lib/utils/logError';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const;

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const forbidden = requireRole(auth, 'canModifySettings');
  if (forbidden) return forbidden;

  try {
    const body = await request.json().catch(() => null);
    const input = validateFrigateConnectionInput(body);
    const existing = await getFrigateConfig();
    const candidate = {
      ...input,
      password: input.password || existing?.password || '',
    };
    const result = await testFrigateConnection(candidate);
    return NextResponse.json(
      { success: true, version: result.version, cameras: result.cameras },
      { headers: NO_STORE }
    );
  } catch (error) {
    if (error instanceof FrigateConfigError) {
      return NextResponse.json({ error: error.message }, { status: 400, headers: NO_STORE });
    }
    if (error instanceof FrigateClientError) {
      const status = error.code === 'auth' ? 401 : error.code === 'invalid' ? 400 : 502;
      return NextResponse.json({ error: error.message }, { status, headers: NO_STORE });
    }
    logError('Frigate connection test failed:', error);
    return NextResponse.json(
      { error: 'Unable to reach Frigate.' },
      { status: 502, headers: NO_STORE }
    );
  }
}
