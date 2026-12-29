'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { useStoredString, writeStored } from './useStoredValue';
import { useSceneryState } from './useSceneryOn';

const STORAGE_KEY = 'prism:auto-hide-ui';
const HIDE_DELAY = 10_000; // 10 seconds
const HIDE_REFLOW_GUARD = 750;
const AUTO_HIDE_KEEP_SELECTOR = '[data-auto-hide-keep]';

function isAutoHideKeepTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(AUTO_HIDE_KEEP_SELECTOR) !== null;
}

/** The stored per-screen choice if there is one, else the household default. */
export function autoHideEnabledFor(stored: string | null, householdDefault: boolean): boolean {
  if (stored === 'true') return true;
  if (stored === 'false') return false;
  return householdDefault;
}

// Several parts of one screen ask for the auto-hide state (the shell, the
// dashboard, its header and the calendar widget). A single module-level timer
// and listener set keeps that to one countdown and one handler per event
// instead of one copy per caller. The store resets when the last caller
// unmounts.
let hidden = false;
const hiddenListeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let ignoreScrollUntil = 0;
let lastMove = 0;
let subscribers = 0;
let installed = false;

function emitHidden(): void {
  for (const listener of hiddenListeners) listener();
}

function setHidden(next: boolean): void {
  if (hidden === next) return;
  hidden = next;
  emitHidden();
}

const subscribeHidden = (listener: () => void) => {
  hiddenListeners.add(listener);
  return () => {
    hiddenListeners.delete(listener);
  };
};

const getHidden = () => hidden;
const getServerHidden = () => false;

function clearTimer(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}

function armTimer(): void {
  clearTimer();
  timer = setTimeout(() => {
    timer = null;
    // Collapsing application chrome can change the document geometry and
    // emit a synthetic scroll event. Treating that reflow as user activity
    // immediately reopens the UI, which is especially visible in LCARS mode.
    ignoreScrollUntil = Date.now() + HIDE_REFLOW_GUARD;
    setHidden(true);
  }, HIDE_DELAY);
}

function resetTimer(reveal = true): void {
  if (reveal) setHidden(false);
  armTimer();
}

// One pointerdown covers mouse, touch and pen. Keeping it in the capture
// phase means a control that stops propagation (the wall dock, for example)
// still counts as activity.
function onPointerDown(event: Event): void {
  resetTimer(!isAutoHideKeepTarget(event.target));
}

function onKeyDown(event: Event): void {
  resetTimer(!isAutoHideKeepTarget(event.target));
}

function onScroll(event: Event): void {
  if (Date.now() < ignoreScrollUntil) return;
  resetTimer(!isAutoHideKeepTarget(event.target));
}

function onMove(event: Event): void {
  const now = performance.now();
  if (now - lastMove < 400) return;
  lastMove = now;
  resetTimer(!isAutoHideKeepTarget(event.target));
}

function installListeners(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
  window.addEventListener('keydown', onKeyDown, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  // Also reveal on pointer MOVEMENT (throttled). Without this, the hidden
  // toolbar can only be un-hidden by a click — but a click on the collapsed
  // (max-h-0) header lands on the dashboard behind it and never reaches the
  // control the user aimed for, so the first click just "wakes" the UI and
  // seems to do nothing (e.g. the F11 kiosk edit-layout button, #21).
  // Moving toward a control now brings the chrome up before the click.
  // A still cursor emits no mousemove, so idle auto-hide still engages, and
  // a touch-only kiosk (no mousemove) is unaffected.
  window.addEventListener('mousemove', onMove, { passive: true });
  // Start the timer immediately. The UI is already showing, so there is
  // nothing to un-hide; only the countdown starts.
  armTimer();
}

function uninstallListeners(): void {
  if (!installed) return;
  installed = false;
  window.removeEventListener('pointerdown', onPointerDown, true);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('scroll', onScroll);
  window.removeEventListener('mousemove', onMove);
  clearTimer();
  hidden = false;
  ignoreScrollUntil = 0;
  lastMove = 0;
}

function acquireAutoHide(): () => void {
  subscribers += 1;
  if (subscribers === 1) {
    lastMove = 0;
    ignoreScrollUntil = 0;
    installListeners();
  }
  return () => {
    if (subscribers === 0) return;
    subscribers -= 1;
    if (subscribers === 0) uninstallListeners();
  };
}

/**
 * Returns whether the UI (nav + toolbar) should be hidden due to inactivity.
 * Only hides when the feature is enabled in settings.
 */
export function useAutoHideUI() {
  // False during hydration (the server cannot see storage), so the server
  // markup always matches.
  // A screen's own choice wins. A screen that never chose follows the
  // household: on a new install with the scenery look (#808) the rail and
  // bar hide, so the wall is the photo and the cards.
  const stored = useStoredString(STORAGE_KEY);
  const { on: householdDefault, loaded } = useSceneryState();
  const enabled = autoHideEnabledFor(stored, householdDefault);
  // Known once the screen has its own choice or the household's has come in.
  const known = stored === 'true' || stored === 'false' || loaded;
  const hiddenNow = useSyncExternalStore(subscribeHidden, getHidden, getServerHidden);
  const pathname = usePathname();
  // Only auto-hide on dashboard routes (/ and /d/[slug])
  const isDashboard = pathname === '/' || pathname?.startsWith('/d/') === true;

  useEffect(() => {
    if (!enabled) return;
    return acquireAutoHide();
  }, [enabled]);

  const setEnabled = useCallback((value: boolean) => {
    // A timer that fired before the feature was turned off leaves the shared
    // state hidden; clear it here so turning the feature back on starts
    // visible.
    setHidden(false);
    writeStored(STORAGE_KEY, String(value));
  }, []);

  // `hidden` can be left true by a timer that fired before the feature was
  // turned off (in another tab, say); gating on `enabled` here means it never
  // hides the UI then.
  return {
    autoHideEnabled: enabled,
    setAutoHideEnabled: setEnabled,
    uiHidden: enabled && isDashboard && hiddenNow,
    // The wall's dock tucks behind its Menu tab while auto-hide is on, and
    // until the choice is known, so a screen that hides never shows it at
    // load. Off, it stays on screen as on every other page (#1232).
    wallDockTucked: enabled || !known,
  };
}
