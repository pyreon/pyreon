/**
 * Every prop of the components of a calendar follows a value that changes after mount: the page then looks like a page
 * mounted with the new value, written as JSX (through the real compiler) and with `h()` (`@pyreon/test-utils/follows`).
 */
import { setLocale, setTimeZone } from '@pyreon/ambient'
import { h } from '@pyreon/core'
import type { Props } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { queryAll } from '@pyreon/test-utils'
import { type Act, type Sample, type Samples, follows, followsActs, summary } from '@pyreon/test-utils/follows'
import { beforeEach, expect, it } from 'vitest'
import { AgendaView, Calendar, CalendarToolbar, DayPopover, DayView, MonthView, TimeGridView, TimelineView, WeekView, YearView } from '../components'
import type { CalendarProps, CalendarToolbarProps, CalendarViewProps, MonthViewProps, TimelineViewProps, ViewProps, YearViewProps } from '../components'
import { createCalendar } from '../index'
import type { CalendarEvent, CalendarOptions, ViewName } from '../index'

beforeEach(() => {
  setLocale('en-GB')
  setTimeZone('Europe/Prague')
  called.length = 0
})

const DAY = '2026-11-18'
const events = ['09', '10', '11', '12', '13'].map((hour, i) => ({ id: `e${i}`, title: `Event ${i}`, start: `${DAY}T${hour}:00`, end: `${DAY}T${hour}:30`, resourceId: 'r1' })) as unknown as CalendarEvent[]
const rooms = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `r${i + 1}`, title: `Room ${i + 1}` }))

/** One calendar for a sweep: each mount of it starts from the same page, because no sample moves it. */
const calendarOn = (view: ViewName, count = 2, options: Partial<CalendarOptions> = {}) =>
  createCalendar({ events: () => events, date: DAY, view, resources: () => rooms(count), monthCapacity: 2, now: () => Date.UTC(2026, 10, 18, 8), ...options })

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

const calendar = 'read once: the test below, for every view'
const names = ['one', 'two'] as const
const word = (text: string) => () => text
const slot: Sample = { values: [word('one'), word('two')] }
const inMonth = 'drawn in the month only'
const slots: Samples<ViewProps> = { calendar, class: names, renderEvent: slot, renderDay: slot, renderMore: slot }
const inTime: Samples<ViewProps> = { ...slots, renderDay: inMonth, renderMore: inMonth }
const onMore: Sample = { values: [calls('one'), calls('two')], probe: press('.pcal-more') }

const sweep = async <P>(component: unknown, view: ViewName, samples: Samples<P>): Promise<string[]> => summary(await follows<P>(component, samples, { props: { calendar: calendarOn(view) } }))

const VIEWS = { month: MonthView, week: TimeGridView, agenda: AgendaView, year: YearView, timeline: TimelineView } as const

it.each(Object.entries(VIEWS) as [keyof typeof VIEWS, (typeof VIEWS)[keyof typeof VIEWS]][])('reads its calendar once, and so does everything in it: %s', async (view, View) => {
  const first = calendarOn(view, 2, { onEventClick: calls('first') })
  const other = calendarOn(view, 3, { onEventClick: calls('other'), date: '2027-02-03' })
  // What is drawn after the change belongs to the first calendar too: a new view, new rows, and what a click on them calls.
  const go = (root: HTMLElement) => {
    first.goTo('2026-10-01')
    first.setView('agenda')
    first.setView(view)
    first.goTo(DAY)
    called.length = 0
    for (const event of queryAll(root, '.pcal-event')) event.click()

    return called.join()
  }
  const samples: Partial<Samples<CalendarProps>> = { calendar: { once: [first, other], probe: go } }
  for (const Component of [Calendar, View]) expect(summary(await follows<CalendarProps>(Component, samples))).toEqual([])
})

it('<CalendarToolbar> reads its calendar once', async () => {
  const samples: Partial<Samples<CalendarToolbarProps>> = { calendar: { once: [calendarOn('month'), calendarOn('week')] } }
  expect(summary(await follows<CalendarToolbarProps>(CalendarToolbar, samples))).toEqual([])
})

it.each(Object.keys(VIEWS) as ViewName[])('shows what happens to its events and its dates: %s', async (view) => {
  const shown = (act: (calendar: ReturnType<typeof calendarOn>, list: (next: CalendarEvent[]) => void) => unknown): Act => {
    const list = signal(events)
    const own = calendarOn(view, 2, { events: () => list() })

    return { page: () => h(Calendar, { calendar: own }), act: () => act(own, (next) => list.set(next)) }
  }
  const [first, ...rest] = events as [CalendarEvent, ...CalendarEvent[]]
  const acts: Record<string, Act> = {
    'an event leaves': shown((_, set) => set(rest.slice(1))),
    'the next dates': shown((own) => own.next()),
    'another view': shown((own) => own.setView(view === 'month' ? 'week' : 'month')),
  }
  // Only the month marks the day, and the year counts its events and shows none.
  if (view === 'month') acts['a day is chosen'] = shown((own) => own.selectDay('2026-11-19'))
  if (view !== 'year') acts['an event has another title'] = shown((_, set) => set([{ ...first, title: 'New' } as CalendarEvent, ...rest]))
  expect(await followsActs(acts)).toEqual([])
})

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

// The page looks the same when a button is made again, but somebody who uses the keyboard starts from the top of the page.
it.each(['toolbar', 'views', 'the same views'])('the toolbar keeps its buttons and the focus while the answer stays the same: %s', (name) => {
  const own = calendarOn('month')
  const isYear = () => own.view() === 'year'
  const list: readonly ViewName[] = ['month', 'week', 'year']
  const cases: Record<string, CalendarProps> = {
    toolbar: {
      calendar: own,
      get toolbar() {
        return !isYear()
      },
    },
    views: {
      calendar: own,
      get views() {
        return isYear() ? list : list.slice(0, 2)
      },
    },
    'the same views': {
      calendar: own,
      get views() {
        return isYear() ? list : [...list]
      },
    },
  }
  const root = document.body.appendChild(document.createElement('div'))
  const end = mount(h(Calendar, cases[name] as CalendarProps & Props), root)
  const buttons = () => queryAll<HTMLButtonElement>(root, '.pcal-toolbar button')
  const before = buttons()
  const week = root.querySelector<HTMLButtonElement>('[data-view="week"].pcal-view')!
  week.focus()
  week.click()
  expect(buttons()).toEqual(before)
  expect(document.activeElement).toBe(week)
  // it still follows
  own.setView('year')
  expect(buttons()).toHaveLength(name === 'toolbar' ? 0 : 6)
  end()
  root.remove()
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

it('<TimeGridView>', async () => {
  expect(await sweep(TimeGridView, 'week', inTime)).toEqual([])
})

const grid: Samples<CalendarViewProps> = { ...inTime, onMore: inMonth }

it('<WeekView>', async () => {
  expect(await sweep(WeekView, 'week', grid)).toEqual([])
})

it('<DayView>', async () => {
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
