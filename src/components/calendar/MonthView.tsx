'use client';

import * as React from 'react';
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  isSameMonth,
  isSameDay,
  isBefore,
  startOfDay,
} from 'date-fns';
import { cn } from '@/lib/utils';
import { useWidgetBgOverride } from '@/components/widgets/WidgetContainer';
import { hexToRgba } from '@/lib/utils/color';
import { useWeekStartsOn } from '@/lib/hooks/useWeekStartsOn';
import { DAYS_SHORT_ARRAY } from '@/lib/constants/days';
import { useDateLabels } from '@/lib/hooks/useDateLabels';
import type { CalendarEvent } from '@/types/calendar';
import { useCardCapacity, useMeasuredHeight } from '@/lib/hooks/useCardCapacity';
import type { DayBucket } from '@/lib/hooks/useWeekViewData';
import { CardHeightProbe, ChipProbe, DayEventList, DayOverflowPopover, DroppableOverlayCell, SpanningEventRows, useChipMetrics, useDayDroppable, type ChipMetrics, type OverlayItemRef } from './cells';
import { splitDay, useDayPageTick, useDayPagingEnabled } from '@/lib/hooks/useDayPaging';
import { useTimeFormat } from '@/components/providers';
import {
  eventOccursOnDisplayDay,
  eventSpansMultipleDisplayDays,
  formatCompactTime,
  isCalendarEventPast,
  toDisplayDate,
} from '@/lib/utils/timeFormat';
import { cleanEventTitle } from '@/lib/calendar/sharedEvents';
import { eventsOverlappingRange } from '@/lib/utils/calendarRange';
import { isNoSchoolEvent, isWeekend } from '@/lib/utils/noSchoolDays';

export interface MonthViewProps {
  currentDate: Date;
  events: CalendarEvent[];
  onEventClick: (event: CalendarEvent) => void;
  onDateClick: (date: Date) => void;
  bordered?: boolean;
  displayMode?: 'inline' | 'cards';
  bucketsByDate?: Map<string, DayBucket>;
  enableDnd?: boolean;
  onItemClick?: (ref: OverlayItemRef) => void;
  /** Show the in-view month band. Full-page calendar already has this title. */
  showMonthHeader?: boolean;
}

/** Fallback when ResizeObserver has not yet measured (~1 frame on mount). */
const FALLBACK_VISIBLE_CARDS = 3;

