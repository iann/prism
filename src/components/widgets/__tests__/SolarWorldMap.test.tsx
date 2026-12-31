/** @jest-environment jsdom */
import React from 'react';
import * as SunCalc from 'suncalc';
import { act, render, screen, waitFor } from '@testing-library/react';
import {
  DAY_MS,
  geometricAltitude,
  getSolarDay,
  getSubsolarPoint,
  MAP_HEIGHT,
  MAP_WIDTH,
  nightHalfWidth,
  solarDayKey,
} from '@/lib/solar/solar';
import { SolarWorldMap } from '../SolarWorldMap';
import { formatDisplayTime } from '@/lib/utils/timeFormat';
import { setDisplayIdle } from '@/lib/hooks/useDisplayIdle';

describe('SolarWorldMap display', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-06-21T16:00:00Z'));
  });
  afterEach(() => {
    act(() => setDisplayIdle(false));
    jest.useRealTimers();
    window.history.replaceState({}, '', '/');
  });

  it('keeps illumination fixed while the dotted map and local Sun position update live', () => {
    const { container } = render(<SolarWorldMap lat={42.36} lon={-71.06} />);
    const elapsedTrail = screen.getByTestId('solar-arc-elapsed-trail');
    const trailPath = elapsedTrail.getAttribute('d');
    const sunDisc = screen.getByTestId('solar-arc-sun-disc');
    const sunX = sunDisc.getAttribute('cx');
    const cap = container.querySelector('[data-solar-band="0"]')?.getAttribute('d');
    const terminator = screen.getAllByTestId('solar-terminator')[0]?.getAttribute('d');
    const land = screen.getByTestId('world-map-land');
    const mapOffset = land.getAttribute('data-map-offset');
    const patternTransform = container.querySelector('pattern')?.getAttribute('patternTransform');
    const maskMarkup = container.querySelector('mask[id$="-land-mask-civil"]')?.outerHTML;
    const firstArcDot = screen.getAllByTestId('solar-arc-dot')[0]!;
    const firstArcDotPosition = [firstArcDot.getAttribute('cx'), firstArcDot.getAttribute('cy')];

    act(() => jest.advanceTimersByTime(60_000));

    expect(elapsedTrail.getAttribute('d')).not.toBe(trailPath);
    expect(sunDisc.getAttribute('cx')).not.toBe(sunX);
    expect(container.querySelector('[data-solar-band="0"]')?.getAttribute('d')).toBe(cap);
    expect(screen.getAllByTestId('solar-terminator')[0]?.getAttribute('d')).toBe(terminator);
    expect(land.getAttribute('data-map-offset')).not.toBe(mapOffset);
    expect(container.querySelector('pattern')?.getAttribute('patternTransform')).not.toBe(
      patternTransform
    );
    expect(container.querySelector('mask[id$="-land-mask-civil"]')?.outerHTML).toBe(maskMarkup);
    expect(firstArcDot.getAttribute('cx')).toBe(firstArcDotPosition[0]);
    expect(firstArcDot.getAttribute('cy')).toBe(firstArcDotPosition[1]);
  });

  it('does not recompute the map while the screensaver covers the dashboard', () => {
    render(<SolarWorldMap lat={42.36} lon={-71.06} />);
    const sunDisc = screen.getByTestId('solar-arc-sun-disc');
    const sunX = sunDisc.getAttribute('cx');

    act(() => setDisplayIdle(true));
    act(() => jest.advanceTimersByTime(5 * 60_000));

    expect(sunDisc.getAttribute('cx')).toBe(sunX);
  });

  it('shows the current Sun on the local arc without geographic markers or control chrome', () => {
    render(<SolarWorldMap lat={42.36} lon={-71.06} locationName="Boston" />);

    expect(screen.getByRole('img', { name: 'Solar world map for Boston' })).toBeTruthy();
    expect(screen.getByTestId('solar-arc-sun-marker')).toBeTruthy();
    expect(screen.queryByTestId('local-sun-position')).toBeNull();
    expect(screen.queryByTestId('subsolar-point')).toBeNull();
    expect(screen.queryByTestId('selected-location')).toBeNull();
    expect(screen.queryByText('LOCAL SKY')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('highlights elapsed daylight behind the SunCalc arc and pins the Sun to its current sample', () => {
    const location = { lat: 42.36, lon: -71.06 };
    render(<SolarWorldMap {...location} />);

    const arc = screen.getByTestId('solar-dotted-arc');
    const trail = screen.getByTestId('solar-arc-elapsed-trail');
    const marker = screen.getByTestId('solar-arc-sun-marker');
    const disc = screen.getByTestId('solar-arc-sun-disc');
    const elapsedDaylightDots = arc.querySelectorAll(
      'circle[data-solar-arc-band="daylight"][data-solar-arc-phase="elapsed"]'
    );
    const futureDaylightDots = arc.querySelectorAll(
      'circle[data-solar-arc-band="daylight"][data-solar-arc-phase="future"]'
    );
    const allDots = [...arc.querySelectorAll('[data-testid="solar-arc-dot"]')];
    const now = Date.now();
    const day = getSolarDay(solarDayKey(now, location.lon), location);
    const altitude = SunCalc.getPosition(new Date(now), location.lat, location.lon).altitude;
    const progress = (now - (day.noon - DAY_MS / 2)) / DAY_MS;
    const expectedX = (24 + 952 * progress).toFixed(2);
    const expectedY = (MAP_HEIGHT / 2 - (altitude / 90) * MAP_HEIGHT * 0.414).toFixed(2);

    expect(arc.firstElementChild).toBe(trail);
    expect(screen.queryByTestId('solar-arc-clear-channel')).toBeNull();
    expect(arc.lastElementChild).toBe(marker);
    expect(disc.getAttribute('cx')).toBe(expectedX);
    expect(disc.getAttribute('cy')).toBe(expectedY);
    expect(trail.getAttribute('d')?.endsWith(`L${expectedX},${expectedY}`)).toBe(true);
    expect(elapsedDaylightDots.length).toBeGreaterThan(0);
    expect(futureDaylightDots.length).toBeGreaterThan(0);
    expect(allDots).toHaveLength(73);
    allDots.slice(1).forEach((dot, index) => {
      const gap = Number(dot.getAttribute('cx')) - Number(allDots[index]!.getAttribute('cx'));
      expect(gap).toBeCloseTo(952 / 72, 1);
    });
  });

  it('uses a full-frame 5:2 Lambert map in compact weather widgets', () => {
    const { container } = render(<SolarWorldMap compact lat={42.36} lon={-71.06} />);
    const map = container.querySelector('svg[role="img"]');
    const frame = screen.getByTestId('solar-map-compact-visual') as HTMLDivElement;

    expect(frame.style.aspectRatio).toBe('2.5');
    expect(map?.getAttribute('viewBox')).toBe('0 0 1000 400');
    expect(map?.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
  });

  it('supports exclusive map and shadow motion modes', () => {
    const location = { lat: 42.36, lon: -71.06 };
    const firstTime = Date.parse('2026-06-21T16:00:00Z');
    const secondTime = Date.parse('2026-06-21T18:00:00Z');
    const mapView = render(<SolarWorldMap {...location} time={firstTime} motionMode="map" />);
    const mapLand = screen.getByTestId('world-map-land');
    const mapShadowLongitude = screen
      .getAllByTestId('solar-terminator')[0]
      ?.getAttribute('data-solar-shadow-longitude');
    const firstMapOffset = mapLand.getAttribute('data-map-offset');

    mapView.rerender(<SolarWorldMap {...location} time={secondTime} motionMode="map" />);

    expect(mapLand.getAttribute('data-map-offset')).not.toBe(firstMapOffset);
    expect(
      screen.getAllByTestId('solar-terminator')[0]?.getAttribute('data-solar-shadow-longitude')
    ).toBe(mapShadowLongitude);
    mapView.unmount();

    const shadowView = render(<SolarWorldMap {...location} time={firstTime} motionMode="shadow" />);
    const shadowLand = screen.getByTestId('world-map-land');
    const shadowLongitude = screen
      .getAllByTestId('solar-terminator')[0]
      ?.getAttribute('data-solar-shadow-longitude');
    const firstShadowOffset = shadowLand.getAttribute('data-map-offset');

    shadowView.rerender(<SolarWorldMap {...location} time={secondTime} motionMode="shadow" />);

    expect(firstShadowOffset).toBe('0.000');
    expect(shadowLand.getAttribute('data-map-offset')).toBe('0.000');
    expect(
      screen.getAllByTestId('solar-terminator')[0]?.getAttribute('data-solar-shadow-longitude')
    ).not.toBe(shadowLongitude);
    shadowView.unmount();
  });

  it('can hide the local solar arc without removing the world map', () => {
    render(
      <SolarWorldMap
        lat={42.36}
        lon={-71.06}
        time={Date.parse('2026-06-21T16:00:00Z')}
        showArc={false}
      />
    );

    expect(screen.getByTestId('world-map-land')).toBeTruthy();
    expect(screen.queryByTestId('solar-dotted-arc')).toBeNull();
    expect(screen.queryByTestId('solar-arc-sun-marker')).toBeNull();
    expect(screen.queryByTestId('solar-horizon-ruler')).toBeNull();
  });

  it('keeps the astronomical-night core crisp beneath blurred twilight', () => {
    const { container } = render(<SolarWorldMap lat={42.36} lon={-71.06} />);
    const twilight = screen.getByTestId('solar-twilight-blur');
    const nightCore = screen.getByTestId('solar-night-core');

    expect(twilight.querySelectorAll('[data-solar-band]')).toHaveLength(9);
    expect(twilight.querySelector('[data-solar-band="3"]')).toBeNull();
    expect(nightCore.querySelectorAll('[data-solar-band="3"]')).toHaveLength(3);
    expect(nightCore.querySelectorAll('[data-solar-cap-altitude="-18.0000"]')).toHaveLength(3);
    expect(nightCore.getAttribute('filter')).toBeNull();
    expect(nightCore.querySelector('path')?.getAttribute('fill')).toBe('var(--solar-night)');
    expect(container.querySelector('[data-solar-band="3"]')?.parentElement).toBe(nightCore);
  });

  it('uses a solid equator baseline without sunrise or sunset endpoint markers', () => {
    render(<SolarWorldMap lat={42.36} lon={-71.06} />);

    const equator = screen.getByTestId('solar-equator-line');

    expect(equator.getAttribute('d')).toBe('M0 200H1000');
    expect(equator.getAttribute('stroke-dasharray')).toBeNull();
    expect(screen.queryByTestId('solar-event-sunrise')).toBeNull();
    expect(screen.queryByTestId('solar-event-sunset')).toBeNull();
    expect(screen.queryByTestId('solar-equator-daylight')).toBeNull();
  });

  it('puts sunrise and sunset times beneath their horizon crossings in a footer ruler', () => {
    const location = { lat: 42.36, lon: -71.06 };
    render(<SolarWorldMap {...location} />);

    const now = Date.now();
    const day = getSolarDay(solarDayKey(now, location.lon), location);
    const xForTime = (instant: number) =>
      (24 + (952 * (instant - (day.noon - DAY_MS / 2))) / DAY_MS).toFixed(2);
    const pctForX = (x: string) => `${((Number(x) / MAP_WIDTH) * 100).toFixed(3)}%`;
    const sunriseX = xForTime(day.times.sunrise!.getTime());
    const sunsetX = xForTime(day.times.sunset!.getTime());
    const ruler = screen.getByTestId('solar-horizon-ruler');

    expect(screen.getByTestId('solar-ruler-sunrise-time').textContent).toBe(
      formatDisplayTime(day.times.sunrise!, '12h')
    );
    expect(screen.getByTestId('solar-ruler-sunset-time').textContent).toBe(
      formatDisplayTime(day.times.sunset!, '12h')
    );
    expect(ruler.style.getPropertyValue('--solar-rise-x')).toBe(pctForX(sunriseX));
    expect(ruler.style.getPropertyValue('--solar-set-x')).toBe(pctForX(sunsetX));
    expect(screen.getByTestId('solar-ruler-sunrise-tick')).toBeTruthy();
    expect(screen.getByTestId('solar-ruler-sunset-tick')).toBeTruthy();
    expect(screen.queryByTestId('solar-sunrise-label')).toBeNull();
    expect(screen.queryByTestId('solar-horizon-annotations')).toBeNull();
    expect(screen.getByTestId('solar-daylight-rail').getAttribute('x1')).toBe(sunriseX);
    expect(screen.getByTestId('solar-daylight-rail').getAttribute('x2')).toBe(sunsetX);
    expect(screen.getByTestId('solar-daylight-rise-tick').getAttribute('x1')).toBe(sunriseX);
    expect(screen.getByTestId('solar-daylight-set-tick').getAttribute('x1')).toBe(sunsetX);

    const remainingMinutes = Math.round((day.times.sunset!.getTime() - Date.now()) / 60_000);
    const hours = Math.floor(remainingMinutes / 60);
    const minutes = remainingMinutes % 60;
    const durationLabel = screen.getByTestId('solar-daylight-duration').textContent;
    if (hours > 0) expect(durationLabel).toContain(`${hours}h`);
    if (minutes > 0 || hours === 0) expect(durationLabel).toContain(`${minutes}m`);
    expect(durationLabel).toContain('until sunset');
  });

  it('fills the daylight rail up to the live Sun marker while the Sun is up', () => {
    render(<SolarWorldMap lat={42.36} lon={-71.06} />);

    const sunDisc = screen.getByTestId('solar-arc-sun-disc');
    const sunX = sunDisc.getAttribute('cx')!;
    const progress = screen.getByTestId('solar-daylight-progress');
    const rail = screen.getByTestId('solar-daylight-rail');
    const ruler = screen.getByTestId('solar-horizon-ruler');

    expect(progress.getAttribute('data-solar-phase')).toBe('daylight');
    expect(progress.getAttribute('x1')).toBe(rail.getAttribute('x1'));
    expect(progress.getAttribute('x2')).toBe(sunX);
    expect(screen.queryByTestId('solar-daylight-now-plumb')).toBeNull();
    expect(screen.queryByTestId('solar-daylight-now-dot')).toBeNull();
    expect(ruler.style.getPropertyValue('--solar-now-x')).toBe(
      `${((Number(sunX) / MAP_WIDTH) * 100).toFixed(3)}%`
    );
    expect(screen.getByTestId('solar-ruler-now-dot')).toBeTruthy();
  });

  it('keeps the daylight rail empty before sunrise and complete after sunset', () => {
    const location = { lat: 42.36, lon: -71.06 };
    const day = getSolarDay(
      solarDayKey(Date.parse('2026-06-21T16:00:00Z'), location.lon),
      location
    );
    const view = render(
      <SolarWorldMap {...location} time={day.times.sunrise!.getTime() - 60 * 60_000} />
    );

    expect(screen.queryByTestId('solar-daylight-progress')).toBeNull();
    expect(screen.queryByTestId('solar-ruler-now-dot')).toBeNull();
    expect(screen.getByTestId('solar-daylight-span').getAttribute('data-solar-phase')).toBe(
      'before'
    );
    expect(screen.getByTestId('solar-daylight-duration').textContent).toBe('1h until sunrise');

    const afterSunset = day.times.sunset!.getTime() + 60 * 60_000;
    const tomorrowKey = new Date(
      Date.parse(`${solarDayKey(afterSunset, location.lon)}T12:00:00Z`) + DAY_MS
    )
      .toISOString()
      .slice(0, 10);
    const nextSunrise = getSolarDay(tomorrowKey, location).times.sunrise!.getTime();
    const expectedMinutes = Math.round((nextSunrise - afterSunset) / 60_000);
    const expectedHours = Math.floor(expectedMinutes / 60);
    const expectedRemainder = expectedMinutes % 60;
    const expectedUntilSunrise =
      expectedRemainder === 0
        ? `${expectedHours}h until sunrise`
        : `${expectedHours}h ${expectedRemainder}m until sunrise`;

    view.rerender(<SolarWorldMap {...location} time={afterSunset} />);

    const progress = screen.getByTestId('solar-daylight-progress');
    expect(progress.getAttribute('data-solar-phase')).toBe('after');
    expect(progress.getAttribute('x2')).toBe(
      screen.getByTestId('solar-daylight-rail').getAttribute('x2')
    );
    expect(screen.queryByTestId('solar-ruler-now-dot')).toBeNull();
    expect(screen.getByTestId('solar-daylight-duration').textContent).toBe(expectedUntilSunrise);
  });

  it('reports polar day and polar night without false horizon gates', () => {
    const location = { lat: 69.6492, lon: 18.9553 };
    const summer = render(
      <SolarWorldMap {...location} time={Date.parse('2026-06-21T12:00:00Z')} />
    );

    expect(screen.queryByTestId('solar-ruler-sunrise-time')).toBeNull();
    expect(screen.queryByTestId('solar-ruler-sunset-time')).toBeNull();
    expect(screen.queryByTestId('solar-daylight-rail')).toBeNull();
    expect(screen.getByTestId('solar-daylight-duration').textContent).toBe('24h daylight');

    summer.rerender(<SolarWorldMap {...location} time={Date.parse('2026-12-21T12:00:00Z')} />);

    expect(screen.queryByTestId('solar-ruler-sunrise-time')).toBeNull();
    expect(screen.queryByTestId('solar-daylight-rail')).toBeNull();
    expect(screen.getByTestId('solar-daylight-duration').textContent).toBe('Polar night');
  });

  it('formats the ruler times with the requested clock format and timezone', () => {
    const location = { lat: 42.36, lon: -71.06 };
    const instant = Date.parse('2026-06-21T16:00:00Z');
    const day = getSolarDay(solarDayKey(instant, location.lon), location);
    render(
      <SolarWorldMap {...location} time={instant} timeFormat="24h" timeZone="America/New_York" />
    );

    expect(screen.getByTestId('solar-ruler-sunrise-time').textContent).toBe(
      formatDisplayTime(day.times.sunrise!, '24h', {}, 'America/New_York')
    );
    expect(screen.getByTestId('solar-ruler-sunset-time').textContent).toBe(
      formatDisplayTime(day.times.sunset!, '24h', {}, 'America/New_York')
    );
  });

  it('places the footer ruler after the compact map visual', () => {
    render(
      <SolarWorldMap
        compact
        fill
        lat={42.36}
        lon={-71.06}
        time={Date.parse('2026-06-21T16:00:00Z')}
      />
    );

    const display = screen.getByTestId('solar-display');
    expect(display.firstElementChild).toBe(screen.getByTestId('solar-map-compact-visual'));
    expect(display.lastElementChild).toBe(screen.getByTestId('solar-horizon-ruler'));
  });

  it('falls back to bottom-edge on-map labels with leaders up to the horizon crossings', () => {
    const location = { lat: 42.36, lon: -71.06 };
    const instant = Date.parse('2026-06-21T16:00:00Z');
    const day = getSolarDay(solarDayKey(instant, location.lon), location);
    const xForTime = (time: number) =>
      (24 + (952 * (time - (day.noon - DAY_MS / 2))) / DAY_MS).toFixed(2);
    render(<SolarWorldMap compact fill {...location} time={instant} sunTimes="on-map" />);

    const display = screen.getByTestId('solar-display');
    const sunriseX = xForTime(day.times.sunrise!.getTime());
    const sunsetX = xForTime(day.times.sunset!.getTime());
    expect(display.getAttribute('data-sun-times')).toBe('on-map');
    expect(display.lastElementChild).toBe(screen.getByTestId('solar-map-compact-visual'));
    expect(screen.queryByTestId('solar-horizon-ruler')).toBeNull();
    expect(screen.getByTestId('solar-axis-annotations')).toBeTruthy();
    expect(screen.getByTestId('solar-axis-sunrise-time').textContent).toBe(
      formatDisplayTime(day.times.sunrise!, '12h')
    );
    expect(screen.getByTestId('solar-axis-sunset-time').textContent).toBe(
      formatDisplayTime(day.times.sunset!, '12h')
    );
    expect(screen.getByTestId('solar-axis-duration').textContent).toContain('until sunset');
    expect(screen.getByTestId('solar-daylight-rail')).toBeTruthy();

    expect(screen.getByTestId('solar-axis-sunrise-time').getAttribute('y')).toBe(
      String(MAP_HEIGHT - 16)
    );
    expect(screen.getByTestId('solar-axis-sunset-time').getAttribute('y')).toBe(
      String(MAP_HEIGHT - 16)
    );
    expect(screen.getByTestId('solar-axis-duration').getAttribute('y')).toBe(
      String(MAP_HEIGHT - 16)
    );
    const riseLeader = screen.getByTestId('solar-axis-sunrise-leader');
    const setLeader = screen.getByTestId('solar-axis-sunset-leader');
    expect(riseLeader.getAttribute('x1')).toBe(sunriseX);
    expect(riseLeader.getAttribute('x2')).toBe(sunriseX);
    expect(riseLeader.getAttribute('y1')).toBe(String(MAP_HEIGHT / 2));
    expect(riseLeader.getAttribute('y2')).toBe(String(MAP_HEIGHT - 48));
    expect(setLeader.getAttribute('x1')).toBe(sunsetX);
    expect(setLeader.getAttribute('x2')).toBe(sunsetX);
    expect(setLeader.getAttribute('y1')).toBe(String(MAP_HEIGHT / 2));
    expect(setLeader.getAttribute('y2')).toBe(String(MAP_HEIGHT - 48));
  });

  it('lands the countdown in an upper lane when a short winter span crowds the ruler', () => {
    render(
      <SolarWorldMap lat={64.1466} lon={-21.9426} time={Date.parse('2026-12-21T12:00:00Z')} />
    );

    expect(screen.getByTestId('solar-ruler-sunrise-time')).toBeTruthy();
    expect(screen.getByTestId('solar-ruler-sunset-time')).toBeTruthy();
    expect(screen.queryByTestId('solar-daylight-duration')).toBeNull();
    const lane = screen.getByTestId('solar-ruler-duration-lane-text');
    expect(lane.getAttribute('y')).toBe(String(MAP_HEIGHT - 16 - 43));
    expect(lane.textContent).toMatch(/\d+(?:h(?:\s\d+m)?|m) until (sunrise|sunset)/);
  });

  it('keeps the on-map countdown in an upper lane on a short winter span', () => {
    render(
      <SolarWorldMap
        compact
        fill
        lat={64.1466}
        lon={-21.9426}
        time={Date.parse('2026-12-21T12:00:00Z')}
        sunTimes="on-map"
      />
    );

    expect(screen.getByTestId('solar-axis-sunrise-time').getAttribute('y')).toBe(
      String(MAP_HEIGHT - 16)
    );
    expect(screen.getByTestId('solar-axis-sunset-time').getAttribute('y')).toBe(
      String(MAP_HEIGHT - 16)
    );
    const duration = screen.getByTestId('solar-axis-duration');
    expect(duration.getAttribute('y')).toBe(String(MAP_HEIGHT - 16 - 43));
    expect(duration.getAttribute('data-solar-lane')).toBe('upper');
    expect(duration.textContent).toMatch(/\d+(?:h(?:\s\d+m)?|m) until (sunrise|sunset)/);
    expect(screen.getByTestId('solar-axis-annotations').getAttribute('aria-label')).toMatch(
      /until (sunrise|sunset)/
    );
  });

  it('bolds minute-only countdown values under one hour', () => {
    const location = { lat: 42.36, lon: -71.06 };
    const day = getSolarDay(
      solarDayKey(Date.parse('2026-06-21T16:00:00Z'), location.lon),
      location
    );
    render(<SolarWorldMap {...location} time={day.times.sunset!.getTime() - 42 * 60_000} />);

    const duration = screen.getByTestId('solar-daylight-duration');
    expect(duration.textContent).toBe('42m until sunset');
    expect(duration.querySelector('strong')?.textContent).toBe('42m');
  });

  it('shows the countdown to tomorrow sunrise on the condensed on-map layout after sunset', () => {
    const location = { lat: 42.36, lon: -71.06 };
    const instant = Date.parse('2026-06-21T16:00:00Z');
    const day = getSolarDay(solarDayKey(instant, location.lon), location);
    const afterSunset = day.times.sunset!.getTime() + 90 * 60_000;
    render(<SolarWorldMap compact fill {...location} time={afterSunset} sunTimes="on-map" />);

    expect(screen.getByTestId('solar-axis-duration').textContent).toMatch(
      /^\d+h(?:\s\d+m)? until sunrise$/
    );
  });

  it('moves the ruler countdown to an upper lane when measured rendered widths collide', () => {
    const rectSpy = jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const testId = this.getAttribute('data-testid');
        if (testId === 'solar-horizon-ruler') {
          return {
            left: 0,
            right: 320,
            width: 320,
            top: 0,
            bottom: 29,
            height: 29,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          };
        }
        if (testId === 'solar-ruler-sunrise-time') {
          return {
            left: 65,
            right: 118,
            width: 53,
            top: 14,
            bottom: 27,
            height: 13,
            x: 65,
            y: 14,
            toJSON: () => ({}),
          };
        }
        if (testId === 'solar-ruler-sunset-time') {
          return {
            left: 202,
            right: 255,
            width: 53,
            top: 14,
            bottom: 27,
            height: 13,
            x: 202,
            y: 14,
            toJSON: () => ({}),
          };
        }
        if (testId === 'solar-daylight-duration') {
          return {
            left: 105,
            right: 215,
            width: 110,
            top: 14,
            bottom: 26,
            height: 12,
            x: 105,
            y: 14,
            toJSON: () => ({}),
          };
        }
        return {
          left: 0,
          right: 0,
          width: 0,
          top: 0,
          bottom: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        };
      });
    try {
      render(<SolarWorldMap lat={42.36} lon={-71.06} time={Date.parse('2026-06-21T16:00:00Z')} />);
      const duration = screen.getByTestId('solar-daylight-duration');
      expect(duration.style.visibility).toBe('hidden');
      expect(duration.getAttribute('aria-hidden')).toBe('true');
      expect(screen.getByTestId('solar-horizon-ruler').getAttribute('aria-label')).not.toContain(
        'until sunset'
      );
      const lane = screen.getByTestId('solar-ruler-duration-lane-text');
      expect(lane.getAttribute('y')).toBe(String(MAP_HEIGHT - 16 - 43));
      expect(lane.textContent).toContain('until sunset');
      expect(screen.getByTestId('solar-ruler-duration-lane').getAttribute('aria-label')).toContain(
        'until sunset'
      );
    } finally {
      rectSpy.mockRestore();
    }
  });

  it('keeps geometric shadow edges centered and close to local sunrise and sunset', () => {
    const scenarios = [
      { instant: '2026-06-21T16:00:00Z', location: { lat: 42.4584, lon: -71.0662 } },
      { instant: '2026-03-20T12:00:00Z', location: { lat: 0, lon: 0 } },
      { instant: '2026-12-21T12:00:00Z', location: { lat: -33.87, lon: 151.2 } },
    ];

    scenarios.forEach(({ instant, location }) => {
      jest.setSystemTime(new Date(instant));
      const view = render(<SolarWorldMap {...location} />);
      const day = getSolarDay(solarDayKey(Date.now(), location.lon), location);
      const currentSubsolar = getSubsolarPoint(new Date(instant));
      const terminatorHourAngle = 180 - nightHalfWidth(location.lat, currentSubsolar.lat, 0);
      const shadowSunriseX = MAP_WIDTH / 2 - (terminatorHourAngle / 360) * MAP_WIDTH;
      const shadowSunsetX = MAP_WIDTH / 2 + (terminatorHourAngle / 360) * MAP_WIDTH;
      const xForTime = (time: number) => 24 + (952 * (time - (day.noon - DAY_MS / 2))) / DAY_MS;
      const daylightDots = [
        ...screen
          .getByTestId('solar-dotted-arc')
          .querySelectorAll('circle[data-solar-arc-band="daylight"]'),
      ];

      expect(day.times.sunrise).toBeInstanceOf(Date);
      expect(day.times.sunset).toBeInstanceOf(Date);
      expect(daylightDots.length).toBeGreaterThan(0);
      expect(
        Math.abs(
          Number(daylightDots[0]!.getAttribute('cx')) - xForTime(day.times.sunrise!.getTime())
        )
      ).toBeLessThan(26);
      expect(
        Math.abs(
          Number(daylightDots.at(-1)!.getAttribute('cx')) - xForTime(day.times.sunset!.getTime())
        )
      ).toBeLessThan(26);
      expect(Math.abs(xForTime(day.times.sunrise!.getTime()) - shadowSunriseX)).toBeLessThan(20);
      expect(Math.abs(xForTime(day.times.sunset!.getTime()) - shadowSunsetX)).toBeLessThan(20);
      expect((shadowSunriseX + shadowSunsetX) / 2).toBeCloseTo(MAP_WIDTH / 2, 8);
      expect(
        screen.getAllByTestId('solar-terminator')[0]?.getAttribute('data-solar-declination')
      ).toBe(currentSubsolar.lat.toFixed(6));
      expect(
        new Set(
          [...view.container.querySelectorAll('[data-solar-cap-altitude]')].map((element) =>
            element.getAttribute('data-solar-cap-altitude')
          )
        )
      ).toEqual(new Set(['0.0000', '-6.0000', '-12.0000', '-18.0000']));
      view.unmount();
    });
  });

  it('wraps the moving land with three periodic copies while masks stay screen-anchored', () => {
    jest.setSystemTime(new Date('2026-06-21T00:00:00Z'));
    const { container } = render(<SolarWorldMap lat={42.36} lon={-71.06} />);
    const landClip = container.querySelector('clipPath[id$="-land"]');
    const copies = landClip?.querySelectorAll('path');
    const mask = container.querySelector('mask[id$="-land-mask-civil"]');
    const land = screen.getByTestId('world-map-land');
    const startOffset = Number(land.getAttribute('data-map-offset'));
    const pattern = container.querySelector('pattern');
    const maskPathTransforms = [...(mask?.querySelectorAll('path') ?? [])].map((path) =>
      path.getAttribute('transform')
    );

    expect(copies).toHaveLength(3);
    const offsets = [...copies!].map((path) =>
      Number(path.getAttribute('transform')?.match(/translate\(([-\d.]+)/)?.[1])
    );
    expect(offsets[1]! - offsets[0]!).toBe(MAP_WIDTH);
    expect(offsets[2]! - offsets[1]!).toBe(MAP_WIDTH);
    expect(maskPathTransforms).toHaveLength(6);
    expect(maskPathTransforms.every((transform) => transform?.match(/^translate\(/))).toBe(true);
    expect(Number(pattern?.getAttribute('width')) * 71).toBeCloseTo(MAP_WIDTH, 8);

    act(() => jest.advanceTimersByTime(5 * 60_000));

    const endOffset = Number(land.getAttribute('data-map-offset'));
    expect(Math.abs(Math.abs(endOffset - startOffset) - MAP_WIDTH)).toBeLessThan(4);
    expect(mask?.outerHTML).toContain('translate(-1000 0)');
  });

  it('draws the land as quiet shapes in the stroke-and-fill treatments', () => {
    const banded = render(<SolarWorldMap lat={42.36} lon={-71.06} />);
    expect(screen.getByTestId('world-map-land').getAttribute('data-map-style')).toBe('banded');
    expect(screen.getByTestId('world-map-coastline')).toBeTruthy();
    ['day', 'civil', 'nautical', 'astronomical', 'night'].forEach((band) => {
      expect(screen.getByTestId(`world-map-fill-${band}`)).toBeTruthy();
    });
    expect(banded.container.querySelector('[data-testid^="world-map-dots-"]')).toBeNull();
    expect(
      banded.container.querySelectorAll('[data-testid="world-map-coastline"] path')
    ).toHaveLength(3);

    banded.unmount();

    render(<SolarWorldMap lat={42.36} lon={-71.06} mapStyle="coastline" />);
    expect(screen.getByTestId('world-map-coastline')).toBeTruthy();
    expect(screen.queryByTestId('world-map-fill-day')).toBeNull();

    render(<SolarWorldMap lat={42.36} lon={-71.06} mapStyle="pale" />);
    expect(screen.getByTestId('world-map-wash')).toBeTruthy();
    expect(screen.queryByTestId('world-map-fill-day')).toBeNull();
  });

  it('draws the land three times so the map wraps at the date line', () => {
    render(<SolarWorldMap lat={42.36} lon={-71.06} />);
    const coastline = screen.getByTestId('world-map-coastline');

    expect(coastline.querySelectorAll('path')).toHaveLength(3);
    const offsets = [...coastline.querySelectorAll('path')].map((path) =>
      Number(path.getAttribute('transform')?.match(/translate\(([-\d.]+)/)?.[1])
    );
    expect(offsets[1]! - offsets[0]!).toBeCloseTo(MAP_WIDTH, 3);
    expect(offsets[2]! - offsets[1]!).toBeCloseTo(MAP_WIDTH, 3);
  });

  it('colors land dots with the same five light bands used by the local solar arc', () => {
    const { container } = render(<SolarWorldMap lat={42.36} lon={-71.06} mapStyle="dots" />);
    const bands = ['day', 'civil', 'nautical', 'astronomical', 'night'];

    bands.forEach((band) => {
      const dots = screen.getByTestId(`world-map-dots-${band}`);
      const patternId = dots.getAttribute('fill')?.match(/url\(#([^)]+)\)/)?.[1];
      const maskId = dots.getAttribute('mask')?.match(/url\(#([^)]+)\)/)?.[1];

      expect(dots.getAttribute('data-solar-dot-band')).toBe(band);
      expect(dots.getAttribute('clip-path')).toContain('land');
      expect(container.querySelector(`[id="${patternId}"] circle`)?.getAttribute('fill')).toBe(
        `var(--solar-land-${band})`
      );
      expect(container.querySelector(`[id="${maskId}"]`)).toBeTruthy();
    });
  });

  it('uses the map dot cadence and twilight palette for the local solar arc', () => {
    const { container } = render(<SolarWorldMap lat={42.36} lon={-71.06} />);
    const arc = screen.getByTestId('solar-dotted-arc');
    const daylight = arc.querySelector(
      'circle[data-solar-arc-band="daylight"][data-solar-arc-phase="elapsed"]'
    );
    const civil = arc.querySelector(
      'circle[data-solar-arc-band="civil"][data-solar-arc-phase="future"]'
    );
    const nautical = arc.querySelector(
      'circle[data-solar-arc-band="nautical"][data-solar-arc-phase="future"]'
    );
    const astronomical = arc.querySelector(
      'circle[data-solar-arc-band="astronomical"][data-solar-arc-phase="future"]'
    );
    const night = arc.querySelector(
      'circle[data-solar-arc-band="night"][data-solar-arc-phase="future"]'
    );

    expect(daylight?.getAttribute('r')).toBe('4.6');
    expect(daylight?.getAttribute('fill')).toBe('var(--solar-sun)');
    expect(civil?.getAttribute('fill')).toBe('var(--solar-arc-civil)');
    expect(nautical?.getAttribute('fill')).toBe('var(--solar-arc-nautical)');
    expect(astronomical?.getAttribute('fill')).toBe('var(--solar-arc-astronomical)');
    expect(night?.getAttribute('fill')).toBe('var(--solar-arc-night)');
    expect(container.querySelector('[data-solar-arc-phase="future"]')).toBeTruthy();
    expect(container.querySelector('[data-solar-arc-phase="elapsed"]')).toBeTruthy();
  });

  it('keys the arc beads and gives the arc a twilight ramp of its own', () => {
    const { container } = render(<SolarWorldMap lat={42.36} lon={-71.06} />);
    const dot = screen.getAllByTestId('solar-arc-dot')[0]!;

    expect(dot.getAttribute('stroke')).toBe('var(--solar-arc-keyline)');
    expect(dot.getAttribute('stroke-width')).toBe('1');
    expect(container.querySelector('[data-solar-arc-style="quiet"]')).toBeTruthy();
    expect(screen.getAllByTestId('solar-arc-horizon-anchor').length).toBe(2);
    expect(screen.getByTestId('solar-arc-sun-glow')).toBeTruthy();
  });

  it('draws the arc as a continuous line over the evenly spaced beads', () => {
    const { container } = render(<SolarWorldMap lat={42.36} lon={-71.06} />);

    expect(container.querySelectorAll('[data-testid^="solar-arc-spine-"]').length).toBeGreaterThan(
      0
    );
    expect(
      container.querySelectorAll('[data-solar-arc-phase="future"][data-testid^="solar-arc-spine-"]')
        .length
    ).toBeGreaterThan(0);
  });

  it('keeps the legacy dotted arc available for comparison', () => {
    const { container } = render(<SolarWorldMap lat={42.36} lon={-71.06} arcStyle="dots" />);
    const dot = screen.getAllByTestId('solar-arc-dot')[0]!;

    expect(dot.getAttribute('r')).toBe('2.1');
    expect(dot.getAttribute('stroke')).toBeNull();
    expect(container.querySelector('[data-solar-arc-style="dots"]')).toBeTruthy();
    expect(screen.queryByTestId('solar-arc-horizon-anchor')).toBeNull();
    expect(container.querySelector('[data-testid^="solar-arc-spine-"]')).toBeNull();
  });

  it('fills the daylight dome only for the filled treatment', () => {
    const quiet = render(<SolarWorldMap lat={42.36} lon={-71.06} />);
    const filled = render(<SolarWorldMap lat={42.36} lon={-71.06} arcStyle="filled" />);

    expect(quiet.container.querySelectorAll('[data-testid^="solar-arc-ribbon-"]').length).toBe(0);
    expect(
      filled.container.querySelectorAll('[data-testid^="solar-arc-ribbon-"]').length
    ).toBeGreaterThan(0);
  });

  it('colors local arc twilight by geometric altitude without changing apparent arc positions', () => {
    const location = { lat: 42.4584, lon: -71.0662 };
    jest.setSystemTime(new Date('2026-02-04T16:00:00Z'));
    render(<SolarWorldMap {...location} />);

    const sunriseBoundaryDot = [...screen.getAllByTestId('solar-arc-dot')].find((dot) => {
      const time = Number(dot.getAttribute('data-solar-arc-time'));
      const apparentAltitude = SunCalc.getPosition(
        new Date(time),
        location.lat,
        location.lon
      ).altitude;
      return apparentAltitude >= 0 && geometricAltitude(apparentAltitude) < 0;
    });

    expect(sunriseBoundaryDot).toBeDefined();
    const sampleTime = Number(sunriseBoundaryDot?.getAttribute('data-solar-arc-time'));
    const apparentAltitude = SunCalc.getPosition(
      new Date(sampleTime),
      location.lat,
      location.lon
    ).altitude;
    const geometric = geometricAltitude(apparentAltitude);
    const expectedApparentY = MAP_HEIGHT / 2 - (apparentAltitude / 90) * MAP_HEIGHT * 0.414;

    expect(sunriseBoundaryDot?.getAttribute('data-solar-arc-band')).toBe('civil');
    expect(sunriseBoundaryDot?.getAttribute('fill')).toBe('var(--solar-arc-civil)');
    expect(
      Number(sunriseBoundaryDot?.getAttribute('data-solar-arc-geometric-altitude'))
    ).toBeCloseTo(geometric, 4);
    expect(Number(sunriseBoundaryDot?.getAttribute('cy'))).toBeCloseTo(expectedApparentY, 2);
  });

  it('uses valid coordinates from the wall-display URL', async () => {
    window.history.replaceState({}, '', '/solar?lat=78.2&lon=15.6');
    render(<SolarWorldMap readUrl />);

    await waitFor(() =>
      expect(
        screen.getByRole('img', { name: 'Solar world map for 78.2° N · 15.6° E' })
      ).toBeTruthy()
    );
  });
});
