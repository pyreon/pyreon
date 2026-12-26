// @vitest-environment node
/**
 * `zero({ i18n })` wraps every page in `LocaleRoot`: it provides the routed
 * locale as the one locale source of `@pyreon/core` and writes
 * `<html lang dir>` from it. Rendered through the real SSR path
 * (RouterProvider + renderWithHead) and concurrently, as a server sees it.
 */
import { h, useLocaleSource, type VNodeChild } from '@pyreon/core'
import { formatNumber, locale as ambientLocale } from '@pyreon/format'
import { renderWithHead } from '@pyreon/head/ssr'
import { createRouter, preloadRoute, type RouteRecord, RouterProvider, RouterView } from '@pyreon/router'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractLocaleFromPath, useLocale } from '../i18n-routing'
import { _LocaleRoot, _registerI18nConfig } from '../internal'

const config = { locales: ['en', 'de', 'ar'], defaultLocale: 'en' }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Reads the source after an await, so concurrent renders interleave. */
const Page = (async () => {
  await sleep(5)
  const source = useLocaleSource()

  return h('p', null, source?.locale?.())
}) as unknown as () => VNodeChild

const routes = ['/', '/about', '/de', '/de/about', '/ar', '/ar/about', '/xx/about'].map((path) => ({
  path,
  component: Page,
}))

async function render(path: string) {
  const router = createRouter({ routes, mode: 'history', url: path })
  await router.isReady()

  return runWithRequestContext(() =>
    renderWithHead(h(RouterProvider, { router }, h(_LocaleRoot, null, h(RouterView, {})))),
  )
}

afterEach(() => _registerI18nConfig(undefined))

describe('LocaleRoot', () => {
  it('provides the routed locale and writes <html lang dir>, per request', async () => {
    _registerI18nConfig(config, _LocaleRoot)
    const results = await Promise.all(['/ar/about', '/de/about', '/about'].map(render))
    expect(results.map((r) => [r.htmlAttrs, r.html.match(/<p>([^<]*)<\/p>/)?.[1]])).toEqual([
      [{ lang: 'ar', dir: 'rtl' }, 'ar'],
      [{ lang: 'de', dir: 'ltr' }, 'de'],
      [{ lang: 'en', dir: 'ltr' }, 'en'],
    ])
  })

  it('<html lang> is the canonical tag every reader of the source gets', async () => {
    _registerI18nConfig({ locales: ['en', 'pt_BR'], defaultLocale: 'en' }, _LocaleRoot)
    const router = createRouter({ routes: [{ path: '/pt_BR/about', component: Page }], mode: 'history', url: '/pt_BR/about' })
    const { htmlAttrs, html } = await runWithRequestContext(() =>
      renderWithHead(h(RouterProvider, { router }, h(_LocaleRoot, null, h(RouterView, {})))),
    )
    expect(htmlAttrs).toEqual({ lang: 'pt-BR', dir: 'ltr' })
    expect(html).toContain('<p>pt-BR</p>')
  })

  it('a loader that reads the ambient locale is warned about once, however many requests run it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    _registerI18nConfig(config, _LocaleRoot)
    const loaders: RouteRecord[] = [
      { path: '/de/a', component: Page, gcTime: 0, loader: async function loaderA() { return useLocale() } },
      { path: '/de/b', component: Page, gcTime: 0, loader: async function loaderB() { await sleep(1); return useLocale() } },
    ]
    for (const url of ['/de/a', '/de/b', '/de/a', '/de/b', '/de/a', '/de/b']) {
      await runWithRequestContext(() => preloadRoute(createRouter({ routes: loaders, mode: 'history', url }), url))
    }
    const messages = warn.mock.calls.map(([m]) => String(m))
    expect(messages.map((m) => /loader[AB]/.exec(m)?.[0])).toEqual(['loaderA', 'loaderB'])
    expect(messages.every((m) => m.includes('extractLocaleFromPath(ctx.path)'))).toBe(true)
    warn.mockRestore()
  })

  it('one place is warned about once, also when another timer ends together with the one the loader waits for', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    _registerI18nConfig(config, _LocaleRoot)
    let isCrowded = false
    const loader = async function loadLater() {
      const woken = sleep(1)
      if (isCrowded) {
        // Node goes on with the loader between these two timers, with frames of its own in the stack.
        setTimeout(() => {}, 1)
        for (const end = performance.now() + 5; performance.now() < end; );
      }
      await woken

      return useLocale()
    }
    for (isCrowded of [false, true, false]) {
      const router = createRouter({ routes: [{ path: '/de/a', component: Page, gcTime: 0, loader }], mode: 'history', url: '/de/a' })
      await runWithRequestContext(() => preloadRoute(router, '/de/a'))
    }
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('formatNumber() and locale() in a loader warn as well, also before anything rendered', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    _registerI18nConfig(config, _LocaleRoot)
    const loaders: RouteRecord[] = [
      { path: '/de/a', component: Page, loader: async function loadPrice() { await sleep(1); return formatNumber(1234.5) } },
      { path: '/de/b', component: Page, loader: async function loadTag() { return ambientLocale() } },
      { path: '/de/c', component: Page, loader: async ({ path }) => formatNumber(1234.5, { locale: extractLocaleFromPath(path).locale }) },
    ]
    for (const url of ['/de/a', '/de/b', '/de/c', '/de/a']) {
      await runWithRequestContext(() => preloadRoute(createRouter({ routes: loaders, mode: 'history', url }), url))
    }
    expect(warn.mock.calls.map(([m]) => /loadPrice|loadTag|$/.exec(String(m))?.[0])).toEqual(['loadPrice', 'loadTag'])
    warn.mockClear()
    // Below the provider nothing is reported.
    await render('/de/about')
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('an unconfigured prefix never reaches <html lang>: it is the default locale', async () => {
    _registerI18nConfig(config, _LocaleRoot)
    const result = await render('/xx/about')
    expect(result.htmlAttrs).toEqual({ lang: 'en', dir: 'ltr' })
  })
})
