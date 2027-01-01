# Personal Fork Feature and Fix Inventory

This is the tracked changelog for behavior added on top of upstream/master.
It belongs to the personal fork and is not intended for upstream Prism.

Last audited: 2026-11-07
Baseline: upstream/master at bdacb4c
Audited through: a3966414, the current origin/personal tip after PR #202
(the upstream-sync branch is chore/upstream-master-sync-2026-11-07; see
docs/upstream-sync-2026-11-07.md for the merge guardrails)

Entries are grouped by user-facing outcome. The commit references are the
contributing personal commits; merge commits, traffic-stat commits, and
upstream-sync-only commits are omitted unless they changed behavior.

## Active inventory

1. **Weather widget overhaul and hourly forecast**

   Expanded the weather widget with provider-backed hourly data, a seven-day
   forecast, precipitation probability, local location display, responsive
   forecast rows, and a readable next-nine-hours timeline with condition bands,
   sampled temperatures, precipitation details, and a "Now" marker.

   Commits: 0d61d7d, 10ef157, 17f3068, f9c3521, 8edc991,
   cd94137, 30a1d8e, 29e264f, d11e30a

2. **Weather date, timezone, and stale-data correctness**

   Fixed forecast grouping and day labels across provider timezones, filtered
   past-day entries before rendering, kept the visible day count accurate,
   handled stale OpenWeatherMap and Pirate Weather entries, and prevented the
   time-sensitive weather data from becoming stale across local midnight.

   Commits: ff50403, 4a5590f, 991d620, a1dd592, e71beb6,
   3cd0d5d, 93f7e8c, 4f1e776

4. **Weather precipitation visualization and timing messages**

   Added a responsive minutely precipitation chart, a meaningful-rain
   threshold, and plain-language timing messages such as rain starting,
   stopping, continuing through the hour, or returning after a pause. The
   precipitation visualization evolved from the original line/area treatment
   to the current compact bar chart.

   Commits: 61eb308, e65419c, ad0c53f, 12cebb0

5. **Weather forecast temperature scale and theme integration**

   Added an absolute Fahrenheit-based temperature color scale independent of
   display units, proportional low/high range bars, and semantic temperature
   ramps that adapt to each light/dark color theme while preserving contrast.

   Commits: 1ac4b64, acfbb8c, 9c0d094, 08894d4

6. **Time-of-day clock greetings**

   Added morning, afternoon, evening, and bedtime greeting buckets with a
   stable per-day djb2-hashed selection, then extracted the greeting into its
   own size-aware component.

   Commits: 7f94b3e, 9f1d5fc, f92ddb6, 38d5370, a8acab7

