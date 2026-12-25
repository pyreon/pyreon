// @vitest-environment node
/**
 * The pair on a server: a MODULE-LEVEL i18n instance (one per process) under `<I18nProvider>`, rendered for
 * concurrent requests in different locales. Each request's HTML has its own translation and its own formatted
 * numbers: the instance's locale is per request and the provider hands the formatters that request's locale.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { createI18n, I18nProvider } from '@pyreon/i18n'
import { renderToString } from '@pyreon/runtime-server'
import { Num } from '../components'
import { resetLocaleState } from '../locale'

afterEach(() => resetLocaleState())

const i18n = createI18n({ locale: 'en', messages: { en: { total: 'Total' }, de: { total: 'Summe' }, ar: { total: 'المجموع' } } })

// Reads after a delay, so the renders interleave: another request sets its locale in between.
async function Total(props: { delay: number }): Promise<VNodeChild> {
  await new Promise<void>((r) => setTimeout(r, props.delay))
  return h('p', { dir: i18n.dir() }, i18n.t('total'), ' ', h(Num, { value: 1234.5 }))
}

function Page(props: { tag: string; delay: number }) {
  // What a layout does per request with a tag it validated (zero's routed locale does this for you).
  i18n.locale.set(props.tag)
  return h(I18nProvider, { value: i18n }, h(Total as unknown as ComponentFn, { delay: props.delay }))
}

it('concurrent renders in en, de and ar each get their own words, numbers and direction', async () => {
  const runs: Array<[string, number]> = [['en', 12], ['de', 2], ['ar', 8], ['de', 0], ['en', 4]]
  // Without the hydration markers (`<!--$-->`), which sit between the words and the number.
  const pages = (await Promise.all(runs.map(([tag, delay]) => renderToString(h(Page, { tag, delay }))))).map((html) =>
    html.replace(/<!--[^>]*-->/g, ''),
  )
  const num = (loc: string) => new Intl.NumberFormat(loc).format(1234.5)
  expect(pages[0]).toContain(`Total ${num('en')}`)
  expect(pages[1]).toContain(`Summe ${num('de')}`)
  expect(pages[2]).toContain(`المجموع ${num('ar')}`)
  expect(pages[2]).toContain('dir="rtl"')
  expect(pages[3]).toContain(`Summe ${num('de')}`)
  expect(pages[4]).toContain(`Total ${num('en')}`)
  expect(pages[4]).toContain('dir="ltr"')
})
