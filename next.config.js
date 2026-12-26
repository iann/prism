const { buildSecurityHeaders, buildWindyProxyHeaders } = require('./src/lib/utils/securityHeaders');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const withBundleAnalyzer = require('@next/bundle-analyzer')({
  enabled: process.env.ANALYZE === 'true',
});

const MAX_PRECACHE_FILE_BYTES = 512 * 1024;

// CI supplies the commit SHA through PRISM_BUILD_ID. Local builds and source
// clones (including the HA addon build) fall back to a content hash so a
// package, source, config, or public-asset change still produces a new build
// identity without requiring a manual package.json version bump.
const BUILD_INPUTS = [
  'package.json',
  'package-lock.json',
  'next.config.js',
  'tsconfig.json',
  'tailwind.config.js',
  'postcss.config.js',
  'src',
  'public',
];

function collectBuildFiles(relativePath, files) {
  // next-pwa rewrites these generated files during the build. Including them
  // would make a second identical build get a different build ID.
  if (relativePath === 'public/sw.js' || /^public\/workbox-.*\.js$/.test(relativePath)) {
    return;
  }

  const absolutePath = path.join(__dirname, relativePath);
  if (!fs.existsSync(absolutePath)) return;

  const stat = fs.statSync(absolutePath);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(absolutePath, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      collectBuildFiles(path.join(relativePath, entry.name), files);
    }
    return;
  }

  files.push({ absolutePath, relativePath });
}

function getContentBuildId() {
  const files = [];
  for (const input of BUILD_INPUTS) collectBuildFiles(input, files);

  const hash = crypto.createHash('sha256');
  for (const file of files.sort((a, b) => a.relativePath.localeCompare(b.relativePath))) {
    hash.update(file.relativePath);
    hash.update('\0');
    hash.update(fs.readFileSync(file.absolutePath));
    hash.update('\0');
  }
  return hash.digest('hex');
}

const APP_BUILD_ID = process.env.PRISM_BUILD_ID || getContentBuildId();

const withPWA = require('next-pwa')({
  dest: 'public',
  disable: process.env.NODE_ENV === 'development',
  register: true,
  skipWaiting: true,
  buildExcludes: [/noto-color-emoji/i],
  maximumFileSizeToCacheInBytes: MAX_PRECACHE_FILE_BYTES,
  // No runtime caching of /api responses. The previous NetworkFirst rule on
  // /^https:\/\/.*\/api\/.*/i persisted every authenticated API GET (messages,
  // family, tokens, mapboxToken, audit-logs, …) into Cache Storage on disk,
  // with no cacheableResponse filter and no clearing on logout — on a shared
  // kiosk that data outlived the session. Static assets are still handled by
  // next-pwa's precache; dynamic API data is intentionally never cached.
  runtimeCaching: [],
  // Keep the colour-emoji font OUT of the precache manifest.
  //
  // next-pwa builds that manifest from everything in the build, which swept in
  // every bundled emoji font piece, ~2 MB downloaded on service-worker install,
  // on every client, unconditionally. That would undo the design in
  // src/styles/emoji-font.css: the font is split by unicode-range so a display
  // with no emoji font of its own fetches only the pieces for emoji it
  // renders, and a display that has one fetches none.
  //
  // Excluded here rather than removed: the emoji still resolve, they are just
  // fetched on demand the way the stylesheet already intended. Scoped to the
  // emoji font by name so ordinary text fonts keep their precache.
  buildExcludes: [/prism-emoji-.*\.woff2$/],
  // Same reasoning for MapLibre's worker chunks (public/maplibre, written by
  // scripts/copy-maplibre-worker.mjs). They are ~500 kB and are only ever
  // fetched by the travel globe; precaching them would download the pair onto
  // every display on service-worker install, including ones that never open
  // Travel. MapLibre requests the worker itself when a map is created.
  //
  // These live in public/, which next-pwa globs separately from the webpack
  // build, so they need publicExcludes rather than buildExcludes. The default
  // value is ['!noprecache/**/*'] and is repeated here so it is not dropped.
  // Twemoji is the same story again, and the biggest instance of it. The set is
  // 3846 SVGs totalling 18MB, and it was 91% of the precache manifest: every
  // service-worker install had the display fetch all of it, as 3846 separate
  // requests, before settling. A deploy invalidates the worker, so a thin
  // client paid that on every deploy, which reads as "the machine is slow".
  //
  // A page renders a few dozen emoji, not 3846. They are <img> tags
  // (components/ui/Emoji.tsx) and the browser caches them normally on first
  // use, which is the same on-demand behaviour the Noto font exclusion above
  // restored. The trade is that emoji not yet seen will not render with no
  // network at all; the displays are always-on and wired, and 18MB on every
  // install is the worse end of that bargain.
  publicExcludes: ['!noprecache/**/*', '!maplibre/**/*', '!twemoji/**/*'],
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Next 16 writes AGENTS.md and CLAUDE.md into the repo root on dev/build.
  // CLAUDE.md here is gitignored and holds this project's own rules, so that
  // generation would quietly replace a file with no copy in git. Off.
  agentRules: false,

  output: 'standalone',
  // Only the browser demo sets this (browser-demo/README.md): it lives under a path.
  basePath: process.env.DEMO_BASE_PATH || undefined,
  reactStrictMode: true,
  serverExternalPackages: ['undici'],
  generateBuildId: async () => APP_BUILD_ID,


  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '*.icloud.com' },
      { protocol: 'https', hostname: '*.sharepoint.com' },
      { protocol: 'https', hostname: '*.live.com' },
      { protocol: 'https', hostname: '*.googleusercontent.com' },
      { protocol: 'https', hostname: 'openweathermap.org' },
    ],
    formats: ['image/avif', 'image/webp'],
  },

  experimental: {
    optimizePackageImports: ['lucide-react', 'date-fns', '@radix-ui/react-dropdown-menu', '@radix-ui/react-dialog', '@radix-ui/react-select'],
    serverActions: {
      allowedOrigins: ['localhost:3000', 'localhost:3005'],
    },
  },

  async headers() {
    return [
      {
        source: '/api/weather/windy/:path*',
        headers: buildWindyProxyHeaders(),
      },
      {
        source: '/((?!api/weather/windy(?:/|$)).*)',
        headers: buildSecurityHeaders(),
      },
    ];
  },

  async redirects() {
    return [];
  },

  webpack: (config, { isServer }) => {
    if (isServer) {
      config.externals = [...(Array.isArray(config.externals) ? config.externals : [config.externals].filter(Boolean)), 'undici'];
    }
    return config;
  },

  env: {
    NEXT_PUBLIC_APP_NAME: 'Prism',
    NEXT_PUBLIC_APP_VERSION: require('./package.json').version,
    NEXT_PUBLIC_APP_BUILD_ID: APP_BUILD_ID,
  },
};

module.exports = withBundleAnalyzer(withPWA(nextConfig));
