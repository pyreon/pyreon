/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- the WAI-ARIA grid pattern: the grid's keyboard is handled once on the grid element and its cells are the roving focus targets (exactly one has tabindex 0), which a <table> without grid semantics does not give */
import { For, nativeCompat, onMount } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { computed, effect } from '@pyreon/reactivity'
import type { Calendar, DayCell, MonthWeek } from './calendar-types'
import { dayLabel } from './labels'
import { createSlot, newest, placedEvent, useOccurrences } from './live-event'
import type { PlacedProps } from './live-event'
import type { EventOccurrence, EventSegment, PlainDate } from './types'
import { formatDate } from '@pyreon/format'
import { once, useOneCalendar } from './once'
import { attachPointer } from './pointer'

export interface EventSlotContext<Meta = unknown> {
  occurrence: EventOccurrence<Meta>
  /** The accessible name of the event. */
  label: string
  /** The event continues from an earlier row or day / goes on after this one. */
  continuesBefore: boolean
  continuesAfter: boolean
}

export interface ViewProps<Meta = unknown> {
  calendar: Calendar<Meta>
  class?: string
  /** What goes inside an event: default its title. */
  renderEvent?: (context: EventSlotContext<Meta>) => VNodeChild
  /** What goes in a day's head in a month: default the day of the month. */
  renderDay?: (cell: DayCell) => VNodeChild
  /** The "+N more" button: default "N more". */
  renderMore?: (count: number, date: PlainDate) => VNodeChild
}

/** The props of a view (the words come from `calendar.messages()`). */
export type ResolvedView<Meta = unknown> = ViewProps<Meta>

/** Called when a "+N more" button is pressed. */
export interface MonthViewProps<Meta = unknown> extends ViewProps<Meta> {
  /** Called with the day and the "+N more" button that was pressed (where `<Calendar>` anchors its popover). */
  onMore?: (date: PlainDate, button: HTMLElement) => void
}

// pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- only called from keydown handlers, which exist only in a browser
export const isRtl = (el: Element | null): boolean => el !== null && getComputedStyle(el).direction === 'rtl'

/** The pointer layer of a grid, attached on mount and removed on unmount; it also keeps focus on a keyboard-grabbed event while the layout moves it. */
export function usePointer<Meta>(root: () => HTMLElement | null, calendar: Calendar<Meta>, grid: 'month' | 'time' | 'timeline'): void {
  onMount(() => {
    const el = root()
    if (el === null) return undefined
    const detach = attachPointer(el, calendar, grid)
    // pyreon-lint-disable-next-line pyreon/no-effect-in-mount -- it moves DOM focus, which exists only after mount
    const keep = effect(() => {
      const editing = calendar.editing()
      if (editing === null || editing.by !== 'keyboard') return
      queueMicrotask(() => {
        const button = el.querySelector<HTMLElement>(`.pcal-event[data-key="${CSS.escape(editing.key)}"]`)
        if (button !== null && button !== document.activeElement) button.focus({ preventScroll: false })
      })
    })

    return () => {
      keep.dispose()
      detach()
    }
  })
}

/**
 * Keep focus in a grid when the focused cell moves or the view changes: refocus the cell that is the cursor, if focus was inside.
 *
 * It must not matter whether the update that moves the cursor removes the focused cell before or after `follow` runs. Removing
 * a focused cell sends `focusout` with no next target in some browsers, exactly like a click on empty space. So a `focusout`
 * that names no target is judged when the update is over: `follow` still sees that the focus was inside, and a real leave
 * counts right after its event.
 */
export function followCursor(root: () => HTMLElement | null, cellOf: () => string | null, track: () => unknown): void {
  onMount(() => {
    const el = root()
    if (el === null) return undefined
    let mounted = true
    let inside = false
    // asked of the grid's own tree: in a shadow root `document.activeElement` is only the host
    const hasFocus = (): boolean => el.contains((el.getRootNode() as Document | ShadowRoot).activeElement)
    const focusIsElsewhere = (): boolean => document.activeElement !== null && document.activeElement !== document.body && !hasFocus()
    const enter = (): void => void (inside = true)
    const leave = (event: FocusEvent): void => {
      if (event.relatedTarget instanceof Node) inside = el.contains(event.relatedTarget)
      else queueMicrotask(() => void (inside = hasFocus() && document.hasFocus()))
    }
    // pyreon-lint-disable-next-line pyreon/no-raw-addeventlistener -- focus tracking on the grid element this component renders; removed in the cleanup
    el.addEventListener('focusin', enter)
    // pyreon-lint-disable-next-line pyreon/no-raw-addeventlistener -- same
    el.addEventListener('focusout', leave)
    // pyreon-lint-disable-next-line pyreon/no-effect-in-mount -- it moves DOM focus, which exists only after mount
    const follow = effect(() => {
      track()
      const selector = cellOf()
      if (!inside || selector === null) return
      queueMicrotask(() => {
        if (!mounted || focusIsElsewhere()) return
        const cell = el.querySelector<HTMLElement>(selector)
        if (cell !== null && cell !== document.activeElement) cell.focus({ preventScroll: false })
      })
    })

    return () => {
      mounted = false
      el.removeEventListener('focusin', enter)
      el.removeEventListener('focusout', leave)
      follow.dispose()
    }
  })
}

