import type { RumEvent, RumSummary } from './types';

const VITAL_NAMES = ['LCP', 'INP', 'CLS', 'FCP', 'TTFB'] as const;
const ERROR_NAMES = new Set([
  'js-error',
  'unhandled-rejection',
  'resource-error',
  'chunk-load-error',
  'dashboard-missing',
]);

function p75(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.75) - 1);
  return Math.round(sorted[index]! * 1000) / 1000;
}

/** Summarise the retained events for the parent-only health card. */
export function summarizeRum(
  events: RumEvent[],
  now = Date.now(),
  windowHours = 24,
): RumSummary {
  const since = now - windowHours * 60 * 60 * 1000;
  const inWindow = events.filter((event) => {
    const at = Date.parse(event.at);
    return Number.isFinite(at) && at >= since;
  });

  const vitals: RumSummary['vitals'] = {};
  for (const name of VITAL_NAMES) {
    const values = inWindow
      .filter((event) => event.kind === 'vital' && event.name === name && typeof event.value === 'number')
      .map((event) => event.value!);
    vitals[name] = { p75: p75(values), count: values.length };
  }

  const pageLoads = inWindow.filter((event) => event.kind === 'vital' && event.name === 'LCP').length;
  const errors = inWindow.filter(
    (event) => event.kind === 'client' && ERROR_NAMES.has(event.name),
  ).length;
  const layoutShrinks = inWindow.filter(
    (event) => event.kind === 'client' && event.name === 'layout-shrink',
  ).length;
  const sessions = new Set(
    inWindow.map((event) => event.sessionId).filter((id): id is string => Boolean(id)),
  ).size;

  return {
    windowHours,
    vitals,
    counts: { pageLoads, errors, layoutShrinks, sessions },
    recent: inWindow.slice(-20).reverse(),
  };
}