export function MonthView({
  currentDate,
  events,
  onEventClick,
  onDateClick,
  bordered = true,
  displayMode = 'inline',
  bucketsByDate,
  enableDnd = false,
  onItemClick,
  showMonthHeader = true,
}: MonthViewProps) {
  const { timeFormat, displayTimezone } = useTimeFormat();
  const d = useDateLabels();
  const displayNow = toDisplayDate(new Date(), displayTimezone);
  const cards = displayMode === 'cards';
  const { weekStartsOn } = useWeekStartsOn();
  const [cardHeight, setCardHeight] = React.useState<number | undefined>(undefined);
  const [chip, onChip] = useChipMetrics();
  const bgOverride = useWidgetBgOverride();
  const transparentMode = bgOverride?.hasCustomBg === true;
  const cellBg = bgOverride?.cellBackgroundColor;
  const cellBgOpacity = bgOverride?.cellBackgroundOpacity ?? 1;
  const cellBgStyle = cellBg ? { backgroundColor: hexToRgba(cellBg, cellBgOpacity) } : undefined;
  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(currentDate);
  const calendarStart = startOfWeek(monthStart, { weekStartsOn });
  const calendarEnd = endOfWeek(monthEnd, { weekStartsOn });

  const days: Date[] = [];
  let day = calendarStart;
  while (day <= calendarEnd) {
    days.push(day);
    day = addDays(day, 1);
  }

  const numWeeks = Math.ceil(days.length / 7);
  // Sunday-first indices rotated to the configured week start; the names
  // themselves come from the interface language, not DAYS_SHORT_ARRAY.
  const dayIndices = Array.from({ length: 7 }, (_, i) => (i + weekStartsOn) % DAYS_SHORT_ARRAY.length);
  // Scope the wide event list to this month grid's visible range once, so the
  // shared-lane + per-day filters iterate ~40 events instead of thousands.
  const scopedEvents = eventsOverlappingRange(events, calendarStart, calendarEnd);
  const eventRowEvents = scopedEvents.filter((event) =>
    event.allDay || eventSpansMultipleDisplayDays(
      event.startTime,
      event.endTime,
      event.allDay,
      displayTimezone,
    ));
  const eventRowEventSet = new Set(eventRowEvents);

  return (
    <div className="h-full min-h-0 flex flex-col overflow-hidden">
      {cards && <CardHeightProbe size="xs" onMeasure={setCardHeight} />}
      {!cards && <ChipProbe onMeasure={onChip} />}
      {/* Month header — kept compact (py-1, text-sm) so it doesn't eat into
          the calendar grid. The toolbar already shows the month name; this
          band is mostly a colored anchor. */}
      {showMonthHeader && (
        <div className="wall-calendar-month-header shrink-0 text-center py-1 font-semibold text-sm rounded-t-md mb-1 shadow-sm bg-primary text-primary-foreground">
          {d.monthYear(currentDate)}
        </div>
      )}
      <div className="wall-calendar-day-labels shrink-0 grid grid-cols-7 gap-1 mb-1 border-b border-border/70">
        {dayIndices.map((index) => (
          <div
            key={index}
            className="text-center text-xs font-medium text-muted-foreground py-1.5"
          >
            {d.weekdayByIndex(index)}
          </div>
        ))}
      </div>

      {/* Auto-scaling calendar grid */}
      <div
        className={cn(
          'wall-calendar-grid flex-1 min-h-0 grid grid-cols-7',
          // The lines are the 1px gaps showing the border colour, so with
          // grid lines off there are no gaps at all (#1406). The wall display
          // keeps its roomier gap from `.wall-display .wall-calendar-grid`.
          bordered ? 'gap-px bg-border/45' : 'gap-0',
        )}
        style={{ gridTemplateRows: `repeat(${numWeeks}, minmax(60px, 1fr))` }}
      >
        {days.map((date, index) => {
          const weekStartIndex = Math.floor(index / 7) * 7;
          const rowDates = days.slice(weekStartIndex, weekStartIndex + 7);
          const rowEventEvents = eventRowEvents.filter((event) => rowDates.some((rowDate) =>
            eventOccursOnDisplayDay(
              event.startTime,
              event.endTime,
              event.allDay,
              rowDate,
              displayTimezone,
            )));
          const dayEvents = scopedEvents
            .filter((event) => !eventRowEventSet.has(event))
            .filter((event) => eventOccursOnDisplayDay(
              event.startTime,
              event.endTime,
              event.allDay,
              date,
              displayTimezone,
            ))
            .sort((a, b) => {
              if (a.allDay && !b.allDay) return -1;
              if (!a.allDay && b.allDay) return 1;
              return a.startTime.getTime() - b.startTime.getTime();
            });

          const isPast = isBefore(date, startOfDay(displayNow)) && !isSameDay(date, displayNow);
          const isNoSchool = isWeekend(date) || scopedEvents.some((event) =>
            isNoSchoolEvent(event) && eventOccursOnDisplayDay(
              event.startTime,
              event.endTime,
              event.allDay,
              date,
              displayTimezone,
            ));

          return (
            <MonthDayCell
              key={index}
              date={date}
              dayEvents={dayEvents}
              rowDates={rowDates}
              spanningEvents={rowEventEvents}
              bucket={bucketsByDate?.get(format(date, 'yyyy-MM-dd'))}
              cards={cards}
              enableDnd={enableDnd}
              cardHeight={cardHeight}
              chip={chip}
              currentDate={currentDate}
              isPast={isPast}
              bordered={bordered}
              transparentMode={transparentMode}
              cellBgStyle={cellBgStyle}
              isNoSchool={isNoSchool}
              onDateClick={onDateClick}
              onEventClick={onEventClick}
              onItemClick={onItemClick}
            />
          );
        })}
      </div>
    </div>
  );
}

/**
 * One day cell in the month grid. Lifted out of the parent map so it can
 * register a useDayDroppable target and show the purple drop-hover ring on
 * its outer wrapper (matching /week's DayColumn).
 */
