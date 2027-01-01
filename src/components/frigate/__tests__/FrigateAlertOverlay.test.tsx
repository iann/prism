/** @jest-environment jsdom */

jest.mock('next/navigation', () => ({ usePathname: jest.fn() }));
jest.mock('@/lib/hooks/useAwayMode', () => ({
  useAwayMode: jest.fn(() => ({ isAway: false })),
}));
jest.mock('@/components/providers', () => ({
  useAuth: () => ({ isAuthenticating: false }),
  useTimeFormat: () => ({ timeFormat: '12h', displayTimezone: 'UTC' }),
}));
jest.mock('@/lib/hooks/useFrigateAlerts', () => ({ useFrigateAlerts: jest.fn() }));

import { act, fireEvent, render, screen } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import { useFrigateAlerts } from '@/lib/hooks/useFrigateAlerts';
import { FloatingCardStack } from '@/components/dashboard/FloatingCardStack';
import { resetFloatingCardStackPresenceForTests } from '@/components/dashboard/floatingCardStackPresence';
import { FrigateAlertCard } from '../FrigateAlertCard';
import { FrigateAlertOverlay } from '../FrigateAlertOverlay';
import { FrigateAlertProvider } from '../FrigateAlertProvider';
import type { FrigateAlert } from '@/lib/frigate/types';

const now = Date.now();
const objectAlert: FrigateAlert = {
  id: 'object:1',
  kind: 'object',
  camera: 'front_door',
  cameraName: 'Front Door',
  label: 'person',
  score: 0.82,
  occurredAt: new Date(now - 2000).toISOString(),
  expiresAt: new Date(now + 28_000).toISOString(),
};
const doorbellAlert: FrigateAlert = {
  id: 'doorbell:side_door:1',
  kind: 'doorbell',
  camera: 'side_door',
  cameraName: 'Side Door',
  label: 'doorbell',
  score: null,
  occurredAt: new Date(now - 1000).toISOString(),
  expiresAt: new Date(now + 59_000).toISOString(),
};

function renderWithProvider(children: React.ReactNode) {
  return render(<FrigateAlertProvider>{children}</FrigateAlertProvider>);
}

beforeEach(() => {
  resetFloatingCardStackPresenceForTests();
  jest.mocked(usePathname).mockReturnValue('/');
  jest.mocked(useFrigateAlerts).mockReturnValue({
    alerts: [doorbellAlert, objectAlert],
    dismiss: jest.fn(),
  });
});

describe('FrigateAlertOverlay', () => {
  it('shows the doorbell alert with a live frame and dismisses it', () => {
    const dismiss = jest.fn();
    jest.mocked(useFrigateAlerts).mockReturnValue({
      alerts: [doorbellAlert, objectAlert],
      dismiss,
    });
    renderWithProvider(<FrigateAlertOverlay />);

    expect(screen.getByTestId('frigate-alert-card')).toBeTruthy();
    expect(screen.getAllByText('Side Door').length).toBeGreaterThan(0);
    expect(screen.getByText('Doorbell rang')).toBeTruthy();
    const img = screen.getByAltText('Side Door camera feed') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('/api/frigate/cameras/side_door/stream?t=0');

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss Side Door camera alert' }));
    expect(dismiss).toHaveBeenCalledWith(doorbellAlert.id);
  });

  it('switches between active camera alerts', () => {
    renderWithProvider(<FrigateAlertOverlay />);
    fireEvent.click(screen.getByRole('tab', { name: /Front Door/ }));
    expect(screen.getByText('Person detected')).toBeTruthy();
    const img = screen.getByAltText('Front Door camera feed') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('/api/frigate/cameras/front_door/stream?t=0');
  });

  it('shows an error and retries the stream once the connection fails', () => {
    jest.useFakeTimers();
    try {
      renderWithProvider(<FrigateAlertOverlay />);
      const img = screen.getByAltText('Side Door camera feed') as HTMLImageElement;
      fireEvent.error(img);
      expect(screen.getByText('Camera feed unavailable')).toBeTruthy();

      act(() => {
        jest.advanceTimersByTime(2_000);
      });
      expect(
        (screen.getByAltText('Side Door camera feed') as HTMLImageElement).getAttribute('src')
      ).toBe('/api/frigate/cameras/side_door/stream?t=1');
    } finally {
      jest.useRealTimers();
    }
  });

  it('closes the MJPEG feed when the alert card unmounts', () => {
    const { unmount } = renderWithProvider(<FrigateAlertOverlay />);
    const img = screen.getByAltText('Side Door camera feed') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('/api/frigate/cameras/side_door/stream?t=0');

    unmount();
    expect(img.getAttribute('src')).toBe('');
  });

  it('closes the previous MJPEG feed before retrying the stream', () => {
    jest.useFakeTimers();
    try {
      renderWithProvider(<FrigateAlertOverlay />);
      const firstImage = screen.getByAltText('Side Door camera feed') as HTMLImageElement;
      fireEvent.error(firstImage);

      act(() => {
        jest.advanceTimersByTime(2_000);
      });

      expect(firstImage.getAttribute('src')).toBe('');
      const retriedImage = screen.getByAltText('Side Door camera feed') as HTMLImageElement;
      expect(retriedImage.getAttribute('src')).toBe('/api/frigate/cameras/side_door/stream?t=1');
    } finally {
      jest.useRealTimers();
    }
  });

  it('renders nothing while suppressed on settings', () => {
    jest.mocked(usePathname).mockReturnValue('/settings');
    jest.mocked(useFrigateAlerts).mockReturnValue({ alerts: [doorbellAlert], dismiss: jest.fn() });
    const { container } = renderWithProvider(<FrigateAlertOverlay />);
    expect(container.firstChild).toBeNull();
    expect(useFrigateAlerts).toHaveBeenCalledWith(false);
  });

  it('moves the card into the floating card stack instead of overlapping it', () => {
    renderWithProvider(
      <>
        <FloatingCardStack>
          <div data-testid="radar-slot">radar</div>
          <FrigateAlertCard />
        </FloatingCardStack>
        <FrigateAlertOverlay />
      </>
    );

    const card = screen.getByTestId('frigate-alert-card');
    expect(card.className).toContain('aspect-square');
    expect(card.className).toContain('w-[min(32rem,calc(100vw-2rem))]');
    expect(card.closest('[data-testid="floating-card-stack"]')).toBeTruthy();
    expect(screen.queryByTestId('frigate-alert-overlay')).toBeNull();
    expect(screen.getAllByTestId('frigate-alert-card')).toHaveLength(1);
  });
});
