# Upstream sync — 2026-12-07

Preparation branch for merging `upstream/master` into the personal fork without
losing personal behavior. Use this as the review checklist before the merge is
promoted.

## What was merged

| | |
| --- | --- |
| Branch | `chore/upstream-master-sync-2026-12-07` |
| Base | `origin/personal` at `c4d84cbf` (PR #229) |
| Upstream | `upstream/master` at `5da4d757` |
| Upstream commits | 74 since the last merged tip (`eca5cec1`) |
| Files changed | 330 |

The range includes the next editor iteration (a Screen tab, widget tabs and the
canvas preview), screen switches and named-screen ticks, the screens list
sentence, calendar grid-line and day-overflow refinements, chore completions,
bus live map support, dependency updates, and documentation updates.

## Verification

- `git diff --cached --check` — clean
- `npm run type-check` — passed
- `npm run lint` — passed (0 errors, 944 pre-existing warnings)
- `npm test` — 505 test suites passed, 1 skipped; 5,320 tests passed, 13 skipped
- `npm run build` — passed

## How conflicts were resolved

### Adopted upstream, kept personal behavior

| Area | Resolution |
| --- | --- |
| Themes | Adopted the shared `themeMode` helper and Light-by-day/dark-at-night mode while retaining the personal sunset mode and brightness controls. `resolveThemeMode` is used for light/dark/system/night; sunset still resolves from weather and the clock. |
| Calendar grid | Adopted the shared `bordered` day-column props and the three-month `data-day-fold-slot` overflow slot. Kept the personal `wall-calendar-grid` class, past-event opacity, no-school shading and card boundaries. |
| Calendar prefs | Adopted the renamed `prism-calendar-grid-lines` key (#1406) and the migration that removes the old `prism-calendar-bordered` key. |
| Calendar drag | Adopted the shared `useCalendarDragSensors` hook. |
| Screens settings | Adopted the New and unnamed screens card and the upstream Screens list rewrite, keeping the personal media-player playback card and its per-dashboard toggles. |
| Chores | Adopted the completions list and its surface. |
| Mobile cards | Adopted the live bus mini-map alongside the personal bus status colour helper. |
| Dependencies | Adopted TypeScript 6, the `puppeteer-core`/`jsdom`/`typescript-estree` overrides, and regenerated the lockfile while keeping the personal Vite/canvas-confetti dev dependencies. |

### Kept personal, upstream rewrite intentionally not adopted

| Area | Why |
| --- | --- |
| `AppShell`, `Dock`, `DisplaysSection` shell | The fork keeps the CSS grid front page, personal editor toolbars, LCARS frame, floating cards and per-dashboard text size. Upstream's canvas editor and dock/Screens rewrite are not wired in. |
| `e2e/auth.spec.ts`, `e2e/helpers/auth.ts` | Kept the personal Sign-in button navigation rather than the upstream dock sign button. |
| `e2e/visual-regression.spec.ts` | Kept the personal masks and the sign-in flow; the upstream More-panel shot remains intentionally absent. |
| `e2e/calendar-geometry.spec.ts` | Kept the personal mocked-event fixtures instead of upstream's POST-quota path. |
| Month view grid | Kept the personal `wall-calendar-grid` spacing and row sizing. |
| `dialog.tsx` | Kept the personal bordered card treatment. |
| CI | Kept the personal E2E matrix and the `E2E modality suite (reverse-proxy)` aggregate required check, adding the upstream production build step before the suites. Repo hygiene continues to run on pull requests into `personal`. |

### Not adopted upstream changes

- Upstream's `e2e-pages` sharded job is not added: the personal matrix already
  covers the fork's browser specs and keeps the required check stable.
- The new-look editor, canvas and dock rewrite remain explanatory only in
  documentation.

## Personal behavior that must not regress

1. **Weather** — conditions, AQI badge, UV/visibility, outlook prose, solar map,
   precipitation wave, radar.
2. **Calendar** — multi-day event lanes, four-week widget view, no-school
   shading, toolbar controls, past events, grid spacing.
3. **Navigation / shell** — LCARS frame, portrait bottom bar, mobile nav,
   floating cards, sign-in button.
4. **Theme / display** — personal palettes, sunset mode, bundled local fonts,
   screen cleaning mode.
5. **Layouts** — multiple widget instances, grid editor, idle screensaver tabs,
   per-dashboard text size.
6. **Screens** — personal Displays settings, media-player playback toggles,
   time-of-day schedule and notices.
