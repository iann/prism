'use client';

import { useEffect } from 'react';
import { isNamedScreen } from '@/lib/displays/namedScreen';
import { isChunkLoadError, reloadForChunkError } from '@/lib/rum/chunkError';

/**
 * A named wall screen reports front-end trouble to the display heartbeat log:
 * JavaScript/resource errors and the layout metrics that explain the
 * occasional "dashboard shrunk into the middle" state. The heartbeat route
 * logs `[client-monitor]` records into the server journal; it never changes
 * the dashboard or its data.
 *
 * The likely shrink cause is pinch-zoom on a touchscreen: the app viewport
 * deliberately allows user scaling for accessibility, and a stray pinch
 * shrinks the page around the pinch centre until a reload. The kiosk also
 * disables pinch at the Chromium level. If it still happens, `visualViewport
 * .scale` and the dashboard root bounds are recorded here.
 */
export function DashboardHealthMonitor() {
  useEffect(() => {
    if (!isNamedScreen()) return;

    const lastReport = new Map<string, number>();
    let missingSamples = 0;

    const report = (type: string, message: string, metrics: Record<string, unknown>) => {
      const now = Date.now();
      if (now - (lastReport.get(type) ?? 0) < 30_000) return;
      lastReport.set(type, now);

      void fetch('/api/displays/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          width: window.innerWidth,
          height: window.innerHeight,
          clientEvent: {
            type,
            message: message.slice(0, 500),
            metrics,
            path: window.location.pathname,
            at: new Date().toISOString(),
          },
        }),
      }).catch(() => {
        // The heartbeat is best-effort; never affect the dashboard.
      });
    };

    const sampleLayout = () => {
      const onDashboard =
        window.location.pathname === '/' || window.location.pathname.startsWith('/d/');
      const root = document.querySelector<HTMLElement>('[data-dashboard-root]');
      if (!root) {
        // A wall that never painted the dashboard is the "blank screen" case.
        if (onDashboard) {
          missingSamples += 1;
          if (missingSamples === 10) {
            report('dashboard-missing', 'no dashboard root after 20s', {
              innerWidth: window.innerWidth,
              innerHeight: window.innerHeight,
              path: window.location.pathname,
            });
          }
        }
        return;
      }
      missingSamples = 0;

      const rect = root.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const viewport = window.visualViewport;
      const scale = viewport?.scale ?? 1;
      const metrics = {
        scale,
        devicePixelRatio: window.devicePixelRatio,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        visualWidth: viewport?.width ?? null,
        visualHeight: viewport?.height ?? null,
        rootWidth: Math.round(rect.width),
        rootHeight: Math.round(rect.height),
        rootZoom: getComputedStyle(root).zoom,
      };

      const shrunkByScale = Math.abs(scale - 1) > 0.02;
      const shrunkByBox =
        (window.innerWidth > 0 && rect.width < window.innerWidth * 0.5) ||
        // A grid whose tiles failed can collapse without changing its width.
        (window.innerHeight > 0 && rect.height < window.innerHeight * 0.5);
      if (shrunkByScale || shrunkByBox) {
        report(
          'layout-shrink',
          shrunkByScale
            ? `visualViewport.scale=${scale.toFixed(3)}`
            : `dashboard root is ${Math.round(rect.width)}x${Math.round(rect.height)}px of ${window.innerWidth}x${window.innerHeight}px`,
          metrics,
        );
      }
    };

    const onError = (event: Event) => {
      const errorEvent = event as ErrorEvent;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const source =
          (target as HTMLScriptElement).src ||
          (target as HTMLLinkElement).href ||
          '';
        const chunk = /\/_next\/static\/(chunks|css)\//.test(source);
        report(chunk ? 'chunk-load-error' : 'resource-error', `${target.tagName.toLowerCase()} failed to load`, {
          source: source.slice(0, 500),
          path: window.location.pathname,
        });
        // A missing chunk stays missing; fetch the current build once.
        if (chunk) reloadForChunkError();
        return;
      }
      if (isChunkLoadError(errorEvent.message)) {
        report('chunk-load-error', errorEvent.message, {
          source: errorEvent.filename,
          line: errorEvent.lineno,
          column: errorEvent.colno,
        });
        reloadForChunkError();
        return;
      }
      report('js-error', errorEvent.message || 'unknown error', {
        source: errorEvent.filename,
        line: errorEvent.lineno,
        column: errorEvent.colno,
      });
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      if (isChunkLoadError(reason)) {
        report(
          'chunk-load-error',
          reason instanceof Error ? reason.message : String(reason),
          { path: window.location.pathname },
        );
        reloadForChunkError();
        return;
      }
      report(
        'unhandled-rejection',
        reason instanceof Error ? reason.message : String(reason),
        reason instanceof Error ? { stack: (reason.stack ?? '').slice(0, 1000) } : {},
      );
    };

    window.addEventListener('error', onError, true);
    window.addEventListener('unhandledrejection', onRejection);
    window.addEventListener('resize', sampleLayout);
    window.visualViewport?.addEventListener('resize', sampleLayout);
    const interval = window.setInterval(sampleLayout, 2_000);
    sampleLayout();

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('error', onError, true);
      window.removeEventListener('unhandledrejection', onRejection);
      window.removeEventListener('resize', sampleLayout);
      window.visualViewport?.removeEventListener('resize', sampleLayout);
    };
  }, []);

  return null;
}
