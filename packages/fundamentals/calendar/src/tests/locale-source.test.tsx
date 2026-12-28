/**
 * calendar follows the one locale source (`provideLocaleSource` in `@pyreon/core`) through `@pyreon/ambient`: a
 * package that owns the locale (i18n, zero's routing) provides it, and the calendar's title, week start and zone follow
 * a switch with no bridge code. Without a source the calendar keeps the ambient default (the existing suites).
 */
import type { VNodeChild } from '@pyreon/core'
import { h, provideLocaleSource } from '@pyreon/core'
import { resetLocaleState } from '@pyreon/ambient/testing'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { createCalendar } from '../index'
import type { Calendar } from '../index'

afterEach(() => resetLocaleState())

it('title, week start and zone follow a provided source and its switch', () => {
  const lang = signal('en-US')
  const zone = signal('UTC')
  let cal: Calendar<unknown> | undefined
  const Owner = (props: { children?: VNodeChild }) => {
    provideLocaleSource({ locale: lang, timeZone: zone })
    return props.children as VNodeChild
  }
  const View = () => {
    cal = createCalendar({ events: () => [], date: '2026-11-18', now: () => Date.UTC(2026, 10, 18, 23, 30) })
    return h('p', null, () => `${cal?.title()}|${cal?.todayDate()}`)
  }
  const root = document.createElement('div')
  document.body.appendChild(root)
  const unmount = mount(h(Owner, null, h(View, null)) as never, root)

  expect(root.textContent).toBe('November 2026|2026-11-18')
  expect(cal?.range().start).toBe('2026-11-01') // en-US weeks start on Sunday
  lang.set('de')
  zone.set('Asia/Tokyo')
  expect(root.textContent).toBe('November 2026|2026-11-19')
  // Read from here, outside every component scope (as an event handler would): the calendar captured the source at
  // creation, so its range still follows it.
  expect(cal?.range().start).toBe('2026-10-26') // de weeks start on Monday
  unmount()
  root.remove()
})

it('a malformed tag or an unknown zone in the source does not throw: the calendar renders with en and UTC', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  let text = ''
  const View = () => {
    const cal = createCalendar({ events: () => [], date: '2026-11-18', now: () => Date.UTC(2026, 10, 18, 23, 30) })
    text = `${cal.title()}|${cal.todayDate()}|${cal.messages().today}`
    return h('p', null, text)
  }
  const Owner = () => {
    provideLocaleSource({ locale: () => '', timeZone: () => 'Mars/Phobos' })
    return h(View, null)
  }
  const root = document.createElement('div')
  const unmount = mount(h(Owner, null) as never, root)

  expect(text).toBe('November 2026|2026-11-18|Today')
  unmount()
  warn.mockRestore()
})
