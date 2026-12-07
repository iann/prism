const WINDY_EMBED_URL = '/api/weather/windy/embed2.html';
const WINDY_MAP_ZOOM = '9';
const WINDY_HOME_MARKER = { lat: 42.443652, lon: -71.051189 } as const;

/** Build the Windy radar URL centered on the configured weather location. */
export function buildWindyEmbedUrl(lat: number, lon: number): string {
  const coordinate = (value: number) => Number(value.toFixed(4)).toString();
  const params = new URLSearchParams([
    ['type', 'map'],
    ['location', 'coordinates'],
    ['metricRain', 'default'],
    ['metricTemp', 'default'],
    ['metricWind', 'default'],
    ['zoom', WINDY_MAP_ZOOM],
    ['overlay', 'radar'],
    ['product', 'radar'],
    ['level', 'surface'],
    // Paused. The kitchen kiosk has no stable hardware GPU path, so Windy's
    // WebGL runs through SwiftShader; autoplay pins the CPU and throttles the
    // Pi. A still radar frame shows the same precipitation without the loop.
    ['play', '0'],
    ['menu', ''],
    ['calendar', ''],
    ['lat', coordinate(lat)],
    ['lon', coordinate(lon)],
    ['detailLat', coordinate(WINDY_HOME_MARKER.lat)],
    ['detailLon', coordinate(WINDY_HOME_MARKER.lon)],
    ['marker', 'true'],
    ['message', ''],
  ]);

  return `${WINDY_EMBED_URL}?${params.toString()}`;
}
