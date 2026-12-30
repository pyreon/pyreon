/**
 * Every prop of the components of a calendar follows a value that changes after mount: the page then looks like a page
 * mounted with the new value, written as JSX (through the real compiler) and with `h()` (`@pyreon/test-utils/follows`).
 */
import { setLocale, setTimeZone } from '@pyreon/ambient'
import { type Sample, type Samples, follows, summary } from '@pyreon/test-utils/follows'
import { beforeEach, expect, it } from 'vitest'
import { AgendaView, Calendar, CalendarToolbar, DayPopover, DayView, MonthView, TimeGridView, TimelineView, WeekView, YearView } from '../components'
import type { CalendarProps, CalendarToolbarProps, CalendarViewProps, MonthViewProps, TimelineViewProps, ViewProps, YearViewProps } from '../components'
import { createCalendar } from '../index'
import type { CalendarEvent, ViewName } from '../index'

beforeEach(() => {
  setLocale('en-GB')
  setTimeZone('Europe/Prague')
  called.length = 0
})

const DAY = '2026-11-18'
const events = ['09', '10', '11', '12', '13'].map((hour, i) => ({ id: `e${i}`, title: `Event ${i}`, start: `${DAY}T${hour}:00`, end: `${DAY}T${hour}:30`, resourceId: 'r1' })) as unknown as CalendarEvent[]
const rooms = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `r${i + 1}`, title: `Room ${i + 1}` }))

/** One calendar for a sweep: each mount of it starts from the same page, because no sample moves it. */
const calendarOn = (view: ViewName, count = 2) =>
  createCalendar({ events: () => events, date: DAY, view, resources: () => rooms(count), monthCapacity: 2, now: () => Date.UTC(2026, 10, 18, 8) })

const day = calendarOn('month')

const called: string[] = []
const calls = (name: string) => () => void called.push(name)

/** Presses what `selector` finds, and says which function of the app was called. */
const press =
  (selector: string) =>
  (root: HTMLElement): string => {
    called.length = 0
    root.querySelector<HTMLElement>(selector)!.click()

    return called.join()
  }

const calendar = 'the calendar that it shows, read once'
const names = ['one', 'two'] as const
const word = (text: string) => () => text
const slot: Sample = { values: [word('one'), word('two')] }
const inMonth = 'drawn in the month only'
const slots: Samples<ViewProps> = { calendar, class: names, renderEvent: slot, renderDay: slot, renderMore: slot }
const inTime: Samples<ViewProps> = { ...slots, renderDay: inMonth, renderMore: inMonth }
const onMore: Sample = { values: [calls('one'), calls('two')], probe: press('.pcal-more') }

const sweep = async <P>(component: unknown, view: ViewName, samples: Samples<P>): Promise<string[]> => summary(await follows<P>(component, samples, { props: { calendar: calendarOn(view) } }))

it('<Calendar> in the month', async () => {
  const month: Samples<CalendarProps> = {
    ...slots,
    onMore,
    toolbar: [true, false],
    views: [['month'], ['week', 'day']],
    moreDialog: { values: [true, false], probe: press('.pcal-more') },
    onDayClick: 'called in the year',
    windowed: 'the timeline only',
  }
  expect(await sweep(Calendar, 'month', month)).toEqual([])
})

it('<Calendar> in the year and on the timeline', async () => {
  const day: Partial<Samples<CalendarProps>> = { onDayClick: { values: [calls('one'), calls('two')], probe: press(`[data-date="${DAY}"]`), optional: false } }
  expect(summary(await follows<CalendarProps>(Calendar, day, { props: { calendar: calendarOn('year') } }))).toEqual([])
})

it('<CalendarToolbar>', async () => {
  const toolbar: Samples<CalendarToolbarProps> = { calendar, class: names, views: [['month'], ['week', 'day']] }
  expect(await sweep(CalendarToolbar, 'month', toolbar)).toEqual([])
})

it('<MonthView> and <YearView>', async () => {
  const month: Samples<MonthViewProps> = { ...slots, onMore }
  expect(await sweep(MonthView, 'month', month)).toEqual([])
  const year: Samples<YearViewProps> = {
    calendar,
    class: names,
    renderEvent: 'the year draws no events',
    renderDay: inMonth,
    renderMore: inMonth,
    onDayClick: { values: [calls('one'), calls('two')], probe: press(`[data-date="${DAY}"]`) },
  }
  expect(await sweep(YearView, 'year', year)).toEqual([])
})

it('<TimeGridView>, <WeekView> and <DayView>', async () => {
  expect(await sweep(TimeGridView, 'week', inTime)).toEqual([])
  const grid: Samples<CalendarViewProps> = { ...inTime, onMore: inMonth }
  expect(await sweep(WeekView, 'week', grid)).toEqual([])
  expect(await sweep(DayView, 'day', grid)).toEqual([])
})

it('<AgendaView> and <TimelineView>', async () => {
  expect(await sweep(AgendaView, 'agenda', inTime)).toEqual([])
  const timeline: Samples<TimelineViewProps> = { ...inTime, windowed: 'below, with more rooms' }
  expect(await sweep(TimelineView, 'timeline', timeline)).toEqual([])
  const many = { calendar: calendarOn('timeline', 40) }
  for (const View of [TimelineView, Calendar]) expect(summary(await follows<TimelineViewProps>(View, { windowed: [true, false] }, { props: many }))).toEqual([])
})

it('<DayPopover>', async () => {
  const anchor = document.body.appendChild(document.createElement('button'))
  const at = (date: string, left: number) => ({ date, anchor, left, top: 0 })
  const popover: Partial<Samples<Record<'state' | 'view', unknown>>> = {
    state: { values: [at(DAY, 10), at('2026-11-19', 20)], optional: false },
    view: { values: [{ calendar: day, renderEvent: word('one') }, { calendar: day, renderEvent: word('two') }], optional: false },
  }
  expect(summary(await follows(DayPopover, popover, { props: { calendar: day, state: at(DAY, 10), view: { calendar: day }, onClose: () => {} } }))).toEqual([])
  anchor.remove()
})
