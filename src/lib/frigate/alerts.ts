import {
  FRIGATE_CAMERA_PATTERN,
  isFrigateCameraAllowed,
  type FrigateConfig,
} from './config';
import { listFrigateEvents } from './client';
import { formatCameraName, type FrigateAlert } from './types';
export { sortFrigateAlerts } from './types';

export type { FrigateAlert, FrigateAlertKind } from './types';
export { formatCameraName } from './types';

export type FrigateEvent = {
  id: string;
  camera: string;
  label: string;
  /** Unix seconds, as Frigate reports them. */
  startTime: number;
  /** Unix seconds, or null while the object is still being tracked. */
  endTime: number | null;
  score: number | null;
};

export type InternalAlert = FrigateAlert & { expiresAtMs: number };

type RuntimeState = {
  fingerprint: string;
  alerts: Map<string, InternalAlert>;
  seen: Map<string, number>;
  doorbellHistory: Map<string, number>;
  lastPollAt: number;
  pollInFlight: Promise<void> | null;
  lastPollError: string | null;
};

type GlobalWithFrigateRuntime = typeof globalThis & {
  __prismFrigateRuntime?: RuntimeState;
};

/** How often a polling client asks the route; upstream is also bounded by this. */
export const FRIGATE_POLL_INTERVAL_MS = 1500;
/** A new object alert initially stays up this long. */
export const OBJECT_ALERT_TTL_MS = 30_000;
/** While the object is still tracked, extend expiry in small steps... */
export const OBJECT_ALERT_EXTEND_MS = 10_000;
/** ...but never keep one object on screen longer than this. */
export const OBJECT_ALERT_MAX_MS = 120_000;
export const DOORBELL_ALERT_TTL_MS = 60_000;
export const DOORBELL_DEBOUNCE_MS = 1500;
/** Ignore events that started before this window (e.g. Frigate's history on startup). */
export const EVENT_FRESH_WINDOW_MS = 20_000;
const FUTURE_TOLERANCE_MS = 5_000;
const SEEN_RETENTION_MS = 10 * 60_000;
const EVENT_ID_PATTERN = /^[\w:.-]{1,160}$/;

function runtime(): RuntimeState {
  const g = globalThis as GlobalWithFrigateRuntime;
  if (!g.__prismFrigateRuntime) {
    g.__prismFrigateRuntime = {
      fingerprint: '',
      alerts: new Map(),
      seen: new Map(),
      doorbellHistory: new Map(),
      lastPollAt: 0,
      pollInFlight: null,
      lastPollError: null,
    };
  }
  return g.__prismFrigateRuntime;
}

export function resetFrigateRuntimeState(): void {
  const g = globalThis as GlobalWithFrigateRuntime;
  g.__prismFrigateRuntime = undefined;
}

function fingerprintOf(config: Pick<FrigateConfig, 'baseUrl' | 'cameras' | 'availableCameras'>): string {
  return `${config.baseUrl}|${config.availableCameras.join(',')}|${config.cameras.join(',')}`;
}

function stateFor(config: FrigateConfig): RuntimeState {
  const state = runtime();
  const fingerprint = fingerprintOf(config);
  if (state.fingerprint !== fingerprint) {
    state.fingerprint = fingerprint;
    state.alerts.clear();
    state.seen.clear();
    state.doorbellHistory.clear();
    state.lastPollAt = 0;
    state.pollInFlight = null;
    state.lastPollError = null;
  }
  return state;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

/** Validate the fields Prism shows from one Frigate event row. */
export function normalizeFrigateEvent(raw: unknown): FrigateEvent | null {
  if (!isRecord(raw)) return null;
  const id = raw.id;
  const camera = raw.camera;
  const label = raw.label;
  const startTime = finiteNumber(raw.start_time);
  if (typeof id !== 'string' || !EVENT_ID_PATTERN.test(id)) return null;
  if (typeof camera !== 'string' || !FRIGATE_CAMERA_PATTERN.test(camera)) return null;
  if (typeof label !== 'string' || !label.trim() || label.length > 40) return null;
  if (startTime === null || startTime <= 0) return null;
  const endTimeRaw = raw.end_time;
  const endTime = endTimeRaw === null || endTimeRaw === undefined ? null : finiteNumber(endTimeRaw);
  if (endTimeRaw !== null && endTimeRaw !== undefined && (endTime === null || endTime <= 0)) return null;
  const data = isRecord(raw.data) ? raw.data : null;
  const score =
    finiteNumber(data?.top_score) ??
    finiteNumber(raw.top_score) ??
    finiteNumber(data?.score) ??
    null;
  return {
    id,
    camera,
    label: label.trim(),
    startTime,
    endTime,
    score: score === null ? null : Math.max(0, Math.min(1, score)),
  };
}

function toPublic(alert: InternalAlert): FrigateAlert {
  const { expiresAtMs: _expiresAtMs, ...rest } = alert;
  return rest;
}

function sortInternal(alerts: InternalAlert[]): InternalAlert[] {
  return [...alerts].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'doorbell' ? -1 : 1;
    const byTime = Date.parse(b.occurredAt) - Date.parse(a.occurredAt);
    if (byTime !== 0) return byTime;
    return a.id.localeCompare(b.id);
  });
}

