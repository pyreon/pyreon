// @vitest-environment happy-dom
/**
 * The documented way to load messages in a route loader: the locale comes from `ctx.path`. A loader runs before its
 * page and outside every component, so the ambient locale is not the page's.
 */
import { h } from '@pyreon/core'
import { formatNumber } from '@pyreon/format'
import { createI18n } from '@pyreon/i18n'
import {
  createRouter,
  type LoaderContext,
  preloadRoute,
  type RouteRecord,
  RouterProvider,
  RouterView,
  serializeLoaderData,
  hydrateLoaderData,
  setActiveRouter,
  useLoaderData,
} from '@pyreon/router'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractLocaleFromPath, routeLocale, useLocale } from '../i18n-routing'
import { _LocaleRoot, _registerI18nConfig } from '../internal'

const catalog: Record<string, { title: string }> = { en: { title: 'Shop' }, de: { title: 'Laden' } }

afterEach(() => {
  _registerI18nConfig(undefined)
  setActiveRouter(null)
})

/** One side (a server process or a browser): its own i18n instance and routes. */
function side() {
  const i18n = createI18n({ locale: routeLocale, messages: { en: {}, de: {} }, loader: async (locale) => catalog[locale]! })
  const Shop = () => h('h1', null, () => i18n.t('shop:title'))
  const loader = async ({ path }: LoaderContext) => {
    await Promise.resolve()
    await i18n.loadNamespace('shop', extractLocaleFromPath(path).locale)
  }
  const returning = async ({ path }: LoaderContext) => {
    const { locale } = extractLocaleFromPath(path)
    return { locale, shop: catalog[locale]! }
  }
  const Returned = () => {
    const data = useLoaderData<{ locale: string; shop: { title: string } }>()
    i18n.addMessages(data().locale, data().shop, 'shop')
    return h('h1', null, () => i18n.t('shop:title'))
  }
  const routes: RouteRecord[] = ['', '/de'].flatMap((prefix) => [
    { path: `${prefix}/start`, component: () => null },
    { path: `${prefix}/shop`, component: Shop, loader },
    { path: `${prefix}/returned`, component: Returned, loader: returning },
  ])

  return { i18n, router: (url: string) => createRouter({ routes, mode: 'history', url }) }
}

const app = (router: ReturnType<typeof createRouter>) =>
  h(RouterProvider, { router }, h(_LocaleRoot, null, h(RouterView, {})))

async function serve(url: string, server = side()) {
  const router = server.router(url)
  return runWithRequestContext(async () => {
    await preloadRoute(router, url)
    return { html: await renderToString(app(router)), data: JSON.parse(JSON.stringify(serializeLoaderData(router))) as unknown }
  })
}

describe('a loader that takes the locale from ctx.path', () => {
  it('loads the namespace of the page on the server, for concurrent requests of one instance', async () => {
    _registerI18nConfig({ locales: ['en', 'de'], defaultLocale: 'en' }, _LocaleRoot)
    const server = side()
    const pages = await Promise.all(['/de/shop', '/shop'].map((url) => serve(url, server)))
    expect(pages.map((p) => /<h1>([^<]*)/.exec(p.html.replace(/<!--.*?-->/g, ''))?.[1])).toEqual(['Laden', 'Shop'])
  })

  it('loads the namespace of the TARGET page on a client navigation', async () => {
    _registerI18nConfig({ locales: ['en', 'de'], defaultLocale: 'en' })
    const { i18n, router } = side()
    const r = router('/start')
    setActiveRouter(r as never)
    await r.push('/de/shop')
    expect(i18n.t('shop:title')).toBe('Laden')
  })

  it('in a browser, a loader that reads the ambient locale is warned about, and a component is not', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    _registerI18nConfig({ locales: ['en', 'de'], defaultLocale: 'en' }, _LocaleRoot)
    const Price = () => h('p', null, () => `${useLocale()} ${formatNumber(1.5)}`)
    const router = createRouter({
      mode: 'memory',
      url: '/start',
      routes: [
        { path: '/start', component: Price },
        { path: '/de/a', component: Price, loader: async function wrongTag() { return useLocale() } },
        { path: '/de/b', component: Price, loader: async function wrongPrice() { return formatNumber(1.5) } },
      ],
    })
    setActiveRouter(router as never)
    const el = document.createElement('div')
    const dispose = mount(app(router), el)
    for (const to of ['/de/a', '/de/b', '/start', '/de/a']) await router.push(to)
    expect(el.textContent).toBe('de 1,5')
    const locale = warn.mock.calls.map(([m]) => String(m)).filter((m) => m.includes('The locale was read'))
    expect(locale.map((m) => /wrongTag|wrongPrice/.exec(m)?.[0])).toEqual(['wrongTag', 'wrongPrice'])
    dispose()
    warn.mockRestore()
  })

  it('a component that a loader updates reads the locale of its own page, without a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    _registerI18nConfig({ locales: ['en', 'de'], defaultLocale: 'en' }, _LocaleRoot)
    const count = signal(0)
    const router = createRouter({
      mode: 'memory',
      url: '/start',
      routes: [
        { path: '/start', component: () => h('p', null, () => `${count()} ${useLocale()} ${formatNumber(1.5)}`) },
        { path: '/de/a', component: () => null, loader: async () => count.set(1) },
        { path: '/de/b', component: () => null, loader: async function wrongTag() { count.set(2); return useLocale() } },
      ],
    })
    setActiveRouter(router as never)
    const el = document.createElement('div')
    const dispose = mount(app(router), el)
    router.beforeEach(() => true)
    const reads = () => warn.mock.calls.map(([m]) => String(m)).filter((m) => m.includes('The locale was read'))
    await router.push('/de/a')
    expect(count()).toBe(1)
    expect(reads()).toEqual([])
    await router.push('/start')
    await router.push('/de/b')
    expect(reads().map((m) => m.includes('wrongTag')), "the loader's own read is still told").toEqual([true])
    dispose()
    warn.mockRestore()
  })

  it('returned messages reach the hydrating browser, which does not run the loader', async () => {
    _registerI18nConfig({ locales: ['en', 'de'], defaultLocale: 'en' }, _LocaleRoot)
    const { html, data } = await serve('/de/returned')
    const el = document.createElement('div')
    el.innerHTML = html
    const before = el.querySelector('h1')
    const router = side().router('/de/returned')
    setActiveRouter(router as never)
    hydrateLoaderData(router as never, data)
    const dispose = hydrateRoot(el, app(router))
    expect(el.querySelector('h1')).toBe(before)
    expect(el.querySelector('h1')?.textContent).toBe('Laden')
    dispose()
  })
})
