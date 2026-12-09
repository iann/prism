/**
 * Recovery from a failed Next.js chunk load.
 *
 * A content-hashed chunk can fail to load when the network hiccups, or in the
 * seconds around a deploy or a host reboot. Without help the failure is
 * permanent: a React error boundary catches it and keeps its fallback on screen
 * until someone reloads, which is how the wall dashboard ended up showing a
 * shrunken grid of "crashed" widgets (#1415 follow-up).
 *
 * Reload once to fetch the current build, at most once a minute per tab so a
 * genuinely offline screen cannot reload itself in a loop.
 */
const RELOAD_KEY = 'prism:chunk-reload-at';
const MIN_RELOAD_GAP_MS = 60 * 1000;

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /Loading chunk \d+ failed|ChunkLoadError|Loading CSS chunk|Importing a module script failed/i.test(
    message,
  );
}

/** Reload for a failed chunk. False when a reload already happened recently. */
export function reloadForChunkError(reload: () => void = () => window.location.reload()): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Number.isFinite(last) && Date.now() - last < MIN_RELOAD_GAP_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // No session storage: a reload is still the right move.
  }
  reload();
  return true;
}
