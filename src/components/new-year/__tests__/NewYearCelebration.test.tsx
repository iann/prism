/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { NEW_YEAR_WELCOME_DELAY_MS } from '@/lib/newYearCelebration';

const mockInstance = Object.assign(
  jest.fn(() => Promise.resolve()),
  { reset: jest.fn() }
);
const mockCreate = jest.fn(() => mockInstance);

jest.mock('canvas-confetti', () => ({
  __esModule: true,
  default: { create: mockCreate },
}));

jest.mock('@/lib/hooks/usePrefersReducedMotion', () => ({
  usePrefersReducedMotion: () => false,
}));

jest.mock('@/components/providers/TimeFormatProvider', () => ({
  useDisplayToday: () => ({ today: '2026-12-31', timeZone: 'America/New_York' }),
}));

import {
  NewYearButton,
  NewYearCelebration,
  cancelNewYearShow,
  triggerNewYearShow,
} from '..';

describe('NewYearCelebration & NewYearButton', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    mockCreate.mockClear();
    mockInstance.mockClear();
    mockInstance.reset.mockClear();
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('hides manual button at 6:59 PM Dec 31 and ignores manual trigger before 7 PM', () => {
    jest.setSystemTime(new Date('2026-12-31T18:59:00-05:00'));
    const { container } = render(
      <>
        <NewYearCelebration />
        <NewYearButton />
      </>
    );

    expect(screen.queryByRole('button', { name: 'Start New Year celebration' })).toBeNull();
    act(() => triggerNewYearShow({ mode: 'full' }));
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('shows manual button at 7:00 PM Dec 31, launches on tap, and dismisses on overlay tap or Escape', () => {
    jest.setSystemTime(new Date('2026-12-31T19:00:00-05:00'));
    const { container } = render(
      <>
        <NewYearCelebration />
        <NewYearButton />
      </>
    );

    const btn = screen.getByRole('button', { name: 'Start New Year celebration' });
    expect(btn.parentElement?.className).toContain('bottom-0');
    fireEvent.click(btn);
    expect(container.querySelectorAll('canvas').length).toBeGreaterThanOrEqual(1);

    // Close pill button dismisses the show without swallowing dashboard taps
    fireEvent.click(screen.getByRole('button', { name: 'Close New Year celebration' }));
    expect(container.querySelector('canvas')).toBeNull();

    // Relaunch and dismiss with Escape
    fireEvent.click(btn);
    expect(container.querySelectorAll('canvas').length).toBeGreaterThanOrEqual(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(container.querySelector('canvas')).toBeNull();

    act(() => cancelNewYearShow());
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('opens the mode and sound picker on long-press', () => {
    jest.setSystemTime(new Date('2026-12-31T20:00:00-05:00'));
    const { container } = render(
      <>
        <NewYearCelebration />
        <NewYearButton />
      </>
    );

    const btn = screen.getByRole('button', { name: 'Start New Year celebration' });
    fireEvent.pointerDown(btn);
    act(() => jest.advanceTimersByTime(500));
    fireEvent.pointerUp(btn);

    expect(screen.getByRole('menu', { name: 'New Year show options' })).toBeTruthy();
    const soundItem = screen.getByRole('menuitemcheckbox', { name: /Sound/i });
    fireEvent.click(soundItem);
    expect(soundItem.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getByRole('menuitem', { name: 'Lasers' }));
    expect(container.querySelectorAll('canvas').length).toBeGreaterThanOrEqual(1);
    act(() => cancelNewYearShow());
  });

  it('stacks NewYearButton above PartyModeButton when a birthday also lands on Dec 31 or Jan 1', () => {
    jest.setSystemTime(new Date('2026-12-31T20:00:00-05:00'));
    render(
      <NewYearButton
        celebrations={[
          {
            name: 'Holiday Kid',
            birthDate: '2018-12-31',
            eventType: 'birthday',
            partyModeEnabled: true,
          },
        ]}
      />
    );

    const btn = screen.getByRole('button', { name: 'Start New Year celebration' });
    expect(btn.parentElement?.className).toContain('bottom-[72px]');
  });

  it('auto-triggers a portion on Jan 1 after the welcome delay', () => {
    jest.setSystemTime(new Date('2027-01-01T00:00:05-05:00'));
    const { container } = render(<NewYearCelebration random={() => 0.1} />);

    expect(container.querySelector('canvas')).toBeNull();
    act(() => jest.advanceTimersByTime(NEW_YEAR_WELCOME_DELAY_MS));
    expect(container.querySelectorAll('canvas').length).toBeGreaterThanOrEqual(1);
  });
});
