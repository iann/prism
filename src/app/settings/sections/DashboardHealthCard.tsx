'use client';

import * as React from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useFetchOnMount } from '@/lib/hooks/useFetchOnMount';
import type { RumSummary } from '@/lib/rum/types';

const VITAL_NAMES = ['LCP', 'INP', 'CLS', 'FCP', 'TTFB'] as const;

function formatVital(name: string, value: number): string {
  return name === 'CLS' ? value.toFixed(3) : `${Math.round(value)} ms`;
}

/**
 * Settings -> About card for the named wall screens' browser RUM: Core Web
 * Vitals, JS/resource errors, and the dashboard layout-shrink events. Data is
 * kept in the capped `rum.events` setting and exposed by the parent-only
 * `/api/rum/summary` route.
 */
export function DashboardHealthCard() {
  const [summary, setSummary] = React.useState<RumSummary | null>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch('/api/rum/summary');
      if (res.ok) setSummary(await res.json());
    } catch {
      // Leave the card hidden; the rest of Settings is unaffected.
    }
  }, []);

  useFetchOnMount(load);

  if (!summary) return null;

  const vital = (name: string) => summary.vitals[name] ?? { p75: 0, count: 0 };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Dashboard health</CardTitle>
        <CardDescription>
          Last {summary.windowHours} hours of browser RUM from named wall screens:
          Core Web Vitals, JavaScript/resource errors, and dashboard layout
          shrink events.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          {VITAL_NAMES.map((name) => (
            <div key={name}>
              <div className="text-xs text-muted-foreground">{name}</div>
              <div className="font-medium">{formatVital(name, vital(name).p75)}</div>
              <div className="text-xs text-muted-foreground">
                {vital(name).count} samples
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <div className="text-xs text-muted-foreground">Page loads</div>
            <div className="font-medium">{summary.counts.pageLoads}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Errors</div>
            <div className="font-medium">{summary.counts.errors}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Layout shrinks</div>
            <div className="font-medium">{summary.counts.layoutShrinks}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Sessions</div>
            <div className="font-medium">{summary.counts.sessions}</div>
          </div>
        </div>

        {summary.recent.length > 0 ? (
          <div className="space-y-1 text-xs">
            <div className="font-medium">Recent events</div>
            {summary.recent.slice(0, 10).map((event, index) => (
              <div
                key={`${event.at}-${index}`}
                className="flex flex-wrap gap-x-3 gap-y-1 border-t border-border/60 pt-1 text-muted-foreground"
              >
                <span>{new Date(event.at).toLocaleTimeString()}</span>
                <span className="font-medium text-foreground">{event.name}</span>
                {event.value !== undefined && (
                  <span>{formatVital(event.name, event.value)}</span>
                )}
                {event.rating && <span>{event.rating}</span>}
                {event.message && (
                  <span className="max-w-full truncate">{event.message}</span>
                )}
                {event.path && <span>{event.path}</span>}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No client telemetry yet.</p>
        )}
      </CardContent>
    </Card>
  );
}
