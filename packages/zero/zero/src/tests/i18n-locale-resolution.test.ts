// @vitest-environment happy-dom
import { h } from '@pyreon/core'
import { createI18n, type I18nInstance } from '@pyreon/i18n'
import { effect } from '@pyreon/reactivity'
import { createRouter, RouterProvider, RouterView, setActiveRouter } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { _registerI18nConfig } from '../internal'
import {
  detectLocaleFromHeader,
  extractLocaleFromPath,
  localeSignal,
  routeLocale,
  switchLocale,
  useLocale,
  type I18nRoutingConfig,
} from '../i18n-routing'

const Page = () => h('div', null, 'page')

const routes = [
  { path: '/', component: Page },
  { path: '/about', component: Page },
  { path: '/de', component: Page },
  { path: '/de/about', component: Page },
  { path: '/en-US/about', component: Page },
]

afterEach(() => {
  _registerI18nConfig(undefined)
  setActiveRouter(null)
  localeSignal.set('en')
  window.history.replaceState(null, '', '/')
})

describe('region locales round-trip', () => {
  const locales = ['en', 'en-US', 'pt-BR']

  it('a lowercased URL segment resolves to the configured spelling', () => {
    expect(extractLocaleFromPath('/en-us/about', locales, 'en')).toEqual({
      locale: 'en-US',
      pathWithoutLocale: '/about',
    })
    expect(extractLocaleFromPath('/PT-br', locales, 'en').locale).toBe('pt-BR')
  })

  it('Accept-Language matches a full region tag before the base language', () => {
    expect(detectLocaleFromHeader('pt-BR,en;q=0.5', locales, 'en')).toBe('pt-BR')
    expect(detectLocaleFromHeader('en-us', locales, 'en')).toBe('en-US')
    // base-language fallbacks in both directions
    expect(detectLocaleFromHeader('pt-PT', locales, 'en')).toBe('pt-BR')
    expect(detectLocaleFromHeader('de-AT', ['de', 'en'], 'en')).toBe('de')
  })
})

describe('useLocale without the dev middleware (production SSR / SSG / client)', () => {
  const config: I18nRoutingConfig = { locales: ['en', 'de'], defaultLocale: 'en' }

  it('derives the locale from the current route once the config is registered', async () => {
    _registerI18nConfig(config)
    const router = createRouter({ routes, mode: 'history', url: '/de/about' })
    setActiveRouter(router as never)
    expect(useLocale()).toBe('de')
  })

  it('falls back to location.pathname (minus base) when no router is active', () => {
    _registerI18nConfig(config)
    window.history.replaceState(null, '', '/de/about')
    expect(useLocale()).toBe('de')
    window.history.replaceState(null, '', '/about')
    expect(useLocale()).toBe('en')
  })
})

describe('switchLocale preserves query and hash', () => {
  const config: I18nRoutingConfig = { locales: ['en', 'de'], defaultLocale: 'en' }

  it('without a router', async () => {
    _registerI18nConfig(config)
    window.history.replaceState(null, '', '/about?tab=2#top')
    await switchLocale('de')
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      '/de/about?tab=2#top',
    )
  })

  it('through the active router', async () => {
    _registerI18nConfig(config)
    window.history.replaceState(null, '', '/about?tab=2#top')
    const router = createRouter({ routes, mode: 'history', url: '/about?tab=2#top' })
    setActiveRouter(router as never)
    const pushed: string[] = []
    const original = router.push.bind(router)
    router.push = ((to: string) => {
      pushed.push(to)
      return original(to)
    }) as typeof router.push
    await switchLocale('de')
    expect(pushed).toEqual(['/de/about?tab=2#top'])
  })
})

// A locale tag reaches switchLocale from a <select>, a form field or a URL: untrusted. Only a configured locale may
// reach the cookie (no injected `; Domain=` / `; Path=` attribute, no cookie tossing) or the navigation.
describe('switchLocale writes only a configured locale', () => {
  const config: I18nRoutingConfig = { locales: ['en', 'de', 'pt-BR'], defaultLocale: 'en' }
  let cookies: string[]
  let restoreCookie: () => void

  /** Records every `document.cookie` write (an own property shadows the prototype's accessor). */
  function captureCookies(): void {
    cookies = []
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: () => cookies.join('; '),
      set: (value: string) => {
        cookies.push(value)
      },
    })
    restoreCookie = () => void delete (document as { cookie?: string }).cookie
  }

  afterEach(() => restoreCookie?.())

  it('throws a [Pyreon] error without i18n routing, writing nothing', () => {
    captureCookies()
    expect(() => switchLocale('de')).toThrow(/^\[Pyreon\] switchLocale\(\) needs i18n routing/)
    expect(cookies).toEqual([])
  })

  it.each(['fr', 'de; Domain=evil.example', 'de\r\nSet-Cookie: x=1', '../de', '//evil.example', ''])(
    'rejects %j: no cookie, no navigation',
    (tag) => {
      _registerI18nConfig(config)
      captureCookies()
      window.history.replaceState(null, '', '/about')
      expect(() => switchLocale(tag)).toThrow(/^\[Pyreon\] switchLocale\(.*not one of the configured locales/s)
      expect(cookies).toEqual([])
      expect(window.location.pathname).toBe('/about')
    },
  )

  it('writes the configured spelling with SameSite=Lax, case-insensitively', async () => {
    _registerI18nConfig(config)
    captureCookies()
    window.history.replaceState(null, '', '/about')
    await switchLocale('PT-br')
    expect(cookies).toEqual(['locale=pt-BR; path=/; max-age=31536000; SameSite=Lax'])
    expect(window.location.pathname).toBe('/pt-BR/about')
  })

  it('a current path that starts with two slashes stays a path on this site', async () => {
    _registerI18nConfig(config)
    captureCookies()
    // The router holds `//evil.example/x` as a path; kept as-is for the default locale it would be a
    // protocol-relative URL, a navigation off the site.
    const router = createRouter({ routes: [{ path: '/:rest*', component: Page }], mode: 'memory', url: '//evil.example/x' })
    setActiveRouter(router as never)
    const pushed: string[] = []
    router.push = ((to: string) => {
      pushed.push(to)
      return Promise.resolve()
    }) as typeof router.push
    await switchLocale('en')
    expect(pushed).toHaveLength(1)
    expect(pushed[0]).toMatch(/^\/[^/]/)
  })
})

