/** The calendar that `server.ts` renders and `views.browser.test.tsx` hydrates. */
import { h } from '@pyreon/core'
import { Calendar } from '../../components'
import { createCalendar } from '../../index'
import type { CalendarEvent } from '../../index'

export const NOW = Date.UTC(2026, 10, 18, 11, 0) // 12:00 in Prague

export const ev = (id: string, start: string, end: string, extra?: Partial<CalendarEvent>): CalendarEvent => ({
  id,
  title: id,
  start: start as never,
  end: end as never,
  ...extra,
})

export const base: CalendarEvent[] = [
  ev('Design review', '2026-11-18T14:00', '2026-11-18T15:00'),
  ev('Public holiday', '2026-11-17', '2026-11-18'),
  ev('Conference', '2026-11-16', '2026-11-19'),
]

export function calendarPage(view: 'month' | 'week') {
  const calendar = createCalendar({
    events: () => base,
    date: '2026-11-18',
    now: () => NOW,
    view,
    timeZone: () => 'Europe/Prague',
    locale: () => 'en-GB',
  })

  return { calendar, page: h(Calendar, { calendar }) }
}
