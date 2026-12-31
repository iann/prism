import { createHash } from 'node:crypto';
import { normalizeFrigateBaseUrl, FRIGATE_CAMERA_PATTERN, FRIGATE_FETCH_OPTIONS } from './config';
import { safeFetch } from '@/lib/utils/safeFetch';

export type FrigateClientErrorCode = 'auth' | 'invalid' | 'unreachable' | 'upstream';

export class FrigateClientError extends Error {
  readonly code: FrigateClientErrorCode;
  readonly status?: number;

  constructor(code: FrigateClientErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'FrigateClientError';
    this.code = code;
    this.status = status;
  }
}

type CachedToken = { token: string; expiresAt: number };

type GlobalWithFrigateTokens = typeof globalThis & {
  __prismFrigateTokens?: Map<string, CachedToken>;
};

const TOKEN_REFRESH_MARGIN_MS = 60_000;
const DEFAULT_TOKEN_LIFETIME_MS = 10 * 60_000;
const MAX_FRAME_BYTES = 4 * 1024 * 1024;
const FRAME_HEIGHT = 480;
const FRAME_QUALITY = 75;
/**
 * Frigate's MJPEG feed is meant for short-lived views like these alert cards,
 * not a wall display's permanent stream. Match the cameras' native 15 fps so
 * the Kitchen alert card is not capped below the stream; Frigate serves it on
 * demand at 480p to keep the transient main-process load bounded.
 */
const FRAME_STREAM_FPS = 15;

function tokenCache(): Map<string, CachedToken> {
  const g = globalThis as GlobalWithFrigateTokens;
  if (!g.__prismFrigateTokens) g.__prismFrigateTokens = new Map();
  return g.__prismFrigateTokens;
}

function tokenCacheKey(config: { baseUrl: string; username: string; password: string }): string {
  return createHash('sha256')
    .update(`${config.baseUrl}\n${config.username}\n${config.password}`)
    .digest('hex');
}

export function clearFrigateTokenCache(): void {
  tokenCache().clear();
}

function decodeJwtExpiry(token: string): number | null {
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as {
      exp?: unknown;
    };
    if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
      return payload.exp * 1000;
    }
  } catch {
    // Opaque token: fall back to a conservative lifetime.
  }
  return null;
}

function cookieToken(response: Response): string | null {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const cookies =
    typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie()
      : [headers.get('set-cookie') ?? ''];
  for (const cookie of cookies) {
    if (!cookie) continue;
    const first = cookie.split(';')[0] ?? '';
    const eq = first.indexOf('=');
    if (eq <= 0) continue;
    const name = first.slice(0, eq).trim();
    let value = first.slice(eq + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      // Keep the raw value.
    }
    if (
      name === 'frigate_token' ||
      /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)
    ) {
      return value;
    }
  }
  return null;
}

async function login(config: {
  baseUrl: string;
  username: string;
  password: string;
}): Promise<CachedToken | null> {
  let response: Response;
  try {
    response = await safeFetch(
      `${config.baseUrl}/api/login`,
      {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: config.username, password: config.password }),
      },
      FRIGATE_FETCH_OPTIONS
    );
  } catch (error) {
    throw new FrigateClientError(
      'unreachable',
      error instanceof Error ? `Could not reach Frigate: ${error.message}` : 'Could not reach Frigate.'
    );
  }

  let text = '';
  try {
    text = await response.text();
  } catch {
    // Empty body is normal for Frigate's login response.
  }

  if (!response.ok) {
    if (response.status === 404 && /authentication is disabled/i.test(text)) {
      return null;
    }
    if (response.status === 429) {
      throw new FrigateClientError('auth', 'Frigate rate-limited the login attempt. Try again shortly.', 429);
    }
    if (response.status === 401 || response.status === 403) {
      throw new FrigateClientError('auth', 'Frigate login failed. Check the username and password.', response.status);
    }
    throw new FrigateClientError(
      'upstream',
      `Frigate login failed (HTTP ${response.status}).`,
      response.status
    );
  }

  let token = cookieToken(response);
  if (!token && text) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      for (const key of ['token', 'access_token', 'jwt']) {
        if (typeof parsed[key] === 'string' && parsed[key]) {
          token = parsed[key] as string;
          break;
        }
      }
    } catch {
      // Not JSON.
    }
  }
  if (!token) {
    throw new FrigateClientError('auth', 'Frigate did not return a login token.', response.status);
  }

  const exp = decodeJwtExpiry(token);
  return {
    token,
    expiresAt: exp ?? Date.now() + DEFAULT_TOKEN_LIFETIME_MS,
  };
}

async function getAuthToken(config: {
  baseUrl: string;
  username: string;
  password: string;
}): Promise<string | null> {
  if (!config.username || !config.password) return null;
  const cache = tokenCache();
  const key = tokenCacheKey(config);
  const cached = cache.get(key);
  if (cached && cached.expiresAt - Date.now() > TOKEN_REFRESH_MARGIN_MS) {
    return cached.token;
  }
  cache.delete(key);
  const fresh = await login(config);
  if (!fresh) return null;
  cache.set(key, fresh);
  return fresh.token;
}

/**
 * Fetch a Frigate API path with the cached login token, retrying once after a
 * fresh login when Frigate rejects the token.
 */
