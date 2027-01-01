'use client';

/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from 'react';
import { BellRing, Camera, Video, X } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useTimeFormat } from '@/components/providers';
import { describeFrigateAlert, formatCameraName, type FrigateAlert } from '@/lib/frigate/types';
import { formatDisplayTime } from '@/lib/utils/timeFormat';
import { cn } from '@/lib/utils';
import { FLOATING_CARD_SIZE } from '@/components/dashboard/floatingCardSize';
import { useFrigateAlertContext } from './FrigateAlertProvider';

const FRAME_RETRY_MS = 2_000;

function LiveCameraFrame({ camera, active }: { camera: string; active: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const imageRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!active || !failed) return;
    const timer = setTimeout(() => {
      setFailed(false);
      setAttempt((value) => value + 1);
    }, FRAME_RETRY_MS);
    return () => clearTimeout(timer);
  }, [active, failed]);

  const src = `/api/frigate/cameras/${encodeURIComponent(camera)}/stream?t=${attempt}`;

  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;
    image.src = src;
    return () => {
      // Chromium keeps a multipart/x-mixed-replace image request running after
      // the <img> is removed from the DOM. Clearing src closes the MJPEG stream
      // so an expired alert does not keep streaming into the Kitchen kiosk and
      // saturating its Wi-Fi link.
      image.src = '';
    };
  }, [src]);

  return (
    <div
      className="h-full w-full"
      data-testid="frigate-camera-frame"
    >
      <img
        key={attempt}
        ref={imageRef}
        alt={`${formatCameraName(camera)} camera feed`}
        className={cn(
          'h-full w-full object-contain transition-opacity duration-150',
          failed ? 'opacity-0' : 'opacity-100'
        )}
        onLoad={() => {
          if (failed) setFailed(false);
        }}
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
      className={cn('flex flex-col gap-3 overflow-hidden p-4', FLOATING_CARD_SIZE)}
      aria-label={`${selected.cameraName} camera alert`}
      data-testid="frigate-alert-card"
    >
      <CardHeader className="shrink-0 flex-row items-start justify-between gap-3 space-y-0 p-0">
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

      <CardContent className="flex min-h-0 flex-1 flex-col gap-3 p-0">
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg bg-black">
          <LiveCameraFrame key={selected.camera} camera={selected.camera} active />
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 text-xs text-muted-foreground">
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
            className="flex shrink-0 gap-2 overflow-x-auto border-t border-border pt-3"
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
                    : 'border-border text-muted-foreground hover:bg-accent'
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
 * The camera alert card. Inside the dashboard it is a slot in the shared
 * FloatingCardStack (so it wraps beside/above media and radar cards); the
 * root overlay uses the same card on routes without that stack.
 */
export function FrigateAlertCard() {
  const context = useFrigateAlertContext();
  if (!context?.selected) return null;
  return (
    <AlertCard
      alerts={context.alerts}
      selected={context.selected}
      onSelect={context.select}
      onDismiss={context.dismiss}
    />
  );
}