function MonthDayCell({
  date,
  dayEvents,
  rowDates,
  spanningEvents,
  bucket,
  cards,
  enableDnd,
  cardHeight,
  chip,
  currentDate,
  isPast,
  bordered,
  transparentMode,
  cellBgStyle,
  isNoSchool,
  onDateClick,
  onEventClick,
  onItemClick,
}: {
  date: Date;
  dayEvents: CalendarEvent[];
  rowDates: Date[];
  spanningEvents: CalendarEvent[];
  bucket: DayBucket | undefined;
  cards: boolean;
  enableDnd: boolean;
  cardHeight: number | undefined;
  chip: ChipMetrics | undefined;
  currentDate: Date;
  isPast: boolean;
  bordered: boolean;
  transparentMode: boolean;
  cellBgStyle: React.CSSProperties | undefined;
  isNoSchool: boolean;
  onDateClick: (date: Date) => void;
  onEventClick: (event: CalendarEvent) => void;
  onItemClick?: (ref: OverlayItemRef) => void;
}) {
  const { timeFormat, displayTimezone } = useTimeFormat();
  const today = isSameDay(date, toDisplayDate(new Date(), displayTimezone));
  const droppable = useDayDroppable({ date, enabled: cards && enableDnd });


  return (
    <div
      ref={cards && enableDnd ? droppable.setNodeRef : undefined}
      data-droppable-day={cards && enableDnd ? droppable.droppableId : undefined}
      data-month-day={format(date, 'yyyy-MM-dd')}
      data-takes-taps
      onClick={() => onDateClick(date)}
      className={cn(
        'relative wall-calendar-day-cell',
        (cards || bordered) && 'border border-border',
        'cursor-pointer overflow-visible rounded-md',
        !transparentMode && !cellBgStyle && 'bg-calendar-surface',
        'flex flex-col min-h-0',
        !isSameMonth(date, currentDate) && 'text-muted-foreground',
        !transparentMode && !cellBgStyle && isPast && isSameMonth(date, currentDate) && 'bg-muted/65 text-muted-foreground',
        !transparentMode && !cellBgStyle && today && 'bg-calendar-today',
        today && !(cards && enableDnd && droppable.isOver) && 'ring-2 ring-inset ring-ring',
        cards && enableDnd && droppable.isOver && 'ring-2 ring-seasonal-accent shadow-lg',
      )}
      style={cellBgStyle ?? (!transparentMode && isNoSchool && !today
        ? { backgroundColor: 'hsl(var(--seasonal-subtle) / 0.9)' }
        : undefined)}
    >
      <div className="flex shrink-0 items-center justify-center h-(--daynum-row)">
        <span className={cn(
          'inline-flex items-center justify-center rounded-full px-1',
          'h-(--daynum-box) min-w-(--daynum-box) text-daynum',
          today && 'bg-foreground text-background',
          !today && isPast && 'text-muted-foreground',
          !today && !isSameMonth(date, currentDate) && 'text-muted-foreground/55',
        )} style={{ fontFamily: 'var(--font-display)' }} data-month-daynum data-today={today || undefined}>
          {format(date, 'd')}
        </span>
      </div>

      <SpanningEventRows
        date={date}
        rowDates={rowDates}
        events={spanningEvents}
        onEventClick={onEventClick}
        cards={cards}
        columnGapPx={4}
        padX="px-1.5"
      />

      {cards ? (
        <DayCardsCell
          date={date}
          events={dayEvents}
          bucket={bucket}
          enableDnd={enableDnd}
          cardHeight={cardHeight}
          onEventClick={onEventClick}
          onItemClick={onItemClick}
        />
      ) : (
        <DayEventList
          date={date}
          events={dayEvents}
          chip={chip}
          onEventClick={onEventClick}
          className="px-1.5 pb-1.5"
        />
      )}
    </div>
  );
}

/**
 * Renders the events portion of a month-view cell in cards mode. Uses
 * useCardCapacity to fit as many cards as the available cell height allows,
 * falling back to {@link FALLBACK_VISIBLE_CARDS} for the first frame before
 * the ResizeObserver fires.
 */
