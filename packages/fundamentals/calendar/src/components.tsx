/* oxlint-disable jsx-a11y/prefer-tag-over-role -- the live region is an <output>; the toolbar's view switch is a group of buttons with aria-pressed */
import { For, h, nativeCompat, splitProps } from '@pyreon/core'
import type { Props, VNodeChild } from '@pyreon/core'
import type { Calendar as CalendarState, DayCell } from './calendar-types'
import type { PlainDate } from './types'
import type { CalendarMessages } from './messages'
import { AgendaView } from './agenda-view'
import { MonthView } from './month-view'
import { once, useOneCalendar } from './once'
import type { MonthViewProps, ViewProps } from './month-view'
import { DayPopover } from './popover'
import type { PopoverState } from './popover'
import { TimeGridView } from './timegrid-view'
import { TimelineView } from './timeline-view'
import { YearView } from './year-view'
import { computed, signal } from '@pyreon/reactivity'
import type { ViewName } from './views'

export type { CalendarMessages } from './messages'
export { MonthView } from './month-view'
export type { EventSlotContext, MonthViewProps, ViewProps } from './month-view'
export { AgendaView } from './agenda-view'
export { DayPopover } from './popover'
export { TimeGridView } from './timegrid-view'
export { TimelineView } from './timeline-view'
export type { TimelineViewProps } from './timeline-view'
export { YearView } from './year-view'
export type { YearViewProps } from './year-view'
export type { DayCell }

/** Hidden from sight, still read by screen readers. */
const VISUALLY_HIDDEN = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0'

type Slots<Meta> = Pick<ViewProps<Meta>, 'renderEvent' | 'renderDay' | 'renderMore'> & Pick<MonthViewProps<Meta>, 'onMore'>

export interface CalendarViewProps<Meta = unknown> extends Slots<Meta> {
  calendar: CalendarState<Meta>
  class?: string
}

/** The time grid of the week: use it with `view: 'week'` (or 'workWeek'); it shows the dates the calendar's window has. */
export const WeekView = /* @__PURE__ */ nativeCompat(function WeekView<Meta = unknown>(props: CalendarViewProps<Meta>): VNodeChild {
  return h(TimeGridView<Meta>, props as CalendarViewProps<Meta> & Props)
})

/** The time grid of one day (or `days(n)` days): the same view as `WeekView` with the window of the calendar's `day` view. */
export const DayView = /* @__PURE__ */ nativeCompat(function DayView<Meta = unknown>(props: CalendarViewProps<Meta>): VNodeChild {
  return h(TimeGridView<Meta>, props as CalendarViewProps<Meta> & Props)
})

export interface CalendarToolbarProps<Meta = unknown> {
  calendar: CalendarState<Meta>
  /** The views the switch offers, in order. Default month, week and day; an empty list hides the switch. */
  views?: readonly ViewName[] | undefined
  class?: string
}

const DEFAULT_VIEWS: readonly ViewName[] = ['month', 'week', 'day']

/** The title with Today, Previous and Next buttons and an optional switch of the view (buttons, `aria-pressed`). */
export const CalendarToolbar = /* @__PURE__ */ nativeCompat(function CalendarToolbar<Meta = unknown>(props: CalendarToolbarProps<Meta>): VNodeChild {
  const { calendar } = once(props)
  const text = (): CalendarMessages => calendar.messages()
  const views = (): readonly ViewName[] => props.views ?? DEFAULT_VIEWS
  /** An answer that stays the same makes no button again: that would take the focus away from somebody who uses the keyboard. */
  const hasViews = computed(() => views().length > 0)

  return (
    <div class={props.class ?? 'pcal-toolbar'} role="toolbar" aria-label={() => text().monthGrid}>
      <div class="pcal-nav">
        <button type="button" class="pcal-btn pcal-today" onClick={() => calendar.today()}>
          {() => text().today}
        </button>
        <button type="button" class="pcal-btn pcal-prev" aria-label={() => text().previous(calendar.view())} onClick={() => calendar.previous()}>
          <span aria-hidden="true">‹</span>
        </button>
        <button type="button" class="pcal-btn pcal-next" aria-label={() => text().next(calendar.view())} onClick={() => calendar.next()}>
          <span aria-hidden="true">›</span>
        </button>
      </div>
      <h2 class="pcal-title">{() => calendar.title()}</h2>
      {hasViews() ? (
        <div class="pcal-views" role="group">
          <For each={views} by={(view) => view}>
            {(view) => (
              <button type="button" class="pcal-btn pcal-view" data-view={view} aria-pressed={() => (calendar.view() === view ? 'true' : 'false')} onClick={() => calendar.setView(view)}>
                {() => text().views[view] ?? view}
              </button>
            )}
          </For>
        </div>
      ) : null}
    </div>
  )
})

