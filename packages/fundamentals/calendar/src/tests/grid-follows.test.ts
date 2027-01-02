/**
 * `<WeekView>` and `<DayView>` are the time grid under another name, and `<Calendar>` hands its render props to the view
 * it shows: what an app gives them reaches the view as it would directly, also a value that changes later.
 */
import { setLocale, setTimeZone } from '@pyreon/ambient'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { beforeEach, expect, it, onTestFinished } from 'vitest'
import { Calendar, DayView, TimeGridView, WeekView } from '../components'
import { createCalendar } from '../index'
import type { CalendarEvent } from '../index'

beforeEach(() => {
  setLocale('en-GB')
  setTimeZone('Europe/Prague')
})

const event = (id: string, day: string) => ({ id, title: id, start: `${day}T10:00`, end: `${day}T11:00` }) as unknown as CalendarEvent

it.each([
  ['TimeGridView', TimeGridView, 'week'],
  ['WeekView', WeekView, 'week'],
  ['DayView', DayView, 'day'],
] as const)('<%s> draws the events of the next page with the renderEvent it has then', async (_name, View, view) => {
  const events = [event('first', '2026-11-18'), event('next day', '2026-11-19'), event('next week', '2026-11-25')]
  const calendar = createCalendar({ events: () => events, date: '2026-11-18', view })
  const word = signal('one')
  const props = Object.defineProperty({ calendar }, 'renderEvent', {
    get: () => {
      const now = word()

      return () => now
    },
    enumerable: true,
  })
  const root = document.body.appendChild(document.createElement('div'))
  const end = mount(h(View, props), root)
  const shown = () => [...root.querySelectorAll('.pcal-event')].map((el) => el.textContent?.trim())
  expect(new Set(shown())).toEqual(new Set(['one']))
  word.set('two')
  calendar.next()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(new Set(shown())).toEqual(new Set(['two']))
  end()
  root.remove()
})

/** `<Calendar>` with props of which each follows a signal, and its element. */
const show = (calendar: unknown, live: Record<string, () => unknown>) => {
  const props = Object.defineProperties({ calendar }, Object.fromEntries(Object.entries(live).map(([name, get]) => [name, { get, enumerable: true }])))
  const root = document.body.appendChild(document.createElement('div'))
  const end = mount(h(Calendar, props as never), root)
  onTestFinished(() => {
    end()
    root.remove()
  })

  return root
}

it.each(['month', 'week', 'agenda', 'timeline'] as const)('<Calendar>, %s: what is on the page is drawn again with the new render props', async (view) => {
  const events = ['a', 'b', 'c', 'd'].map((id) => ({ ...event(id, '2026-11-18'), resourceId: 'room' }))
  const calendar = createCalendar({ events: () => events, resources: () => [{ id: 'room', title: 'Room' }], date: '2026-11-18', view, monthCapacity: 2 })
  const word = signal('one')
  const says = () => {
    const now = word()

    return () => now
  }
  const root = show(calendar, { renderEvent: says, renderDay: says, renderMore: says })
  const shown = () => [...root.querySelectorAll('.pcal-event, .pcal-month .pcal-day-head, .pcal-more')].map((el) => el.textContent?.trim())
  const count = shown().length
  expect(count).toBeGreaterThan(1)
  expect(new Set(shown())).toEqual(new Set(['one']))
  const first = root.querySelector('.pcal-event')
  word.set('two')
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(shown()).toEqual(Array(count).fill('two'))
  expect(root.querySelector('.pcal-event')).toBe(first)
})

it('<Calendar> draws all the rows of a timeline when `windowed` says so, in the same grid', async () => {
  const resources = Array.from({ length: 40 }, (_, i) => ({ id: `r${i}`, title: `Room ${i}` }))
  const calendar = createCalendar({ events: () => [], resources: () => resources, date: '2026-11-18', view: 'timeline' })
  const windowed = signal<boolean | undefined>(true)
  const root = show(calendar, { windowed })
  const rows = () => root.querySelectorAll('.pcal-tl-row').length
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(rows()).toBeLessThan(40)
  const grid = root.querySelector('[role=grid]')
  windowed.set(undefined)
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(rows()).toBe(40)
  expect(root.querySelector('[role=grid]')).toBe(grid)
})

it('<Calendar> keeps the "+N more" button, and the focus on it, while other events come and go', async () => {
  const day = ['a', 'b', 'c', 'd'].map((id) => event(id, '2026-11-18'))
  const events = signal([...day, event('e', '2026-11-20')])
  const capacity = signal(2)
  const calendar = createCalendar({
    events: () => events(),
    date: '2026-11-18',
    view: 'month',
    get monthCapacity() {
      return capacity()
    },
  })
  const root = show(calendar, {})
  const button = root.querySelector<HTMLElement>('.pcal-more')!
  button.focus()

  const check = async (text: string, lane: string, focused: Element | null = button) => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(root.querySelector('.pcal-more')).toBe(button)
    expect(document.activeElement).toBe(focused)
    expect([button.textContent?.trim(), button.style.getPropertyValue('--pyreon-calendar-lane').trim()]).toEqual([text, lane])
  }
  await check('2 more', '2')
  events.set(day)
  await check('2 more', '2')
  events.set([...day, event('f', '2026-11-18')])
  await check('3 more', '2')
  // Another number of lanes is another month: there the focus goes to the cell of the cursor, as it does on each page.
  capacity.set(3)
  await check('2 more', '3', root.querySelector('[data-date="2026-11-18"]'))
  events.set([])
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(root.querySelector('.pcal-more')).toBe(null)
})
