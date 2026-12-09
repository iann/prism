import { summarizeRum } from '../summary';
import type { RumEvent } from '../types';

const NOW = Date.parse('2026-12-08T15:00:00.000Z');
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();

function event(overrides: Partial<RumEvent>): RumEvent {
  return {
    at: at(1),
    kind: 'vital',
    name: 'LCP',
    value: 1000,
    ...overrides,
  };
}

describe('summarizeRum', () => {
  it('reports p75 vitals, error/layout counts, and sessions', () => {
    const summary = summarizeRum(
      [
        event({ name: 'LCP', value: 1000, sessionId: 's1' }),
        event({ name: 'LCP', value: 2000, sessionId: 's1' }),
        event({ name: 'LCP', value: 3000, sessionId: 's1' }),
        event({ name: 'LCP', value: 4000, sessionId: 's1' }),
        event({ name: 'CLS', value: 0.1, sessionId: 's1' }),
        event({ name: 'CLS', value: 0.2, sessionId: 's1' }),
        event({ name: 'CLS', value: 0.3, sessionId: 's1' }),
        event({ kind: 'client', name: 'js-error', message: 'boom', sessionId: 's1' }),
        event({ kind: 'client', name: 'layout-shrink', message: 'scale 0.5', sessionId: 's1' }),
        event({ kind: 'client', name: 'resource-error', message: 'chunk failed', sessionId: 's1' }),
        event({ kind: 'client', name: 'chunk-load-error', message: 'Loading chunk 2338 failed.', sessionId: 's1' }),
      ],
      NOW,
    );

    expect(summary.vitals.LCP).toEqual({ p75: 3000, count: 4 });
    expect(summary.vitals.CLS).toEqual({ p75: 0.3, count: 3 });
    expect(summary.counts).toEqual({
      pageLoads: 4,
      errors: 3,
      layoutShrinks: 1,
      sessions: 1,
    });
  });

  it('ignores events older than the window', () => {
    const summary = summarizeRum(
      [
        event({ at: at(25 * 60), name: 'LCP', value: 9000 }),
        event({ at: at(1), name: 'LCP', value: 1200 }),
      ],
      NOW,
    );

    expect(summary.vitals.LCP).toEqual({ p75: 1200, count: 1 });
    expect(summary.counts.pageLoads).toBe(1);
  });

  it('returns the most recent events first', () => {
    const summary = summarizeRum(
      [
        event({ at: at(3), name: 'FCP', value: 1 }),
        event({ at: at(2), name: 'FCP', value: 2 }),
        event({ at: at(1), name: 'FCP', value: 3 }),
      ],
      NOW,
    );

    expect(summary.recent.map((item) => item.value)).toEqual([3, 2, 1]);
  });
});
