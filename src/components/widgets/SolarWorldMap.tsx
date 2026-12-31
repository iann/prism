'use client';

import * as React from 'react';
import * as SunCalc from 'suncalc';
import {
  DAY_MS,
  geometricAltitude,
  getSolarDay,
  getSubsolarPoint,
  MAP_HEIGHT,
  MAP_WIDTH,
  nightPath,
  solarDayKey,
  sunFixedMapOffset,
  validCoordinates,
  type Coordinates,
  type SolarDay,
  type SolarSample,
} from '@/lib/solar/solar';
import land from '@/lib/solar/world-land.json';
import { useDisplayIdle } from '@/lib/hooks/useDisplayIdle';
import { formatDisplayTime, type TimeFormat } from '@/lib/utils/timeFormat';
import styles from './SolarWorldMap.module.css';

const DEFAULT_LOCATION = { lat: 41.8781, lon: -87.6298 };
export const COMPACT_SOLAR_MAP_ASPECT_RATIO = 2.5;
/** Keep in sync with .horizonRuler in SolarWorldMap.module.css. */
export const COMPACT_SOLAR_RULER_HEIGHT = 29;
// Condensed on-map times sit along the bottom edge with leaders up to the
// horizon crossings, and the countdown sits between them. On tight days it
// lifts into its own lane above the times instead of being dropped. The
// footer-ruler layout has no on-map time row, so its lane sits lower, just
// above Antarctica.
const AXIS_FOOTER_BASELINE = MAP_HEIGHT - 16;
const AXIS_LEADER_BOTTOM = AXIS_FOOTER_BASELINE - 32;
const AXIS_LANE_BASELINE = AXIS_FOOTER_BASELINE - 43;
const RULER_LANE_BASELINE = AXIS_FOOTER_BASELINE - 26;
export type SolarSunTimesLayout = 'ruler' | 'on-map';
// Keep the tile an exact divisor of the map width so the dot phase wraps
// seamlessly when the map crosses the date line.
const LAND_DOT_SPACING = MAP_WIDTH / Math.round(MAP_WIDTH / 14);
const LAND_DOT_DIAMETER = 4.2;
const SOLAR_ARC_DOT_INTERVAL = 20 * 60 * 1000;
const SOLAR_ARC_DOT_COUNT = DAY_MS / SOLAR_ARC_DOT_INTERVAL + 1;
// Arc beads carry more weight than the continent dots so the arc keeps its own
// presence on the map.
const SOLAR_ARC_BEAD_RADIUS = 4.6;
const WORLD_SHADOW_THRESHOLDS = [0, -6, -12, -18] as const;
const WORLD_SHADOW_FILLS = [
  'var(--solar-civil)',
  'var(--solar-nautical)',
  'var(--solar-astronomical)',
  'var(--solar-night)',
] as const;
const SOLAR_ARC_BANDS = [
  { key: 'daylight', min: 0, max: Number.POSITIVE_INFINITY, color: 'var(--solar-sun)' },
  { key: 'civil', min: -6, max: 0, color: 'var(--solar-arc-civil)' },
  { key: 'nautical', min: -12, max: -6, color: 'var(--solar-arc-nautical)' },
  { key: 'astronomical', min: -18, max: -12, color: 'var(--solar-arc-astronomical)' },
  { key: 'night', min: Number.NEGATIVE_INFINITY, max: -18, color: 'var(--solar-arc-night)' },
] as const;
const LAND_DOT_BANDS = [
  { key: 'day', color: 'var(--solar-land-day)', outer: null, inner: 0 },
  { key: 'civil', color: 'var(--solar-land-civil)', outer: 0, inner: 1 },
  { key: 'nautical', color: 'var(--solar-land-nautical)', outer: 1, inner: 2 },
  { key: 'astronomical', color: 'var(--solar-land-astronomical)', outer: 2, inner: 3 },
  { key: 'night', color: 'var(--solar-land-night)', outer: 3, inner: null },
] as const;
// The dot palette is tuned for a mark on a field: a night dot is near white so
// it reads on the dark night region. A filled continent needs the opposite
// relationship — it has to stay in shadow — so the fills carry their own ramp.
const LAND_FILL_BANDS = [
  { key: 'day', color: 'var(--solar-land-fill-day)' },
  { key: 'civil', color: 'var(--solar-land-fill-civil)' },
  { key: 'nautical', color: 'var(--solar-land-fill-nautical)' },
  { key: 'astronomical', color: 'var(--solar-land-fill-astronomical)' },
  { key: 'night', color: 'var(--solar-land-fill-night)' },
] as const;
const coordinateLabel = ({ lat, lon }: Coordinates) =>
  `${Math.abs(lat).toFixed(1)}° ${lat < 0 ? 'S' : 'N'} · ${Math.abs(lon).toFixed(1)}° ${lon < 0 ? 'W' : 'E'}`;

export type SolarMotionMode = 'map' | 'shadow';

export type SolarArcStyle = 'dots' | 'bold' | 'quiet' | 'filled';

/**
 * How the world map itself is drawn.
 *
 * 'dots' is the original treatment: the continents are a field of small
 * dots, coloured by the twilight band they sit in. The other treatments keep
 * the map deliberately quiet so the local solar arc reads first — the
 * continents become coastlines and soft washes rather than a texture.
 */
export type SolarMapStyle = 'banded' | 'pale' | 'coastline' | 'dots';

type SolarArcSample = Pick<SolarSample, 'time' | 'altitude'>;

function mapSolarArcPoint(sample: SolarArcSample, day: SolarDay) {
  const progress = (sample.time - (day.noon - DAY_MS / 2)) / DAY_MS;
  const altitude = Math.max(-90, Math.min(90, sample.altitude));
  return {
    x: 24 + 952 * Math.max(0, Math.min(1, progress)),
    // Altitude zero sits on the map's equator. Positive solar altitude rises
    // above it; below-horizon twilight/night dips below it.
    y:
      altitude >= 0
        ? MAP_HEIGHT / 2 - (altitude / 90) * MAP_HEIGHT * 0.414
        : MAP_HEIGHT / 2 + (-altitude / 90) * MAP_HEIGHT * 0.29,
  };
}

