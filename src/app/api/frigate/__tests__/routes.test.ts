jest.mock('@/lib/auth/everydayAuth', () => ({ screenOrPerson: jest.fn() }));
jest.mock('@/lib/frigate/config', () => {
  const actual = jest.requireActual('@/lib/frigate/config');
  return { ...actual, getFrigateConfig: jest.fn() };
});
jest.mock('@/lib/frigate/alerts', () => ({
  getActiveAlerts: jest.fn(),
  triggerDoorbell: jest.fn(),
}));
jest.mock('@/lib/frigate/client', () => {
  class FrigateClientError extends Error {}
  return {
    FrigateClientError,
    fetchFrigateFrame: jest.fn(),
    testFrigateConnection: jest.fn(),
  };
});

import { NextRequest } from 'next/server';
import { screenOrPerson } from '@/lib/auth/everydayAuth';
import { getFrigateConfig } from '@/lib/frigate/config';
import { getActiveAlerts, triggerDoorbell } from '@/lib/frigate/alerts';
import { fetchFrigateFrame } from '@/lib/frigate/client';
import type { FrigateConfig } from '@/lib/frigate/config';
import { GET as getAlerts } from '../alerts/route';
import { POST as postDoorbell } from '../doorbell/route';
import { GET as getFrame } from '../cameras/[camera]/frame/route';

const TOKEN = 'a'.repeat(48);
const config: FrigateConfig = {
  baseUrl: 'http://frigate:5000',
  username: '',
  password: '',
  enabled: true,
  cameras: ['front_door'],
  availableCameras: ['front_door', 'side_door'],
  doorbellToken: TOKEN,
};

const auth = { userId: 'u1', role: 'parent' as const };

resetMocks();

function resetMocks() {
  jest.mocked(screenOrPerson).mockReset();
  jest.mocked(getFrigateConfig).mockReset();
  jest.mocked(getActiveAlerts).mockReset();
  jest.mocked(triggerDoorbell).mockReset();
  jest.mocked(fetchFrigateFrame).mockReset();
}

beforeEach(resetMocks);

function doorbellRequest(body: unknown, token?: string): NextRequest {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  return new NextRequest('http://localhost/api/frigate/doorbell', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('/api/frigate/alerts', () => {
  it('requires a person or one of the install screens', async () => {
    jest.mocked(screenOrPerson).mockResolvedValue(null);
    const response = await getAlerts();
    expect(response.status).toBe(401);
  });

  it('returns an empty list when Frigate is not configured', async () => {
    jest.mocked(screenOrPerson).mockResolvedValue(auth);
    jest.mocked(getFrigateConfig).mockResolvedValue(null);
    const response = await getAlerts();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ alerts: [] });
    expect(getActiveAlerts).not.toHaveBeenCalled();
  });

  it('returns active alerts with no-store caching', async () => {
    jest.mocked(screenOrPerson).mockResolvedValue(auth);
    jest.mocked(getFrigateConfig).mockResolvedValue(config);
    jest.mocked(getActiveAlerts).mockResolvedValue([
      {
        id: 'doorbell:front_door:1',
        kind: 'doorbell',
        camera: 'front_door',
        cameraName: 'Front Door',
        label: 'doorbell',
        score: null,
        occurredAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    ]);
    const response = await getAlerts();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const body = await response.json();
    expect(body.alerts).toHaveLength(1);
    expect(body.alerts[0].kind).toBe('doorbell');
  });
});

describe('/api/frigate/doorbell', () => {
  it('rejects a missing or wrong token', async () => {
    jest.mocked(getFrigateConfig).mockResolvedValue(config);
    const missing = await postDoorbell(doorbellRequest({ camera: 'front_door' }));
    expect(missing.status).toBe(401);
    const wrong = await postDoorbell(doorbellRequest({ camera: 'front_door' }, 'b'.repeat(48)));
    expect(wrong.status).toBe(401);
    expect(triggerDoorbell).not.toHaveBeenCalled();
  });

  it('rejects malformed bodies and unknown cameras', async () => {
    jest.mocked(getFrigateConfig).mockResolvedValue(config);
    const malformed = await postDoorbell(doorbellRequest('{not json', TOKEN));
    expect(malformed.status).toBe(400);
    const unknown = await postDoorbell(doorbellRequest({ camera: 'garage_floodlight' }, TOKEN));
    expect(unknown.status).toBe(404);
    expect(triggerDoorbell).not.toHaveBeenCalled();
  });

  it('records a doorbell press for an allowed camera', async () => {
    jest.mocked(getFrigateConfig).mockResolvedValue(config);
    const alert = {
      id: 'doorbell:front_door:1',
      kind: 'doorbell' as const,
      camera: 'front_door',
      cameraName: 'Front Door',
      label: 'doorbell',
      score: null,
      occurredAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };
    jest.mocked(triggerDoorbell).mockReturnValue(alert);
    const response = await postDoorbell(doorbellRequest({ camera: 'front_door' }, TOKEN));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ success: true, alert });
    expect(triggerDoorbell).toHaveBeenCalledWith(config, 'front_door');
  });

  it('returns 404 when alerts are disabled', async () => {
    jest.mocked(getFrigateConfig).mockResolvedValue({ ...config, enabled: false });
    const response = await postDoorbell(doorbellRequest({ camera: 'front_door' }, TOKEN));
    expect(response.status).toBe(404);
  });
});

describe('/api/frigate/cameras/[camera]/frame', () => {
  it('requires auth and a configured allowed camera', async () => {
    jest.mocked(screenOrPerson).mockResolvedValue(null);
    const unauth = await getFrame(new NextRequest('http://localhost/api/frigate/cameras/front_door/frame'), {
      params: Promise.resolve({ camera: 'front_door' }),
    });
    expect(unauth.status).toBe(401);

    jest.mocked(screenOrPerson).mockResolvedValue(auth);
    jest.mocked(getFrigateConfig).mockResolvedValue(config);
    const denied = await getFrame(new NextRequest('http://localhost/api/frigate/cameras/side_door/frame'), {
      params: Promise.resolve({ camera: 'side_door' }),
    });
    expect(denied.status).toBe(404);
  });

  it('proxies the latest frame without public caching', async () => {
    jest.mocked(screenOrPerson).mockResolvedValue(auth);
    jest.mocked(getFrigateConfig).mockResolvedValue(config);
    jest.mocked(fetchFrigateFrame).mockResolvedValue({
      bytes: new Uint8Array([1, 2, 3]),
      contentType: 'image/jpeg',
    });
    const response = await getFrame(new NextRequest('http://localhost/api/frigate/cameras/front_door/frame'), {
      params: Promise.resolve({ camera: 'front_door' }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([1, 2, 3]);
  });
});
