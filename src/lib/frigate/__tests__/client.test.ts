jest.mock('@/lib/utils/safeFetch', () => {
  const actual = jest.requireActual('@/lib/utils/safeFetch');
  return { ...actual, safeFetch: jest.fn() };
});

import { safeFetch } from '@/lib/utils/safeFetch';
import {
  clearFrigateTokenCache,
  fetchFrigateFrame,
  FrigateClientError,
  listFrigateEvents,
  openFrigateFrameStream,
  testFrigateConnection,
} from '../client';

const mockedSafeFetch = jest.mocked(safeFetch);
const ACCOUNT = { baseUrl: 'https://frigate.example.ts.net', username: 'admin', password: 'secret' };

function fakeJwt(expSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: 'admin', role: 'admin', exp: expSeconds })).toString('base64url');
  return `${header}.${payload}.signature`;
}

function loginResponse(token: string): Response {
  return new Response(null, {
    status: 200,
    headers: { 'set-cookie': `frigate_token=${token}; Path=/; HttpOnly; SameSite=Lax` },
  });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function urlOf(input: RequestInfo | URL): string {
  return typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
}

function headersOf(init: RequestInit | undefined): Headers {
  return new Headers(init?.headers);
}

beforeEach(() => {
  mockedSafeFetch.mockReset();
  clearFrigateTokenCache();
});

describe('Frigate client', () => {
  it('logs in once with the password and reuses the bearer token', async () => {
    const token = fakeJwt(Math.floor(Date.now() / 1000) + 3_600);
    const loginCalls: string[] = [];
    const authHeaders: string[] = [];
    mockedSafeFetch.mockImplementation(async (input, init) => {
      const url = urlOf(input);
      const authorization = headersOf(init).get('authorization');
      if (url.endsWith('/api/login')) {
        loginCalls.push(url);
        expect(JSON.parse(String(init?.body))).toEqual({ user: 'admin', password: 'secret' });
        return loginResponse(token);
      }
      if (authorization) authHeaders.push(authorization);
      if (url.endsWith('/api/version')) return new Response('"0.18.4"', { status: 200 });
      if (url.endsWith('/api/config')) {
        return json({ cameras: { side_door: {}, front_door: {} } });
      }
      throw new Error(`unexpected URL ${url}`);
    });

    const result = await testFrigateConnection(ACCOUNT);
    expect(result).toEqual({ version: '0.18.4', cameras: ['front_door', 'side_door'] });
    expect(loginCalls).toHaveLength(1);
    expect(authHeaders).toEqual([`Bearer ${token}`, `Bearer ${token}`]);

    // A second request reuses the cached token.
    await testFrigateConnection(ACCOUNT);
    expect(loginCalls).toHaveLength(1);
  });

  it('retries once after a rejected token', async () => {
    let versionCalls = 0;
    let loginCalls = 0;
    mockedSafeFetch.mockImplementation(async (input, init) => {
      const url = urlOf(input);
      if (url.endsWith('/api/login')) {
        loginCalls += 1;
        return loginResponse(fakeJwt(Math.floor(Date.now() / 1000) + 3_600));
      }
      if (url.endsWith('/api/version')) {
        versionCalls += 1;
        if (versionCalls === 1) return new Response('', { status: 401 });
        expect(headersOf(init).get('authorization')).toMatch(/^Bearer /);
        return new Response('"0.18.4"', { status: 200 });
      }
      if (url.endsWith('/api/config')) return json({ cameras: { front_door: {} } });
      throw new Error(`unexpected URL ${url}`);
    });

    await expect(testFrigateConnection(ACCOUNT)).resolves.toMatchObject({ cameras: ['front_door'] });
    expect(versionCalls).toBe(2);
    expect(loginCalls).toBe(2);
  });

  it('reports a failed login as an auth error', async () => {
    mockedSafeFetch.mockResolvedValue(json({ message: 'Login failed' }, 401));
    await expect(testFrigateConnection(ACCOUNT)).rejects.toMatchObject({
      name: 'FrigateClientError',
      code: 'auth',
    });
  });

  it('lists events and sends the expected query', async () => {
    const seenUrls: string[] = [];
    mockedSafeFetch.mockImplementation(async (input) => {
      const url = urlOf(input);
      seenUrls.push(url);
      return json([
        { id: 'e1', camera: 'front_door', label: 'person', start_time: 100, end_time: null },
      ]);
    });
    const events = await listFrigateEvents(
      { baseUrl: 'http://frigate:5000', username: '', password: '' },
      12
    );
    expect(events).toHaveLength(1);
    expect(seenUrls[0]).toBe('http://frigate:5000/api/events?limit=12&sort=date_desc');
  });

  it('fetches a bounded camera frame and rejects non-images', async () => {
    mockedSafeFetch.mockResolvedValueOnce(
      new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
        status: 200,
        headers: { 'content-type': 'image/jpeg', 'content-length': '3' },
      })
    );
    const frame = await fetchFrigateFrame(
      { baseUrl: 'http://frigate:5000', username: '', password: '' },
      'front_door'
    );
    expect(frame.contentType).toBe('image/jpeg');
    expect(Array.from(frame.bytes)).toEqual([0xff, 0xd8, 0xff]);

    mockedSafeFetch.mockResolvedValueOnce(
      new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    );
    await expect(
      fetchFrigateFrame(
        { baseUrl: 'http://frigate:5000', username: '', password: '' },
        'front_door'
      )
    ).rejects.toBeInstanceOf(FrigateClientError);
  });

  it('rejects unsafe camera names before fetching', async () => {
    await expect(
      fetchFrigateFrame(
        { baseUrl: 'http://frigate:5000', username: '', password: '' },
        '../admin'
      )
    ).rejects.toMatchObject({ code: 'invalid' });
    expect(mockedSafeFetch).not.toHaveBeenCalled();
  });

  it('opens the bounded MJPEG stream and forwards the abort signal', async () => {
    const seenUrls: string[] = [];
    const seenSignals: (AbortSignal | null | undefined)[] = [];
    mockedSafeFetch.mockImplementation(async (input, init) => {
      seenUrls.push(urlOf(input));
      seenSignals.push(init?.signal);
      return new Response(new Uint8Array([0xff, 0xd8]), {
        status: 200,
        headers: { 'content-type': 'multipart/x-mixed-replace;boundary=frame' },
      });
    });
    const controller = new AbortController();
    const stream = await openFrigateFrameStream(
      { baseUrl: 'http://frigate:5000', username: '', password: '' },
      'front_door',
      controller.signal
    );
    expect(seenUrls[0]).toBe(
      'http://frigate:5000/api/front_door/mjpeg_stream?fps=8&height=480'
    );
    expect(seenSignals[0]).toBe(controller.signal);
    expect(stream.contentType).toBe('multipart/x-mixed-replace;boundary=frame');
    expect(Array.from(new Uint8Array(await new Response(stream.body).arrayBuffer()))).toEqual([
      0xff, 0xd8,
    ]);
  });

  it('rejects a response that is not an MJPEG stream', async () => {
    mockedSafeFetch.mockResolvedValueOnce(
      new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    );
    await expect(
      openFrigateFrameStream(
        { baseUrl: 'http://frigate:5000', username: '', password: '' },
        'front_door'
      )
    ).rejects.toBeInstanceOf(FrigateClientError);

    mockedSafeFetch.mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(
      openFrigateFrameStream(
        { baseUrl: 'http://frigate:5000', username: '', password: '' },
        '../admin'
      )
    ).rejects.toMatchObject({ code: 'invalid' });
  });
});
