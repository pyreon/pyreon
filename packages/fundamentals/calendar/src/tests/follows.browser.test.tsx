import { mount } from '@pyreon/runtime-dom'
import { signal } from '@pyreon/reactivity'
import { describe, expect, it } from 'vitest'
import '../../styles.css'
import { Calendar } from '../components'
import type { CalendarProps } from '../components'
import { createCalendar } from '../index'
import type { CalendarEvent, CalendarOptions, Resource } from '../index'
import type { Calendar as CalendarState } from '../calendar-types'
import { NOW, ev } from './fixtures/calendar-page'

// A view keeps the elements of what stays on show, so each part of them has to follow a change. The check: a view that was
// on the page while something changed looks exactly like one that is drawn afterwards.

const sleep = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms))
const D = '2026-11-18'
const VIEWS = ['month', 'week', 'day', 'days', 'agenda', 'timeline'] as const
const [first, second, wide]: CalendarEvent[] = [ev('A', `${D}T09:00`, `${D}T12:00`, { resourceId: 'a' }), ev('B', `${D}T14:00`, `${D}T15:00`, { resourceId: 'a' }), ev('H', D, '2026-11-20', { resourceId: 'a' })]
const base = [first!, second!, wide!]
const others = [second!, wide!]

const rooms: Resource[] = [
  { id: 'a', title: 'Room A' },
  { id: 'b', title: 'Room B' },
]

const eventChanges: Record<string, CalendarEvent[]> = {
  title: [{ ...first!, title: 'Another title' }, ...others],
  colour: [{ ...first!, color: '#ff0000' }, ...others],
  'a later end': [{ ...first!, end: `${D}T13:00` }, ...others],
  'a much earlier end': [{ ...first!, end: `${D}T09:15` }, ...others],
  'an end on the next day': [{ ...first!, end: '2026-11-19T10:00' }, ...others],
  'one more beside it': [...base, ev('C', `${D}T08:30`, `${D}T11:00`, { resourceId: 'a' })],
  'one more all-day event': [...base, ev('C', '2026-11-17', '2026-11-19', { resourceId: 'a' })],
  'another resource': [{ ...first!, resourceId: 'b' }, ...others],
  'not editable': [{ ...first!, editable: false }, ...others],
  'move, but no resize': [{ ...first!, editable: { move: true, resize: false } }, ...others],
  repeats: [{ ...first!, recurrence: { every: 'day', start: `${D}T09:00`, count: 3 } as never }, ...others],
  'one less': others,
}

const draw = (options: Partial<CalendarOptions>, props: Partial<CalendarProps> = {}): { root: HTMLElement; calendar: CalendarState; end: () => void } => {
  const calendar = createCalendar({ events: () => base, date: D, now: () => NOW, editable: true, days: 3, resources: () => rooms, ...options })
  const root = document.body.appendChild(document.createElement('div'))
  root.style.inlineSize = '900px'
  const unmount = mount(<Calendar calendar={calendar as never} toolbar={false} {...props} />, root)

  return {
    root,
    calendar,
    end: () => {
      unmount()
      root.remove()
    },
  }
}

/** What a view shows: its markup without the framework's comments and the announcement of the last navigation, and where the events are. */
const shown = (root: HTMLElement): { html: string[]; places: string[] } => {
  const top = root.getBoundingClientRect().top
  const places = [...root.querySelectorAll<HTMLElement>('[data-key]')].map((el) => {
    const box = el.getBoundingClientRect()

    return `${el.dataset.key} ${[box.left, box.top - top, box.width, box.height].map(Math.round).join(' ')} ${getComputedStyle(el).borderInlineStartColor}`
  })
  const copy = root.cloneNode(true) as HTMLElement
  copy.querySelector('.pcal-live')?.remove()
  for (const el of copy.querySelectorAll('*')) {
    // the order of the attributes says nothing, and the tab stop stays where the keyboard was (tested below)
    const all = [...el.attributes].sort((a, b) => a.name.localeCompare(b.name))
    for (const a of all) el.removeAttribute(a.name)
    for (const a of all) if (a.name !== 'tabindex') el.setAttribute(a.name, a.value)
  }
  const html = copy.innerHTML.replace(/<!--.*?-->/g, '').replace(/></g, '>\n<').split('\n')

  return { html, places: places.sort() }
}

/** The first lines that differ, so a failure names the part that stayed behind. */
const differences = (now: string[], want: string[]): string[] =>
  Array.from({ length: Math.max(now.length, want.length) }, (_, i) => i)
    .filter((i) => now[i] !== want[i])
    .slice(0, 6)
    .map((i) => `stayed: ${now[i]}\nshould: ${want[i]}`)

/** Change something while a view is on the page, then compare it with one that is drawn after the change. */
async function compare(live: ReturnType<typeof draw>, change: () => void, drawn: () => ReturnType<typeof draw>): Promise<void> {
  await sleep()
  change()
  await sleep()
  const now = shown(live.root)
  live.end()
  const fresh = drawn()
  await sleep()
  const want = shown(fresh.root)
  fresh.end()
  expect(want.html.length).toBeGreaterThan(5)
  expect(differences(now.places, want.places)).toEqual([])
  expect(differences(now.html, want.html)).toEqual([])
}