function createObjectAlert(event: FrigateEvent, now: number, inProgress: boolean): InternalAlert {
  const startMs = Math.round(event.startTime * 1000);
  const expiresAtMs = inProgress
    ? Math.min(startMs + OBJECT_ALERT_MAX_MS, now + OBJECT_ALERT_TTL_MS)
    : now + OBJECT_ALERT_TTL_MS;
  const safeExpiry = Math.max(expiresAtMs, now + 1_000);
  return {
    id: `object:${event.id}`,
    kind: 'object',
    camera: event.camera,
    cameraName: formatCameraName(event.camera),
    label: event.label,
    score: event.score,
    occurredAt: new Date(startMs).toISOString(),
    expiresAt: new Date(safeExpiry).toISOString(),
    expiresAtMs: safeExpiry,
  };
}

function extendActiveAlert(alert: InternalAlert, startMs: number, now: number): void {
  const maxExpiry = startMs + OBJECT_ALERT_MAX_MS;
  const next = Math.min(maxExpiry, now + OBJECT_ALERT_EXTEND_MS);
  if (next > alert.expiresAtMs) {
    alert.expiresAtMs = next;
    alert.expiresAt = new Date(next).toISOString();
  }
}

function prune(state: RuntimeState, now: number): void {
  for (const [id, alert] of state.alerts) {
    if (alert.expiresAtMs <= now) state.alerts.delete(id);
  }
  for (const [id, seenAt] of state.seen) {
    if (now - seenAt > SEEN_RETENTION_MS) state.seen.delete(id);
  }
  for (const [camera, at] of state.doorbellHistory) {
    if (now - at > DOORBELL_ALERT_TTL_MS * 2) state.doorbellHistory.delete(camera);
  }
}

/** Apply Frigate's latest event rows to the in-memory alert set. */
export function applyFrigateEvents(
  state: {
    alerts: Map<string, InternalAlert>;
    seen: Map<string, number>;
  },
  config: Pick<FrigateConfig, 'cameras' | 'availableCameras'>,
  rawEvents: unknown[],
  now: number
): void {
  for (const raw of rawEvents) {
    const event = normalizeFrigateEvent(raw);
    if (!event) continue;
    if (!isFrigateCameraAllowed(config, event.camera)) continue;
    const alertId = `object:${event.id}`;
    const existing = state.alerts.get(alertId);
    const startMs = Math.round(event.startTime * 1000);
    if (existing) {
      if (event.endTime === null) extendActiveAlert(existing, startMs, now);
      state.seen.set(event.id, now);
      continue;
    }
    if (state.seen.has(event.id)) continue;
    state.seen.set(event.id, now);

    const recent = startMs <= now + FUTURE_TOLERANCE_MS && now - startMs <= EVENT_FRESH_WINDOW_MS;
    if (!recent) continue;
    const alert = createObjectAlert(event, now, event.endTime === null);
    state.alerts.set(alertId, alert);
  }
}

async function pollOnce(config: FrigateConfig, state: RuntimeState, now: number, fingerprint: string): Promise<void> {
  try {
    const rawEvents = await listFrigateEvents(config);
    if (state.fingerprint !== fingerprint) return;
    applyFrigateEvents(state, config, rawEvents, now);
    state.lastPollError = null;
  } catch (error) {
    if (state.fingerprint === fingerprint) {
      state.lastPollError = error instanceof Error ? error.message : 'Frigate poll failed.';
    }
  } finally {
    if (state.fingerprint === fingerprint) state.lastPollAt = now;
  }
}

/**
 * Return unexpired alerts, refreshing from Frigate at most once per poll
 * interval (concurrent route requests share the in-flight poll).
 */
export async function getActiveAlerts(config: FrigateConfig, now = Date.now()): Promise<FrigateAlert[]> {
  if (!config.enabled) return [];
  const state = stateFor(config);
  const fingerprint = state.fingerprint;
  let poll = state.pollInFlight;
  if (!poll && (state.lastPollAt === 0 || now - state.lastPollAt >= FRIGATE_POLL_INTERVAL_MS)) {
    poll = pollOnce(config, state, now, fingerprint);
    state.pollInFlight = poll;
    void poll.finally(() => {
      if (state.pollInFlight === poll) state.pollInFlight = null;
    });
  }
  if (poll) await poll;
  prune(state, now);
  return sortInternal([...state.alerts.values()]).map(toPublic);
}

/** Record a doorbell press from the event relay and return the new alert. */
export function triggerDoorbell(
  config: FrigateConfig,
  camera: string,
  now = Date.now()
): FrigateAlert | null {
  if (!config.enabled) return null;
  if (!isFrigateCameraAllowed(config, camera)) return null;
  const state = stateFor(config);
  prune(state, now);
  const existingForCamera = [...state.alerts.values()].find(
    (alert) => alert.kind === 'doorbell' && alert.camera === camera
  );
  const lastRing = state.doorbellHistory.get(camera) ?? 0;
  if (existingForCamera && now - lastRing < DOORBELL_DEBOUNCE_MS) {
    return toPublic(existingForCamera);
  }
  if (existingForCamera) state.alerts.delete(existingForCamera.id);
  state.doorbellHistory.set(camera, now);
  const expiresAtMs = now + DOORBELL_ALERT_TTL_MS;
  const alert: InternalAlert = {
    id: `doorbell:${camera}:${now}`,
    kind: 'doorbell',
    camera,
    cameraName: formatCameraName(camera),
    label: 'doorbell',
    score: null,
    occurredAt: new Date(now).toISOString(),
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresAtMs,
  };
  state.alerts.set(alert.id, alert);
  return toPublic(alert);
}
