// @vitest-environment node
/**
 * `zero({ i18n })` wraps every page in `LocaleRoot`: it provides the routed
 * locale as the one locale source of `@pyreon/core` and writes
 * `<html lang dir>` from it. Rendered through the real SSR path
 * (RouterProvider + renderWithHead) and concurrently, as a server sees it.
 */
import { h, useLocaleSource, type VNodeChild } from '@pyreon/core'
import { renderWithHead } from '@pyreon/head/ssr'
import { createRouter, RouterProvider, RouterView } from '@pyreon/router'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it } from 'vitest'
import { _LocaleRoot, _registerI18nConfig } from '../internal'

const config = { locales: ['en', 'de', 'ar'], defaultLocale: 'en' }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Reads the source after an await, so concurrent renders interleave. */
const Page = (async () => {
  await sleep(5)
  const source = useLocaleSource()

  return h('p', null, `${source?.locale?.()}|${source?.dir?.()}`)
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
      [{ lang: 'ar', dir: 'rtl' }, 'ar|rtl'],
      [{ lang: 'de', dir: 'ltr' }, 'de|ltr'],
      [{ lang: 'en', dir: 'ltr' }, 'en|ltr'],
    ])
  })

  it('an unconfigured prefix never reaches <html lang>: it is the default locale', async () => {
    _registerI18nConfig(config, _LocaleRoot)
    const result = await render('/xx/about')
    expect(result.htmlAttrs).toEqual({ lang: 'en', dir: 'ltr' })
  })
})
