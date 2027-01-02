/** @jest-environment jsdom */

import React from 'react';
import { render } from '@testing-library/react';
import { applyAppTheme, appThemes } from '@/lib/themes/appThemes';
import { DayHeader } from '../WeatherForecastBar';
import type { ForecastDay } from '../WeatherWidget';

const units = {
  temperature: 'F' as const,
  windSpeed: 'mph' as const,
  precipitation: 'in' as const,
};

function makeToday(overrides: Partial<ForecastDay> = {}): ForecastDay {
  const now = new Date();
  const date = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  return makeDay({ date, dayName: 'Today', ...overrides });
}

beforeEach(() => {
  window.localStorage.clear();
});

const weatherRangeStops = [
  '--weather-temp-very-cold',
  '--weather-temp-freezing',
  '--weather-temp-cold',
  '--weather-temp-cool',
  '--weather-temp-mild',
  '--weather-temp-warm',
  '--weather-temp-hot',
  '--weather-temp-very-hot',
] as const;

function makeDay(overrides: Partial<ForecastDay> = {}): ForecastDay {
  return {
    date: new Date(Date.now() + 86_400_000),
    dayName: 'Tue',
    high: 88,
    low: 32,
    condition: 'sunny',
    ...overrides,
  };
}

describe.each([
  ['light', 'kitchen-calm'],
  ['dark', 'kitchen-calm'],
] as const)('weather range colors in %s mode', (variant, themeId) => {
  beforeEach(() => {
    applyAppTheme(themeId, variant);
  });

  it('uses the vivid display ramp and the thicker range treatment', () => {
    const { container } = render(<DayHeader days={[makeDay()]} units={units} />);
    const range = container.querySelector('[data-weather-temperature-range]');

    expect(range).not.toBeNull();
    expect(range?.className).toContain('h-3');
    expect(range?.className).not.toContain('opacity-80');
    expect(range?.getAttribute('style')).toContain('--weather-forecast-freezing');
    expect(range?.getAttribute('style')).toContain('--weather-forecast-hot');
    expect(range?.getAttribute('style')).toContain('saturate(1.22)');
  });
});

