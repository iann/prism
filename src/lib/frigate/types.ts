export type FrigateAlertKind = 'object' | 'doorbell';

export type FrigateAlert = {
  id: string;
  kind: FrigateAlertKind;
  camera: string;
  cameraName: string;
  label: string;
  score: number | null;
  occurredAt: string;
  expiresAt: string;
};

export function formatCameraName(camera: string): string {
  return camera
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function describeFrigateAlert(alert: Pick<FrigateAlert, 'kind' | 'label'>): string {
  if (alert.kind === 'doorbell') return 'Doorbell rang';
  const label = alert.label.replace(/[_-]+/g, ' ').trim();
  if (!label) return 'Object detected';
  return `${label.charAt(0).toUpperCase()}${label.slice(1)} detected`;
}

export function sortFrigateAlerts(alerts: FrigateAlert[]): FrigateAlert[] {
  return [...alerts].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'doorbell' ? -1 : 1;
    const byTime = Date.parse(b.occurredAt) - Date.parse(a.occurredAt);
    if (byTime !== 0) return byTime;
    return a.id.localeCompare(b.id);
  });
}
