import { randomBytes, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { apiCredentials } from '@/lib/db/schema';
import { db } from '@/lib/db/client';
import { decrypt, encrypt } from '@/lib/utils/crypto';
import { validatePublicUrl } from '@/lib/utils/safeFetch';

/** Stored in the existing api_credentials table, like the Home Assistant integration. */
export const FRIGATE_SERVICE = 'frigate';
export const FRIGATE_FETCH_OPTIONS = { allowHomeNetwork: true } as const;
export const FRIGATE_CAMERA_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const MAX_FRIGATE_CAMERAS = 50;
export const MAX_FRIGATE_LABEL_LENGTH = 40;

export type FrigateConfig = {
  baseUrl: string;
  /** Optional: Frigate's internal port 5000 needs no login when reached directly. */
  username: string;
  password: string;
  enabled: boolean;
  /** Cameras the family selected for alerts. Empty means every available camera. */
  cameras: string[];
  /** Camera names last read from Frigate, so a doorbell webhook can validate one. */
  availableCameras: string[];
  /** Shared secret the doorbell relay sends in its Authorization header. */
  doorbellToken: string;
};

export type FrigateConfigInput = {
  baseUrl: string;
  username: string;
  password: string;
  enabled: boolean;
  cameras: string[];
};

export type FrigateConnectionInput = {
  baseUrl: string;
  username: string;
  password: string;
};

export type FrigatePublicStatus = {
  configured: boolean;
  enabled: boolean;
  baseUrl: string | null;
  username: string;
  hasPassword: boolean;
  cameras: string[];
  availableCameras: string[];
  doorbellToken: string | null;
};

export class FrigateConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FrigateConfigError';
  }
}

export function normalizeFrigateBaseUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new FrigateConfigError('Frigate URL is required.');
  }
  const trimmed = value.trim();
  if (trimmed.length > 500) throw new FrigateConfigError('Frigate URL is too long.');
  let parsed: URL;
  try {
    parsed = validatePublicUrl(trimmed, FRIGATE_FETCH_OPTIONS);
  } catch (error) {
    throw new FrigateConfigError(
      error instanceof Error ? error.message : 'Enter a valid Frigate URL.'
    );
  }
  if (parsed.username || parsed.password) {
    throw new FrigateConfigError('Put Frigate credentials in the username and password fields.');
  }
  return parsed.toString().replace(/\/+$/, '');
}

export function validateFrigateCameraName(value: unknown): string {
  if (typeof value !== 'string' || !FRIGATE_CAMERA_PATTERN.test(value.trim())) {
    throw new FrigateConfigError('Invalid Frigate camera name.');
  }
  return value.trim();
}

export function readCameraList(value: unknown, field = 'cameras'): string[] {
  if (!Array.isArray(value)) throw new FrigateConfigError(`${field} must be a list.`);
  if (value.length > MAX_FRIGATE_CAMERAS) {
    throw new FrigateConfigError(`At most ${MAX_FRIGATE_CAMERAS} cameras can be selected.`);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const camera = validateFrigateCameraName(item);
    if (!seen.has(camera)) {
      seen.add(camera);
      out.push(camera);
    }
  }
  return out;
}

export function validateFrigateConnectionInput(input: unknown): FrigateConnectionInput {
  const value = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const baseUrl = normalizeFrigateBaseUrl(value.baseUrl);
  const username = typeof value.username === 'string' ? value.username.trim() : '';
  if (username.length > 100) throw new FrigateConfigError('Frigate username is too long.');
  const password = typeof value.password === 'string' ? value.password : '';
  if (password.length > 500) throw new FrigateConfigError('Frigate password is too long.');
  return { baseUrl, username, password };
}

export function validateFrigateConfigInput(input: unknown): FrigateConfigInput {
  const value = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const connection = validateFrigateConnectionInput(value);
  return {
    ...connection,
    enabled: value.enabled !== false,
    cameras: value.cameras === undefined ? [] : readCameraList(value.cameras),
  };
}

export function newDoorbellToken(): string {
  return randomBytes(24).toString('hex');
}

function normalizeStored(value: Partial<FrigateConfig>): FrigateConfig | null {
  if (typeof value.baseUrl !== 'string' || !value.baseUrl) return null;
  let baseUrl: string;
  try {
    baseUrl = normalizeFrigateBaseUrl(value.baseUrl);
  } catch {
    return null;
  }
  const cameras = Array.isArray(value.cameras)
    ? value.cameras.filter((c): c is string => typeof c === 'string' && FRIGATE_CAMERA_PATTERN.test(c))
    : [];
  const availableCameras = Array.isArray(value.availableCameras)
    ? value.availableCameras.filter((c): c is string => typeof c === 'string' && FRIGATE_CAMERA_PATTERN.test(c))
    : [];
  return {
    baseUrl,
    username: typeof value.username === 'string' ? value.username : '',
    password: typeof value.password === 'string' ? value.password : '',
    enabled: value.enabled !== false,
    cameras,
    availableCameras,
    doorbellToken:
      typeof value.doorbellToken === 'string' && /^[a-f0-9]{16,128}$/.test(value.doorbellToken)
        ? value.doorbellToken
        : newDoorbellToken(),
  };
}

export async function getFrigateConfig(): Promise<FrigateConfig | null> {
  const row = await db.query.apiCredentials.findFirst({
    where: (c, { eq: eqFn }) => eqFn(c.service, FRIGATE_SERVICE),
  });
  if (!row) return null;
  try {
    const parsed = JSON.parse(decrypt(row.encryptedCredentials)) as Partial<FrigateConfig>;
    return normalizeStored(parsed);
  } catch {
    return null;
  }
}

export async function saveFrigateConfig(config: FrigateConfig): Promise<void> {
  const encryptedCredentials = encrypt(JSON.stringify(config));
  await db
    .insert(apiCredentials)
    .values({ service: FRIGATE_SERVICE, encryptedCredentials })
    .onConflictDoUpdate({
      target: apiCredentials.service,
      set: { encryptedCredentials, updatedAt: new Date() },
    });
}

export async function deleteFrigateConfig(): Promise<void> {
  await db.delete(apiCredentials).where(eq(apiCredentials.service, FRIGATE_SERVICE));
}

export function toPublicFrigateStatus(config: FrigateConfig | null): FrigatePublicStatus {
  return {
    configured: !!config,
    enabled: config?.enabled ?? false,
    baseUrl: config?.baseUrl ?? null,
    username: config?.username ?? '',
    hasPassword: !!config?.password,
    cameras: config?.cameras ?? [],
    availableCameras: config?.availableCameras ?? [],
    doorbellToken: config?.doorbellToken ?? null,
  };
}

export function allowedFrigateCameras(config: Pick<FrigateConfig, 'cameras' | 'availableCameras'>): string[] {
  if (config.cameras.length > 0) return [...config.cameras];
  return [...config.availableCameras];
}

export function isFrigateCameraAllowed(
  config: Pick<FrigateConfig, 'cameras' | 'availableCameras'>,
  camera: string
): boolean {
  if (!FRIGATE_CAMERA_PATTERN.test(camera)) return false;
  return allowedFrigateCameras(config).includes(camera);
}

/** Constant-time check of the doorbell webhook bearer token. */
export function verifyDoorbellToken(config: Pick<FrigateConfig, 'doorbellToken'>, provided: string | null | undefined): boolean {
  if (!provided || !config.doorbellToken) return false;
  const given = Buffer.from(provided, 'utf8');
  const expected = Buffer.from(config.doorbellToken, 'utf8');
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}