describe('current temperature tick', () => {
  it('renders only on today and positions at the proportional temperature', () => {
    const { container } = render(
      <DayHeader
        days={[makeToday({ low: 32, high: 88 }), makeDay({ low: 30, high: 80 })]}
        units={units}
        currentTemperature={60}
      />
    );
    const ticks = container.querySelectorAll('[data-weather-current-temp-tick]');

    expect(ticks).toHaveLength(1);
    expect(ticks[0]?.getAttribute('data-tick-pct')).toBe('50');
  });

  it.each([
    [92, 32, 92, '100'],
    [95, 32, 95, '100'],
    [28, 28, 88, '0'],
    [20, 20, 88, '0'],
  ] as const)(
    'expands today’s range by whole degrees when current %s is outside',
    (currentTemperature, expectedLow, expectedHigh, expectedTickPct) => {
      const { container } = render(
        <DayHeader
          days={[
            makeToday({ low: 32, high: 88 }),
            makeDay({ low: 30, high: 80 }),
          ]}
          units={units}
          currentTemperature={currentTemperature}
        />
      );
      const rows = container.querySelectorAll('[data-day-row]');
      const todayText = rows[0]?.textContent ?? '';
      const otherText = rows[1]?.textContent ?? '';
      const tick = container.querySelector('[data-weather-current-temp-tick]') as HTMLElement;

      expect(todayText).toContain(`${expectedLow}°`);
      expect(todayText).toContain(`${expectedHigh}°`);
      expect(tick.getAttribute('data-tick-pct')).toBe(expectedTickPct);
      expect(otherText).toContain('30°');
      expect(otherText).toContain('80°');
    }
  );

  it('centers the tick when the day has no temperature range', () => {
    const { container } = render(
      <DayHeader
        days={[makeToday({ low: 50, high: 50 })]}
        units={units}
        currentTemperature={50}
      />
    );
    const tick = container.querySelector('[data-weather-current-temp-tick]') as HTMLElement;

    expect(tick.getAttribute('data-tick-pct')).toBe('50');
  });

  it('omits the tick when current temperature is unavailable', () => {
    const { container } = render(
      <DayHeader days={[makeToday({ low: 32, high: 88 })]} units={units} />
    );

    expect(container.querySelector('[data-weather-current-temp-tick]')).toBeNull();
  });

  it('keeps an expanded high after the current temperature falls back inside', () => {
    const days = [makeToday({ low: 32, high: 88 }), makeDay({ low: 30, high: 80 })];
    const { container, rerender } = render(
      <DayHeader days={days} units={units} currentTemperature={92} location="Test City" />
    );

    expect(container.querySelector('[data-day-row]')?.textContent).toContain('92°');

    rerender(
      <DayHeader days={days} units={units} currentTemperature={80} location="Test City" />
    );

    const todayRow = container.querySelector('[data-day-row]');
    const tick = container.querySelector('[data-weather-current-temp-tick]');
    expect(todayRow?.textContent).toContain('92°');
    expect(tick?.getAttribute('data-tick-pct')).toBe('80');
  });

  it('keeps an expanded low after the current temperature rises back inside', () => {
    const days = [makeToday({ low: 32, high: 88 }), makeDay({ low: 30, high: 80 })];
    const { container, rerender } = render(
      <DayHeader days={days} units={units} currentTemperature={28} location="Test City" />
    );

    expect(container.querySelector('[data-day-row]')?.textContent).toContain('28°');

    rerender(
      <DayHeader days={days} units={units} currentTemperature={50} location="Test City" />
    );

    const todayRow = container.querySelector('[data-day-row]');
    expect(todayRow?.textContent).toContain('28°');
    expect(todayRow?.textContent).toContain('88°');
  });

  it('restores the stored expanded range after a remount', () => {
    const days = [makeToday({ low: 32, high: 88 }), makeDay({ low: 30, high: 80 })];
    const first = render(
      <DayHeader days={days} units={units} currentTemperature={92} location="Persisted City" />
    );

    expect(first.container.querySelector('[data-day-row]')?.textContent).toContain('92°');
    first.unmount();

    const second = render(
      <DayHeader days={days} units={units} currentTemperature={80} location="Persisted City" />
    );
    const todayRow = second.container.querySelector('[data-day-row]');
    const tick = second.container.querySelector('[data-weather-current-temp-tick]');
    expect(todayRow?.textContent).toContain('92°');
    expect(tick?.getAttribute('data-tick-pct')).toBe('80');
  });

  it('scopes stored ranges to the weather location', () => {
    const days = [makeToday({ low: 32, high: 88 })];
    const first = render(
      <DayHeader days={days} units={units} currentTemperature={92} location="Place A" />
    );
    first.unmount();

    const second = render(
      <DayHeader days={days} units={units} currentTemperature={80} location="Place B" />
    );

    expect(second.container.querySelector('[data-day-row]')?.textContent).toContain('88°');
    expect(second.container.querySelector('[data-day-row]')?.textContent).not.toContain('92°');
  });
});

describe('weather temperature theme tokens', () => {
  it('defines a complete, mode-aware ramp for every named theme', () => {
    for (const theme of Object.values(appThemes)) {
      for (const variant of ['light', 'dark'] as const) {
        for (const stop of weatherRangeStops) {
          expect(theme[variant][stop]).toBeTruthy();
        }
      }
    }

    expect(appThemes['kitchen-calm'].light['--weather-temp-very-cold']).not.toBe(
      appThemes['kitchen-calm'].dark['--weather-temp-very-cold']
    );
    expect(appThemes['kitchen-calm'].light['--weather-temp-cool']).not.toBe(
      appThemes['warm-clay'].light['--weather-temp-cool']
    );
  });
});
