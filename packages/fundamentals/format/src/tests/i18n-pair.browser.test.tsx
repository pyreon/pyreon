// Real Chromium: i18n + format in an rtl locale. The server-shaped markup is produced by a client mount into a detached
// element (renderToString cannot run in the page), then a fresh app hydrates it. Translation, direction and the
// formatted number come from the one locale source, so the hydrating client renders exactly the server's text, then a
// switch moves all of them together.
import { h } from '@pyreon/core'
import { createI18n, I18nProvider } from '@pyreon/i18n'
import { hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { Num } from '../components'
import { resetLocaleState } from '../locale'

const messages = { ar: { total: 'المجموع' }, en: { total: 'Total' } }

function app(i18n: ReturnType<typeof createI18n>) {
  return h(I18nProvider, { value: i18n }, h('p', { dir: () => i18n.dir() }, () => i18n.t('total'), ' ', h(Num, { value: 1234.5 })))
}

afterEach(() => resetLocaleState())

it('ar: dir=rtl, Arabic digits from the provided locale, no hydration mismatch, then one switch moves all', () => {
  const scratch = document.createElement('div')
  document.body.appendChild(scratch)
  const unmountServer = mount(app(createI18n({ locale: 'ar', messages })) as never, scratch)
  const markup = scratch.innerHTML
  unmountServer()
  scratch.remove()

  expect(markup).toContain('dir="rtl"')
  expect(markup).toContain(new Intl.NumberFormat('ar').format(1234.5))

  const el = document.createElement('div')
  document.body.appendChild(el)
  el.innerHTML = markup
  const mismatches: string[] = []
  const off = onHydrationMismatch((info) => mismatches.push(JSON.stringify(info)))
  const i18n = createI18n({ locale: 'ar', messages })
  const cleanup = hydrateRoot(el, app(i18n) as never)
  off()

  expect(mismatches, 'hydration mismatches').toEqual([])
  const p = el.querySelector('p')
  expect(p?.getAttribute('dir')).toBe('rtl')
  expect(p?.textContent).toBe(`المجموع ${new Intl.NumberFormat('ar').format(1234.5)}`)

  i18n.locale.set('en')
  expect(p?.getAttribute('dir')).toBe('ltr')
  expect(p?.textContent).toBe(`Total ${new Intl.NumberFormat('en').format(1234.5)}`)
  cleanup()
  el.remove()
})
