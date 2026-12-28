'use client';

import * as React from 'react';
import { Camera, Loader2, PlugZap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/use-toast';
import { ProviderCardShell } from '../shared/ProviderCardShell';
import { useFetchOnMount } from '@/lib/hooks/useFetchOnMount';
import { formatCameraName } from '@/lib/frigate/types';

type Status = {
  configured: boolean;
  enabled: boolean;
  baseUrl: string | null;
  username: string;
  hasPassword: boolean;
  cameras: string[];
  availableCameras: string[];
  doorbellToken: string | null;
};

const statusUrl = '/api/integrations/frigate/config';
const testUrl = '/api/integrations/frigate/test';

export function FrigateCameraProviderCard() {
  const [status, setStatus] = React.useState<Status | null>(null);
  const [baseUrl, setBaseUrl] = React.useState('');
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [enabled, setEnabled] = React.useState(true);
  const [selectedCameras, setSelectedCameras] = React.useState<string[]>([]);
  const [availableCameras, setAvailableCameras] = React.useState<string[]>([]);
  const [doorbellToken, setDoorbellToken] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>('status');
  const [message, setMessage] = React.useState<string | null>(null);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const refresh = React.useCallback(async () => {
    setBusy('status');
    try {
      const response = await fetch(statusUrl, { cache: 'no-store' });
      if (!response.ok) throw new Error('Unable to load Frigate status');
      const next: Status = await response.json();
      setStatus(next);
      setBaseUrl(next.baseUrl ?? '');
      setUsername(next.username ?? '');
      setPassword('');
      setEnabled(next.configured ? next.enabled : true);
      setAvailableCameras(next.availableCameras ?? []);
      setSelectedCameras(
        next.cameras && next.cameras.length > 0 ? next.cameras : (next.availableCameras ?? [])
      );
      setDoorbellToken(next.doorbellToken ?? null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to load status');
    } finally {
      setBusy(null);
    }
  }, []);

  useFetchOnMount(refresh);

  const toggleCamera = (camera: string) => {
    setSelectedCameras((current) =>
      current.includes(camera) ? current.filter((item) => item !== camera) : [...current, camera]
    );
  };

  const request = async (action: 'test' | 'save') => {
    setMessage(null);
    if (!baseUrl.trim()) {
      setMessage('Frigate URL is required.');
      return;
    }
    if (action === 'save' && availableCameras.length > 0 && selectedCameras.length === 0) {
      setMessage('Select at least one camera.');
      return;
    }
    setBusy(action);
    try {
      const payload =
        action === 'save'
          ? { baseUrl: baseUrl.trim(), username: username.trim(), password, enabled, cameras: selectedCameras }
          : { baseUrl: baseUrl.trim(), username: username.trim(), password };
      const response = await fetch(action === 'save' ? statusUrl : testUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `${action} failed`);
      if (action === 'test') {
        const cameras: string[] = Array.isArray(body.cameras) ? body.cameras : [];
        setAvailableCameras(cameras);
        setSelectedCameras((current) => {
          const kept = current.filter((camera) => cameras.includes(camera));
          return kept.length > 0 ? kept : cameras;
        });
        setMessage(
          `Connected to Frigate${body.version ? ` ${body.version}` : ''}. Found ${cameras.length} camera${cameras.length === 1 ? '' : 's'}.`
        );
        toast({ title: 'Frigate connection successful', variant: 'success' });
      } else {
        setMessage('Frigate configuration saved.');
        toast({ title: 'Frigate configuration saved', variant: 'success' });
        await refresh();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : `${action} failed`);
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    setBusy('disconnect');
    setMessage(null);
    try {
      const response = await fetch(statusUrl, { method: 'DELETE' });
      if (!response.ok) throw new Error('Disconnect failed');
      setStatus({
        configured: false,
        enabled: false,
        baseUrl: null,
        username: '',
        hasPassword: false,
        cameras: [],
        availableCameras: [],
        doorbellToken: null,
      });
      setBaseUrl('');
      setUsername('');
      setPassword('');
      setEnabled(true);
      setSelectedCameras([]);
      setAvailableCameras([]);
      setDoorbellToken(null);
      setMessage('Frigate disconnected.');
      toast({ title: 'Frigate disconnected', variant: 'success' });
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Disconnect failed');
    } finally {
      setBusy(null);
    }
  };

  const token = doorbellToken ?? status?.doorbellToken ?? null;
  const endpoint = `${origin || 'http://your-prism-host'}/api/frigate/doorbell`;

  return (
    <ProviderCardShell
      id="frigate"
      name="Frigate Cameras"
      icon={<Camera className="h-6 w-6 text-slate-500" aria-hidden="true" />}
      status={status?.configured && status.enabled ? 'connected' : 'disconnected'}
      description="Show a live camera feed over the dashboard when Frigate detects an object or a doorbell rings."
      primaryAction={
        <Button size="sm" onClick={() => void request('save')} disabled={busy !== null}>
          {busy === 'save' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Save
        </Button>
      }
    >
      <div className="space-y-4 border-t p-4">
        <p className="text-sm text-muted-foreground">
          Point this at your Frigate API. Credentials are optional when Prism reaches Frigate&apos;s
          internal port directly; use the username and password for Frigate&apos;s authenticated UI
          port on the LAN.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="frigate-url">Frigate URL</Label>
            <Input
              id="frigate-url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="http://frigate:5000 or https://frigate.example.ts.net"
            />
          </div>
          <div>
            <Label htmlFor="frigate-username">Username</Label>
            <Input
              id="frigate-username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="admin"
              autoComplete="off"
            />
          </div>
          <div>
            <Label htmlFor="frigate-password">Password</Label>
            <Input
              id="frigate-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={
                status?.hasPassword ? 'Saved; enter a new password to change it' : 'Frigate password'
              }
              autoComplete="new-password"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          Enable camera alerts
        </label>

        {availableCameras.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Cameras</legend>
            <div className="flex flex-wrap gap-3">
              {availableCameras.map((camera) => (
                <label key={camera} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selectedCameras.includes(camera)}
                    onChange={() => toggleCamera(camera)}
                  />
                  {formatCameraName(camera)}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void request('test')} disabled={busy !== null}>
            {busy === 'test' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <PlugZap className="mr-2 h-4 w-4" />
            )}
            Test connection
          </Button>
          {status?.configured && (
            <Button
              variant="ghost"
              className="text-destructive"
              onClick={() => void disconnect()}
              disabled={busy !== null}
            >
              Disconnect
            </Button>
          )}
        </div>

        {message && (
          <p role="status" className="text-sm text-muted-foreground">
            {message}
          </p>
        )}

        {status?.configured && token && (
          <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-xs">
            <p className="font-medium text-sm">Doorbell webhook</p>
            <p className="text-muted-foreground">
              Send a POST here from the doorbell relay with the bearer token below and a JSON body
              identifying the Frigate camera.
            </p>
            <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded bg-background/70 p-2 font-mono text-[11px]">
{`POST ${endpoint}
Authorization: Bearer ${token}
Content-Type: application/json

{"camera":"front_door"}`}
            </pre>
          </div>
        )}
      </div>
    </ProviderCardShell>
  );
}
