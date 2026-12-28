'use client';

import { useSyncExternalStore } from 'react';

/**
 * Whether a FloatingCardStack is mounted on this page. The root-level camera
 * alert overlay uses this to defer to the stack's own card slot instead of
 * drawing a second card over the radar/media cards.
 */
let mountedCount = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function registerFloatingCardStack(): () => void {
  mountedCount += 1;
  emit();
  return () => {
    mountedCount = Math.max(0, mountedCount - 1);
    emit();
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): boolean {
  return mountedCount > 0;
}

function getServerSnapshot(): boolean {
  return false;
}

export function useFloatingCardStackMounted(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Test helper. */
export function resetFloatingCardStackPresenceForTests(): void {
  mountedCount = 0;
  emit();
}
