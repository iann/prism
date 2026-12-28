jest.mock('../client', () => ({ listFrigateEvents: jest.fn() }));

import { listFrigateEvents } from '../client';
import {
  applyFrigateEvents,
  formatCameraName,
  getActiveAlerts,
  normalizeFrigateEvent,
  resetFrigateRuntimeState,
  sortFrigateAlerts,
  triggerDoorbell,
  DOORBELL_ALERT_TTL_MS,
  FRIGATE_POLL_INTERVAL_MS,
  OBJECT_ALERT_MAX_MS,
  OBJECT_ALERT_TTL_MS,
  type InternalAlert,
} from '../alerts';
import type { FrigateConfig } from '../config';
import type { FrigateAlert } from '../types';

const mockedList = jest.mocked(listFrigateEvents);

const config: FrigateConfig = {
  baseUrl: 'http://frigate:5000',
  username: '',
  password: '',
  enabled: true,
  cameras: [],
  availableCameras: ['front_door', 'side_door'],
  doorbellToken: 'abc123',
};

const NOW = 1_800_000_000_000;

function event(overrides: Record<string, unknown> = {}) {
  return {
    id: '1798475700.945228-hh7i8z',
    camera: 'front_door',
    label: 'person',
    start_time: NOW / 1000 - 2,
    end_time: null,
    data: { score: 0.61, top_score: 0.74 },
    ...overrides,
  };
}

beforeEach(() => {
  resetFrigateRuntimeState();
  mockedList.mockReset();
});

describe('normalizeFrigateEvent', () => {
  it('normalizes a Frigate event row and takes the best score', () => {
    expect(normalizeFrigateEvent(event())).toEqual({
      id: '1798475700.945228-hh7i8z',
      camera: 'front_door',
      label: 'person',
      startTime: NOW / 1000 - 2,
      endTime: null,
      score: 0.74,
    });
  });

  it('rejects malformed rows and unsafe camera names', () => {
    expect(normalizeFrigateEvent(null)).toBeNull();
    expect(normalizeFrigateEvent(event({ id: '../escape' }))).toBeNull();
    expect(normalizeFrigateEvent(event({ camera: 'bad name' }))).toBeNull();
    expect(normalizeFrigateEvent(event({ label: '' }))).toBeNull();
    expect(normalizeFrigateEvent(event({ start_time: 'nope' }))).toBeNull();
    expect(normalizeFrigateEvent(event({ end_time: 'bad' }))).toBeNull();
  });

  it('formats camera names for the card title', () => {
    expect(formatCameraName('front_door')).toBe('Front Door');
    expect(formatCameraName('garage-floodlight')).toBe('Garage Floodlight');
  });
});