describe('routeLocale: the routed locale as a locale source', () => {
  const config: I18nRoutingConfig = { locales: ['en', 'de', 'ar'], defaultLocale: 'en' }

  it('reads the URL locale and its direction', () => {
    _registerI18nConfig(config)
    window.history.replaceState(null, '', '/ar/about')
    expect(routeLocale.locale()).toBe('ar')
    expect(routeLocale.dir()).toBe('rtl')
    window.history.replaceState(null, '', '/about')
    expect([routeLocale.locale(), routeLocale.dir()]).toEqual(['en', 'ltr'])
  })
})

// The SSR / SSG recipe in @pyreon/i18n's README and docs seeds the instance from the URL: `createI18n({ locale:
// useLocale() })`. Under the default `prefix-except-default` strategy the ROOT layout is not duplicated per locale
// (`expandRoutesForLocales`), so `/about` and `/de/about` share its record and a client navigation between them keeps
// it MOUNTED: the seed is read once and the page stays in the old language. `useLocale()` returns a plain string, but
// it reads the router's current route, a tracked signal, so the recipe follows it with an effect.
describe('the SSR recipe: a root layout that stays mounted follows a locale navigation', () => {
  const config: I18nRoutingConfig = { locales: ['en', 'de'], defaultLocale: 'en' }

  async function navigate(follow: boolean) {
    _registerI18nConfig(config)
    let mounts = 0
    let i18n: I18nInstance | undefined
    const Layout = () => {
      mounts++
      const instance = createI18n({ locale: useLocale(), messages: { en: { hi: 'Hi' }, de: { hi: 'Hallo' } } })
      if (follow) effect(() => instance.locale.set(useLocale()))
      i18n = instance

      return h('div', null, h(RouterView, {}))
    }
    const Child = () => h('p', null, 'page')
    const router = createRouter({
      mode: 'history',
      url: '/about',
      routes: [{ path: '/', component: Layout, children: [{ path: '/about', component: Child }, { path: '/de/about', component: Child }] }],
    })
    setActiveRouter(router as never)
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
    const before = i18n!.locale()
    await router.push('/de/about')
    const result = { mounts, before, after: i18n!.locale(), text: i18n!.t('hi') }
    unmount()
    el.remove()

    return result
  }

  it('the layout is mounted once across /about → /de/about, so a seed alone stays on the old locale', async () => {
    expect(await navigate(false)).toEqual({ mounts: 1, before: 'en', after: 'en', text: 'Hi' })
  })

  it('effect(() => i18n.locale.set(useLocale())) follows the navigation', async () => {
    expect(await navigate(true)).toEqual({ mounts: 1, before: 'en', after: 'de', text: 'Hallo' })
  })

  it('an instance bound to routeLocale follows it with no effect, and switching it navigates', async () => {
    _registerI18nConfig(config)
    const i18n = createI18n({ locale: routeLocale, messages: { en: { hi: 'Hi' }, de: { hi: 'Hallo' } } })
    const Child = () => h('p', null, () => i18n.t('hi'))
    const router = createRouter({
      mode: 'history',
      url: '/about',
      routes: [{ path: '/about', component: Child }, { path: '/de/about', component: Child }],
    })
    setActiveRouter(router as never)
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
    await router.isReady()
    expect(el.textContent).toBe('Hi')
    await router.push('/de/about')
    expect([i18n.locale(), el.textContent]).toEqual(['de', 'Hallo'])
    i18n.locale.set('en')
    await new Promise((r) => setTimeout(r, 0))
    await router.isReady()
    expect(router.currentRoute().path).toBe('/about')
    expect([i18n.locale(), el.textContent]).toEqual(['en', 'Hi'])
    unmount()
    el.remove()
  })
})
