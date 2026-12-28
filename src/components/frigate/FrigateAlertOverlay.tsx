'use client';

/* eslint-disable @next/next/no-img-element */

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { BellRing, Camera, Video, X } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useAuth, useTimeFormat } from '@/components/providers';
import { useAwayMode } from '@/lib/hooks/useAwayMode';
import { useFrigateAlerts } from '@/lib/hooks/useFrigateAlerts';
import { describeFrigateAlert, formatCameraName, type FrigateAlert } from '@/lib/frigate/types';
import { formatDisplayTime } from '@/lib/utils/timeFormat';
import { cn } from '@/lib/utils';

const FRAME_REFRESH_MS = 700;
const FRAME_ERROR_RETRY_MS = 2_000;

function isSuppressedRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname === '/settings' ||
    pathname.startsWith('/settings/') ||
    pathname === '/login' ||
    pathname.startsWith('/login/') ||
    pathname === '/auth' ||
    pathname.startsWith('/auth/') ||
    pathname === '/pin' ||
    pathname.startsWith('/pin/') ||
    pathname === '/setup' ||
    pathname.startsWith('/setup/') ||
    pathname === '/pair' ||
    pathname.startsWith('/pair/')
  );
}

function LiveCameraFrame({ camera, active }: { camera: string; active: boolean }) {
  const [tick, setTick] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(
      () => setTick((value) => value + 1),
      failed ? FRAME_ERROR_RETRY_MS : FRAME_REFRESH_MS
    );
    return () => clearTimeout(timer);
  }, [active, camera, failed, tick]);

  const src = `/api/frigate/cameras/${encodeURIComponent(camera)}/frame?t=${tick}`;

  return (
    <div
      className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-black"
      data-testid="frigate-camera-frame"
    >
      <img
        src={src}
        alt={`${formatCameraName(camera)} camera feed`}
        className={cn(
          'h-full w-full object-contain transition-opacity duration-150',
          failed ? 'opacity-0' : 'opacity-100'
        )}
        onLoad={() => setFailed(false)}
        onError={() => setFailed(true)}
        draggable={false}
      />
      {failed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-white/70">
          <Camera className="h-8 w-8 opacity-60" aria-hidden="true" />
          <span>Camera feed unavailable</span>
        </div>
      )}
      {!failed && (
        <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/65 px-2 py-1 text-xs font-medium text-white">
          <Video className="h-3.5 w-3.5" aria-hidden="true" /> Live
        </span>
      )}
    </div>
  );
}

function AlertCard({
  alerts,
  selected,
  onSelect,
  onDismiss,
}: {
  alerts: FrigateAlert[];
  selected: FrigateAlert;
  onSelect: (id: string) => void;
  onDismiss: (id: string) => void;
}) {
  const { timeFormat, displayTimezone } = useTimeFormat();
  const occurred = new Date(selected.occurredAt);
  const occurredText = Number.isFinite(occurred.getTime())
    ? formatDisplayTime(occurred, timeFormat, {}, displayTimezone)
    : '';

  return (
    <Card
      className="w-full overflow-hidden border-border/70 bg-card/95 shadow-xl backdrop-blur-sm"
      aria-label={`${selected.cameraName} camera alert`}
      data-testid="frigate-alert-card"
    >
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0 p-4 pb-3">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base">
            {selected.kind === 'doorbell' ? (
              <BellRing className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
            ) : (
              <Camera className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
            )}
            <span className="truncate">{selected.cameraName}</span>
          </CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">{describeFrigateAlert(selected)}</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-11 w-11 shrink-0"
          onClick={() => onDismiss(selected.id)}
          aria-label={`Dismiss ${selected.cameraName} camera alert`}
          title="Dismiss"
        >
          <X className="h-5 w-5" />
        </Button>
      </CardHeader>

      <CardContent className="space-y-3 p-4 pt-0">
        <LiveCameraFrame key={selected.camera} camera={selected.camera} active />

        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-1 truncate">
            {selected.kind === 'doorbell' ? 'Rang' : 'Detected'}
            {occurredText ? ` · ${occurredText}` : ''}
          </span>
          {typeof selected.score === 'number' && selected.kind === 'object' && (
            <span className="shrink-0">{Math.round(selected.score * 100)}%</span>
          )}
        </div>

        {alerts.length > 1 && (
          <div
            className="flex gap-2 overflow-x-auto border-t border-border/60 pt-3"
            aria-label="Other camera alerts"
            role="tablist"
          >
            {alerts.map((alert) => (
              <button
                key={alert.id}
                type="button"
                role="tab"
                aria-selected={alert.id === selected.id}
                onClick={() => onSelect(alert.id)}
                className={cn(
                  'min-h-11 shrink-0 rounded-lg border px-3 text-left text-xs transition-colors',
                  alert.id === selected.id
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border/70 text-muted-foreground hover:bg-accent'
                )}
              >
                <span className="block max-w-40 truncate font-medium">{alert.cameraName}</span>
                <span className="block">{alert.kind === 'doorbell' ? 'Doorbell' : alert.label}</span>
              </button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Root-level alert surface: appears over the screensaver when Frigate sees an
 * object or the doorbell relay reports a ring. Settings, sign-in screens, Away
 * mode and the PIN box suppress it so camera footage never lands on a
 * privacy-sensitive surface.
 */
export function FrigateAlertOverlay() {
  const pathname = usePathname();
  const { isAway } = useAwayMode();
  const { isAuthenticating } = useAuth();
  const suppressed = isAway || isAuthenticating || isSuppressedRoute(pathname);
  const { alerts, dismiss } = useFrigateAlerts(!suppressed);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = alerts.find((alert) => alert.id === selectedId) ?? alerts[0] ?? null;

  if (suppressed || !selected) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[10000] flex justify-end p-4 [padding-bottom:calc(1rem+env(safe-area-inset-bottom))] [padding-left:calc(1rem+env(safe-area-inset-left))] [padding-right:calc(1rem+env(safe-area-inset-right))]"
      data-testid="frigate-alert-overlay"
    >
      <div
        className="pointer-events-auto w-[min(32rem,calc(100vw-2rem))] max-w-full"
        data-auto-hide-keep
      >
        <AlertCard
          alerts={alerts}
          selected={selected}
          onSelect={setSelectedId}
          onDismiss={dismiss}
        />
      </div>
    </div>
  );
}