function DayCardsCell({
  date,
  events,
  bucket,
  enableDnd,
  cardHeight,
  onEventClick,
  onItemClick,
}: {
  date: Date;
  events: CalendarEvent[];
  bucket: DayBucket | undefined;
  enableDnd: boolean;
  cardHeight: number | undefined;
  onEventClick: (event: CalendarEvent) => void;
  onItemClick?: (ref: OverlayItemRef) => void;
}) {
  const { timeFormat, displayTimezone } = useTimeFormat();
  const overlayItemCount = bucket ? bucket.meals.length + bucket.chores.length + bucket.tasks.length : 0;
  // Chores, tasks and meals are always drawn, so their space comes off the day
  // whether or not events fold. Taking it off only when they fold let a day
  // decide every event fitted, then squeeze each one to a sliver (#1690). Both
  // heights are measured, since a fixed number goes stale with the text size.
  const { ref: overlayRef, height: overlayHeight } = useMeasuredHeight();
  const { ref: triggerRef, height: triggerHeight } = useMeasuredHeight();
  const cellGap = 2; // matches `gap-0.5` on the cell below

  const { cellRef, fitWithOverflow, fitWithoutOverflow } = useCardCapacity({
    cardHeight,
    headerHeight: bucket ? (overlayHeight ?? 0) + cellGap : 0,
    popoverHeight: triggerHeight || cardHeight,
    gap: cellGap,
    // A day full of chores has room for no event: "+N more" holds them all.
    minVisible: 0,
  });

  const fallback = FALLBACK_VISIBLE_CARDS;
  const noOverflowFit = fitWithoutOverflow ?? fallback;
  const overflowFit = fitWithOverflow ?? fallback;

  // If every event fits without a popover, show all. Otherwise reserve the
  // last visible slot for the popover trigger so overflow is always explicit
  // and never clipped by the cell's overflow:hidden. On the wall the day pages
  // through its events instead (#801).
  const paging = useDayPagingEnabled();
  const tick = useDayPageTick(paging);
  const { shown: visible, rest: hidden, page } = splitDay(events, noOverflowFit, overflowFit, paging, tick);

  return (
    <div
      ref={cellRef}
      className="flex-1 min-h-0 flex flex-col gap-0.5 px-1 pb-1"
    >
      {visible.map((event) => {
        const compactTime = !event.allDay
          ? formatCompactTime(event.startTime, timeFormat, displayTimezone)
          : null;
        const cleanTitle = cleanEventTitle(event.title);
        return (
          <button
            // Keyed by page too, so a turned page fades in rather than swapping.
            key={page ? `${event.id}:${page.index}` : event.id}
            onClick={(e) => {
              e.stopPropagation();
              onEventClick(event);
            }}
            className={cn(
              'wall-month-event-card flex w-full shrink-0 items-center text-left border-border bg-calendar-surface text-2xs px-1.5 py-0.5 rounded border shadow-sm truncate hover:bg-accent transition-colors leading-tight gap-1',
              isCalendarEventPast(
                event.startTime,
                event.endTime,
                event.allDay,
                new Date(),
                displayTimezone,
              ) && 'opacity-55 saturate-[0.65]',
            )}
            style={{ borderLeft: `3px solid ${event.color}`, '--wall-event-color': event.color } as React.CSSProperties}
          >
            {compactTime && (
              <span className="shrink-0 font-medium tabular-nums text-muted-foreground">
                {compactTime}
              </span>
            )}
            <span className="font-medium text-foreground truncate min-w-0 flex-1">{cleanTitle}</span>
          </button>
        );
      })}
      {hidden.length > 0 && (
        <div ref={triggerRef} className="shrink-0" onClick={(e) => e.stopPropagation()}>
          <DayOverflowPopover
            date={date}
            hiddenEvents={hidden}
            onEventClick={onEventClick}
            page={page}
            triggerClassName="min-h-0 py-px leading-tight"
          />
        </div>
      )}
      {/* Meals/chores/tasks overlay floats to the bottom of the cell, inside a
          faint theme-aware band (when populated) that delineates it from events. */}
      {bucket && (
        <div ref={overlayRef} className="mt-auto shrink-0">
          <div
            onClick={(e) => e.stopPropagation()}
            // See the note in MultiWeekView: this band is inset on purpose.
            data-day-overlay
            className={cn(overlayItemCount > 0 && 'rounded-md bg-muted/60 px-1.5 py-1 ring-1 ring-border/50')}
          >
            <DroppableOverlayCell
              date={date}
              bucket={bucket}
              size="xs"
              layout="row"
              enableDnd={enableDnd}
              onItemClick={onItemClick}
            />
          </div>
        </div>
      )}
    </div>
  );
}