describe.each(VIEWS)('%s: what is on the page follows the events', (view) => {
  it.each(Object.keys(eventChanges))('%s', async (name) => {
    const list = signal(base)
    await compare(
      draw({ view, events: () => list() }),
      () => list.set(eventChanges[name]!),
      () => draw({ view, events: () => eventChanges[name]! }),
    )
  })

  it.each([
    ['its title', eventChanges.title!],
    ['its own data', [{ ...first!, meta: { guest: 'Ada', arrived: true } }, ...others]],
  ])('what the app draws in an event: %s', async (_name, changed) => {
    const renderEvent: CalendarProps['renderEvent'] = (c) => (
      <b title={c.label}>
        {c.occurrence.title} {JSON.stringify(c.occurrence.event.meta ?? 'nobody')} {c.continuesBefore ? '<' : '-'}
        {c.continuesAfter ? '>' : '-'}
      </b>
    )
    const list = signal(base)
    await compare(
      draw({ view, events: () => list() }, { renderEvent }),
      () => list.set(changed),
      () => draw({ view, events: () => changed }, { renderEvent }),
    )
  })
})

describe.each([...VIEWS, 'year'] as const)('%s: what is on the page follows the calendar', (view) => {
  it.each([
    ['the next day', '2026-11-19'],
    ['the day before', '2026-11-17'],
    ['the next month, which shares a week', '2026-12-01'],
  ])('%s', async (_name, to) => {
    const list = [...base, ev('L', '2026-11-30', '2026-12-03', { resourceId: 'a' }), ev('M', '2026-12-01T10:00', '2026-12-01T11:00', { resourceId: 'b' })]
    const live = draw({ view, events: () => list })
    await compare(
      live,
      () => live.calendar.goTo(to as never),
      () => draw({ view, events: () => list, date: to as never }),
    )
  })

  // Arabic has digits of its own and a week that starts on Saturday.
  it.each(['de-DE', 'ar-EG'])('the language: %s', async (to) => {
    const locale = signal('en-GB')
    await compare(
      draw({ view, locale: () => locale() }),
      () => locale.set(to),
      () => draw({ view, locale: () => to }),
    )
  })

  it('the time zone', async () => {
    const timeZone = signal('Europe/Prague')
    const list = [ev('Z', Date.UTC(2026, 10, 18, 8) as never, Date.UTC(2026, 10, 18, 10) as never, { resourceId: 'a' }), wide!]
    await compare(
      draw({ view, events: () => list, timeZone: () => timeZone() }),
      () => timeZone.set('Asia/Tokyo'),
      () => draw({ view, events: () => list, timeZone: () => 'Asia/Tokyo' }),
    )
  })

  it('the resources', async () => {
    const list = signal(rooms)
    const renamed = [{ id: 'b', title: 'Room B' }, { id: 'a', title: 'The big room' }]
    await compare(
      draw({ view, resources: () => list() }),
      () => list.set(renamed),
      () => draw({ view, resources: () => renamed }),
    )
  })
})

describe('the "+N more" list follows the events of its day', () => {
  it.each(['title', 'colour', 'one more beside it', 'one less'])('%s', async (name) => {
    const open = async (): Promise<ReturnType<typeof draw>> => {
      const view = draw({ view: 'month', events: () => list(), monthCapacity: 1 })
      view.root.querySelector<HTMLButtonElement>(`[data-date="${D}"] .pcal-more`)!.click()
      await sleep()

      return view
    }
    const items = (root: HTMLElement): string[] => [...root.querySelectorAll<HTMLElement>('.pcal-popover-event')].map((el) => `${el.textContent} ${el.getAttribute('aria-label')} ${getComputedStyle(el).borderInlineStartColor}`)
    const more = ev('D', `${D}T17:00`, `${D}T18:00`)
    const list = signal([...base, more])
    const live = await open()
    list.set([...eventChanges[name]!, more])
    await sleep()
    const now = items(live.root)
    live.end()
    const fresh = await open()
    expect(items(fresh.root).length).toBeGreaterThan(2)
    expect(now).toEqual(items(fresh.root))
    fresh.end()
  })
})

describe('Tab reaches one cell of the grid', () => {
  const stops = (root: HTMLElement): (string | undefined)[] => [...root.querySelectorAll<HTMLElement>('[role="gridcell"][tabindex="0"]')].map((el) => [el.dataset.date, el.dataset.minute].filter((x) => x !== undefined).join(' '))

  it.each([
    ['month', '2026-11-18', '2026-12-18'],
    ['week', '2026-11-18 0', '2026-11-25 0'],
    ['day', '2026-11-18 0', '2026-11-19 0'],
    ['days', '2026-11-18 0', '2026-11-21 0'],
    ['year', '2026-11-18', '2027-11-18'],
    ['timeline', '2026-11-18', '2026-11-21'],
  ] as const)('%s, also after going on', async (view, at, next) => {
    const { root, calendar, end } = draw({ view })
    expect(stops(root)).toEqual([at])
    calendar.next()
    await sleep()
    expect(stops(root)).toEqual([next])
    calendar.previous()
    await sleep()
    expect(stops(root)).toEqual([at])
    end()
  })

  it.each([
    ['week', '2026-11-18 480'],
    ['day', '2026-11-18 480'],
    ['days', '2026-11-18 480'],
    ['timeline', '2026-11-18'],
  ] as const)('%s with opening hours: a cell that is there', async (view, at) => {
    const { root, end } = draw({ view, dayStart: '08:00', dayEnd: '18:00' })
    expect(stops(root)).toEqual([at])
    end()
  })
})
