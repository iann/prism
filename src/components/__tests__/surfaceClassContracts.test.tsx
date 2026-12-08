/**
 * @jest-environment jsdom
 */

import { render as rtlRender, screen, type RenderOptions } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { AgendaView } from '@/components/calendar/AgendaView';
import { inlineAllDayEventStyle, inlineTimedEventStyle } from '@/components/calendar/eventStyles';
import { WeatherCard } from '@/components/dashboard/MobileCards';
import { TimeFormatProvider } from '@/components/providers';
import { Card } from '@/components/ui/card';
import type { CalendarEvent } from '@/types/calendar';
import type { ReactElement } from 'react';

const render = (ui: ReactElement, options?: RenderOptions) =>
  rtlRender(ui, { wrapper: TimeFormatProvider, ...options });

beforeAll(() => {
  global.fetch = jest.fn(() =>
    Promise.resolve({ ok: true, json: () => Promise.resolve({ settings: {} }) }),
  ) as unknown as typeof fetch;
});

afterAll(() => {
  delete (global as { fetch?: unknown }).fetch;
});

function expectThemeCardSurface(element: Element) {
  expect(element.classList.contains('bg-card/85')).toBe(true);
  expect(element.classList.contains('backdrop-blur-sm')).toBe(true);
  expect(element.classList.contains('bg-card')).toBe(false);
  expect(element.classList.contains('dark:bg-card/85')).toBe(false);
  expect(element.classList.contains('dark:backdrop-blur-sm')).toBe(false);
  expect(element.classList.contains('border-border')).toBe(true);
  expect(element.classList.contains('border-(length:--border-width,1px)')).toBe(true);
  expect(element.classList.contains('rounded-(--radius,0.5rem)')).toBe(true);
  expect(element.classList.contains('rounded-xl')).toBe(false);
  expect(element.classList.contains('shadow-(--surface-shadow)')).toBe(true);
}

function expectMobileCardSurface(element: Element) {
  expect(element.classList.contains('bg-card')).toBe(true);
  expect(element.classList.contains('border-border/55')).toBe(true);
  expect(element.classList.contains('rounded-xl')).toBe(true);
  expect(element.classList.contains('shadow-sm')).toBe(true);
}

function expectSemanticCalendarSurface(element: Element) {
  expect(element.classList.contains('bg-calendar-surface')).toBe(true);
  expect(element.classList.contains('bg-card')).toBe(false);
  expect(element.classList.contains('dark:bg-card/85')).toBe(false);
  expect(element.classList.contains('border')).toBe(true);
  expect(element.classList.contains('border-border')).toBe(true);
  expect(element.classList.contains('dark:border-border/40')).toBe(false);
}

function expectNoClass(relativePath: string, className: string) {
  const source = readFileSync(join(process.cwd(), relativePath), 'utf8');
  const escapedClassName = className.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const unscopedClass = new RegExp(`(^|[\\s'"])${escapedClassName}($|[\\s'"])`, 'm');

  expect(source).not.toMatch(unscopedClass);
}

function findProductionSourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : findProductionSourceFiles(entryPath);
    }
    return /\.(?:css|js|jsx|ts|tsx)$/.test(entry.name) && !/\.(?:test|spec)\./.test(entry.name)
      ? [entryPath]
      : [];
  });
}

function collectProductionClasses(pattern: RegExp): string[] {
  return findProductionSourceFiles(join(process.cwd(), 'src'))
    .flatMap((filePath) => {
      const source = readFileSync(filePath, 'utf8');
      return Array.from(source.matchAll(pattern), (match) => {
        const className = match.groups?.className;
        if (!className) throw new Error(`Class capture missing for ${filePath}`);
        return `${relative(process.cwd(), filePath)}:${className}`;
      });
    })
    .sort();
}