function withTwilightCrossings(samples: SolarArcSample[]): SolarArcSample[] {
  const points: SolarArcSample[] = [];
  samples.forEach((sample, index) => {
    const previous = samples[index - 1];
    if (previous) {
      const crossings = SOLAR_ARC_BANDS.slice(0, -1)
        .flatMap(({ min }) => {
          if (
            !(previous.altitude < min && sample.altitude > min) &&
            !(previous.altitude > min && sample.altitude < min)
          ) {
            return [];
          }
          const fraction = (min - previous.altitude) / (sample.altitude - previous.altitude);
          return [
            {
              time: previous.time + fraction * (sample.time - previous.time),
              altitude: min,
            },
          ];
        })
        .sort((a, b) => a.time - b.time);
      points.push(...crossings);
    }
    points.push(sample);
  });
  return points;
}

function solarArcPath(samples: SolarArcSample[], day: SolarDay) {
  return samples
    .map((sample, index) => {
      const { x, y } = mapSolarArcPoint(sample, day);
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join('');
}

function solarArcSegments(
  samples: SolarArcSample[],
  day: SolarDay,
  keep: (sample: SolarArcSample) => boolean
) {
  const paths: string[] = [];
  let segment: SolarArcSample[] = [];
  samples.forEach((sample) => {
    if (keep(sample)) segment.push(sample);
    else {
      if (segment.length > 1) paths.push(solarArcPath(segment, day));
      segment = [];
    }
  });
  if (segment.length > 1) paths.push(solarArcPath(segment, day));
  return paths.join('');
}

type SolarArcBandSegment = {
  key: string;
  color: string;
  samples: SolarArcSample[];
};

/** Contiguous runs of arc samples that share one twilight band. */
function solarArcBandSegments(samples: SolarArcSample[]) {
  const segments: SolarArcBandSegment[] = [];
  samples.forEach((sample) => {
    const geometric = geometricAltitude(sample.altitude);
    const band = SOLAR_ARC_BANDS.find(({ min, max }) => geometric >= min && geometric < max)!;
    const previous = segments[segments.length - 1];
    if (previous && previous.key === band.key) previous.samples.push(sample);
    else segments.push({ key: band.key, color: band.color, samples: [sample] });
  });
  return segments;
}

/** Closed shape between an arc run and the equator baseline. */
function solarArcLens(samples: SolarArcSample[], day: SolarDay) {
  if (samples.length < 2) return '';
  const points = samples.map((sample) => mapSolarArcPoint(sample, day));
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const baseline = MAP_HEIGHT / 2;
  return (
    `M${first.x.toFixed(2)},${first.y.toFixed(2)}` +
    points
      .slice(1)
      .map((point) => `L${point.x.toFixed(2)},${point.y.toFixed(2)}`)
      .join('') +
    `L${last.x.toFixed(2)},${baseline}` +
    `L${first.x.toFixed(2)},${baseline}Z`
  );
}

/** Moments where the arc crosses the horizon (sunrise and sunset). */
function solarArcHorizonCrossings(samples: SolarArcSample[]) {
  const crossings: SolarArcSample[] = [];
  samples.forEach((sample, index) => {
    const previous = samples[index - 1];
    if (!previous) return;
    if (!(
      (previous.altitude < 0 && sample.altitude >= 0) ||
      (previous.altitude >= 0 && sample.altitude < 0)
    )) {
      return;
    }
    const fraction = -previous.altitude / (sample.altitude - previous.altitude);
    crossings.push({
      time: previous.time + fraction * (sample.time - previous.time),
      altitude: 0,
    });
  });
  return crossings;
}

type HorizonGeometry = {
  sunriseMs: number;
  sunsetMs: number;
  sunriseX: number | null;
  sunsetX: number | null;
  nowX: number;
  hasDaylightWindow: boolean;
  isPolarDay: boolean;
  isPolarNight: boolean;
  daylightPhase: 'before' | 'daylight' | 'after' | 'polar-day' | 'polar-night';
  daylightProgressX: number | null;
  isSunAboveHorizon: boolean;
  daylightDurationLabel: string;
};

// Minimum sunrise-to-sunset span (in MAP_WIDTH SVG units) required to keep the
// centered countdown clear of the sunrise and sunset labels.
const MIN_DURATION_SPAN = 340;

function daylightSpanFits(sunriseX: number | null, sunsetX: number | null) {
  return sunriseX !== null && sunsetX !== null && sunsetX - sunriseX >= MIN_DURATION_SPAN;
}
// Minimum horizontal gap (px) between the ruler's time labels and the centered
// countdown when measured at the actual rendered width.
const RULER_LABEL_GAP_PX = 10;

function getNextSunriseMs(dayKey: string, location: Coordinates): number {
  const tomorrow = new Date(
    Date.parse(`${dayKey}T12:00:00Z`) + DAY_MS - (location.lon / 360) * DAY_MS
  );
  const sunrise = SunCalc.getTimes(tomorrow, location.lat, location.lon).sunrise;
  return sunrise instanceof Date ? sunrise.getTime() : Number.NaN;
}

function formatDurationValue(durationMs: number) {
  const totalMinutes = Math.max(0, Math.round(durationMs / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

/** "2h 13m until sunset" by day, "12h 8m until sunrise" overnight, or polar state. */
function formatSunCountdown(
  time: number,
  sunriseMs: number,
  sunsetMs: number,
  nextSunriseMs: number,
  daylightPhase: HorizonGeometry['daylightPhase'],
  dayLengthMs: number
) {
  if (daylightPhase === 'polar-day') return '24h daylight';
  if (daylightPhase === 'polar-night') return 'Polar night';
  if (daylightPhase === 'daylight') {
    return `${formatDurationValue(sunsetMs - time)} until sunset`;
  }
  if (daylightPhase === 'before') {
    return `${formatDurationValue(sunriseMs - time)} until sunrise`;
  }
  if (Number.isFinite(nextSunriseMs) && nextSunriseMs > time) {
    return `${formatDurationValue(nextSunriseMs - time)} until sunrise`;
  }
  return `${formatDurationValue(dayLengthMs)} daylight`;
}

function splitSunLabel(label: string): { value: string; suffix: string } | null {
  const match = label.match(/^(\d+h(?:\s\d+m)?|\d+m)\s(.+)$/);
  return match ? { value: match[1]!, suffix: match[2]! } : null;
}

function getHorizonGeometry(
  time: number,
  day: SolarDay,
  nextSunriseMs = Number.NaN
): HorizonGeometry {
  const sunriseMs = day.times.sunrise instanceof Date ? day.times.sunrise.getTime() : Number.NaN;
  const sunsetMs = day.times.sunset instanceof Date ? day.times.sunset.getTime() : Number.NaN;
  const hasSunrise = Number.isFinite(sunriseMs);
  const hasSunset = Number.isFinite(sunsetMs);
  const hasDaylightWindow = hasSunrise && hasSunset && sunsetMs > sunriseMs;
  const xForArcTime = (arcTime: number) => mapSolarArcPoint({ time: arcTime, altitude: 0 }, day).x;
  const sunriseX = hasSunrise ? xForArcTime(sunriseMs) : null;
  const sunsetX = hasSunset ? xForArcTime(sunsetMs) : null;
  const nowX = xForArcTime(time);
  const isPolarDay =
    !hasDaylightWindow && (Boolean(day.times.alwaysUp) || day.dayLength >= DAY_MS - 60_000);
  const isPolarNight =
    !hasDaylightWindow && (Boolean(day.times.alwaysDown) || day.dayLength <= 60_000);
  const daylightPhase: HorizonGeometry['daylightPhase'] = !hasDaylightWindow
    ? isPolarDay
      ? 'polar-day'
      : 'polar-night'
    : time < sunriseMs
      ? 'before'
      : time <= sunsetMs
        ? 'daylight'
        : 'after';
  const daylightProgressX = hasDaylightWindow
    ? daylightPhase === 'before'
      ? null
      : daylightPhase === 'daylight'
        ? nowX
        : sunsetX
    : null;
  return {
    sunriseMs,
    sunsetMs,
    sunriseX,
    sunsetX,
    nowX,
    hasDaylightWindow,
    isPolarDay,
    isPolarNight,
    daylightPhase,
    daylightProgressX,
    isSunAboveHorizon: hasDaylightWindow && daylightPhase === 'daylight',
    daylightDurationLabel: formatSunCountdown(
      time,
      sunriseMs,
      sunsetMs,
      nextSunriseMs,
      daylightPhase,
      day.dayLength
    ),
  };
}

function SolarHorizonRuler({
  horizon,
  day,
  timeFormat,
  timeZone,
  onInlineDurationChange,
}: {
  horizon: HorizonGeometry;
  day: SolarDay;
  timeFormat: TimeFormat;
  timeZone?: string;
  onInlineDurationChange?: (inline: boolean) => void;
}) {
  const {
    sunriseX,
    sunsetX,
    nowX,
    hasDaylightWindow,
    daylightPhase,
    isSunAboveHorizon,
    daylightDurationLabel,
  } = horizon;
  const sunriseDate = day.times.sunrise instanceof Date ? day.times.sunrise : null;
  const sunsetDate = day.times.sunset instanceof Date ? day.times.sunset : null;
  const hasTimes =
    hasDaylightWindow &&
    sunriseX !== null &&
    sunsetX !== null &&
    sunriseDate !== null &&
    sunsetDate !== null;
  const riseText =
    hasTimes && sunriseDate
      ? formatDisplayTime(sunriseDate.getTime(), timeFormat, {}, timeZone)
      : null;
  const setText =
    hasTimes && sunsetDate
      ? formatDisplayTime(sunsetDate.getTime(), timeFormat, {}, timeZone)
      : null;
  // On very short winter days the two times crowd the centered countdown, so
  // it lifts into its own lane above the map's bottom edge.
  const hasDurationSpan = !hasTimes || daylightSpanFits(sunriseX, sunsetX);
  const rulerRef = React.useRef<HTMLDivElement>(null);
  const riseTimeRef = React.useRef<HTMLSpanElement>(null);
  const setTimeRef = React.useRef<HTMLSpanElement>(null);
  const durationRef = React.useRef<HTMLSpanElement>(null);
  const [durationFits, setDurationFits] = React.useState(true);

  React.useLayoutEffect(() => {
    if (!hasTimes || !hasDurationSpan) return;
    const rulerEl = rulerRef.current;
    const riseEl = riseTimeRef.current;
    const setEl = setTimeRef.current;
    const durationEl = durationRef.current;
    if (!rulerEl || !riseEl || !setEl || !durationEl) return;

    const measure = () => {
      const rulerRect = rulerEl.getBoundingClientRect();
      const riseRect = riseEl.getBoundingClientRect();
      const setRect = setEl.getBoundingClientRect();
      const durationRect = durationEl.getBoundingClientRect();
      // Leave unmeasured environments (SSR, jsdom) on the static span check.
      if (
        rulerRect.width <= 0 ||
        riseRect.width <= 0 ||
        setRect.width <= 0 ||
        durationRect.width <= 0
      ) {
        return;
      }
      const centerX = rulerRect.left + rulerRect.width / 2;
      const halfWidth = durationRect.width / 2;
      const fits =
        centerX - halfWidth >= riseRect.right + RULER_LABEL_GAP_PX &&
        centerX + halfWidth <= setRect.left - RULER_LABEL_GAP_PX;
      setDurationFits(fits);
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(rulerEl);
    return () => observer.disconnect();
  }, [hasTimes, hasDurationSpan, riseText, setText, daylightDurationLabel]);

  const showDuration = hasDurationSpan && (!hasTimes || durationFits);
  React.useLayoutEffect(() => {
    onInlineDurationChange?.(showDuration);
  }, [showDuration, onInlineDurationChange]);
  const durationParts = splitSunLabel(daylightDurationLabel);
  const style = {
    '--solar-rise-x': `${(((sunriseX ?? 0) / MAP_WIDTH) * 100).toFixed(3)}%`,
    '--solar-set-x': `${(((sunsetX ?? MAP_WIDTH) / MAP_WIDTH) * 100).toFixed(3)}%`,
    '--solar-now-x': `${((nowX / MAP_WIDTH) * 100).toFixed(3)}%`,
    '--solar-ruler-height': `${COMPACT_SOLAR_RULER_HEIGHT}px`,
  } as React.CSSProperties;
  const ariaLabel = [
    hasTimes && riseText ? `Sunrise at ${riseText}` : null,
    hasTimes && setText ? `Sunset at ${setText}` : null,
    showDuration ? daylightDurationLabel : null,
  ]
    .filter(Boolean)
    .join('; ');

  return (
    <div
      ref={rulerRef}
      className={styles.horizonRuler}
      data-testid="solar-horizon-ruler"
      data-solar-phase={daylightPhase}
      style={style}
      role="group"
      aria-label={ariaLabel}
    >
      {hasTimes && (
        <>
          <span
            className={`${styles.rulerTick} ${styles.rulerRiseTick}`}
            data-testid="solar-ruler-sunrise-tick"
            aria-hidden="true"
          />
          <span
            className={`${styles.rulerTick} ${styles.rulerSetTick}`}
            data-testid="solar-ruler-sunset-tick"
            aria-hidden="true"
          />
          {isSunAboveHorizon && (
            <span
              className={styles.rulerNowDot}
              data-testid="solar-ruler-now-dot"
              aria-hidden="true"
            />
          )}
          <span
            ref={riseTimeRef}
            className={`${styles.rulerTime} ${styles.rulerRiseTime}`}
            data-testid="solar-ruler-sunrise-time"
          >
            {riseText}
          </span>
          <span
            ref={setTimeRef}
            className={`${styles.rulerTime} ${styles.rulerSetTime}`}
            data-testid="solar-ruler-sunset-time"
          >
            {setText}
          </span>
        </>
      )}
      {hasDurationSpan && (
        <span
          ref={durationRef}
          className={styles.rulerDuration}
          data-testid="solar-daylight-duration"
          style={showDuration ? undefined : { visibility: 'hidden' }}
          aria-hidden={showDuration ? undefined : true}
        >
          {durationParts ? (
            <>
              <strong>{durationParts.value}</strong> {durationParts.suffix}
            </>
          ) : (
            daylightDurationLabel
          )}
        </span>
      )}
    </div>
  );
}

function SolarMapDrawing({
  time,
  location,
  name,
  day,
  horizon,
  sunTimes,
  timeFormat,
  timeZone,
  motionMode,
  showArc,
  arcStyle = 'quiet',
  mapStyle = 'banded',
  rulerDurationInline,
}: {
  time: number;
  location: Coordinates;
  name: string;
  day: SolarDay;
  horizon: HorizonGeometry;
  sunTimes: SolarSunTimesLayout;
  timeFormat: TimeFormat;
  timeZone?: string;
  motionMode: SolarMotionMode;
  showArc: boolean;
  arcStyle: SolarArcStyle;
  mapStyle: SolarMapStyle;
  rulerDurationInline: boolean;
}) {
  const {
    sunriseMs,
    sunsetMs,
    hasDaylightWindow,
    sunriseX,
    sunsetX,
    daylightPhase,
    daylightProgressX,
    daylightDurationLabel,
  } = horizon;
  const id = React.useId().replace(/:/g, '');
  const subsolar = React.useMemo(() => getSubsolarPoint(new Date(time)), [time]);
  const mapOffset = motionMode === 'map' ? sunFixedMapOffset(subsolar.lon) : 0;
  // Map mode keeps the shadow centered and moves the dotted land beneath it.
  // Shadow mode keeps the land fixed and lets the actual shadow longitude
  // travel across the projection. The modes are deliberately exclusive.
  const shadowSubsolar = React.useMemo(
    () => (motionMode === 'map' ? { lat: subsolar.lat, lon: 0 } : subsolar),
    [motionMode, subsolar]
  );
  const caps = React.useMemo(
    () => WORLD_SHADOW_THRESHOLDS.map((altitude) => nightPath(shadowSubsolar, altitude)),
    [shadowSubsolar]
  );
  const nightCore = caps[WORLD_SHADOW_THRESHOLDS.length - 1]!;
  const terminator = React.useMemo(() => nightPath(shadowSubsolar, 0, true), [shadowSubsolar]);
  const current: SolarSample = {
    time,
    ...SunCalc.getPosition(new Date(time), location.lat, location.lon),
  };
  const all = [...day.samples.filter((sample) => sample.time !== time), current].sort(
    (a, b) => a.time - b.time
  );
  const arcSamples = withTwilightCrossings(
    all.map(({ time: sampleTime, altitude }) => ({ time: sampleTime, altitude }))
  );
  const currentSunPoint = mapSolarArcPoint(current, day);
  const currentSunIsBelowHorizon = current.altitude < 0;
  const elapsedDaylight = solarArcSegments(
    arcSamples,
    day,
    (sample) => sample.time <= time && sample.altitude >= 0
  );
  const solarArcDots = React.useMemo(() => {
    const start = day.noon - DAY_MS / 2;
    return Array.from({ length: SOLAR_ARC_DOT_COUNT }, (_, index) => {
      const sampleTime = start + index * SOLAR_ARC_DOT_INTERVAL;
      const altitude = SunCalc.getPosition(
        new Date(sampleTime),
        location.lat,
        location.lon
      ).altitude;
      // Arc position stays on SunCalc's apparent altitude. Twilight colors use
      // geometric altitude so their thresholds match the global day/night map.
      const geometric = geometricAltitude(altitude);
      const band = SOLAR_ARC_BANDS.find(({ min, max }) => geometric >= min && geometric < max)!;
      return {
        time: sampleTime,
        ...mapSolarArcPoint({ time: sampleTime, altitude }, day),
        geometricAltitude: geometric,
        band,
      };
    });
  }, [day, location.lat, location.lon]);
  const arcBandSegments = solarArcBandSegments(arcSamples);
  const arcCrossings = solarArcHorizonCrossings(arcSamples);
  const showAxisLabels = sunTimes === 'on-map';
  const axisSunriseText =
    showAxisLabels && Number.isFinite(sunriseMs)
      ? formatDisplayTime(sunriseMs, timeFormat, {}, timeZone)
      : null;
  const axisSunsetText =
    showAxisLabels && Number.isFinite(sunsetMs)
      ? formatDisplayTime(sunsetMs, timeFormat, {}, timeZone)
      : null;
  const axisDurationParts = splitSunLabel(daylightDurationLabel);
  const axisLabelX = (x: number) => Math.max(70, Math.min(MAP_WIDTH - 70, x));
  const axisHasTimes =
    hasDaylightWindow &&
    sunriseX !== null &&
    sunsetX !== null &&
    Boolean(axisSunriseText) &&
    Boolean(axisSunsetText);
  const showAxisDuration = !axisHasTimes || daylightSpanFits(sunriseX, sunsetX);
  const showAxisDurationLane = axisHasTimes && !showAxisDuration;
  const showRulerDurationLane =
    sunTimes === 'ruler' && showArc && hasDaylightWindow && !rulerDurationInline;
  const axisDurationContent = axisDurationParts ? (
    <>
      <tspan className={styles.axisDurationValue}>{axisDurationParts.value}</tspan>{' '}
      {axisDurationParts.suffix}
    </>
  ) : (
    daylightDurationLabel
  );
  const axisAriaLabel = showAxisLabels
    ? [
        hasDaylightWindow && axisSunriseText ? `Sunrise at ${axisSunriseText}` : null,
        hasDaylightWindow && axisSunsetText ? `Sunset at ${axisSunsetText}` : null,
        showAxisDuration || showAxisDurationLane ? daylightDurationLabel : null,
      ]
        .filter(Boolean)
        .join('; ')
    : undefined;

  // The land is drawn three times so the projection can wrap at the date line.
  // Map mode scrolls the land beneath a fixed shadow; shadow mode leaves it
  // where it is and moves the shadow across it.
  const landCopies = () =>
    [-MAP_WIDTH, 0, MAP_WIDTH].map((shift) => (
      <path
        key={shift}
        d={land.path}
        transform={`translate(${(mapOffset + shift).toFixed(3)} 0)`}
      />
    ));
  // 'dots' is the earlier treatment, kept for comparison. The others all draw
  // the arc in its own weight and palette; 'quiet' also pulls the continents
  // back so the arc reads first, and 'filled' adds the daylight dome.
  const legacyArc = arcStyle === 'dots';
  const boldArc = !legacyArc;
  const quietMap = arcStyle === 'quiet' || arcStyle === 'filled';
  const showDome = arcStyle === 'filled';
  const showSpine = boldArc;
  const showRibbon = showDome;
  const showAnchors = boldArc;
  const showGlow = boldArc;
  const keyedDots = boldArc;
  return (
    <svg
      className={styles.drawing}
      viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`Solar world map for ${name}`}
    >
      <title>Earth illumination and the local Sun path</title>
      <desc>
        {motionMode === 'map'
          ? "Earth's dotted land moves beneath illumination and twilight derived from the Sun's current geometric position, centered on its subsolar meridian."
          : "Earth's dotted land stays fixed while illumination and twilight travel across it with the Sun's current geometric position."}{' '}
        The selected location&apos;s daily solar-altitude arc is centered on its calculated solar
        noon. The equator is a thin reference line for zero altitude. Evenly spaced dots follow the
        Sun&apos;s local path through daylight, twilight, and night; it is not a geographic route.
        Sunrise and sunset on the arc use SunCalc&apos;s apparent-horizon calculation. Gold marks
        daylight, and cooler blues mark the twilight bands, so the arc stays readable against the
        dotted continents. A restrained gold trail highlights elapsed daylight, and a glowing gold
        marker shows the current Sun position along the arc. A fine gold equator rail spans sunrise
        to sunset and fills with daylight progress, with matching ticks at the crossings. A slim
        ruler beneath the map puts each time below its crossing and the countdown to sunset or
        sunrise in the middle. When the horizontal space between the two times is too tight, the
        countdown moves to its own centered lane inside the map instead of disappearing — above the
        on-map times in the condensed layout, and lower near the bottom edge in the ruler layout.
        When the times sit on the map itself, they rest along the bottom edge with leaders up to
        their horizon crossings, and a tight countdown takes the same upper lane above them.
      </desc>
      <defs>
        <clipPath id={`${id}-map`}>
          <rect width={MAP_WIDTH} height={MAP_HEIGHT} />
        </clipPath>
        <clipPath
          id={`${id}-land`}
          clipPathUnits="userSpaceOnUse"
          data-map-offset={mapOffset.toFixed(3)}
        >
          {[-MAP_WIDTH, 0, MAP_WIDTH].map((shift) => (
            <path
              key={shift}
              d={land.path}
              transform={`translate(${(mapOffset + shift).toFixed(3)} 0)`}
            />
          ))}
        </clipPath>
        {LAND_DOT_BANDS.map((band) => (
          <React.Fragment key={band.key}>
            <pattern
              id={`${id}-land-dots-${band.key}`}
              width={LAND_DOT_SPACING}
              height={LAND_DOT_SPACING}
              patternUnits="userSpaceOnUse"
              patternTransform={`translate(${mapOffset.toFixed(3)} 0)`}
            >
              <circle cx="2.2" cy="2.2" r="2.1" fill={band.color} />
            </pattern>
            <mask
              id={`${id}-land-mask-${band.key}`}
              x="0"
              y="0"
              width={MAP_WIDTH}
              height={MAP_HEIGHT}
              maskUnits="userSpaceOnUse"
              maskContentUnits="userSpaceOnUse"
            >
              {band.outer === null ? (
                <rect width={MAP_WIDTH} height={MAP_HEIGHT} fill="white" />
              ) : (
                [-1000, 0, 1000].map((shift) => (
                  <path
                    key={`outer-${shift}`}
                    d={caps[band.outer]}
                    transform={`translate(${shift} 0)`}
                    fill="white"
                  />
                ))
              )}
              {band.inner !== null &&
                [-1000, 0, 1000].map((shift) => (
                  <path
                    key={`inner-${shift}`}
                    d={caps[band.inner]}
                    transform={`translate(${shift} 0)`}
                    fill="black"
                  />
                ))}
            </mask>
          </React.Fragment>
        ))}
        <filter
          id={`${id}-twilight`}
          x="-10%"
          y="-10%"
          width="120%"
          height="120%"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="4" />
        </filter>
        <radialGradient id={`${id}-sun-glow`}>
          <stop offset="0%" stopColor="var(--solar-sun)" stopOpacity="0.5" />
          <stop offset="42%" stopColor="var(--solar-sun)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--solar-sun)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g clipPath={`url(#${id}-map)`}>
        <rect width={MAP_WIDTH} height={MAP_HEIGHT} fill="var(--solar-ocean)" />
        <g filter={`url(#${id}-twilight)`} data-testid="solar-twilight-blur">
          {caps
            .slice(0, -1)
            .map((path, band) =>
              [-1000, 0, 1000].map((shift) => (
                <path
                  key={`${band}-${shift}`}
                  data-solar-band={band}
                  data-solar-cap-altitude={WORLD_SHADOW_THRESHOLDS[band]?.toFixed(4)}
                  data-solar-declination={shadowSubsolar.lat.toFixed(6)}
                  d={path}
                  transform={`translate(${shift} 0)`}
                  fill={WORLD_SHADOW_FILLS[band]}
                />
              ))
            )}
        </g>
        <g data-testid="solar-night-core">
          {[-1000, 0, 1000].map((shift) => (
            <path
              key={shift}
              data-solar-band={WORLD_SHADOW_THRESHOLDS.length - 1}
              data-solar-cap-altitude={WORLD_SHADOW_THRESHOLDS[
                WORLD_SHADOW_THRESHOLDS.length - 1
              ]?.toFixed(4)}
              data-solar-declination={shadowSubsolar.lat.toFixed(6)}
              d={nightCore}
              transform={`translate(${shift} 0)`}
              fill={WORLD_SHADOW_FILLS[WORLD_SHADOW_FILLS.length - 1]}
            />
          ))}
        </g>
        {mapStyle === 'dots' ? (
          <g
            className={quietMap ? `${styles.landDots} ${styles.landDotsQuiet}` : styles.landDots}
            data-testid="world-map-land"
            data-map-style={mapStyle}
            data-map-offset={mapOffset.toFixed(3)}
          >
            {LAND_DOT_BANDS.map((band) => (
              <rect
                key={band.key}
                width={MAP_WIDTH}
                height={MAP_HEIGHT}
                fill={`url(#${id}-land-dots-${band.key})`}
                clipPath={`url(#${id}-land)`}
                mask={`url(#${id}-land-mask-${band.key})`}
                data-solar-dot-band={band.key}
                data-testid={`world-map-dots-${band.key}`}
              />
            ))}
          </g>
        ) : (
          <g
            data-testid="world-map-land"
            data-map-offset={mapOffset.toFixed(3)}
            data-map-style={mapStyle}
          >
            {mapStyle === 'pale' && (
              <g className={styles.landWash} data-testid="world-map-wash">
                {landCopies()}
              </g>
            )}
            {mapStyle === 'banded' &&
              LAND_FILL_BANDS.map((band) => (
                <g
                  key={band.key}
                  className={styles.landBandWash}
                  fill={band.color}
                  mask={`url(#${id}-land-mask-${band.key})`}
                  data-testid={`world-map-fill-${band.key}`}
                >
                  {landCopies()}
                </g>
              ))}
            <g className={styles.landCoastline} data-testid="world-map-coastline">
              {landCopies()}
            </g>
          </g>
        )}
        <path
          d={`M0 ${MAP_HEIGHT / 2}H${MAP_WIDTH}`}
          className={styles.equator}
          data-testid="solar-equator-line"
          aria-label="Equator, used as the solar arc's zero-altitude baseline"
        />
        {showArc && hasDaylightWindow && sunriseX !== null && sunsetX !== null && (
          <g data-testid="solar-daylight-span" data-solar-phase={daylightPhase} aria-hidden="true">
            <line
              x1={sunriseX.toFixed(2)}
              y1={MAP_HEIGHT / 2}
              x2={sunsetX.toFixed(2)}
              y2={MAP_HEIGHT / 2}
              className={styles.daylightRail}
              data-testid="solar-daylight-rail"
            />
            {daylightProgressX !== null && (
              <line
                x1={sunriseX.toFixed(2)}
                y1={MAP_HEIGHT / 2}
                x2={daylightProgressX.toFixed(2)}
                y2={MAP_HEIGHT / 2}
                className={`${styles.daylightProgress} ${
                  daylightPhase === 'after' ? styles.daylightProgressComplete : ''
                }`}
                data-testid="solar-daylight-progress"
                data-solar-phase={daylightPhase}
              />
            )}
            <line
              x1={sunriseX.toFixed(2)}
              y1={MAP_HEIGHT / 2 - 7}
              x2={sunriseX.toFixed(2)}
              y2={MAP_HEIGHT / 2 + 7}
              className={styles.daylightTick}
              data-testid="solar-daylight-rise-tick"
            />
            <line
              x1={sunsetX.toFixed(2)}
              y1={MAP_HEIGHT / 2 - 7}
              x2={sunsetX.toFixed(2)}
              y2={MAP_HEIGHT / 2 + 7}
              className={styles.daylightTick}
              data-testid="solar-daylight-set-tick"
            />
          </g>
        )}
        {[-1000, 0, 1000].map((shift) => (
          <path
            key={shift}
            d={terminator}
            transform={`translate(${shift} 0)`}
            fill="none"
            stroke="var(--solar-terminator)"
            strokeWidth="1.3"
            opacity=".3"
            data-testid="solar-terminator"
            data-solar-declination={shadowSubsolar.lat.toFixed(6)}
            data-solar-shadow-longitude={shadowSubsolar.lon.toFixed(6)}
          />
        ))}
      </g>
      {showArc && (
        <g
          data-solar-arc="true"
          data-solar-arc-style={arcStyle}
          role="group"
          aria-label={`Local daily solar-altitude arc for ${name}`}
          className={legacyArc ? undefined : styles.solarArcCool}
        >
          <g data-testid="solar-dotted-arc" aria-label="Local solar path with twilight bands">
            {showRibbon &&
              arcBandSegments.map((segment, index) => {
                const d = solarArcLens(segment.samples, day);
                if (!d) return null;
                return (
                  <path
                    key={`${segment.key}-${index}`}
                    d={d}
                    className={showDome ? styles.solarArcDome : styles.solarArcRibbon}
                    fill={segment.color}
                    data-testid={`solar-arc-ribbon-${segment.key}`}
                    aria-hidden="true"
                  />
                );
              })}
            {elapsedDaylight && (
              <path
                d={elapsedDaylight}
                className={styles.solarArcElapsedTrail}
                data-testid="solar-arc-elapsed-trail"
                aria-hidden="true"
              />
            )}
            {showSpine &&
              arcBandSegments.flatMap((segment, index) => {
                const elapsed = segment.samples.filter((sample) => sample.time <= time);
                const future = segment.samples.filter((sample) => sample.time > time);
                return [
                  ...(elapsed.length > 1
                    ? [
                        <path
                          key={`${segment.key}-${index}-elapsed`}
                          d={solarArcPath(elapsed, day)}
                          className={styles.solarArcSpine}
                          stroke={segment.color}
                          data-solar-arc-band={segment.key}
                          data-solar-arc-phase="elapsed"
                          data-testid={`solar-arc-spine-${segment.key}`}
                          aria-hidden="true"
                        />,
                      ]
                    : []),
                  ...(future.length > 1
                    ? [
                        <path
                          key={`${segment.key}-${index}-future`}
                          d={solarArcPath(future, day)}
                          className={styles.solarArcSpineFuture}
                          stroke={segment.color}
                          data-solar-arc-band={segment.key}
                          data-solar-arc-phase="future"
                          data-testid={`solar-arc-spine-${segment.key}-future`}
                          aria-hidden="true"
                        />,
                      ]
                    : []),
                ];
              })}
            {showAnchors &&
              arcCrossings.map((crossing) => {
                const point = mapSolarArcPoint(crossing, day);
                return (
                  <circle
                    key={crossing.time}
                    cx={point.x.toFixed(2)}
                    cy={point.y.toFixed(2)}
                    r="4.6"
                    className={styles.solarArcAnchor}
                    data-testid="solar-arc-horizon-anchor"
                    aria-hidden="true"
                  />
                );
              })}
            {solarArcDots.map((dot) => (
              <circle
                key={dot.time}
                cx={dot.x.toFixed(2)}
                cy={dot.y.toFixed(2)}
                r={boldArc ? SOLAR_ARC_BEAD_RADIUS : LAND_DOT_DIAMETER / 2}
                className={`${styles.solarArcDot} ${
                  dot.time <= time ? styles.solarArcElapsed : styles.solarArcFuture
                }`}
                fill={dot.band.color}
                stroke={keyedDots ? 'var(--solar-arc-keyline)' : undefined}
                strokeWidth={keyedDots ? 1 : undefined}
                data-solar-arc-time={dot.time}
                data-solar-arc-band={dot.band.key}
                data-solar-arc-geometric-altitude={dot.geometricAltitude.toFixed(4)}
                data-solar-arc-phase={dot.time <= time ? 'elapsed' : 'future'}
                data-testid="solar-arc-dot"
                aria-hidden="true"
              />
            ))}
            {showAxisLabels && (
              <g data-testid="solar-axis-annotations" role="group" aria-label={axisAriaLabel}>
                {hasDaylightWindow &&
                  sunriseX !== null &&
                  sunsetX !== null &&
                  axisSunriseText &&
                  axisSunsetText && (
                    <>
                      <line
                        x1={sunriseX.toFixed(2)}
                        y1={MAP_HEIGHT / 2}
                        x2={axisLabelX(sunriseX).toFixed(2)}
                        y2={AXIS_LEADER_BOTTOM}
                        className={styles.axisLeader}
                        data-testid="solar-axis-sunrise-leader"
                        aria-hidden="true"
                      />
                      <line
                        x1={sunsetX.toFixed(2)}
                        y1={MAP_HEIGHT / 2}
                        x2={axisLabelX(sunsetX).toFixed(2)}
                        y2={AXIS_LEADER_BOTTOM}
                        className={styles.axisLeader}
                        data-testid="solar-axis-sunset-leader"
                        aria-hidden="true"
                      />
                      <text
                        x={axisLabelX(sunriseX).toFixed(2)}
                        y={AXIS_FOOTER_BASELINE}
                        textAnchor="middle"
                        className={styles.axisTime}
                        data-testid="solar-axis-sunrise-time"
                      >
                        {axisSunriseText}
                      </text>
                      <text
                        x={axisLabelX(sunsetX).toFixed(2)}
                        y={AXIS_FOOTER_BASELINE}
                        textAnchor="middle"
                        className={styles.axisTime}
                        data-testid="solar-axis-sunset-time"
                      >
                        {axisSunsetText}
                      </text>
                    </>
                  )}
                {showAxisDuration && (
                  <text
                    x={MAP_WIDTH / 2}
                    y={AXIS_FOOTER_BASELINE}
                    textAnchor="middle"
                    className={styles.axisDuration}
                    data-testid="solar-axis-duration"
                    data-solar-lane="footer"
                  >
                    {axisDurationContent}
                  </text>
                )}
                {showAxisDurationLane && (
                  <text
                    x={MAP_WIDTH / 2}
                    y={AXIS_LANE_BASELINE}
                    textAnchor="middle"
                    className={styles.axisDuration}
                    data-testid="solar-axis-duration"
                    data-solar-lane="upper"
                  >
                    {axisDurationContent}
                  </text>
                )}
              </g>
            )}
            <g
              data-testid="solar-arc-sun-marker"
              role="img"
              aria-label={
                currentSunIsBelowHorizon
                  ? 'Current Sun below horizon on local solar arc'
                  : 'Current Sun above horizon on local solar arc'
              }
              className={currentSunIsBelowHorizon ? styles.solarArcSunBelowHorizon : undefined}
            >
              {showGlow && (
                <circle
                  cx={currentSunPoint.x.toFixed(2)}
                  cy={currentSunPoint.y.toFixed(2)}
                  r="46"
                  fill={`url(#${id}-sun-glow)`}
                  className={styles.solarArcSunGlow}
                  data-testid="solar-arc-sun-glow"
                  aria-hidden="true"
                />
              )}
              <circle
                cx={currentSunPoint.x.toFixed(2)}
                cy={currentSunPoint.y.toFixed(2)}
                r="14"
                className={styles.solarArcSunHalo}
                aria-hidden="true"
              />
              <circle
                cx={currentSunPoint.x.toFixed(2)}
                cy={currentSunPoint.y.toFixed(2)}
                r={boldArc ? 11 : 8}
                className={styles.solarArcSunDisc}
                data-testid="solar-arc-sun-disc"
                aria-hidden="true"
              />
              <circle
                cx={currentSunPoint.x.toFixed(2)}
                cy={currentSunPoint.y.toFixed(2)}
                r="2.6"
                className={styles.solarArcSunCore}
                aria-hidden="true"
              />
            </g>
          </g>
        </g>
      )}
      {showRulerDurationLane && (
        <g data-testid="solar-ruler-duration-lane" role="group" aria-label={daylightDurationLabel}>
          <text
            x={MAP_WIDTH / 2}
            y={RULER_LANE_BASELINE}
            textAnchor="middle"
            className={styles.axisDuration}
            data-testid="solar-ruler-duration-lane-text"
          >
            {axisDurationContent}
          </text>
        </g>
      )}
    </svg>
  );
}

export type SolarWorldMapProps = {
  lat?: number;
  lon?: number;
  locationName?: string;
  compact?: boolean;
  /** Fill a flex slot while keeping the map projection undistorted. */
  fill?: boolean;
  /** Controlled timestamp for browser-only harnesses and deterministic renders. */
  time?: number;
  /** Keep either the map or the shadow moving, never both. */
  motionMode?: SolarMotionMode;
  /** Hide the local altitude arc while preserving the global map. */
  showArc?: boolean;
  /** Visual treatment used for the local altitude arc. */
  arcStyle?: SolarArcStyle;
  /** Treatment used for the world map itself. */
  mapStyle?: SolarMapStyle;
  /** Ruler below the map, or compact axis labels on the map as a fallback. */
  sunTimes?: SolarSunTimesLayout;
  /** Clock format for the sunrise and sunset labels. */
  timeFormat?: TimeFormat;
  /** IANA timezone used to read sunrise and sunset on the location's clock. */
  timeZone?: string;
  /** Read optional lat/lon URL parameters on the dedicated wall display. */
  readUrl?: boolean;
};

export function SolarWorldMap({
  lat,
  lon,
  locationName,
  compact = false,
  fill = false,
  time,
  motionMode = 'map',
  showArc = true,
  arcStyle = 'quiet',
  mapStyle = 'banded',
  sunTimes = 'ruler',
  timeFormat = '12h',
  timeZone,
  readUrl = false,
}: SolarWorldMapProps) {
  const [clock, setClock] = React.useState<number | null>(null);
  const [urlLocation, setUrlLocation] = React.useState<Coordinates | null>(null);
  const [rulerDurationInline, setRulerDurationInline] = React.useState(true);
  const displayIdle = useDisplayIdle();
  const controlledTime = time !== undefined && Number.isFinite(time) ? time : null;
  const currentTime = controlledTime ?? clock;
  const configured = lat !== undefined && lon !== undefined && validCoordinates(lat, lon);
  const location = urlLocation ?? (configured ? { lat, lon } : DEFAULT_LOCATION);
  const name = urlLocation
    ? coordinateLabel(urlLocation)
    : configured
      ? locationName || 'Home'
      : 'Chicago';
  const locationLat = location.lat;
  const locationLon = location.lon;
  const dayKey = currentTime === null ? null : solarDayKey(currentTime, location.lon);
  const day = React.useMemo(
    () => (dayKey ? getSolarDay(dayKey, { lat: locationLat, lon: locationLon }) : null),
    [dayKey, locationLat, locationLon]
  );
  const nextSunriseMs = React.useMemo(
    () => (dayKey ? getNextSunriseMs(dayKey, { lat: locationLat, lon: locationLon }) : Number.NaN),
    [dayKey, locationLat, locationLon]
  );
  const horizon = React.useMemo(
    () =>
      currentTime !== null && day ? getHorizonGeometry(currentTime, day, nextSunriseMs) : null,
    [currentTime, day, nextSunriseMs]
  );

  React.useEffect(() => {
    if (controlledTime !== null) return;
    // Initialize after hydration so the server and browser use the same live clock.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setClock(Date.now());
    // The subsolar point moves 0.25° per minute: a minute tick is already
    // finer than the 1000-unit map can show. Do not run it at all while the
    // screensaver covers the dashboard; waking refreshes immediately.
    if (displayIdle) return;
    const interval = setInterval(() => setClock(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, [controlledTime, displayIdle]);

  React.useEffect(() => {
    if (!readUrl) return;
    const params = new URLSearchParams(window.location.search);
    const latitude = params.get('lat');
    const longitude = params.get('lon');
    if (
      latitude?.trim() &&
      longitude?.trim() &&
      validCoordinates(Number(latitude), Number(longitude))
    ) {
      // URL coordinates are a browser-only configuration input.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUrlLocation({ lat: Number(latitude), lon: Number(longitude) });
    }
  }, [readUrl]);

  if (currentTime === null || !day || !horizon)
    return (
      <div className={styles.loading} role="status">
        Finding the sunlight…
      </div>
    );

  return (
    <div
      className={`${styles.display} ${compact ? styles.compact : ''} ${compact && fill ? styles.fill : ''}`}
      data-testid="solar-display"
      data-sun-times={sunTimes}
    >
      {compact ? (
        <>
          <div
            className={styles.compactVisual}
            data-testid="solar-map-compact-visual"
            style={fill ? undefined : { aspectRatio: COMPACT_SOLAR_MAP_ASPECT_RATIO }}
          >
            <SolarMapDrawing
              time={currentTime}
              location={location}
              name={name}
              day={day}
              horizon={horizon}
              sunTimes={sunTimes}
              timeFormat={timeFormat}
              timeZone={timeZone}
              motionMode={motionMode}
              showArc={showArc}
              arcStyle={arcStyle}
              mapStyle={mapStyle}
              rulerDurationInline={rulerDurationInline}
            />
          </div>
          {showArc && sunTimes === 'ruler' && (
            <SolarHorizonRuler
              horizon={horizon}
              day={day}
              timeFormat={timeFormat}
              timeZone={timeZone}
              onInlineDurationChange={setRulerDurationInline}
            />
          )}
        </>
      ) : (
        <div className={styles.mapFrame}>
          <SolarMapDrawing
            time={currentTime}
            location={location}
            name={name}
            day={day}
            horizon={horizon}
            sunTimes={sunTimes}
            timeFormat={timeFormat}
            timeZone={timeZone}
            motionMode={motionMode}
            showArc={showArc}
            arcStyle={arcStyle}
            mapStyle={mapStyle}
            rulerDurationInline={rulerDurationInline}
          />
          {showArc && sunTimes === 'ruler' && (
            <SolarHorizonRuler
              horizon={horizon}
              day={day}
              timeFormat={timeFormat}
              timeZone={timeZone}
              onInlineDurationChange={setRulerDurationInline}
            />
          )}
        </div>
      )}
    </div>
  );
}
