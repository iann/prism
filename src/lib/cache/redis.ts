import { oneLine } from '@/lib/utils/logError';
import { getRedisClient } from './getRedisClient';

// Requests currently in flight, keyed by cache operation and key. A cache
// miss on a cold or expiring key used to fan out one provider/LLM call per
// concurrent display; joining the existing promise turns that into one call
// shared by everyone waiting. The entry is removed when the promise settles,
// so failures are never remembered.
const inFlight = new Map<string, Promise<unknown>>();

function singleFlight<T>(slot: string, fetchFn: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(slot);
  if (existing) return existing as Promise<T>;

  const promise = Promise.resolve()
    .then(fetchFn)
    .finally(() => {
      if (inFlight.get(slot) === promise) inFlight.delete(slot);
    });
  inFlight.set(slot, promise);
  return promise;
}

export async function getCached<T>(
  key: string,
  fetchFn: () => Promise<T>,
  ttlSeconds: number = 300
): Promise<T> {
  return singleFlight(`getCached:${key}`, () => getCachedUncoalesced(key, fetchFn, ttlSeconds));
}

async function getCachedUncoalesced<T>(
  key: string,
  fetchFn: () => Promise<T>,
  ttlSeconds: number
): Promise<T> {
  const client = await getRedisClient();

  if (!client) {
    return fetchFn();
  }

  try {
    const cached = await client.get(key);

    if (cached) {
      try {
        return JSON.parse(cached) as T;
      } catch {
        console.warn('%s', oneLine(`Invalid cached data for key: ${key}`));
      }
    }

    const freshData = await fetchFn();

    // Wait for the write before releasing the single-flight entry, so a
    // request arriving just after the first finishes does not miss again.
    await client
      .setEx(key, ttlSeconds, JSON.stringify(freshData))
      .catch((err: Error) => console.error('Failed to set cache:', err.message));

    return freshData;
  } catch (error) {
    console.error('Cache error, fetching fresh:', error instanceof Error ? error.message : 'Unknown error');
    return fetchFn();
  }
}

export async function getCache<T>(key: string): Promise<T | null> {
  const client = await getRedisClient();

  if (!client) return null;

  try {
    const cached = await client.get(key);
    if (!cached) return null;

    try {
      return JSON.parse(cached) as T;
    } catch {
      console.warn(`Invalid cached data for key: ${key}`);
      return null;
    }
  } catch (error) {
    console.error('Failed to read cache:', error instanceof Error ? error.message : 'Unknown error');
    return null;
  }
}

export async function setCache<T>(
  key: string,
  value: T,
  ttlSeconds: number | null = 300
): Promise<void> {
  const client = await getRedisClient();
  if (!client) return;

  try {
    const serialized = JSON.stringify(value);
    if (ttlSeconds === null) {
      await client.set(key, serialized);
    } else {
      await client.setEx(key, ttlSeconds, serialized);
    }
  } catch (error) {
    console.error('Failed to set cache:', error instanceof Error ? error.message : 'Unknown error');
  }
}

/**
 * Read a cached value or compute and store it, coalescing concurrent callers
 * for the same key. `ttlSeconds` can be a function when success and failure
 * values need different lifetimes (for example LLM summaries: permanent for a
 * successful content-addressed result, short for an empty failure marker).
 */
export async function getOrSet<T>(
  key: string,
  fetchFn: () => Promise<T>,
  ttlSeconds: number | null | ((value: T) => number | null) = 300,
): Promise<T> {
  return singleFlight(`getOrSet:${key}`, async () => {
    const cached = await getCache<T>(key);
    if (cached !== null) return cached;

    const fresh = await fetchFn();
    const ttl = typeof ttlSeconds === 'function' ? ttlSeconds(fresh) : ttlSeconds;
    await setCache(key, fresh, ttl);
    return fresh;
  });
}

export async function invalidateCache(pattern: string): Promise<void> {
  const client = await getRedisClient();
  if (!client) return;

  try {
    const keys: string[] = [];
    for await (const key of client.scanIterator({ MATCH: pattern })) {
      if (Array.isArray(key)) {
        keys.push(...key);
      } else {
        keys.push(key);
      }
    }

    if (keys.length > 0) {
      for (const k of keys) {
        await client.del(k);
      }
    }
  } catch (error) {
    console.error('Failed to invalidate cache:', error instanceof Error ? error.message : 'Unknown error');
  }
}

export async function deleteCache(key: string): Promise<void> {
  const client = await getRedisClient();
  if (!client) return;

  try {
    await client.del(key);
  } catch (error) {
    console.error('Failed to delete cache:', error instanceof Error ? error.message : 'Unknown error');
  }
}

export async function cacheExists(key: string): Promise<boolean> {
  const client = await getRedisClient();
  if (!client) return false;

  try {
    const exists = await client.exists(key);
    return exists === 1;
  } catch (error) {
    console.error('Failed to check cache:', error instanceof Error ? error.message : 'Unknown error');
    return false;
  }
}

export async function getCacheTTL(key: string): Promise<number> {
  const client = await getRedisClient();
  if (!client) return -2;

  try {
    return await client.ttl(key);
  } catch (error) {
    console.error('Failed to get cache TTL:', error instanceof Error ? error.message : 'Unknown error');
    return -2;
  }
}