/** The edge handles of an event that can be resized: `start` and `end` (logical, so they swap in right-to-left text). */
export function Handles(props: { start: () => boolean; end: () => boolean }): VNodeChild {
  return (
    <>
      {() => (props.start() ? <span class="pcal-handle" data-edge="start" aria-hidden="true" /> : null)}
      {() => (props.end() ? <span class="pcal-handle" data-edge="end" aria-hidden="true" /> : null)}
    </>
  )
}

const SAFE_COLOR = /^[#\w(),.%\s-]{1,64}$/

/** An event's colour as a style fragment, or nothing when it is not a plain CSS colour. */
export function colorStyle(color: string | undefined): string {
  return color !== undefined && SAFE_COLOR.test(color) ? `;--pyreon-calendar-event:${color}` : ''
}

/** The place of an event in a row of days (a month week, the all-day row), with its colour. */
export function segmentStyle(segment: EventSegment, color: string | undefined): string {
  const span = segment.endColumn - segment.startColumn + 1

  return `--pyreon-calendar-span:${span};--pyreon-calendar-lane:${segment.lane}${colorStyle(color)}`
}

/** One event segment of a month week, inside the cell it starts in. */
function Segment<Meta>(props: PlacedProps<Meta, EventSegment>): VNodeChild {
  const placed = placedEvent(props)
  if (placed === null) return null
  const { key, place, event } = placed

  // a timed event inside one day is moved in the month, not resized (a day is too coarse for it)
  const wholeDays = (): boolean => event().allDay || event().start.slice(0, 10) !== event().end.slice(0, 10)

  return (
    <button
      type="button"
      class="pcal-event"
      style={() => segmentStyle(place(), event().event.color)}
      data-all-day={() => (event().allDay ? '' : undefined)}
      data-editable={placed.editable}
      data-dragging={placed.dragging}
      data-pending={placed.pending}
      data-recurring={() => (event().recurring ? '' : undefined)}
      data-continues-before={placed.before}
      data-continues-after={placed.after}
      data-key={key}
      aria-label={placed.label}
      onClick={(e: MouseEvent) => {
        e.stopPropagation()
        props.view.calendar.eventClick(key)
      }}
    >
      {placed.content}
      <Handles start={() => wholeDays() && placed.startEdge()} end={() => wholeDays() && placed.endEdge()} />
    </button>
  )
}

function WeekRow<Meta>(props: { first: MonthWeek; find: () => MonthWeek | undefined; view: ResolvedView<Meta>; occurrences: () => Map<string, EventOccurrence<Meta>> }): VNodeChild {
  const { first, view, occurrences } = once(props)
  const { calendar } = view
  // a week belongs to two months where they meet: its days are the same, which of them are in the month is not
  const week = newest(props)
  const layout = computed(() => week().layout())
  const segments = computed(() => new Map(layout().lanes.flat().map((s) => [s.key, s])))

  const lanesCount = (): number => layout().lanes.length + (layout().more.some((n) => n > 0) ? 1 : 0)
  const capacity = (): number => layout().lanes.length

  return (
    <div class="pcal-week" role="row" style={() => `--pyreon-calendar-lanes:${lanesCount()}`}>
      {first.days.map((cell, column) => {
        const inMonth = computed(() => week().days[column]?.inMonth ?? cell.inMonth)
        const head = createSlot(() => (view.renderDay === undefined ? formatDate(cell.date, { locale: calendar.locale(), day: 'numeric' }) : view.renderDay({ ...cell, inMonth: inMonth() })))
        const more = (): number => layout().more[column] ?? 0
        /** A computed, because the button stays while the answer does. */
        const hasMore = computed(() => more() > 0)

        return (
          <div
            class="pcal-day"
            role="gridcell"
            data-date={cell.date}
            data-outside={() => (inMonth() ? undefined : '')}
            data-weekend={cell.weekend ? '' : undefined}
            data-today={() => (calendar.todayDate() === cell.date ? '' : undefined)}
            data-selected={() => {
              const s = calendar.selection()

              return s !== null && s.allDay && cell.date >= s.start && cell.date < s.end ? '' : undefined
            }}
            aria-current={() => (calendar.todayDate() === cell.date ? 'date' : undefined)}
            aria-selected={() => {
              const s = calendar.selection()

              return s !== null && s.allDay && cell.date >= s.start && cell.date < s.end ? 'true' : 'false'
            }}
            tabIndex={() => (calendar.cursor().date === cell.date ? 0 : -1)}
            onClick={() => {
              calendar.setCursor(cell.date)
              calendar.selectDay(cell.date)
            }}
          >
            <span class="pcal-sr">{() => `${dayLabel(cell.date, calendar.locale())}${calendar.todayDate() === cell.date ? `, ${calendar.messages().today}` : ''}`}</span>
            <span class="pcal-day-head" aria-hidden="true">
              {head}
            </span>
            <For each={() => layout().lanes.flat().filter((s) => s.startColumn === column)} by={(s: EventSegment) => s.key}>
              {(segment: EventSegment) => <Segment first={segment} find={() => segments().get(segment.key)} occurrences={occurrences} view={view} />}
            </For>
            {() => {
              if (!hasMore()) return null
              const text = createSlot(() => (view.renderMore === undefined ? calendar.messages().more(more()) : view.renderMore(more(), cell.date)))

              return (
                <button
                  type="button"
                  class="pcal-more"
                  dir="auto"
                  style={() => `--pyreon-calendar-lane:${capacity()}`}
                  onClick={(e: MouseEvent) => {
                    e.stopPropagation()
                    ;(view as ResolvedView<Meta> & MonthViewProps<Meta>).onMore?.(cell.date, e.currentTarget as HTMLElement)
                  }}
                >
                  {text}
                </button>
              )
            }}
          </div>
        )
      })}
    </div>
  )
}

/**
 * The month: a WAI-ARIA grid of day cells (arrows move a day or a week, Home and End the week's first and last day, PageUp and
 * PageDown a month, with Shift a year, Shift with the arrows selects a range, Enter selects, Escape clears), with the events as
 * buttons inside the cell they start in, spanning the days they last, in lanes, with "+N more". Today and the selection are
 * marked in the markup and in the cell's name; focus stays on the cursor cell across moves, view changes and range changes.
 */
export const MonthView = /* @__PURE__ */ nativeCompat(function MonthView<Meta = unknown>(props: MonthViewProps<Meta>): VNodeChild {
  const view = useOneCalendar(props)
  const { calendar } = view
  let root: HTMLElement | null = null
  const occurrences = useOccurrences(() => calendar.occurrences() as readonly EventOccurrence<Meta>[])
  followCursor(
    () => root,
    () => `[data-date="${calendar.cursor().date}"]`,
    () => calendar.month().key,
  )
  usePointer(
    () => root,
    calendar,
    'month',
  )

  return (
    <div
      class={props.class ?? 'pcal-month'}
      role="grid"
      aria-label={() => `${calendar.messages().monthGrid}, ${calendar.title()}`}
      aria-multiselectable="true"
      data-view="month"
      style={() => `--pyreon-calendar-days:${calendar.month().weekdays.length};--pyreon-calendar-capacity:${calendar.month().capacity}`}
      ref={(el: HTMLElement | null) => {
        root = el
      }}
      onKeyDown={(e: KeyboardEvent) => {
        const hit = (e.target as HTMLElement).closest<HTMLElement>('.pcal-event, .pcal-more')
        if (hit?.dataset.key !== undefined && calendar.onEventKeyDown(hit.dataset.key, e, 'month', { rtl: isRtl(root) })) {
          e.preventDefault()

          return
        }
        if (hit !== null && e.key !== 'Escape') return
        if (calendar.onKeyDown(e, 'month', { rtl: isRtl(root) })) e.preventDefault()
      }}
    >
      <div class="pcal-weekdays" role="row">
        {() =>
          calendar.month().weekdays.map((weekday) => (
            <div class="pcal-weekday" role="columnheader" aria-label={dayWeekday(weekday, calendar.locale())}>
              <span>{dayWeekday(weekday, calendar.locale(), 'short')}</span>
            </div>
          ))
        }
      </div>
      <For each={() => calendar.month().weeks} by={(w: MonthWeek) => w.key}>
        {(week: MonthWeek) => <WeekRow first={week} find={() => calendar.month().weeks.find((w) => w.key === week.key)} view={view} occurrences={() => occurrences()} />}
      </For>
    </div>
  )
})

/** A weekday's name (1 Monday ... 7 Sunday) in the locale. */
export function dayWeekday(weekday: number, locale: string, width: 'long' | 'short' | 'narrow' = 'long'): string {
  // 2026-11-16 is a Monday
  const date = `2026-11-${String(15 + weekday).padStart(2, '0')}` as PlainDate

  return formatDate(date, { locale, weekday: width })
}
