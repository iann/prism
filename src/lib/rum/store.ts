import { readSetting, writeSetting } from '@/lib/telemetry/store';
import type { RumEvent } from './types';

const RUM_EVENTS_KEY = 'rum.events';
const MAX_RUM_EVENTS = 500;

/**
 * Web Vitals arrive as a small burst, so serialise the read/modify/write of
 * the settings ring buffer within this process. Without this, two concurrent
 * appends can each read the same array and overwrite the other's event.
 */
let writeChain: Promise<void> = Promise.resolve();

/** The recent front-end events kept for the Settings health card. */
export async function readRumEvents(): Promise<RumEvent[]> {
  const events = await readSetting<RumEvent[]>(RUM_EVENTS_KEY);
  return Array.isArray(events) ? events : [];
}

/** Append one event to the capped ring buffer. */
export function appendRumEvent(event: RumEvent): Promise<void> {
  const next = writeChain.then(async () => {
    const events = await readRumEvents();
    await writeSetting(RUM_EVENTS_KEY, [...events, event].slice(-MAX_RUM_EVENTS));
  });
  writeChain = next.catch(() => {});
  return next;
}
