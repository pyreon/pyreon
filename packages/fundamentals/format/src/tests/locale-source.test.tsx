/**
 * format follows the one locale source (`provideLocaleSource` in `@pyreon/core`): a package that owns the locale
 * (i18n, zero's routing) provides it, and `<DateTime>`, `<Num>` and the formatters follow a switch with no bridge code.
 * The server half: interleaved requests each providing their own source never cross.
 */
import type { VNodeChild } from '@pyreon/core'
import { h, provideLocaleSource } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { DateTime, Num } from '../components'
import { formatNumber } from '../index'
import { resetLocaleState } from '../locale'

afterEach(() => resetLocaleState())

const at = Date.UTC(2026, 11, 24, 23, 30)

it('<DateTime>, <Num> and formatNumber follow a provided source, its zone, and a switch', () => {
  const lang = signal('en-US')
  const zone = signal('UTC')
  const Owner = (props: { children?: VNodeChild }) => {
    provideLocaleSource({ locale: lang, timeZone: zone, switchTo: (tag) => lang.set(tag) })
    return props.children as VNodeChild
  }
  const root = document.createElement('div')
  document.body.appendChild(root)
  const unmount = mount(
    h(Owner, null, h(DateTime, { value: at, kind: 'date', format: 'long' }), h(Num, { value: 1234.5 }), h('i', null, () => formatNumber(0.5))) as never,
    root,
  )
  const text = (): string => root.textContent ?? ''

  expect(text()).toBe(
    new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(at) + new Intl.NumberFormat('en-US').format(1234.5) + new Intl.NumberFormat('en-US').format(0.5),
  )
  lang.set('de')
  zone.set('Asia/Tokyo')
  expect(text()).toBe(
    new Intl.DateTimeFormat('de', { dateStyle: 'long', timeZone: 'Asia/Tokyo' }).format(at) + new Intl.NumberFormat('de').format(1234.5) + new Intl.NumberFormat('de').format(0.5),
  )
  unmount()
  root.remove()
})
