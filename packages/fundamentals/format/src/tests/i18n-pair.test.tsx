/**
 * The pair: `@pyreon/i18n` + `@pyreon/format`, no zero. `<I18nProvider>` provides the one locale source, so a
 * `i18n.locale.set('de')` re-renders the translation, `<DateTime>`, `<Num>` and the formatters in one pass, with no
 * `provideLocale(() => i18n.locale())` bridge in the app.
 */
import { h } from '@pyreon/core'
import { createI18n, I18nProvider } from '@pyreon/i18n'
import { mount } from '@pyreon/runtime-dom'
import { DateTime, Num } from '../components'
import { formatNumber } from '../index'
import { resetLocaleState } from '../locale'

afterEach(() => resetLocaleState())

it('one switch moves translations, <DateTime>, <Num> and formatNumber together', () => {
  const i18n = createI18n({ locale: 'en-US', messages: { 'en-US': { total: 'Total' }, de: { total: 'Summe' } } })
  const at = Date.UTC(2026, 11, 24, 12)
  const root = document.createElement('div')
  document.body.appendChild(root)
  const unmount = mount(
    h(
      I18nProvider,
      { value: i18n },
      h('b', null, () => i18n.t('total')),
      h(DateTime, { value: at, kind: 'date', format: 'long', timeZone: 'UTC' }),
      h(Num, { value: 1234.5 }),
      h('i', null, () => formatNumber(0.25, { style: 'percent' })),
    ) as never,
    root,
  )
  const expected = (loc: string, word: string): string =>
    word +
    new Intl.DateTimeFormat(loc, { dateStyle: 'long', timeZone: 'UTC' }).format(at) +
    new Intl.NumberFormat(loc).format(1234.5) +
    new Intl.NumberFormat(loc, { style: 'percent' }).format(0.25)

  expect(root.textContent).toBe(expected('en-US', 'Total'))
  i18n.locale.set('de')
  expect(root.textContent).toBe(expected('de', 'Summe'))
  unmount()
  root.remove()
})
