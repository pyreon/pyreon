// Real Chromium: an UNPROVIDED client root (an island, a component mounted outside the app's provider) hydrating markup
// a server rendered under a provided locale. The server writes that locale to `<html lang>` (zero's i18n routing does,
// and so does any app that sets `lang`), so the client root, which has no provider, reads the same locale from the page
// instead of `navigator.language`. `renderToString` cannot run in the page, so the server-shaped markup is produced by a
// client mount under the provider into a detached element, as the clock hydration suite does.
import type { VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { resetLocaleState } from '../locale'
import { locale, provideLocale } from '../index'

// A locale Chromium's navigator never reports here (the runner is en-US), so a fall-through to navigator is visible.
const SERVER_LOCALE = 'de-AT'
const date = new Date(Date.UTC(2026, 11, 24, 12))

const Label = () =>
  h('p', null, () => new Intl.DateTimeFormat(locale(), { dateStyle: 'full', timeZone: 'UTC' }).format(date))

function serverHtml(): string {
  const Root = (props: { children?: VNodeChild }) => {
    provideLocale(SERVER_LOCALE)
    return props.children as VNodeChild
  }
  const scratch = document.createElement('div')
  document.body.appendChild(scratch)
  const unmount = mount(h(Root, null, h(Label, null)) as never, scratch)
  const out = scratch.innerHTML
  unmount()
  scratch.remove()

  return out
}

function hydrate(markup: string): { text: string; mismatches: string[]; done: () => void } {
  const el = document.createElement('div')
  document.body.appendChild(el)
  el.innerHTML = markup
  const mismatches: string[] = []
  const off = onHydrationMismatch((info) => mismatches.push(JSON.stringify(info)))
  const cleanup = hydrateRoot(el, h(Label, null) as never)
  off()

  return {
    text: el.querySelector('p')?.textContent ?? '',
    mismatches,
    done: () => {
      cleanup()
      el.remove()
    },
  }
}

afterEach(() => {
  resetLocaleState()
  document.documentElement.removeAttribute('lang')
})

describe('an unprovided client root reads <html lang>, so it hydrates the server locale', () => {
  it('with <html lang> set to the server locale: no mismatch, the server text kept', () => {
    const markup = serverHtml()
    expect(markup).toContain('Dezember')
    document.documentElement.setAttribute('lang', SERVER_LOCALE)
    const result = hydrate(markup)

    expect(result.mismatches, 'hydration mismatches').toEqual([])
    expect(result.text).toContain('Dezember')
    result.done()
  })

  it('control: without <html lang> the root falls back to navigator.language and the text is not the server text', () => {
    expect(navigator.language.toLowerCase().startsWith('de')).toBe(false)
    const markup = serverHtml()
    const result = hydrate(markup)

    expect(result.mismatches.length > 0 || !result.text.includes('Dezember')).toBe(true)
    result.done()
  })
})