export interface CalendarProps<Meta = unknown> extends CalendarViewProps<Meta> {
  /** Render the toolbar above the view. Default true. */
  toolbar?: boolean
  /** The views of the toolbar's switch. */
  views?: readonly ViewName[]
  /** The "+N more" popover (default true); `false` leaves `onMore` to you. */
  moreDialog?: boolean
  /** A day of the year view was chosen. Default: show that day in the day view. */
  onDayClick?: (date: PlainDate) => void
  /** The timeline's row windowing (see `TimelineViewProps.windowed`): `true`, `false`, or the resource count above which it windows. Default 100. */
  windowed?: boolean | number
}

/**
 * The calendar: an optional toolbar, the view the calendar is on (the month grid; the time grid of a week, work week, day or
 * days; the agenda; the year; the resource timeline), the "+N more" popover of the month, and a polite live region that says
 * where navigation went ("December 2026, month").
 */
export const Calendar = /* @__PURE__ */ nativeCompat(function Calendar<Meta = unknown>(props: CalendarProps<Meta>): VNodeChild {
  const { calendar } = once(props)
  const [shared] = splitProps(useOneCalendar(props), ['calendar', 'renderEvent', 'renderDay', 'renderMore'])
  /** A computed, because the toolbar stays while the answer does (see its own `hasViews`). */
  const hasToolbar = computed(() => props.toolbar !== false)
  const popover = signal<PopoverState | null>(null)
  let root: HTMLElement | null = null

  const openMore = (date: PlainDate, anchor: HTMLElement): void => {
    if (props.onMore !== undefined) props.onMore(date, anchor)
    if (props.moreDialog === false || root === null) return
    const box = root.getBoundingClientRect()
    const at = anchor.getBoundingClientRect()
    const width = 280
    popover.set({ date, anchor, left: Math.max(0, Math.min(at.left - box.left, box.width - width)), top: at.bottom - box.top + 4 })
  }
  const dayClick = (date: PlainDate): void => {
    if (props.onDayClick !== undefined) return props.onDayClick(date)
    calendar.goTo(date)
    calendar.setView('day')
  }

  return (
    <div
      class={props.class ?? 'pcal'}
      data-view={() => calendar.view()}
      ref={(el: HTMLElement | null) => {
        root = el
      }}
    >
      {hasToolbar() ? <CalendarToolbar calendar={calendar} views={props.views} /> : null}
      {() => {
        // a view that changes also closes the popover
        const view = calendar.view()
        popover.set(null)
        if (view === 'agenda') return <AgendaView {...shared} />
        if (view === 'year') return <YearView {...shared} onDayClick={dayClick} />
        if (view === 'timeline') return <TimelineView {...shared} windowed={props.windowed} />
        if (view === 'week' || view === 'workWeek' || view === 'day' || view === 'days') return <TimeGridView {...shared} />

        return <MonthView {...shared} onMore={openMore} />
      }}
      {() => {
        const open = popover()

        return open === null ? null : <DayPopover calendar={calendar} state={open} view={shared} onClose={() => popover.set(null)} />
      }}
      <output class="pcal-live" style={VISUALLY_HIDDEN} aria-live="polite" aria-atomic="true">
        {() => calendar.announcement()}
      </output>
    </div>
  )
})