export async function frigateFetch(
  config: { baseUrl: string; username: string; password: string },
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  if (!path.startsWith('/') || path.includes('..')) {
    throw new FrigateClientError('invalid', 'Invalid Frigate API path.');
  }
  let baseUrl: string;
  try {
    baseUrl = normalizeFrigateBaseUrl(config.baseUrl);
  } catch (error) {
    throw new FrigateClientError(
      'invalid',
      error instanceof Error ? error.message : 'Invalid Frigate URL.'
    );
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = await getAuthToken(config);
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    let response: Response;
    try {
      response = await safeFetch(`${baseUrl}${path}`, { ...init, headers }, FRIGATE_FETCH_OPTIONS);
    } catch (error) {
      throw new FrigateClientError(
        'unreachable',
        error instanceof Error ? `Could not reach Frigate: ${error.message}` : 'Could not reach Frigate.'
      );
    }
    if ((response.status === 401 || response.status === 403) && token && attempt === 0) {
      tokenCache().delete(tokenCacheKey(config));
      continue;
    }
    return response;
  }
  // Unreachable: the loop either returns or throws.
  throw new FrigateClientError('upstream', 'Frigate request failed.');
}

function errorForResponse(response: Response): FrigateClientError {
  if (response.status === 401 || response.status === 403) {
    return new FrigateClientError(
      'auth',
      'Frigate rejected the request. Check the username and password.',
      response.status
    );
  }
  return new FrigateClientError(
    'upstream',
    `Frigate returned HTTP ${response.status}.`,
    response.status
  );
}

export type FrigateConnectionTest = {
  version: string;
  cameras: string[];
};

export async function testFrigateConnection(config: {
  baseUrl: string;
  username: string;
  password: string;
}): Promise<FrigateConnectionTest> {
  const versionResponse = await frigateFetch(config, '/api/version');
  if (!versionResponse.ok) throw errorForResponse(versionResponse);
  const versionText = (await versionResponse.text()).trim();
  let version = versionText;
  try {
    const parsed: unknown = JSON.parse(versionText);
    if (typeof parsed === 'string') version = parsed;
  } catch {
    // Plain text version.
  }

  const configResponse = await frigateFetch(config, '/api/config');
  if (!configResponse.ok) throw errorForResponse(configResponse);
  let configJson: unknown;
  try {
    configJson = await configResponse.json();
  } catch {
    throw new FrigateClientError('upstream', 'Frigate returned an unreadable config response.');
  }
  const cameraMap =
    configJson && typeof configJson === 'object'
      ? (configJson as Record<string, unknown>).cameras
      : null;
  const cameras =
    cameraMap && typeof cameraMap === 'object'
      ? Object.keys(cameraMap as Record<string, unknown>)
          .filter((name) => FRIGATE_CAMERA_PATTERN.test(name))
          .sort()
      : [];
  if (cameras.length === 0) {
    throw new FrigateClientError('invalid', 'Frigate did not report any cameras.');
  }
  return { version: version || 'unknown', cameras };
}

export async function listFrigateEvents(
  config: { baseUrl: string; username: string; password: string },
  limit = 40
): Promise<unknown[]> {
  const bounded = Math.min(Math.max(Math.round(limit), 1), 100);
  const response = await frigateFetch(
    config,
    `/api/events?limit=${bounded}&sort=date_desc`
  );
  if (!response.ok) throw errorForResponse(response);
  try {
    const body: unknown = await response.json();
    return Array.isArray(body) ? body : [];
  } catch {
    throw new FrigateClientError('upstream', 'Frigate returned an unreadable events response.');
  }
}

export type FrigateFrame = {
  bytes: Uint8Array;
  contentType: string;
};

export type FrigateFrameStream = {
  body: NonNullable<Response['body']>;
  contentType: string;
};

/**
 * Open Frigate's multipart MJPEG feed for a camera. The caller owns the body
 * stream and should cancel it (or abort the signal) when the view closes.
 */
export async function openFrigateFrameStream(
  config: { baseUrl: string; username: string; password: string },
  camera: string,
  signal?: AbortSignal
): Promise<FrigateFrameStream> {
  if (!FRIGATE_CAMERA_PATTERN.test(camera)) {
    throw new FrigateClientError('invalid', 'Invalid Frigate camera name.');
  }
  // Frigate mounts the MJPEG feed at `/api/<camera_name>` (not a
  // `/mjpeg_stream` suffix — that path 404s on 0.18).
  const response = await frigateFetch(
    config,
    `/api/${encodeURIComponent(camera)}?fps=${FRAME_STREAM_FPS}&height=${FRAME_HEIGHT}`,
    signal ? { signal } : {}
  );
  if (!response.ok) throw errorForResponse(response);
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('multipart/x-mixed-replace') || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new FrigateClientError('upstream', 'Frigate did not return an MJPEG stream.');
  }
  return { body: response.body, contentType };
}

export async function fetchFrigateFrame(
  config: { baseUrl: string; username: string; password: string },
  camera: string
): Promise<FrigateFrame> {
  if (!FRIGATE_CAMERA_PATTERN.test(camera)) {
    throw new FrigateClientError('invalid', 'Invalid Frigate camera name.');
  }
  const response = await frigateFetch(
    config,
    `/api/${encodeURIComponent(camera)}/latest.jpg?height=${FRAME_HEIGHT}&quality=${FRAME_QUALITY}&store=0`
  );
  if (!response.ok) throw errorForResponse(response);
  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
  if (!contentType.startsWith('image/')) {
    throw new FrigateClientError('upstream', 'Frigate did not return an image.');
  }
  const declaredLength = Number(response.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_FRAME_BYTES) {
    throw new FrigateClientError('upstream', 'Frigate frame is too large.');
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_FRAME_BYTES) {
    throw new FrigateClientError('upstream', 'Frigate frame is too large.');
  }
  return { bytes: new Uint8Array(buffer), contentType };
}
