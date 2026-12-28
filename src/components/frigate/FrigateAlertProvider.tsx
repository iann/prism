'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/components/providers';
import { useAwayMode } from '@/lib/hooks/useAwayMode';
import { useFrigateAlerts } from '@/lib/hooks/useFrigateAlerts';
import type { FrigateAlert } from '@/lib/frigate/types';

export type FrigateAlertContextValue = {
  alerts: FrigateAlert[];
  selected: FrigateAlert | null;
  select: (id: string) => void;
  dismiss: (id: string) => void;
};

const FrigateAlertContext = createContext<FrigateAlertContextValue | null>(null);

export function isCameraAlertSuppressedRoute(pathname: string | null): boolean {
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

/**
 * One alert poll shared by the card slot inside the dashboard's floating card
 * stack and the root-level fallback surface (other pages/mobile screensaver).
 * Settings, sign-in screens, Away mode and the PIN box suppress camera
 * footage entirely.
 */
export function FrigateAlertProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { isAway } = useAwayMode();
  const { isAuthenticating } = useAuth();
  const suppressed = isAway || isAuthenticating || isCameraAlertSuppressedRoute(pathname);
  const { alerts: fetchedAlerts, dismiss } = useFrigateAlerts(!suppressed);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const alerts = useMemo(() => (suppressed ? [] : fetchedAlerts), [suppressed, fetchedAlerts]);
  const selected = alerts.find((alert) => alert.id === selectedId) ?? alerts[0] ?? null;

  const value = useMemo<FrigateAlertContextValue>(
    () => ({ alerts, selected, select: setSelectedId, dismiss }),
    [alerts, selected, dismiss]
  );

  return <FrigateAlertContext.Provider value={value}>{children}</FrigateAlertContext.Provider>;
}

/** Null outside the provider so isolated component tests and story-like renders stay harmless. */
export function useFrigateAlertContext(): FrigateAlertContextValue | null {
  return useContext(FrigateAlertContext);
}
