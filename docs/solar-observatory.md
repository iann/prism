# Solar display

The weather widget embeds a quiet, live solar map: dotted continents, Earth's
illumination, and the selected weather location's local Sun arc. The map is a
static display with no timeline, map markers, or control chrome. It refreshes
with the current time every 15 seconds. Visit `/solar` for the same visualization
at wall-display size; optional `lat` and `lon` URL parameters configure its
location, for example `/solar?lat=51.5&lon=-0.12`. The weather widget uses its
configured weather coordinates, with Chicago as the fallback. Imminent rain
still takes priority over the map, and short weather tiles prioritize the
forecast. The display follows Prism's light/dark theme.

The map uses a 5:2 Lambert cylindrical equal-area projection and theme-colored
dots clipped to the bundled Natural Earth land shape, with no map tiles or large
image asset. The instantaneous subsolar meridian stays centered while the land
and its dot pattern scroll horizontally underneath the illumination, twilight,
terminator, equator, and local arc. The shadow tilt follows the Sun's current
declination, and the map offset follows its current longitude. At the configured
location's solar noon, that location is centered on the map. Wrapped land copies
and a periodic dot-pattern tile prevent gaps or texture jumps at the date line.
Illumination uses unadjusted geometric solar-elevation thresholds: 0° for the
day/night terminator, then -6°, -12°, and -18° for twilight. The local altitude
arc spans the full day, rises with the Sun's altitude,
and dips below the horizon at night. Its dots share the map's spacing and size
and use matching twilight colors. A single Sun marker travels along this
local-sky arc; the map itself has no point markers. The arc is a local sky path,
not a geographic route. Its noon-centered 24-hour scale puts sunrise and sunset
near the corresponding shadow edges. A fine gold equator rail spans sunrise to
sunset and fills up to the live Sun position while the Sun is up, with matching
ticks at the crossings. A slim ruler beneath the map pins each time below its
crossing, shows a small sun dot at now, and keeps the countdown to sunset (or
to sunrise overnight, and the polar day/night state) in the middle. In a tight
weather widget the footer gives way first: the map switches to condensed labels
along its bottom edge, with fine leaders projecting up to the sunrise and sunset
horizon crossings and the countdown between them, so forecast rows are kept,
and only after that fallback can forecast days drop. When the horizontal space
between the sunrise and sunset labels is too tight — measured in the ruler, or
for a short winter span on the map — the full countdown moves to its own
centered lane inside the map instead of disappearing: just above the bottom
labels in the condensed layout, and lower near the map's bottom edge in the
footer-ruler layout.

SunCalc v2 provides apparent local elevations and refraction-adjusted rise/set
times. The map uses the geometric terminator while local sunrise and sunset
include atmospheric refraction, so their edges can differ slightly. Terrain
and local horizon obstructions are not modeled.
The global solar direction is derived from SunCalc's horizontal position at
(0°, 0°) after undoing refraction, so the map and local arc use the same
ephemeris. Nested dark caps wrap across the dateline and account for equinox
and polar limits.

Bundled coastlines come from the public-domain
[Natural Earth 1:110m land dataset](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/),
pinned to v5.1.2. Rebuild the projected path with
`node scripts/generate-solar-map.mjs`. The generated JSON records its source URL.

Validation: `npx jest --runInBand src/lib/solar/__tests__/solar.test.ts src/components/widgets/__tests__/SolarWorldMap.test.tsx src/components/widgets/__tests__/WeatherWidget.test.tsx`.