describe('surface class contracts', () => {
  it('keeps the shared Card on the theme-driven surface contract', () => {
    const { container } = render(<Card>Card content</Card>);

    expectThemeCardSurface(container.firstElementChild!);
  });

  it('uses the same contract for a representative mobile dashboard card', () => {
    const data = {
      loading: false,
      data: {
        current: {
          temperature: 68,
          description: 'Clear',
          condition: 'sunny',
        },
        units: { temperature: 'F' },
      },
    };
    const { container } = render(<WeatherCard data={data as never} />);

    expectMobileCardSurface(container.firstElementChild!);
  });

  it('keeps calendar event cards opaque with a full light border', () => {
    const startTime = new Date();
    startTime.setHours(12, 0, 0, 0);
    const event: CalendarEvent = {
      id: 'class-contract-event',
      title: 'Class contract event',
      startTime,
      endTime: new Date(startTime.getTime() + 60 * 60_000),
      allDay: false,
      color: '#2563eb',
      calendarName: 'Family',
      calendarId: 'family',
    };

    render(
      <DndContext>
        <AgendaView events={[event]} displayMode="cards" onEventClick={() => undefined} />
      </DndContext>
    );

    const eventCard = screen.getByText(event.title).closest('button');
    expect(eventCard).not.toBeNull();
    expectSemanticCalendarSurface(eventCard!);
  });

  it('inherits contrast ink for light-colored inline agenda events', () => {
    const startTime = new Date();
    startTime.setHours(0, 0, 0, 0);
    const event: CalendarEvent = {
      id: 'inline-orange-event',
      title: 'Inline orange event',
      startTime,
      endTime: new Date(startTime.getTime() + 24 * 60 * 60_000),
      allDay: true,
      color: '#f59e0b',
      calendarName: 'Family',
      calendarId: 'family',
    };

    render(
      <DndContext>
        <AgendaView events={[event]} displayMode="inline" onEventClick={() => undefined} />
      </DndContext>
    );

    const title = screen.getAllByText(event.title)[0]!;
    const eventRow = title.closest('button');
    expect(eventRow).not.toBeNull();
    expect(title.classList.contains('text-white')).toBe(false);
    expect(eventRow!.style.color).toBe('rgb(0, 0, 0)');
  });

  it('keeps calendar surfaces and borders semantic across modes', () => {
    for (const relativePath of [
      'src/components/calendar/cells/DayColumn.tsx',
      'src/components/calendar/WeekView.tsx',
      'src/components/calendar/WeekVerticalView.tsx',
      'src/components/calendar/DayViewSideBySide.tsx',
      'src/components/calendar/AgendaView.tsx',
      'src/components/calendar/MonthView.tsx',
      'src/components/calendar/cells/WeekItemCard.tsx',
    ]) {
      const source = readFileSync(join(process.cwd(), relativePath), 'utf8');
      expect(source).toContain('bg-calendar-surface');
      expect(source).toContain('border-border');
      expect(source).not.toContain('dark:bg-card/');
      expect(source).not.toContain('dark:border-border/');
    }

    expectNoClass('src/components/calendar/cells/DayColumn.tsx', 'border-border/30');
    expectNoClass('src/components/calendar/WeekView.tsx', 'bg-card/50');
    expectNoClass('src/components/calendar/WeekView.tsx', 'border-border/50');
  });

  it('maps Tailwind calendar colors to the named-theme surface tokens', () => {
    const globals = readFileSync(join(process.cwd(), 'src/styles/globals.css'), 'utf8');
    expect(globals).toContain('--color-calendar-surface: hsl(var(--calendar-surface));');
    expect(globals).toContain('--color-calendar-today: hsl(var(--calendar-today));');
  });

  it('keeps timed inline events on semantic ink while all-day fills choose contrast ink', () => {
    expect(inlineTimedEventStyle('#2563eb', 3)).toEqual({
      backgroundColor: 'rgba(37,99,235,0.14)',
      borderLeft: '3px solid #2563eb',
      color: 'hsl(var(--foreground))',
    });
    expect(inlineAllDayEventStyle('#2563eb', 3)).toEqual({
      backgroundColor: '#2563eb',
      borderLeft: '3px solid #2563eb',
      color: '#ffffff',
    });
  });

  it('uses semantic calendar surfaces, stable today rings, and mode-aware month borders', () => {
    const month = readFileSync(
      join(process.cwd(), 'src/components/calendar/MonthView.tsx'),
      'utf8'
    );
    const multiWeek = readFileSync(
      join(process.cwd(), 'src/components/calendar/MultiWeekView.tsx'),
      'utf8'
    );
    const twoWeek = readFileSync(
      join(process.cwd(), 'src/components/calendar/TwoWeekView.tsx'),
      'utf8'
    );

    for (const source of [month, multiWeek, twoWeek]) {
      expect(source).toContain('bg-calendar-surface');
      expect(source).toContain('bg-calendar-today');
      expect(source).toMatch(/ring-(?:1|2) ring-inset ring-ring/);
    }
    expect(month).toContain("(cards || bordered) && 'border border-border'");
    expect(month).toContain("'cursor-pointer overflow-visible rounded-md'");
  });

  it('uses semantic active calendar accents and current-color filter dots', () => {
    const calendarSources = [
      'src/components/calendar/CalendarFilterPopover.tsx',
      'src/components/calendar/DayViewSideBySide.tsx',
      'src/components/calendar/WeekVerticalView.tsx',
      'src/components/calendar/WeekView.tsx',
      'src/components/widgets/CalendarWidget.tsx',
    ]
      .map((relativePath) => readFileSync(join(process.cwd(), relativePath), 'utf8'))
      .join('\n');

    expect(calendarSources).not.toContain('bg-blue-500');
    expect(calendarSources).not.toContain('#6366f1');
    expect(calendarSources).not.toContain('rgba(255,255,255');
    expect(calendarSources).not.toMatch(/border-white(?:\/\d+)?/);
    expect(calendarSources).toContain('currentColor');
  });

  it('keeps known low-contrast widget literals out of dashboard widget sources', () => {
    const forbiddenByFile: Record<string, string[]> = {
      'src/components/widgets/BirthdaysWidget.tsx': ['text-red-500', 'text-amber-500'],
      'src/components/widgets/PointsWidget.tsx': ['text-green-500'],
      'src/components/widgets/TravelWidget.tsx': ['fill-amber-500', 'text-amber-500'],
      'src/components/widgets/WeatherWidget.tsx': ["color: '#FBBF24'", "color: '#F97316'"],
    };

    for (const [relativePath, forbidden] of Object.entries(forbiddenByFile)) {
      const source = readFileSync(join(process.cwd(), relativePath), 'utf8');
      for (const literal of forbidden) expect(source).not.toContain(literal);
    }
  });

  it('allows no translucent light card surfaces except documented visual overlays and tints', () => {
    const alphaCards = collectProductionClasses(
      /(?:^|[\s'"])(?<className>bg-card\/\d+)(?=$|[\s'"])/gm
    );

    expect(alphaCards).toEqual([
      // The completions list keeps its surface readable over a busy page.
      'src/app/chores/ChoreCompletionsList.tsx:bg-card/85',
      // Help section buttons use a quiet surface over the page background.
      'src/app/help/HelpView.tsx:bg-card/85',
      // The settings navigation is a translucent surface at larger widths.
      'src/app/settings/SettingsView.tsx:bg-card/85',
      // Shopping's Manage view keeps the list surface readable over a busy page.
      'src/app/shopping/ShoppingManage.tsx:bg-card/85',
      // A day section gets a translucent highlight while it is a drop target.
      'src/components/calendar/AgendaView.tsx:bg-card/40',
      // A screen's own status strip is a transient overlay.
      'src/components/displays/DisplayHeartbeat.tsx:bg-card/90',
      // The editing toolbar stays legible over the dashboard while it is open.
      'src/components/layout/DashboardGrid.tsx:bg-card/95',
      // Filter controls and the measure toolbar float over their pages.
      'src/components/layout/FilterBar.tsx:bg-card/85',
      'src/components/layout/FilterBar.tsx:bg-card/85',
      'src/components/layout/LayoutEditorMeasureBar.tsx:bg-card/90',
      // These surfaces are samples of the selected widget fill style.
      'src/components/layout/WidgetStylePanel.tsx:bg-card/80',
      'src/components/layout/WidgetStylePanel.tsx:bg-card/85',
      'src/components/layout/WidgetStylePanel.tsx:bg-card/85',
      // Goal celebration is a transient overlay over a deliberately dark scrim.
      'src/components/ui/GoalCelebration.tsx:bg-card/95',
      // Shared cards use the theme surface with a restrained translucent veil.
      'src/components/ui/card.tsx:bg-card/85',
      // Live bus map overlay card over the map.
      'src/components/widgets/bus/BusLiveView.tsx:bg-card/90',
    ]);
  });

  it('allowlists only decorative alpha hairlines in light mode', () => {
    const alphaBoundaries = collectProductionClasses(
      /(?:^|[\s'"])(?<className>(?:border-border|border-muted-foreground|hover:border-primary|hover:border-muted-foreground)\/\d+)(?=$|[\s'"])/gm
    );

    expect(alphaBoundaries).toEqual([
      // Event descriptions use a subtle content boundary.
      'src/app/goals/GoalsView.tsx:border-border/50',
      'src/app/settings/sections/BirthdaysCard.tsx:border-border/50',
      // Recent RUM event rows use a subtle divider inside the health card.
      'src/app/settings/sections/DashboardHealthCard.tsx:border-border/60',
      'src/app/settings/sections/DisplaySection.tsx:hover:border-primary/50',
      // Event descriptions use a subtle content boundary.
      'src/components/calendar/EventSheet.tsx:border-border/50',
      // Month-view weekday divider is decorative.
      'src/components/calendar/MonthView.tsx:border-border/70',
      // Calendar planning-group divider is decorative.
      'src/components/calendar/cells/DayColumn.tsx:border-border/40',
      'src/components/dashboard/MobileCards.tsx:border-border/55',
      'src/components/dashboard/MobileCards.tsx:border-border/55',
      'src/components/dashboard/MobileCards.tsx:border-border/55',
      // Community gallery preview and hover boundaries are decorative.
      'src/components/layout/CommunityGallery.tsx:border-border/70',
      'src/components/layout/CommunityGallery.tsx:border-border/70',
      'src/components/layout/CommunityGallery.tsx:hover:border-primary/40',
      'src/components/layout/CoordinateEditor.tsx:border-border/50',
      'src/components/layout/Dock.tsx:border-border/60',
      'src/components/layout/LayoutPreview.tsx:border-border/30',
      'src/components/layout/LayoutPreview.tsx:border-border/30',
      // Theme gallery card boundary is decorative.
      'src/components/settings/CommunityThemeGallery.tsx:border-border/70',
      // Today's quiet-line divider is decorative.
      'src/components/today/TodayList.tsx:border-border/60',
      'src/components/ui/dialog.tsx:border-border/55',
      'src/components/ui/select.tsx:border-border/60',
      'src/components/widgets/BirthdaysWidget.tsx:border-border/50',
      'src/components/widgets/WeatherWidget.tsx:border-border/35',
      'src/components/widgets/WeatherWidget.tsx:border-border/35',
      'src/components/widgets/WeatherWidget.tsx:border-border/35',
      'src/components/widgets/WeatherWidget.tsx:border-border/40',
      'src/components/widgets/WeatherWidget.tsx:border-border/45',
      'src/components/widgets/WeatherWidget.tsx:border-border/45',
    ]);
  });

  it('allowlists only redundant, decorative, and compact calendar text below 12px', () => {
    const subTwelveText = collectProductionClasses(
      /(?:^|[\s'"])(?<className>text-\[(?:8|9|10|11)px\])(?=$|[\s'"])/gm
    );

    expect(subTwelveText).toEqual([]);
  });
});
