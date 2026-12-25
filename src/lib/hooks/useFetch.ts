'use client';

import {
  useState,
  useCallback,
  useRef,
  useId,
  useEffect,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { useVisibilityPolling } from './useVisibilityPolling';
import { useLatestRef } from './useLatestRef';
import { usePollingInterval } from './usePollingInterval';
import { useCachedMountFetch } from './useCachedMountFetch';
import { navCacheGet, navCacheSet, navCacheDedupe } from '@/lib/utils/navCache';
import { preserveEqual } from '@/lib/utils/preserveEqual';
import { clearDashboardDataIssue, reportDashboardDataIssue } from '@/lib/dashboard/dataIssues';

interface UseFetchOptions<T> {
  url: string;
  initialData: T;
  transform?: (json: unknown) => T;
  refreshInterval?: number;
  refreshOffsetMs?: number;
  label?: string;
  /** Keep the requested polling cadence even when Performance Mode is on. */
  respectPerformanceMode?: boolean;
  /** When false, skip initial fetch and polling. */
  enabled?: boolean;
  /** Keep polling while the screensaver is up. */
  pollWhileIdle?: boolean;
  /** Report sustained failures through the persistent dashboard issue notice. */
  dashboardIssue?: {
    key: string;
    title: string;
    description: string;
    failureThreshold?: number;
  };
}

interface UseFetchResult<T> {
  data: T;
  setData: Dispatch<SetStateAction<T>>;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

/** Do not refetch a second live instance that mounted shortly after the first. */
const POLL_REUSE_RATIO = 0.5;

export function useFetch<T>(options: UseFetchOptions<T>): UseFetchResult<T> {
  const {
    url,
    initialData,
    transform,
    refreshInterval = 0,
    refreshOffsetMs = 0,
    label = 'data',
    respectPerformanceMode = true,
    enabled = true,
    pollWhileIdle = false,
    dashboardIssue,
  } = options;
  const issueId = useId();
  const issueFailuresRef = useRef(0);
  const retryIssueSourceRef = useRef<() => Promise<void>>(() => Promise.resolve());

  // Refs rather than effect events: fetchData is also `refresh`, which event
  // handlers call.
  const transformRef = useLatestRef(transform);
  const labelRef = useLatestRef(label);
  const dashboardIssueRef = useLatestRef(dashboardIssue);

  // A cached value younger than this hook's own interval is as fresh as a poll
  // that had remained mounted, so a remount can adopt it without a request.
  // Use the same effective interval as polling: when a caller opts out of the
  // Performance Mode stretch, its cache window must not be stretched either.
  const performanceInterval = usePollingInterval(refreshInterval);
  const maxAgeMs = respectPerformanceMode ? performanceInterval : refreshInterval;
  const cached = navCacheGet<T>(url, maxAgeMs);
  const hasCachedValue = cached !== undefined;
  const [data, setDataState] = useState<T>(() => cached ?? initialData);
  // The setters compare against the last committed value so a poll that brings
  // back what is already on screen does not re-render every consumer.
  const dataRef = useLatestRef(data);
  const setData: Dispatch<SetStateAction<T>> = useCallback((update) => {
    setDataState((current) => {
      const next = typeof update === 'function' ? (update as (value: T) => T)(current) : update;
      // Keep the comparison up to date so a poll that lands before the next
      // render cannot undo an optimistic write with the older payload.
      dataRef.current = next;
      return next;
    });
  }, [dataRef]);

  const [loadingState, setLoadingState] = useState(enabled && !hasCachedValue);
  const loadingRef = useLatestRef(loadingState);
  const setLoading = useCallback((next: boolean) => {
    if (loadingRef.current === next) return;
    loadingRef.current = next;
    setLoadingState(next);
  }, [loadingRef]);
  const [errorState, setErrorState] = useState<string | null>(null);
  const errorRef = useLatestRef(errorState);
  const setError = useCallback((next: string | null) => {
    if (errorRef.current === next) return;
    errorRef.current = next;
    setErrorState(next);
  }, [errorRef]);

  // Once a URL has loaded, polling stays stale-while-revalidate even when the
  // cache entry ages past the short navigation window.
  const loadedUrlRef = useRef<string | null>(hasCachedValue ? url : null);

  const applyResult = useCallback((result: T) => {
    issueFailuresRef.current = 0;
    clearDashboardDataIssue(issueId);
    loadedUrlRef.current = url;
    const next = preserveEqual(dataRef.current, result);
    if (next !== dataRef.current) {
      dataRef.current = next;
      setDataState(next);
    }
    setLoading(false);
  }, [url, setLoading, issueId]);

  const fetchData = useCallback(async (opts?: { force?: boolean }) => {
    // Several live instances can share a poll. Explicit refreshes still go to
    // the network because they are asking about a known mutation.
    if (!opts?.force && maxAgeMs > 0) {
      const justFetched = navCacheGet<T>(url, maxAgeMs * POLL_REUSE_RATIO);
      if (justFetched !== undefined) {
        applyResult(justFetched);
        return;
      }
    }

    if (loadedUrlRef.current !== url && !navCacheGet(url, maxAgeMs)) setLoading(true);
    try {
      setError(null);
      const json = await navCacheDedupe(url, async () => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Failed to fetch ${labelRef.current}`);
        return response.json();
      });
      const result = transformRef.current ? transformRef.current(json as never) : (json as T);
      navCacheSet(url, result);
      applyResult(result);
    } catch (err) {
      console.error(`Error fetching ${labelRef.current}:`, err);
      const issue = dashboardIssueRef.current;
      if (issue) {
        issueFailuresRef.current += 1;
        if (issueFailuresRef.current >= (issue.failureThreshold ?? 2)) {
          reportDashboardDataIssue({
            id: issueId,
            key: issue.key,
            title: issue.title,
            description: issue.description,
            retry: () => retryIssueSourceRef.current(),
          });
        }
      }
      // Once this endpoint has loaded, keep showing its last good value if a
      // background refresh fails. The next successful poll will update it.
      if (loadedUrlRef.current !== url) {
        setError(err instanceof Error ? err.message : `Failed to fetch ${labelRef.current}`);
      }
    } finally {
      setLoading(false);
    }
  }, [
    url,
    maxAgeMs,
    applyResult,
    setError,
    setLoading,
    transformRef,
    labelRef,
    dashboardIssueRef,
    issueId,
  ]);

  useEffect(() => {
    retryIssueSourceRef.current = () => fetchData({ force: true });
  }, [fetchData]);

  useEffect(() => {
    if (!enabled) clearDashboardDataIssue(issueId);
    return () => clearDashboardDataIssue(issueId);
  }, [issueId, url, enabled]);

  useCachedMountFetch<T>({
    key: url,
    enabled,
    maxAgeMs,
    fetch: fetchData,
    adopt: applyResult,
  });

  useVisibilityPolling(
    fetchData,
    enabled ? refreshInterval : 0,
    refreshOffsetMs,
    respectPerformanceMode,
    enabled,
  );

  const refresh = useCallback(() => fetchData({ force: true }), [fetchData]);

  return { data, setData, loading: loadingState, error: errorState, refresh };
}
