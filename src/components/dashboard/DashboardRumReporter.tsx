'use client';

import { useReportWebVitals } from 'next/web-vitals';
import { reportRum } from '@/lib/rum/report';

/**
 * Reports the browser's Web Vitals (LCP, INP, CLS, FCP, TTFB) for named wall
 * screens. The heartbeat route stores them in the capped RUM ring buffer.
 */
export function DashboardRumReporter() {
  useReportWebVitals((metric) => {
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
  });

  return null;
}
