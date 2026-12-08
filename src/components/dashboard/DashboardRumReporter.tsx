'use client';

import { useEffect } from 'react';
import { onCLS, onFCP, onINP, onLCP, onTTFB, type Metric } from 'web-vitals';
import { reportRum } from '@/lib/rum/report';

function send(metric: Metric) {
  reportRum({
    kind: 'vital',
    name: metric.name,
    value: metric.value,
    rating: metric.rating,
    metrics: {
      id: metric.id,
      delta: metric.delta,
      navigationType: metric.navigationType,
    },
  });
}

/**
 * Reports the browser's Web Vitals (LCP, INP, CLS, FCP, TTFB) for named wall
 * screens. The heartbeat route stores them in the capped RUM ring buffer.
 *
 * LCP and CLS normally report only when the page is hidden. A wall screen never
 * hides, so both use `reportAllChanges`; otherwise the Settings card would show
 * no LCP/CLS samples from the only client that matters.
 */
export function DashboardRumReporter() {
  useEffect(() => {
    onLCP(send, { reportAllChanges: true });
    onCLS(send, { reportAllChanges: true });
    onINP(send);
    onFCP(send);
    onTTFB(send);
  }, []);

  return null;
}