describe('getActiveAlerts', () => {
  it('skips historical events on the first poll and raises recent ones', async () => {
    mockedList.mockResolvedValue([
      event({ id: 'old', start_time: NOW / 1000 - 3600, end_time: NOW / 1000 - 3590 }),
      event(),
    ]);
    const alerts = await getActiveAlerts(config, NOW);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      id: 'object:1798475700.945228-hh7i8z',
      kind: 'object',
      camera: 'front_door',
      cameraName: 'Front Door',
      label: 'person',
      score: 0.74,
    });
    expect(Date.parse(alerts[0]!.expiresAt)).toBe(NOW + OBJECT_ALERT_TTL_MS);
  });

  it('does not duplicate an event across polls and extends a still-active object', async () => {
    mockedList.mockResolvedValue([event()]);
    await getActiveAlerts(config, NOW);
    const second = await getActiveAlerts(config, NOW + FRIGATE_POLL_INTERVAL_MS);
    expect(second).toHaveLength(1);
    // Polling continues while the object is still tracked, up to the hard cap.
    const later = await getActiveAlerts(config, NOW + 25_000);
    expect(later).toHaveLength(1);
    expect(Date.parse(later[0]!.expiresAt)).toBe(NOW + 25_000 + 10_000);
    const capped = await getActiveAlerts(config, NOW + 500_000);
    expect(capped).toHaveLength(0);
    expect(OBJECT_ALERT_MAX_MS).toBe(120_000);
  });

  it('creates an alert for a recent completed event and drops it after its expiry', async () => {
    mockedList.mockResolvedValue([
      event({ start_time: NOW / 1000 - 4, end_time: NOW / 1000 - 3 }),
    ]);
    const alerts = await getActiveAlerts(config, NOW);
    expect(alerts).toHaveLength(1);
    expect(Date.parse(alerts[0]!.expiresAt)).toBe(NOW + OBJECT_ALERT_TTL_MS);
    const expired = await getActiveAlerts(config, NOW + OBJECT_ALERT_TTL_MS + 1);
    expect(expired).toHaveLength(0);
  });

  it('filters by selected camera and ignores when disabled', async () => {
    mockedList.mockResolvedValue([
      event({ id: 'a', camera: 'side_door' }),
      event({ id: 'b', camera: 'front_door' }),
    ]);
    const narrow = { ...config, cameras: ['front_door'] };
    const alerts = await getActiveAlerts(narrow, NOW);
    expect(alerts.map((alert) => alert.camera)).toEqual(['front_door']);
    expect(await getActiveAlerts({ ...config, enabled: false }, NOW)).toEqual([]);
  });

  it('returns doorbell alerts before object alerts, newest first', () => {
    const alerts: FrigateAlert[] = [
      {
        id: 'object:1',
        kind: 'object',
        camera: 'front_door',
        cameraName: 'Front Door',
        label: 'person',
        score: null,
        occurredAt: new Date(NOW).toISOString(),
        expiresAt: new Date(NOW + 10_000).toISOString(),
      },
      {
        id: 'doorbell:side_door:1',
        kind: 'doorbell',
        camera: 'side_door',
        cameraName: 'Side Door',
        label: 'doorbell',
        score: null,
        occurredAt: new Date(NOW - 5_000).toISOString(),
        expiresAt: new Date(NOW + 60_000).toISOString(),
      },
    ];
    expect(sortFrigateAlerts(alerts).map((alert) => alert.id)).toEqual([
      'doorbell:side_door:1',
      'object:1',
    ]);
  });
});

describe('applyFrigateEvents', () => {
  it('ignores cameras outside the allowed list and malformed rows', () => {
    const state = {
      alerts: new Map<string, InternalAlert>(),
      seen: new Map<string, number>(),
    };
    applyFrigateEvents(
      state,
      { cameras: ['front_door'], availableCameras: ['front_door', 'side_door'] },
      [event({ id: 'x', camera: 'side_door' }), { bad: true }],
      NOW
    );
    expect(state.alerts.size).toBe(0);
  });
});

describe('triggerDoorbell', () => {
  it('creates a doorbell alert that lasts 60 seconds', () => {
    const alert = triggerDoorbell(config, 'front_door', NOW);
    expect(alert).toMatchObject({
      id: `doorbell:front_door:${NOW}`,
      kind: 'doorbell',
      camera: 'front_door',
      cameraName: 'Front Door',
      label: 'doorbell',
    });
    expect(Date.parse(alert!.expiresAt)).toBe(NOW + DOORBELL_ALERT_TTL_MS);
  });

  it('rejects unknown cameras and disabled integrations', () => {
    expect(triggerDoorbell(config, 'garage_unknown', NOW)).toBeNull();
    expect(triggerDoorbell({ ...config, enabled: false }, 'front_door', NOW)).toBeNull();
  });

  it('debounces a duplicate press but replaces an older ring with a new one', () => {
    const first = triggerDoorbell(config, 'front_door', NOW)!;
    const duplicate = triggerDoorbell(config, 'front_door', NOW + 500)!;
    expect(duplicate.id).toBe(first.id);

    const second = triggerDoorbell(config, 'front_door', NOW + 2_000)!;
    expect(second.id).not.toBe(first.id);
    expect(second.id).toBe(`doorbell:front_door:${NOW + 2_000}`);

    const side = triggerDoorbell(config, 'side_door', NOW + 2_100)!;
    expect(side.camera).toBe('side_door');
  });
});
