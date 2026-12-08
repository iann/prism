import { readSetting, writeSetting } from '@/lib/telemetry/store';
import type { RumEvent } from './types';

const RUM_EVENTS_KEY = 'rum.events';
const MAX_RUM_EVENTS = 500;

/** The recent front-end events kept for the Settings health card. */
export async function readRumEvents(): Promise<RumEvent[]> {
  const events = await readSetting<RumEvent[]>(RUM_EVENTS_KEY);
  return Array.isArray(events) ? events : [];
}

/** Append one event to the capped ring buffer. */
export async function appendRumEvent(event: RumEvent): Promise<void> {
  const events = await readRumEvents();
  await writeSetting(RUM_EVENTS_KEY, [...events, event].slice(-MAX_RUM_EVENTS));
}
