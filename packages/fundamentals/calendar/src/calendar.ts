import { formatDate, formatDateRange } from '@pyreon/format'
import { batch, computed, effect, getCurrentScope, runUntracked } from '@pyreon/reactivity'
import { toPlainDate } from '@pyreon/time/core'
import type { Calendar, CalendarOptions } from './calendar-types'
import { bad, isDateString } from './check'
import { beginEdit, cancelEdit, canEdit, dropEdit, editKey, minOf, previewEdit, propose, snapOf } from './editing'
import { handleKey, moveCursor, rangeOf, selectRange } from './interaction'
import { createAgendaModel, createTimelineModel, createYearModel, occurrencesOn } from './view-models'
import type { Resource } from './timeline'
import { createMonthModel, createTimeGridModel } from './models'
import { createState } from './state'
import type { CalState } from './state'
import type { PlainDate } from './types'
import { navigate, viewTitle } from './views'
import type { TitleInfo, ViewName } from './views'

/** The title of the shown window in the active locale, through `@pyreon/format`. */
function title<Meta>(s: CalState<Meta>, info: TitleInfo): string {
  const locale = s.locale()
  switch (info.view) {
    case 'month':
      return formatDate(info.date, { locale, month: 'long', year: 'numeric' })
    case 'year':
      return formatDate(info.date, { locale, year: 'numeric' })
    case 'day':
      return formatDate(info.date, { locale, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    default:
      return info.first === info.last ? formatDate(info.first, { locale, dateStyle: 'medium' }) : formatDateRange(info.first, info.last, { locale, day: 'numeric', month: 'short', year: 'numeric' })
  }
}

function shift<Meta>(s: CalState<Meta>, steps: number): void {
  s.date.set(navigate(s.view.peek(), s.date.peek(), steps, { ...(s.options.days === undefined ? {} : { days: s.options.days }) }))
}

/** The editing part of the calendar: the session, the permissions, the change request and the keyboard of an event. */
function editMethods<Meta>(s: CalState<Meta>): Pick<Calendar<Meta>, 'editing' | 'isEditing' | 'select' | 'canEdit' | 'isPending' | 'propose' | 'beginEdit' | 'previewEdit' | 'dropEdit' | 'cancelEdit' | 'onEventKeyDown' | 'snap' | 'minDuration' | 'selectDay' | 'selectSlot' | 'clearSelection' | 'eventClick'> {
  return {
    editing: () => {
      const e = s.edit.editing()
      const target = s.edit.target()

      return e === null || target === null ? null : { ...e, target }
    },
    isEditing: (key) => s.edit.editing()?.key === key,
    select: (from, to, grid, resourceId) => selectRange(s, { ...rangeOf(s, grid, from, to), ...(resourceId === undefined ? {} : { resourceId }) }),
    canEdit: (key, kind) => {
      const o = runUntracked(() => s.occurrences()).find((x) => x.key === key)

      return o !== undefined && canEdit(s, o, kind)
    },
    isPending: (key) => s.edit.pending().has(key),
    propose: (key, target, kind = 'move') => propose(s, key, target, kind),
    beginEdit: (key, mode, by) => beginEdit(s, key, mode, by),
    previewEdit: (target) => previewEdit(s, target),
    dropEdit: (target) => dropEdit(s, target),
    cancelEdit: () => cancelEdit(s),
    onEventKeyDown: (key, event, grid, o) => editKey(s, key, event, grid, o?.rtl === true),
    snap: () => snapOf(s),
    minDuration: () => minOf(s),
    selectDay: (date) => selectRange(s, rangeOf(s, 'month', { date, minute: 0 }, { date, minute: 0 })),
    selectSlot: (date, minute) => {
      s.movedTo.set({ date, minute })
      selectRange(s, rangeOf(s, 'time', { date, minute }, { date, minute }))
    },
    clearSelection: () => {
      s.anchor = null
      s.selection.set(null)
    },
    eventClick: (key) => {
      const occurrence = runUntracked(() => s.occurrences()).find((o) => o.key === key)
      if (occurrence !== undefined) s.options.onEventClick?.(occurrence.event, occurrence)
    },
  }
}

/**
 * The reactive calendar: the view and the anchor date (yours, as signals, or its own), the window and the title in the
 * active locale and zone, the month and the time grid as view models whose layouts are memoised per week and per day (changing
 * one event recomputes only the days it touches), the focused cell, a selection, and the grid keyboard. No drag or resize yet.
 */
export function createCalendar<Meta = unknown>(options: CalendarOptions<Meta>): Calendar<Meta> {
  if (typeof options !== 'object' || options === null || Array.isArray(options)) bad('createCalendar', 'options', 'an options object { events, ... }', options)
  if (typeof options.events !== 'function') bad('createCalendar', 'options.events', 'a function that returns the events (() => events)', options.events, Array.isArray(options.events) ? 'Pass () => yourArray, or a signal.' : undefined)
  if (options.date !== undefined && typeof options.date !== 'function' && !isDateString(options.date)) bad('createCalendar', 'options.date', 'a date like "2026-11-18" or a signal of one', options.date)
  const s = createState(options)
  const month = createMonthModel(s)
  const timeGrid = createTimeGridModel(s)
  const resources = (): readonly Resource[] => options.resources?.() ?? []
  const agenda = createAgendaModel(s)
  const year = createYearModel(s)
  const timeline = createTimelineModel(s, resources)
  const messages = s.messages
  const rangeTitle = computed(() => viewTitle(s.shown(), (info) => title(s, info)))
  const stops: { dispose(): void }[] = []
  const rangeWatcher = effect(() => {
    const r = s.shown().range
    runUntracked(() => options.onRangeChange?.(r))
  })
  stops.push(rangeWatcher)
  let first = true
  stops.push(
    effect(() => {
      const text = rangeTitle()
      const view = s.view()
      if (first) {
        first = false

        return
      }
      runUntracked(() => s.announcement.set(messages().navigated(text, view)))
    }),
  )
  const api: Calendar<Meta> = {
    view: () => s.view(),
    setView: (view: ViewName) => s.view.set(view),
    date: () => s.date(),
    goTo: (date: PlainDate) => batch(() => s.date.set(date)),
    next: () => shift(s, 1),
    previous: () => shift(s, -1),
    today: () => s.date.set(toPlainDate(s.now(), s.zone())),
    range: () => s.shown().range,
    dates: () => s.shown().dates,
    title: () => rangeTitle(),
    agenda: () => agenda(),
    year: () => year(),
    timeline: () => timeline(),
    resources,
    dayOccurrences: (date) => occurrencesOn(s, date),
    messages: () => messages(),
    month,
    timeGrid,
    occurrences: () => s.occurrences(),
    todayDate: () => s.today(),
    cursor: () => s.cursor(),
    setCursor: (date, minute = 0) => moveCursor(s, date, minute),
    selection: () => s.selection(),
    ...editMethods(s),
    announcement: () => s.announcement(),
    timeZone: () => s.zone(),
    locale: () => s.locale(),
    weekStart: () => s.weekStart(),
    onKeyDown: (event, grid, o) => handleKey(s, event, grid, o?.rtl === true),
    dispose() {
      for (const stop of stops) stop.dispose()
      month.dispose()
      timeGrid.dispose()
      agenda.dispose()
      year.dispose()
      timeline.dispose()
      rangeTitle.dispose()
      messages.dispose()
      s.occurrences.dispose()
    },
  }
  getCurrentScope()?.add(() => api.dispose())

  return api
}