7. **Low-power display performance mode**

   Optimized wall displays by deferring data domains until their widgets are
   visible, staggering refresh work, reducing unnecessary widget remounts,
   polling only when visible, stabilizing hook data, and tuning PWA caching and
   display-mode overlays for low-power hardware.

   Commits: 6389b9f, 6e6e281 (PR #31)

8. **Accessible themes and wall-display readability**

   Added the app-wide theme token system, Kitchen Calm and related color
   presets, light/dark theme selection, stronger light-mode surfaces and
   text contrast, and contract tests for the revised surface classes. The same
   readability pass improved calendar event density based on measured row
   height and made bus route labels/status colors responsive and legible on
   wall displays.

   Commits: 1ea0d29, d11e30a, 2455bc9 (PR #30)

9. **LCARS console layout**

   Added the LCARS theme with its own shell, navigation rail, status bars,
   primitives, panel styling, widget accents, and auto-hidden chrome behavior,
   while retaining the existing Prism content and navigation model.

   Commit: 7c998e6

10. **Multiple widget instances**

    Added support for placing multiple instances of the same widget in a
    dashboard, including unique instance IDs, legacy-layout normalization,
    per-instance calendar preferences, isolated data props, and layout-editor,
    preview, import/export, and sharing support.

    Commits: 01e3053, 495551f

11. **Calendar chrome auto-hide**

    Added idle-time hiding of calendar controls and surrounding chrome so the
    calendar uses more of the wall display, with interaction-based restoration
    and a safe fallback when pathname state is unavailable.

    Commits: 6c0cd6e, bb28080

12. **Configurable handling for removed calendar events**

    Added a Calendar Preferences setting that defaults to safe review mode.
    Removed Google, iCal, and CalDAV events are flagged for review by default,
    or can be automatically deleted on the next sync when the family-wide
    preference is enabled. Reappearing events clear their pending-deletion
    state, and sync responses now report added, updated, removed, and
    auto-deleted counts.

    Commit: dc133ff (PR #32)

13. **Local development service workflow**

    Added a backing-services-only Compose file and services:up,
    services:down, and services:logs scripts for host-side development;
    moved the dev server to port 3005 to coexist with the container stack; and
    made the nginx/HTTPS layer optional through a Compose profile.

    Commits: 6ca30ba, 715cde3, a5bc6dd

14. **Fork synchronization and personal-branch CI**

    Added scheduled and manually triggerable upstream synchronization that
    maintains upstream, resets the mirror master, merges into personal, and
    opens a conflict issue when automation cannot merge. CI and install
    workflows were updated to exercise pull requests targeting personal, use
    the personal branch as the integration target, and avoid running personal
    traffic automation in the upstream repository.

    The daily sync was later redesigned. It no longer merges into personal
    directly: the merge is prepared on a throwaway branch and proposed as a
    pull request, so CI gates it and a human reviews it. When the merge
    conflicts, one tracking issue is kept open and updated in place, matched
    on its title, instead of a new issue being opened on every run.

    Commits: cb23f55, 4c879e4, f83894b, b8a07b5, c0a2046,
    276d0df, 513f0a0, fb4ba59, 9c68596, b67d44b, a6170c3,
    2cfe326,
    bf3a284, 13114b0, fd6b0a7, c7f76cc, 2fbc4c2, 4227a8b,
    b278622, 62d1151, 3beeefc,
    761c317

15. **Runtime, build, and test compatibility fixes**

    Upgraded the personal runtime/toolchain to Node 24, aligned CI and
    Playwright with port 3005, fixed the package-version import warning,
    addressed merry-timeline webpack/RSC compatibility while it was in use,
    added ResizeObserver and current-widget test support, repaired stale iCal
    fixtures and duplicate photo-sync test keys, and refreshed the Browserslist
    database.

    Commits: 95cb6b3, c2baf32, abdf0de, b3650c0, f84024c,
    5c8b189, a05cd1c, 8b13d96, ae06430, aeefabb, 4c3a709

16. **Theme-aware widget colors and borders**

   Fixed light-mode calendar and widget contrast across preset and custom
   surfaces, added readable event tints, standardized widget shell borders,
   and audited the six app themes for consistent light/dark presentation.

   Commit: 3c60369

17. **Theme-safe text overrides and calendar surface consistency**

   Prevented stale text-only widget overrides from forcing white text and dark
   scrims onto light themes, then standardized calendar surfaces, today states,
   popovers, event cards, notes, and borders across the calendar views.

   Commit: 3c8f15a

18. **Claude-inspired warm dashboard palette**

   Added a selectable Claude-inspired light/dark palette with parchment and
   charcoal surfaces, restrained terracotta accents, softened widget surfaces,
   and mode-aware weather colors. Follow-up tuning keeps light info widgets
   warm and neutral while dark info widgets use warm charcoal instead of cool
   green-gray.

   Commit: 6b37df1

19. **Automatic client updates after server releases**

    Added a cache-proof server build endpoint and a global client checker that
    compares immutable build identities, refreshes the PWA service worker, and
    reloads the current page when the running server build changes. CI uses the
    commit SHA; local and source builds use a deterministic content hash.

    Commits: d276d02, 9e6ad24

20. **Sunset dark-mode offset**

    Added a persisted Appearance setting that starts dark mode before or after
    sunset by a configurable number of minutes, while keeping the sunrise
    transition unchanged.

    Commit: 7df2fda

21. **Readable inline agenda event colors**

    Fixed inline agenda event titles inheriting the calendar color's
    contrast-aware text instead of forcing white text onto light event colors
    such as orange.

    Commit: afd2f33

22. **Calibrated animated rain chart**

    Calibrated the precipitation scale against the Melrose rain reading,
    normalized Pirate Weather's imperial precipitation values, and replaced
    the compact bars with a smooth Dark Sky-inspired animated wave.

    Commit: 45635c6

23. **Dark Sky-style precipitation chart presentation**

    Refined the rain chart around the supplied reference with a next-hour
    header, location and temperature context, upper intensity guides,
    turquoise fill, and a stronger wavy outline.

    Commit: cf33b96

24. **Nonlinear precipitation intensity scale**

    Added a square-root rain-rate mapping with a 7.62 mm/hr heavy-rain
    ceiling, preserving headroom for moderate showers while keeping light
    rain visible.

    Commit: b4a5636

25. **Theme-native precipitation chart header**

    Kept the Dark Sky-inspired chart treatment while returning its header to
    the widget’s compact theme hierarchy and removing redundant location and
    temperature details.

    Commit: 315ed86

26. **Theme-aware precipitation wave colors**

    Audited the rain chart across every light and dark preset, then tied its
    wave, fill, and highlight colors to the active theme tokens for better
    integration with Prism, Claude, Kitchen Calm, Herb Garden, Warm Clay,
    Soft Slate, and LCARS.

27. **Four-week calendar widget view**

    Restored the four-week grid as a dashboard calendar widget option and kept
    previously saved four-week preferences working, with localized labels.

    Commit: 7cd1f033

    Commit: bb689f6

27. **Blue forecast variation for precipitation**

    Added a softly animated companion trace to communicate forecast
    uncertainty, and introduced theme-specific blue precipitation tokens for
    the wave, fill, and timing message across all light and dark presets.

    Commit: 2dd6b11

28. **Evenly spaced precipitation intensity guides**

    Kept the nonlinear rain-rate scale while giving the heavy, medium, and
    light visual guides equal spacing for a more predictable chart grid.

    Commit: 37e8626

29. **Smoothed animated precipitation waves**

    Smoothed short-lived forecast spikes before plotting the spline and added
    synchronized low-amplitude wave motion to the area edge and highlight.

    Commit: b52d998

30. **Locally morphing precipitation wave**

    Added deterministic local jitter and smooth SVG path morphing so the rain
    wave moves up and down across its shape instead of only translating as a
    single block.

    Commit: f6b6b3c

31. **Symmetric five-percent precipitation variation**

    Tuned the forecast-uncertainty trace to vary smoothly on both sides of the
    primary signal by approximately ±5% of the chart height.

    Commit: 6afa2d1

32. **Softer rain-wave undulation**

    Replaced the dense local wobble with a few broad, low-amplitude rises and
    falls so the main precipitation edge reads as a smooth undulating line.

    Commit: 621f9db

33. **Visible but restrained wave motion**

    Kept the lower-frequency contour while increasing its controlled amplitude
    enough for the smooth up-and-down movement to remain legible on the chart.

    Commit: b7b95ae

34. **Removed precipitation ripple sweep**

    Removed the right-to-left moving highlight and dash sweep, leaving the
    chart’s smooth undulation and static forecast-variation trace unobstructed.

    Commit: 37bbd20

35. **Removed remaining rain dash motion**

    Removed the primary line’s initial dash-offset draw and the uncertainty
    trace’s dashed styling so no precipitation layer sweeps horizontally.

    Commit: 8a60b62

36. **More frequent bounded rain undulations**

    Increased the number of smooth rises and falls while clamping both sample
    and Bézier control points to the chart band so the wave cannot cross below
    the precipitation baseline.

    Commit: a64f801

37. **Faster rain-wave cycle**

    Shortened the synchronized undulation, fill breathing, and forecast-
    variation cycle from 4.8 seconds to 3.2 seconds.

    Commit: 56bd9e3

38. **Rain animation retained in performance mode**

    Keeps the precipitation wave visibly undulating in performance mode while
    continuing to respect the operating system’s reduced-motion preference.

    Commit: 89fc295

39. **More visible wall-distance rain variation**

    Increased the smooth wave amplitude and strengthened the companion
    forecast trace so precipitation movement registers more clearly on the
    wall-mounted dashboard without changing the ±5% uncertainty model.

    Commit: ceb3995

40. **Faster precipitation refresh cadence**

    Polls weather data on the client every 2.5 minutes, including Performance
    Mode, while refreshing Pirate Weather’s provider cache every 5 minutes.

    Commit: 24381bb

49. **Correct SunCalc v2 celestial arc geometry**

    Converts SunCalc v2's degree-based solar and lunar altitudes to the
    radians expected by the weather widget, restoring correctly positioned sun
    and moon arcs after the dependency upgrade.

    Commit: 17a168d1

41. **Readable synced form and travel labels**

    Kept Microsoft credential help text and travel park/photo labels at the
    shared 12px minimum so meaningful small text remains legible on wall
    displays and satisfies the surface readability contract.

    Commit: 01c9389

42. **Cleaner weather location and celestial details**

    Shows weather locations as a city and state abbreviation without postal
    codes, carries saved location labels through coordinate-based providers,
    and removes duplicate sunrise, sunset, and moon-phase details from the
    current-conditions stats.

    Commit: bfa6f2b

43. **Larger, cleaner weather current conditions**

    Removed the weather location label, enlarged the actual and feels-like
    temperatures, stacked them together, and moved the current condition into
    the right-side stats column.

    Commit: 4a95bd1

44. **Weather location in the stats footer**

    Restored the ZIP-free city/state location label at the bottom of the
    weather widget’s right-side stats column.

    Commit: c81f69f

45. **Simplified weather temperature labels**

    Drops the Fahrenheit suffix from imperial widget temperatures while
    retaining the degree symbol and preserving explicit Celsius labels.

    Commit: 5fe3427

46. **AirGradient-first local weather readings**

    Uses the configured AirGradient monitor for current temperature, humidity,
    and PM2.5 readings, recalculates feels-like from local conditions, and
    falls back to Pirate Weather with a red source indicator when the monitor
    cannot be reached.

    Commit: c4ba702

47. **Minute-by-minute local weather polling**

    Refreshes weather data every minute so the dashboard picks up new
    AirGradient readings without waiting for the provider cache to expire.

    Commit: f5a1642

48. **Readable PM2.5 air-quality status**

    Adds an EPA/AirNow-style, color-coded air-quality badge beside the local
    PM2.5 value, with familiar Good, Moderate, and unhealthy-level labels.

    Commit: 475060b

49. **Air-quality badge placement refinement**

    Moves the PM2.5 status badge directly beneath the feels-like temperature
    so the current conditions read as one cohesive local-weather stack.

    Commit: c0283b6

50. **Self-labeled air-quality badge**

    Labels the status pill “Air quality: [category]” so its meaning is clear
    without relying on the surrounding PM2.5 number.

    Commit: 73dde0d

51. **Compact air-quality label**

    Shortens the status pill to “Air: [category]” while retaining the full
    accessible label and tooltip.

    Commit: a1ca278

52. **Theme-aware air-quality colors**

    Gives every air-quality category contrast-tuned light and dark badge
    colors so the status remains legible across the dashboard themes.

    Commit: de74194

53. **Vibrant air-quality badges**

    Increases the badge fills, outlines, and status-dot intensity so current
    air-quality categories pop more clearly at a glance.

    Commit: 236d19c

54. **Aggressive air-quality colors**

    Uses saturated solid badge fills, high-contrast text, and category-colored
    shadows for an unmistakable air-quality signal.

    Commit: 4702a92

55. **Balanced vibrant air-quality colors**

    Softens the aggressive treatment back to vivid translucent fills with
    strong outlines and bright status dots.

    Commit: 6eac14a

56. **Synchronized current timeline temperature**

    Forces the timeline's “Now” temperature to match the main reading from
    either AirGradient or the Pirate Weather fallback, including cached data.

    Commit: 18b4658

57. **Readable compact weather labels**

    Raises compact weather headings, air-quality badges, and PM2.5 metadata
    to the readable `text-xs` size and updates the surface contract.

    Commit: 19bb010

58. **Simplified hourly timeline tiles**

    Removes repeated condition text from each timeline tile so the condition
    ribbon above is the single visual summary.

    Commit: 51d7658

59. **Expanded weather header metrics**

    Removes the redundant current-condition label and adds wind gusts, UV
    index, dew point, and visibility to the weather header.

    Commit: 3ba976c

60. **Aligned humidity and dew point**

    Places humidity and dew point on the same compact weather-header row.

    Commit: 2289699

61. **Expanded hourly weather tiles**

    Adds each timeline tile's feels-like temperature and precipitation chance,
    with provider data kept in sync for the current hour.

    Commit: f538ea6

62. **Compact hourly temperature pairing**

    Places each timeline tile's actual and feels-like temperatures on one line
    with a pipe separator.

    Commit: 8320d8e

63. **Near-term temperature trend label**

    Adds “& rising” or “& falling” to the current temperature when the nearest
    forecast point in the next 90 minutes changes the displayed value, and
    omits the suffix when the reading is steady or no near-term point exists.

    Commit: bcffbf9a

63. **Roomier hourly timeline spacing**

    Adds a little more vertical breathing room between the timeline tile
    lines for easier reading at a glance.

    Commit: a25ea66

64. **AM/PM hourly weather labels**

    Forces the weather timeline tile times to use compact 12-hour labels such
    as `11am` and `3pm` instead of inheriting a browser locale's 24-hour
    format.

    Commit: 9bcc577

65. **Compact daylight UV risk indicator**

    Adds a daylight-only UV line with a warning dot for Moderate and above,
    a persistent High-and-above pulse in Performance Mode, and compact aligned
    current-weather header spacing.

    Commit: 314bdd8

66. **Active weather advisories and warnings**

    Fetches active National Weather Service alerts for the configured weather
    coordinates, caches them separately from the forecast, and shows compact
    severity-colored advisory or warning banners in the weather widget.

    Commit: 4dddcc7

67. **Incremental Skylight-inspired wall-display foundation**

    Refines shared buttons, cards, dialogs, inputs, selects, switches,
    navigation surfaces, mobile dashboard cards, widget shells, typography,
    weather indicators, and calendar controls around a warm, touch-first
    family display language while preserving the existing calendar,
    navigation, data, and integration behavior. Restores the Daybook
    powder-blue/paper palette as the default across light and dark modes,
    including its weather color ramp.

    Commits: 01c2027, d0c84df, df24ce8, fb4a5b3

68. **Removed hard-coded AirGradient LAN address**

    Keeps the AirGradient monitor configurable through `AIRGRADIENT_URL`,
    uses a neutral hostname in public defaults, and derives the weather cache
    key from the configured runtime target so no private network address is
    committed.

    Commit: dbf4e4e

69. **Daybook cross-screen surface alignment**

    Extends the incremental wall-display treatment through the expanded
    calendar, shared subpage headers and filters, month cells, family event
    cards, and touch controls so the dashboard and secondary household
    screens share the same cool paper, quiet surfaces, and restrained color
    rhythm in both light and dark modes.

    Commit: c91903e

70. **Softer portrait wall-display refinement**

    Rebalances the Daybook wall presentation with warmer semantic surfaces,
    quieter borders, more generous portrait spacing, touch-sized calendar
    chips, and compact-weather handling that preserves the existing data and
    interaction behavior.

    Commit: f46c43b

71. **Runtime display font-scale settings**

    Keeps per-dashboard font scaling live in production by reading saved
    values at request time, while hardening the debounced Settings save path
    against failed responses, stale slider requests, and unmounts.

    Commit: a81bb25c

72. **Collapsed hidden dashboard navigation spacing**

    Removes the wall-display header's retained minimum height and vertical
    padding when navigation auto-hides, keeping dashboard content aligned with
    the same 12px top and side inset as the grid.

    Commit: 61e3ef2e

73. **Centered weather fallback indicator**

    Centers the Pirate Weather fallback dot against the numeric temperature,
    before the near-term “& rising/falling” trend label.

    Commit: dd20f304

74. **Simplified weather UV indicator**

    Removes the weather location from the widget header, keeps the UV label in
    the shared stats color, and shows the risk-colored dot only at UV 5 or
    higher.

    Commit: e42a55df

75. **Directional weather UV indicator**

    Replaces the UV warning dot with a matching colored up or down chevron
    when the near-term forecast shows UV increasing or decreasing, while
    retaining the dot for steady or unavailable trends.

    Commit: 2c0a1b35

77. **Burnished-gold Daybook dark palette**

    Keeps the dark wall-display surfaces in calm slate, then restores a
    restrained warm yellow-gold for sunny weather, selected states, and the
    secondary chart cue. The current weather icon and condition bands share
    the gold treatment, while warning and temperature colors retain their
    semantic roles.

    Commits: 9f188c95, f08714d6

78. **Balanced calendar name filters**

    Aligns the full calendar's Family and member filter labels with the
    dashboard chips and shared person filters, using readable 14px text
    inside the existing wall-display touch targets.

    Commit: b079bd80

79. **Balanced meal planner filters**

    Aligns the Breakfast, Lunch, Dinner, and Snack filters with the
    wall-display filter sizing used by calendar and person controls:
    readable 14px labels inside the existing 44px touch targets.

    Commit: 2343aa95

80. **Consistent wall-display secondary controls**

    Normalizes the remaining wall-display touch targets across calendar,
    meals, shopping, chores, tasks, goals, messages, Weekend, and Travel,
    including navigation arrows, inline actions, reorder controls, filters,
    map controls, and accessible labels.

    Commit: e0b89a59

81. **Customizable portrait bottom navigation**

    Added a compact default route set for portrait displays, a Features
    setting for enabling or disabling individual bottom-bar routes, and a
    responsive layout that fits the compact set while retaining horizontal
    scrolling for larger selections.

    Commits: 53b30e50, daec6705

82. **Forecast-based temperature trend direction**

    Bases “& rising” or “& falling” on the direction between the next two
    future weather-provider samples instead of comparing a sensor-backed
    current reading with one forecast point. The label now requires the
    actual and feels-like forecasts to agree; otherwise it is omitted. The
    timeline’s “Now” tile still uses the local reading when available, and
    the lookahead includes three-hour provider intervals.

    Commits: 0d5ff4e1, 9595dee6

83. **Hide redundant matching feels-like temperatures**

    Omits the feels-like label and duplicate value when the displayed current
    and hourly temperatures match after rounding.

    Commit: 41cb120c

84. **Timed current-weather summaries**

    Replaces the standalone current feels-like row with a concise,
    location-time-aware summary such as rain this afternoon followed by
    clouds tonight, then appends the current feels-like temperature only when
    its displayed value differs from the actual temperature.

    Commit: 721a6144

85. **Unified weather summary condition line**

    Uses the timed summary as the single condition line beneath the current
    temperature so matching current-condition text is not repeated, and uses
    “mostly clear” instead of “mostly sunny” for sunny evening and nighttime
    periods.

    Commit: 07690743

86. **Aligned all-day calendar event lanes**

    Lets non-overlapping single-day all-day events reuse the same horizontal
    lanes as multi-day bars, while keeping overlapping events in separate
    lanes. Multi-day labels now use the same readable text size as the other
    all-day event labels across month, multi-week, and three-month views.

    Commit: 9bd63425

87. **Unified calendar event lanes and spacing**

    Places timed single-day events, such as Gretchen, in the same shared lane
    allocator as multi-day events, such as Camping, so they stay aligned across
    day boundaries. Calendar item labels now use vertical centering and a
    larger left inset in the compact views.

    Commit: 7b5aade2

88. **Conditional desktop precipitation radar**

    Shows a borderless Windy precipitation radar over the dashboard when
    precipitation is active, recent, or expected within a two-hour window. The
    radar is proxied through the app, centered around Boston, and mounted only
    on full desktop views.

    Commit: 61eacdf3

89. **Autoplaying precipitation radar**

    Starts the proxied Windy precipitation radar automatically when the
    conditional desktop overlay appears, including the playback parameter
    through the backend allowlist.

    Commit: e6fa11a0

90. **Visible radar timeline**

    Keeps Windy’s playback timeline inside the square radar overlay so the
    animation controls remain visible while the map stays borderless and
    rounded.

    Commit: edd116b6

91. **Dismissible precipitation radar controls**

    Adds a transparent 48px close target to the desktop radar overlay that
    hides the radar for two hours per browser, and removes Windy’s animation
    speed controls from the timeline.

    Commit: 7410a131

92. **Persistent theme palette and first-paint consistency**

    Preserves installed palettes when settings change, keeps the server and
    client palette selection aligned during hydration, and includes trusted
    app-theme widget tokens in the initial server-rendered CSS.

    Commit: 14ec62b6

93. **Deduplicated matching weather day summaries**

    Uses “mostly cloudy today” when the timed summary would otherwise repeat
    the same condition for the morning and evening.

    Commit: ae392e8e

94. **Home Assistant Media Player floating playback card**

    Adds a configurable full-desktop floating card backed by Home Assistant,
    with media-player entity discovery/manual entry, media artwork and metadata,
    offline provider detection and branded logo fallbacks for missing artwork,
    a live timeline with relative/local end time, playback/seek/volume/mute
    controls, optional Apple TV-style remote suspend plus player turn-off, and
    right-to-left upward wrapping alongside the precipitation radar. The
    fallback set includes Apple TV+ and LocalTV+ in addition to the major
    streaming and music providers.

    Commits: eedb60f6, 3a216515, 67ce59c7, 06603005

95. **Media player and radar floating-card placement**

    Keeps the precipitation radar anchored at the right edge, places newly
    active media to its left, and lets the floating cards share a row before
    wrapping upward on smaller desktop widths.

    Commit: 761461b5

96. **Overlay-safe auto-hide navigation**

    Keeps auto-hidden dashboard navigation hidden while people interact with
    floating cards, popovers, or dialogs, while interactions elsewhere still
    restore the navigation.

    Commit: 4cbad780

97. **Auto-hide stale paused media cards**

    Hides Home Assistant media-player cards after five minutes in the paused
    state, while honoring the provider pause timestamp and resetting the timer
    when playback resumes or the media changes.

    Commit: 851c1992

98. **Animated radar home marker**

    Adds a small gold dot at the saved Melrose home location on the
    precipitation radar, suppressing Windy's large forecast picker while
    keeping a staggered ripple visible even in low-graphics mode.

    Commit: 4995dcc1

99. **Stable media playback timing labels**

    Keeps the live remaining-time value in a reserved, right-aligned slot and
    separates it from the static “Ends at” time so playback countdowns do not
    shift the card layout as digits change.

    Commit: cdd4504f

100. **Separated media playback timing values**

    Adds explicit spacing and non-shrinking numeric slots for elapsed and
    remaining playback times so the numbers and “left” label stay distinct.

    Commit: d786805c

101. **Centered animated radar home marker**

    Aligns the precipitation radar’s gold home dot and its staggered ripple
    with Windy’s current picker element, while retaining compatibility with
    older marker markup.

    Commit: 89dbbb3b

102. **Single-source radar home ripple**

    Keeps the radar ripple on Windy’s geographic home marker, hides the
    separate fixed picker cursor, and explicitly centers both animated rings
    so the effect does not appear to drift away from the dot.

    Commit: b16fe981

103. **Expressive daily weather summaries**

    Adds deterministic English-only forecast phrasing with varied sky,
    temperature, and wind descriptors, including breezy, gusty, blustery,
    crisp, warm, and freezing states backed by provider forecast data.

    Commit: b02fd90f

104. **Universal, opt-in party mode**

    Generalizes party mode for birthday and anniversary events, adds a
    per-event opt-in flag with a Settings → Party Mode control, and keeps new
    synced events disabled by default so each Prism installation can choose
    its own celebrations.

    Commits: 6d4c3284, 008e9bf3

109. **Readable and wider precipitation radar popover**

    Restores Windy’s rain-intensity key, zooms the radar out one level for
    broader context, and changes the home marker to a high-contrast white dot
    and ripple with a dark outline.

    Commit: 61fff0fc

110. **Solar world illumination map and local Sun path**

    Replaces the weather widget's standalone Sun and Moon chart with one
    theme-aware dotted world map showing daylight, twilight, and night, plus
    the selected location's local solar-altitude path. Adds a full-screen
    `/solar` display with location URL parameters and seasonal date controls.

    Commit: 0b7b0ec9

111. **Equator-linked local solar path**

    Aligns the local solar arc's zero-altitude point with the world map's
    equator, marks that baseline with a thin solid gray line, removes sunrise
    and sunset endpoint circles, and matches the map's rounded corners to the
    active theme radius.

    Commits: 7998ea02, 35c3f3d5

112. **Lambert equal-area solar map and compact weather charts**

    Projects the dotted world map and day/night twilight bands with a Lambert
    cylindrical equal-area projection, keeps the compact solar map in a 5:2
    frame, and matches the precipitation chart to that shorter widget height.

    Commit: 12cd4573

113. **Sun-led clear channel for the local solar arc**

    Clears a theme-matched channel beneath the local SunCalc path and places a
    gold Sun marker at the current calculated position, keeping twilight,
    elapsed, and upcoming arc segments readable over the world map.

    Commit: 62ab821c

114. **Evenly spaced dots on the local solar arc**

    Places solar-path dots at consistent 20-minute intervals across the day,
    avoiding the visual clumping near sunrise and sunset while preserving the
    SunCalc altitude curve, twilight colors, current Sun marker, and elapsed
    daylight trail.

    Commit: 84b270c0

115. **Sun-fixed illumination with a moving dotted world map**

    Keeps the day/night and twilight bands stationary while moving the dotted
    continents beneath them to center the live subsolar meridian. Holds the
    shadow's seasonal tilt for the selected solar day and aligns the existing
    calculated local Sun arc approximately between the sunrise and sunset
    edges, including seamless date-line wrapping.

    Commit: 39bcdcc1

116. **Solar-noon-aligned, geometrically accurate world illumination**

    Updates the fixed illumination and twilight bands from the Sun's live
    declination while the dotted map follows its live longitude, so the
    configured location sits at the center of the map at its calculated solar
    noon. Preserves the exact geometric day/night and twilight thresholds
    while the local sunrise and sunset arc continues to use SunCalc.

    Commit: cec048be

117. **Network-independent theme fonts**

    Bundles the existing theme font subsets and fallback metrics as local
    assets, preserving the current typography while avoiding production-build
    failures caused by fetching and parsing Google Fonts.

    Commits: 95b88ae8, d5b5bf74

118. **Clearer solar-map night and twilight rendering**

    Keeps the astronomical-night core crisp beneath the blurred twilight bands
    and colors the local solar arc from geometric altitude, matching the map's
    twilight thresholds while preserving its existing SunCalc path and event
    calculations.

    Commit: baaeaea1

119. **Graceful widget degradation during network outages**

    Keeps each widget's last successful data visible when a background request
    fails, pauses polling while the browser is offline, and forces a refresh
    for all active data hooks when connectivity returns.

    Commit: 042fa0ab

120. **Confirm media player shutdown when closing playback**

    Prompts whether to turn off a supported media player when the user closes
    its playback card, while preserving the close-only behavior when declined
    or when the player does not support power control.

    Commit: b558e79b

121. **Mute the solar marker after sunset**

    Changes the current Sun marker from gold to a muted tone once it drops
    below the horizon, with a dimmer halo and an accessible above/below-horizon
    label.

    Commit: 512c00bc

122. **Standalone browser solar harness**

    Adds a Cloudflare Pages-ready Vite harness for the sunlight map and local
    solar-altitude arc, with Boston, MA defaults, shareable query-string state,
    custom or preset locations, live or frozen time, theme selection, and
    mutually exclusive map-motion or shadow-motion modes.

    Commit: a2727d7a

123. **Theme-aware no-school calendar tinting**

    Uses all-day calendar events to mark holidays, vacations, school closures,
    and other no-school days, while automatically tinting weekends with a
    subtle color derived from each light and dark seasonal theme. Includes a
    quick "No school" event action and recognizes common closure wording such
    as "Step 1 Closed" and its variants without adding a database table.

    Commit: b84f8c9b

124. **Agenda coverage for no-school calendar tinting**

    Extends the theme-aware weekend and no-school tint into the dashboard's
    default Agenda view and the vertical week view, including empty weekend
    sections so the school-day distinction remains visible without changing
    the database model.

    Commit: 72ba27da

125. **Higher-contrast no-school calendar tinting**

    Raises the light-mode seasonal tint contrast and slightly lifts the dark-
    mode tint across all calendar views so weekends, holidays, and other
    event-marked no-school days remain readable on a wall display.

    Commit: 3b03e974

126. **Working Windy precipitation radar embed**

    Applies Windy's resource policy to the local radar proxy so its base URL
    and scripts load instead of leaving a gray map, while preserving runtime
    frame-ancestor settings for external dashboard embedding.

    Commit: c80a07e6

127. **Multi-day calendar event titles continue across days**

    Extends a spanning event's title across its remaining visible day slices
    in month, multi-week, and three-month views, while restarting the title
    after a week wrap.

    Commit: e9eda6e1

128. **Pronounced local solar arc on the world map**

    Gives the local solar-altitude arc a twilight ramp of its own, so it no
    longer shares the continent dots' colours band for band and disappears
    into the land. The default treatment draws the arc as a continuous
    band-coloured line over larger, outlined beads, with small rings at
    sunrise and sunset and a glowing current-Sun marker, and pulls the
    continent dots back so the arc reads first. Fuller-map and filled-dome
    variants and the earlier dotted arc stay selectable for comparison in the
    standalone solar harness.

    Commits: 8b8fbed4

129. **Quiet stroke-and-fill world map**

    Replaces the continent dot field with filled shapes tinted by the twilight
    band they sit in, outlined with a hairline coast, so the map keeps its day
    and night reading without a texture that competes with the local Sun arc.
    The land is drawn three times so the projection still wraps, and the fill
    carries its own band ramp: the dot palette is tuned for a mark on a field,
    where a night dot is near white so it reads on the dark night region, and a
    filled continent needs the opposite relationship so it stays in shadow.
    Pale-fill and coastlines-only treatments stay selectable in the solar
    harness. The bundled land geometry is unchanged.

    Commit: 72e3dbf0

130. **A failed database backup leaves nothing behind**

    Removes the truncated file when a dump cannot be written, so a failed
    backup no longer sits in the backups folder looking like a backup for the
    rest of the retention window. Adds a test that runs the real failure path
    and a CI step that runs it, and reads the dump size portably so the check
    behaves the same in the Alpine container and on a developer machine.

    Commit: e9b0417b

131. **Air monitor polling and short-outage tolerance**

    Polls the LAN AirGradient monitor at most every five minutes instead of on
    every weather refresh, and keeps the last good reading through a failed
    poll for up to fifteen minutes of consecutive failures. Only after that
    does the weather provider's current data take over and the outage get
    logged, once per outage rather than once per request. The reused reading
    reports its real age, so the widget does not claim fresh data.

    Commit: ea4f8d77

132. **A Remove button on the widget itself**

    Adds a red Remove button beside the selected widget's Move / Resize badge
    in the layout editor, plus Delete and Backspace from a keyboard, with an
    Undo in the toast that follows. Removal keeps the same hidden-flag entry,
    so the widget's size, place and styling survive, and adding that type back
    from the Widgets panel now restores the hidden instance instead of creating
    a blank second one. The calm-mode Stays / Fades button steps aside while a
    widget is selected, where the edit actions own that edge.

    Commit: 566a86b8

133. **A safe one-minute screen-cleaning mode**

    Adds a **Clean screen** action to the dashboard header. It covers the
    current view with a black screen for one minute, pauses touch and keyboard
    input, and exits early with Escape. If a finger or cloth is still down at
    the deadline, the cover stays up through release so the final wipe cannot
    activate a dashboard control. The route and deliberate display mode remain
    in place.

    Commit: 0048f05d

134. **A more forgiving party mode button**

    Enlarged the party mode trigger's touch target from the visible 56px
    circle to an 88px box with 16px of transparent padding on every side.
    The circle looks the same, but misses near its edges — including the
    strip below it where the bottom navigation sits — now start the family
    celebration instead of navigating away.

    Commit: daf90863

135. **Two-column weather header on tall tiles**

    Restored the current-weather header's stats column (humidity and dew
    point, wind and gusts, UV, visibility) on tall weather tiles. The
    container query now sits on the widget content wrapper instead of the
    grid it was styling — a container cannot match its own query, so the
    two-column row had collapsed to a stack even when the old width
    breakpoint matched. The compact single-line form now depends on the
    tile's height, so a portrait screen's letterboxed grid no longer hides
    the stats column, and the condition summary keeps its full text.

    Commit: 6664e35c

136. **Human-written three-day weather outlook**

    Shows the National Weather Service's own narrative forecast for the next
    three days beneath the current temperature, one day per line: "Today",
    then weekday abbreviations such as "Sat" and "Sun". The text comes from the
    free `api.weather.gov` forecast endpoint rather than a page scrape, cached
    with the rest of the weather response. Official Title Case fragments are
    softened into sentence-style prose, chance phrasing gets its article, and
    "rain showers" is shortened to "showers". Locations outside NWS coverage,
    NWS outages, and non-English locales keep the generated summary as the
    fallback.

    Commit: bfea986f

137. **Prose three-day outlook and balanced weather header**

    Turns the three-day outlook into a short narrative ("Rain today. On
    Saturday, ...") and moves it below the current-conditions row so it spans
    the full widget width. The weather icon now sits beside the temperature
    instead of centring against the longer outlook, which fixes the tall,
    narrow kitchen tile's two-column header.

    Commit: fd646035

138. **Optional OpenCode Go rewrite of the three-day outlook**

    When `OPENCODE_GO_API_KEY` is configured, the weather route sends the
    three NWS detailed forecast conditions to OpenCode Go's OpenAI-compatible
    endpoint and caches a two-sentence rewrite under 170 characters. The
    primary model is hy4-flash with GPT-6 Luna as a fallback through the
    Responses API. The widget shows the rewrite only when it still fits three
    lines; otherwise it keeps the deterministic outlook and marks the summary
    with a red dot. Missing keys, timeouts, provider errors, invented numbers,
    and over-length output all fall back without truncation.

    Commits: a5424876, 62d6dfdc, 8ca3c249, ce113fd5

139. **Tonight-first three-day outlook**

    Leads the three-day outlook with tonight's NWS period until 10pm, then
    falls back to the daytime outlook, so the weather summary answers the
    question the family asks in the evening.

    Commit: bc825442

140. **Cached outlook prose**

    Caches the OpenCode Go outlook rewrite for six hours, keyed by the
    three-day outlook content, so the LLM is not called on every dashboard
    poll.

    Commit: fc5a6255

141. **Bounded outlook prose with escalating retries**

    Sets the rewrite budget to aim for 165 characters and never exceed 180,
    then retries up to four times across hy4-flash and the GPT-6 Luna
    fallback with progressively stronger length guidance. The widget still
    keeps the deterministic outlook and shows a red dot when every attempt
    fails or overflows.

    Commits: dd532a12, f3e6bbde, 532911ad

142. **Calendar resize hint only while resizing**

    Shows the widget resize hint only when the layout editor is in resize
    mode, so it no longer obscures the calendar in normal widget use.

    Commit: b810b549

143. **Paired UV and visibility with a hide-below-1 rule**

    Places UV index and visibility on the same compact current-conditions
    line, and hides the UV value entirely when it is below 1 so a night-time
    zero does not take space from the weather header.

    Commit: f590618e

144. **Profile avatars in the navigation dock**

    Restored profile images and emoji avatars to the Dock sign-in/sign-out
    controls after the upstream navigation refactor removed avatar rendering.

    Commit: 8f87dd59

145. **Emoji glyphs in wall calendar event titles**

    Added platform emoji font fallbacks to the wall-display font stack so
    emoji in calendar event names render on Linux and Raspberry Pi displays.

    Commit: 03909726

146. **Emoji fallback across the dashboard font stack**

    Moves explicit platform and Noto emoji fonts ahead of generic families in
    the shared sans stack. The prior fallback was scoped to `.wall-display`,
    which the current dashboard does not render, while generic system fonts
    could resolve emoji before the Noto font was considered.

    Commit: baca0ba8

147. **Emoji fallback for dashboard display titles**

    Adds platform and Noto emoji fallbacks to the display font role, which is
    used by the wall dashboard's next-event title and other themed headings.

    Commit: 003216f5

148. **Use native emoji fonts on Linux dashboards**

    Removes the bundled Noto emoji webfont, which Chromium on the kitchen Pi
    selected but rendered blank. The dashboard now uses the working platform
    font and the CSS emoji generic fallback.

    Commit: da84a56d

149. **A What's new note that stays dismissed**

    Keeps the one-time note's seen marker in a first-party cookie as well as
    localStorage, remembers it as soon as the note appears instead of only on
    "Got it", and shows no note at all where the browser can keep neither
    marker. A reload or restart with the note still open no longer brings it
    back on every load; the list stays in Help.

    Commit: 5a60d002

150. **Keep digits out of the emoji font**

    The platform emoji fonts name ASCII glyphs for keycaps, so once they sat
    in the text stacks a failed webfont load handed the clock's figures and
    the temperature to Noto Color Emoji's bitmap digits: grey, soft and spaced
    wide. Replaces the raw emoji families with one `Prism Emoji` face limited
    by `unicode-range` to emoji codepoints, so emoji still render in colour
    while digits, letters and punctuation always keep a text face.

    Commit: 16a722ab

151. **Clock time keeps the theme numeral face**

    The wall clock's time was switched to the display face again by the
    24 November upstream-sync regression fixes, so the serif title face
    rendered the digits. Restores the theme numeral face (Inter by default)
    for the time while the date, greeting and other display headings keep the
    display face. The screensaver keeps its display-face clock through the
    `--clock-time-font` override.

    Commit: 0624acda

152. **Home Assistant playback from the local network**

    Allows Prism's Home Assistant integration to connect to trusted household
    network addresses while retaining protection against loopback and
    link-local targets, so a LAN-hosted Home Assistant instance keeps working
    across releases without a host-specific allowlist.

    Commit: 21109bde

153. **Show Home Assistant playback on the dashboard**

    Mounts the media-player playback card in the desktop floating-card stack,
    honoring each dashboard's visibility setting and keeping the radar and
    playback cards together.

    Commit: 19d8c730

154. **Summarize NWS outlooks with the LLM**

    Runs the NWS three-day narrative through the configured OpenCode Go model
    and displays a concise, validated three-sentence summary with one sentence
    per day. The deterministic outlook remains available when the model is not
    configured, fails, or returns unusable text.

    Commit: cc8aae54

155. **Summarize NWS warnings and watches in the alert banner**

    Uses the configured OpenCode Go model to summarize the two highest-severity
    active NWS alert reports in three or four sentences. The banner keeps the
    original NWS report available on hover and falls back to its official
    headline when the model is unavailable or returns unusable text.

    Commit: 040fac1f

156. **Fit whole forecast days beneath long weather briefs and alerts**

    Let the seven-day forecast use the space left by the current weather brief
    and NWS warning or watch summaries. Show only complete day rows, updating
    the forecast count to six, five, or fewer as needed; restore rows when space
    returns.

    Commit: ac2db433

157. **Keep NWS summaries cached and forecast rows whole on the Kitchen display**

    Re-measure forecast rows when display fonts change, retry alert summaries
    after format rejection, and keep successful summaries cached by alert
    content until that content changes. Prompt the LLM to omit routine update
    advice and vehicle-specific details that do not fit this household.
    Documented how to inspect and capture the actual Kitchen Pi screen.

    Commits: 03f32f69, 278d3186, f52e1e66, 6272ca21

158. **Keep NWS alert summaries brief on the Kitchen display**

    Guides the summary model to prioritize the hazard, timing, key area, main
    impact, and any explicit NWS action in five short display lines or fewer,
    aiming for 250 characters. This is prompt guidance; the display does not
    clamp or truncate the generated summary. A prompt-version bump refreshes
    the cached summary for unchanged active alerts.

    Commit: 3d4b00f7

159. **Keep five forecast days visible on the Kitchen display**

    Keep complete rows whenever a widget targets at least five days, with the
    daylight map still visible. The precipitation chart and hourly timeline
    yield space to the forecast when needed, and forecast days remain
    all-or-nothing rows.

    Commits: adc53851, eeb7fa5c, cc49b0e4

160. **Fit the Kitchen forecast around active NWS alerts**

    Guide the alert summary model to stay within five short display lines and
    200 characters, prioritizing measured hazard details such as wind speeds,
    gusts, hail size, and precipitation totals over generic impact wording.
    Refresh cached summaries under the updated prompt. When an alert is active,
    keep at least five forecast days by yielding the hourly timeline as needed;
    when alerts clear, restore the full requested forecast. The forecast count
    responds to the available height.

    Commits: cc49b0e4, 457e9a64

161. **Keep alert summaries distinct from their banner titles**

    Tell the summary model that the event name is already visible in the
    banner. Start with new timing, location, or hazard details, and avoid
    repeating the title or restating the same fact across sentences. Bump the
    prompt version so cached summaries use the updated guidance.

    Commit: b7a864b5

162. **Show NWS warnings and watches before the weather summary**

    Places active NWS warning and watch banners between current conditions and
    the weather summary, so the alert is visible before the outlook text.

    Commit: 3c78b76a5545dbb881534954c3a1391918852562

163. **Soften the NWS alert banner in the Kitchen weather widget**

    Uses a subtle severity tint and a narrow matching accent stripe, with a
    smaller icon and title-case heading. The full alert details remain easy to
    read above the weather outlook.

    Commit: b063d4ae7f5001c6d01eee590055523c3ccef1e5

164. **Bring the solar map up to the weather forecast**

    Places the map directly below the daily forecast rows and lets it use the
    widget's remaining height, removing the blank band above the map.

    Commit: cb6063efe3d5ee4fe124b8ea839b9cc68db08a8b

165. **Restore autoplaying precipitation radar**

    Starts Windy's radar timeline automatically when the conditional overlay
    appears. This restores the playback parameter while retaining a note about
    the CPU and thermal load on the kitchen Pi's SwiftShader renderer.

    Commit: 35e8ead6

166. **Let dashboard controls work on the first tap with hidden navigation**

    Lets buttons, links, form controls, dialogs, and floating-card regions
    receive the first tap while the wall Menu tab is tucked away.

    Commit: 6240ca29

167. **Sunrise and sunset ruler on the solar map**

    Keeps the map itself minimal: a fine gold equator rail spans sunrise to
    sunset and fills with daylight progress, with matching ticks at the
    crossings. A slim ruler below the map puts each time directly beneath its
    crossing, a small sun dot at now, and day length in the middle. Polar day
    and polar night are named, and the centered duration drops out when a very
    short winter span would crowd it. The 29px ruler fits the Kitchen
    dashboard's existing map slot without shrinking the map. When tighter space
    would make the footer cost a forecast row, the weather widget first falls
    back to compact axis labels on the map; forecast days only drop if that
    fallback still cannot fit.

    Commits: 8f57fe06, 7f7bbcd3

168. **Frigate camera alerts for object detections and doorbell rings**

    Adds a Frigate integration card in Settings → Integrations (URL,
    optional credentials, camera selection, test/save, and a doorbell webhook
    token). A root-level alert card appears over the dashboard and screensaver
    when Frigate reports a recent object event or the doorbell relay posts a
    ring, showing the camera's live MJPEG feed (capped at 8 fps) through an
    authenticated same-origin proxy. Doorbell alerts stay up for 60 seconds;
    object alerts stay 30 seconds and extend while the object is still
    tracked, capped at two minutes. Alerts are limited to signed-in people and
    one of the install's own screens, suppressed on settings/sign-in/PIN/Away
    surfaces, and the webhook is exempt from the auth wall but requires its
    bearer token.

    Commits: 52482d22

169. **Bottom-edge sunrise and sunset labels on the condensed solar map**

    Moves the compact on-map sunrise and sunset times down to the map's bottom
    edge, where the weather widget falls back before dropping forecast rows.
    Fine dashed gold leaders project up from each time to its sunrise or
    sunset crossing on the equator, and the daylight duration sits between
    them along the bottom edge, dropping out only when a short winter span
    would crowd it.

    Commit: 8f3da05c

170. **Keep the solar countdown on short winter days**

    When the full countdown to sunset or sunrise no longer fits between the
    sunrise and sunset times — on a short winter span or in a narrow ruler —
    it moves to its own centered lane inside the map instead of disappearing:
    just above the bottom-edge times in the condensed layout, and lower near
    the bottom edge in the footer-ruler layout. Both times stay in place, and
    the ruler keeps its normal height.

    Commits: 7e0b7390, 6099c2ad

171. **Close Frigate alert MJPEG streams on unmount and retry**

    Clears the camera image `src` when the alert card unmounts or a retry
    replaces the feed. Chromium keeps a multipart/x-mixed-replace image
    request running after its `<img>` is removed from the DOM, so expired
    alerts were leaving 15 fps MJPEG streams open to the Kitchen display and
    saturating its Wi-Fi link.

    Commit: 0c4a16b3

## Superseded personal iterations

These are retained for historical context but should not be described as the
current UI behavior:

- The broad Skylight wall-display overhaul (14ad7c4) was rolled back by
  8eaa353 after interaction regressions; its visual direction is retained as
  reference for the incremental foundation in item 67.
- The hourly weather view moved through the original merry-timeline strip
  (0d61d7d, f9c3521, cd94137), including width, screensaver, tracker-line,
  and red-current-indicator fixes (30a1d8e, 29e264f, d5a5bc9, 91538c9),
  a homegrown 12-hour strip (d202deb), and the current theme-aware nine-hour
  card timeline (d11e30a). The remove/revert commits were fae3480, 2c01b10,
  aa5491c, and e115bd0.
- The precipitation view moved through line, SVG-area, and bar-chart forms;
  the current form is the bar chart described in item 4.
- The weather widget's standalone Sun and Moon chart (commits: 4242329,
  f19dd72, 3107b15, 8270bb3, 60fbf4a, 42b7f15, 5b25bca, f998d61,
  af2c404, 533fd48, d3720c9, f101303, cb0582d, 9fd26e3, 4f1e776) was
  replaced by the combined world illumination map and local Sun path in item
  110.
- Item 76, the first cool sea-glass Daybook dark-palette pass (9f188c95), was
  replaced by the burnished-gold treatment in item 77 after visual review.
- The Podman-specific local-services notes were retired after the development
  environment moved to OrbStack.

## Maintenance rules

When adding a personal feature or fix, append the next numbered entry to
**Active inventory** with:

- the user-facing outcome;
- the date if it helps explain sequencing;
- the commit hash or hashes; and
- any important compatibility or upstream-merge note.

If a personal change is replaced, keep the old entry in **Superseded personal
iterations** and update the active entry to describe the resulting behavior.
Do not add merge-only, traffic-stat-only, or upstream-sync-only commits as
features.

## Audit commands

~~~
git log --oneline --reverse upstream/master..HEAD --no-merges
git diff --stat upstream/master...HEAD
~~~
