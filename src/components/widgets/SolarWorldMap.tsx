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

type HorizonLabelMetrics = {
  captionSize: number;
  captionY: number;
  captionSpacing: number;
  timeSize: number;
  timeY: number;
  durationSize: number;
  durationY: number;
  haloWidth: number;
  captionHaloWidth: number;
  labelBottomY: number;
  gateTopY: number;
  gateBottomY: number;
  margin: number;
};

type HorizonEvent = {
  key: 'sunrise' | 'sunset';
  caption: 'SUNRISE' | 'SUNSET';
  timeText: string;
  gateX: number;
  labelStartX: number;
  labelEndX: number;
  textX: number;
  textAnchor: 'start' | 'end';
  anchorX: number;
  leaderPath: string;
};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function estimateSvgTextWidth(text: string, fontSize: number) {
  return text.length * fontSize * 0.58;
}

/** "8h 12m" for normal days, or a clear polar-day label. */
function formatDaylightDuration(dayLengthMs: number, polarDay: boolean, polarNight: boolean) {
  if (polarDay) return '24h daylight';
  if (polarNight) return 'Polar night';
  const totalMinutes = Math.max(0, Math.round(dayLengthMs / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m of daylight`;
  if (minutes === 0) return `${hours}h of daylight`;
  return `${hours}h ${minutes}m of daylight`;
}

function SolarMapDrawing({
  time,
  location,
  name,
  day,
  compact,
  timeFormat,
  timeZone,
  motionMode,
  showArc,
  arcStyle = 'quiet',
  mapStyle = 'banded',
}: {
  time: number;
  location: Coordinates;
  name: string;
  day: SolarDay;
  compact: boolean;
  timeFormat: TimeFormat;
  timeZone?: string;
  motionMode: SolarMotionMode;
  showArc: boolean;
  arcStyle: SolarArcStyle;
  mapStyle: SolarMapStyle;
}) {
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

  // The equator doubles as a daylight ruler: the arc's sunrise and sunset
  // crossings mark the two ends, a gold rail spans the daylight between them,
  // and its fill tracks the current Sun's progress through the day.
  const sunriseMs = day.times.sunrise instanceof Date ? day.times.sunrise.getTime() : Number.NaN;
  const sunsetMs = day.times.sunset instanceof Date ? day.times.sunset.getTime() : Number.NaN;
  const hasSunrise = Number.isFinite(sunriseMs);
  const hasSunset = Number.isFinite(sunsetMs);
  const hasDaylightWindow = hasSunrise && hasSunset && sunsetMs > sunriseMs;
  const xForArcTime = (arcTime: number) => mapSolarArcPoint({ time: arcTime, altitude: 0 }, day).x;
  const sunriseX = hasSunrise ? xForArcTime(sunriseMs) : null;
  const sunsetX = hasSunset ? xForArcTime(sunsetMs) : null;
  const nowX = currentSunPoint.x;
  const isPolarDay =
    !hasDaylightWindow && (Boolean(day.times.alwaysUp) || day.dayLength >= DAY_MS - 60_000);
  const isPolarNight =
    !hasDaylightWindow && (Boolean(day.times.alwaysDown) || day.dayLength <= 60_000);
  const daylightPhase = !hasDaylightWindow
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
  const isSunAboveHorizon = hasDaylightWindow && daylightPhase === 'daylight';
  const daylightDurationLabel = formatDaylightDuration(day.dayLength, isPolarDay, isPolarNight);
  const labelMetrics: HorizonLabelMetrics = compact
    ? {
        captionSize: 20,
        captionY: 112,
        captionSpacing: 1.8,
        timeSize: 34,
        timeY: 156,
        durationSize: 25,
        durationY: 240,
        haloWidth: 8,
        captionHaloWidth: 5,
        labelBottomY: 168,
        gateTopY: 180,
        gateBottomY: 222,
        margin: 10,
      }
    : {
        captionSize: 14,
        captionY: 122,
        captionSpacing: 1.5,
        timeSize: 25,
        timeY: 158,
        durationSize: 19,
        durationY: 234,
        haloWidth: 5,
        captionHaloWidth: 4,
        labelBottomY: 169,
        gateTopY: 178,
        gateBottomY: 220,
        margin: 10,
      };
  const horizonEvents: HorizonEvent[] = [];
  if (hasDaylightWindow && sunriseX !== null && sunsetX !== null) {
    const timeTextFor = (instant: number) => formatDisplayTime(instant, timeFormat, {}, timeZone);
    (['sunrise', 'sunset'] as const).forEach((key) => {
      const gateX = key === 'sunrise' ? sunriseX : sunsetX;
      const caption = key === 'sunrise' ? 'SUNRISE' : 'SUNSET';
      const timeText = timeTextFor(key === 'sunrise' ? sunriseMs : sunsetMs);
      const width = Math.max(
        caption.length * (labelMetrics.captionSize * 0.68 + labelMetrics.captionSpacing),
        estimateSvgTextWidth(timeText, labelMetrics.timeSize)
      );
      const labelEndX =
        key === 'sunrise'
          ? Math.max(gateX - 14, labelMetrics.margin + width)
          : Math.min(gateX + 14 + width, MAP_WIDTH - labelMetrics.margin);
      const labelStartX = labelEndX - width;
      const anchorX = clamp(gateX, labelStartX + 12, labelEndX - 12);
      horizonEvents.push({
        key,
        caption,
        timeText,
        gateX,
        labelStartX,
        labelEndX,
        textX: key === 'sunrise' ? labelEndX : labelStartX,
        textAnchor: key === 'sunrise' ? 'end' : 'start',
        anchorX,
        leaderPath: `M${anchorX.toFixed(2)} ${labelMetrics.labelBottomY}L${gateX.toFixed(2)} ${labelMetrics.gateTopY}`,
      });
    });
  }
  const horizonAriaLabel = [
    ...horizonEvents.map(
      (event) => `${event.key === 'sunrise' ? 'Sunrise' : 'Sunset'} at ${event.timeText}`
    ),
    daylightDurationLabel,
  ].join('; ');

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
        marker shows the current Sun position along the arc. Sunrise and sunset are labelled at
        their horizon crossings, with a gold daylight rail between them that fills as the day
        progresses and the day&apos;s length written below.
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
            {isSunAboveHorizon && (
              <>
                <line
                  x1={nowX.toFixed(2)}
                  y1={currentSunPoint.y.toFixed(2)}
                  x2={nowX.toFixed(2)}
                  y2={MAP_HEIGHT / 2}
                  className={styles.daylightPlumb}
                  data-testid="solar-daylight-now-plumb"
                />
                <circle
                  cx={nowX.toFixed(2)}
                  cy={MAP_HEIGHT / 2}
                  r="4.6"
                  className={styles.daylightNowDot}
                  data-testid="solar-daylight-now-dot"
                />
              </>
            )}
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
            <g data-testid="solar-horizon-annotations" role="group" aria-label={horizonAriaLabel}>
              {horizonEvents.map((event) => (
                <g key={event.key} data-testid={`solar-${event.key}-label`}>
                  <line
                    x1={event.gateX.toFixed(2)}
                    y1={labelMetrics.gateTopY}
                    x2={event.gateX.toFixed(2)}
                    y2={labelMetrics.gateBottomY}
                    className={styles.horizonGate}
                    data-testid={`solar-${event.key}-gate`}
                    data-solar-event-x={event.gateX.toFixed(2)}
                    aria-hidden="true"
                  />
                  <path d={event.leaderPath} className={styles.horizonLeader} aria-hidden="true" />
                  <text
                    x={event.textX.toFixed(2)}
                    y={labelMetrics.captionY}
                    textAnchor={event.textAnchor}
                    className={styles.horizonCaption}
                    style={{
                      fontSize: labelMetrics.captionSize,
                      letterSpacing: labelMetrics.captionSpacing,
                      strokeWidth: labelMetrics.captionHaloWidth,
                    }}
                    aria-hidden="true"
                  >
                    {event.caption}
                  </text>
                  <text
                    x={event.textX.toFixed(2)}
                    y={labelMetrics.timeY}
                    textAnchor={event.textAnchor}
                    className={styles.horizonTime}
                    style={{
                      fontSize: labelMetrics.timeSize,
                      strokeWidth: labelMetrics.haloWidth,
                    }}
                    data-testid={`solar-${event.key}-time`}
                  >
                    {event.timeText}
                  </text>
                </g>
              ))}
              <text
                x={MAP_WIDTH / 2}
                y={labelMetrics.durationY}
                textAnchor="middle"
                className={styles.daylightDuration}
                style={{
                  fontSize: labelMetrics.durationSize,
                  strokeWidth: labelMetrics.haloWidth * 0.75,
                }}
                data-testid="solar-daylight-duration"
              >
                {daylightDurationLabel}
              </text>
            </g>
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
  timeFormat = '12h',
  timeZone,
  readUrl = false,
}: SolarWorldMapProps) {
  const [clock, setClock] = React.useState<number | null>(null);
  const [urlLocation, setUrlLocation] = React.useState<Coordinates | null>(null);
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

  if (currentTime === null || !day)
    return (
      <div className={styles.loading} role="status">
        Finding the sunlight…
      </div>
    );

  return (
    <div
      className={`${styles.display} ${compact ? styles.compact : ''} ${compact && fill ? styles.fill : ''}`}
      data-testid="solar-display"
    >
      {compact ? (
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
            compact
            timeFormat={timeFormat}
            timeZone={timeZone}
            motionMode={motionMode}
            showArc={showArc}
            arcStyle={arcStyle}
            mapStyle={mapStyle}
          />
        </div>
      ) : (
        <div className={styles.mapFrame}>
          <SolarMapDrawing
            time={currentTime}
            location={location}
            name={name}
            day={day}
            compact={false}
            timeFormat={timeFormat}
            timeZone={timeZone}
            motionMode={motionMode}
            showArc={showArc}
            arcStyle={arcStyle}
            mapStyle={mapStyle}
          />
        </div>
      )}
    </div>
  );
}
