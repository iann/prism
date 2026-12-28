'use client';

import { FrigateAlertCard } from './FrigateAlertCard';
import { useFrigateAlertContext } from './FrigateAlertProvider';
import { useFloatingCardStackMounted } from '@/components/dashboard/floatingCardStackPresence';

/**
 * Root-level fallback for routes where the dashboard's FloatingCardStack is
 * not mounted (other pages, phone layout, or the editor). On the dashboard the
 * alert card lives in the same stack as the media and radar cards.
 */
export function FrigateAlertOverlay() {
  const context = useFrigateAlertContext();
  const stackMounted = useFloatingCardStackMounted();

  if (stackMounted || !context?.selected) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[10000] flex justify-end p-4 [padding-bottom:calc(1rem+env(safe-area-inset-bottom))] [padding-left:calc(1rem+env(safe-area-inset-left))] [padding-right:calc(1rem+env(safe-area-inset-right))]"
      data-testid="frigate-alert-overlay"
    >
      <div
        className="pointer-events-auto w-[min(32rem,calc(100vw-2rem))] max-w-full"
        data-auto-hide-keep
      >
        <FrigateAlertCard />
      </div>
    </div>
  );
}
