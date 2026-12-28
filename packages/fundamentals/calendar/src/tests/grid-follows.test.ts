/**
 * `<WeekView>` and `<DayView>` are the time grid under another name: what an app gives them reaches the grid as it
 * would directly, also a value that changes later.
 */
import { setLocale, setTimeZone } from '@pyreon/ambient'
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { beforeEach, expect, it } from 'vitest'
import { DayView, TimeGridView, WeekView } from '../components'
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
  const end = mount(h(View as ComponentFn, props), root)
  const shown = () => [...root.querySelectorAll('.pcal-event')].map((el) => el.textContent?.trim())
  expect(new Set(shown())).toEqual(new Set(['one']))
  word.set('two')
  calendar.next()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(new Set(shown())).toEqual(new Set(['two']))
  end()
  root.remove()
})
