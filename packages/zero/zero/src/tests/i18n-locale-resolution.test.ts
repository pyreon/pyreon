// @vitest-environment happy-dom
import { h } from '@pyreon/core'
import { createI18n, type I18nInstance } from '@pyreon/i18n'
import { effect } from '@pyreon/reactivity'
import { createRouter, RouterProvider, RouterView, setActiveRouter } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

/** With no router `switchLocale` loads the localized page; happy-dom cannot, so record the URL the browser would load. */
let loaded: string[] = []
beforeEach(() => {
  loaded = []
  vi.spyOn(window.location, 'assign').mockImplementation((url) => {
    loaded.push(String(url))
    window.history.replaceState(null, '', url)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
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

describe('extractLocaleFromPath with only a path (a route loader)', () => {
  it('uses the zero({ i18n }) config', () => {
    _registerI18nConfig({ locales: ['en', 'de', 'pt_BR'], defaultLocale: 'en' })
    expect(extractLocaleFromPath('/de/about')).toEqual({ locale: 'de', pathWithoutLocale: '/about' })
    expect(extractLocaleFromPath('/pt_br')).toEqual({ locale: 'pt_BR', pathWithoutLocale: '/' })
    expect(extractLocaleFromPath('/xx/about').locale).toBe('en')
    expect(extractLocaleFromPath('/de/about/').pathWithoutLocale, 'keeps the trailing slash').toBe('/about/')
  })

  it('without i18n routing it says how to fix it', () => {
    expect(() => extractLocaleFromPath('/de/about')).toThrow(/^\[Pyreon\] extractLocaleFromPath\(path\) needs i18n routing/)
  })

  it('is the target of the navigation while the previous page is on screen', async () => {
    _registerI18nConfig({ locales: ['en', 'de'], defaultLocale: 'en' })
    const seen: string[] = []
    const loader = async ({ path }: { path: string }) => {
      await Promise.resolve()
      seen.push(`${extractLocaleFromPath(path).locale} (on screen ${useLocale()})`)
    }
    const router = createRouter({ mode: 'memory', url: '/about', routes: [{ path: '/about', component: Page }, { path: '/de/about', component: Page, loader }] })
    setActiveRouter(router as never)
    await router.push('/de/about')
    expect(seen).toEqual(['de (on screen en)'])
  })
})

describe('switchLocale preserves query and hash', () => {
  const config: I18nRoutingConfig = { locales: ['en', 'de'], defaultLocale: 'en' }

  it('without a router: loads the localized page, and does not reload the current one', async () => {
    _registerI18nConfig(config)
    window.history.replaceState(null, '', '/about?tab=2#top')
    await switchLocale('de')
    expect(loaded).toEqual(['/de/about?tab=2#top'])
    await switchLocale('de')
    expect(loaded).toHaveLength(1)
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

  it('remembers the locale of the page it arrives at, also when the first page shows in the meantime', async () => {
    _registerI18nConfig(config)
    document.cookie = 'locale=; max-age=0; path=/'
    const slow = (ms: number) => () => new Promise((resolve) => setTimeout(resolve, ms))
    const router = createRouter({
      mode: 'memory',
      url: '/about',
      routes: [{ path: '/about', component: Page }, { path: '/de/about', component: Page, loader: slow(10) }],
    })
    setActiveRouter(router as never)
    const host = document.createElement('div')
    const switched = switchLocale('de')
    const leave = mount(h(RouterProvider, { router }, h(RouterView, null)), host)
    await slow(3)()
    expect([router.currentRoute().path, document.cookie]).toEqual(['/about', ''])
    await switched
    expect(document.cookie).toContain('locale=de')
    leave()
  })
})

describe('switchLocale keeps the trailing slash of the current page, whichever locale it is in', () => {
  const cases: Array<[from: string, tag: string, to: string]> = [
    ['/about/', 'de', '/de/about/'],
    ['/de/about/', 'cs', '/cs/about/'],
    ['/de/about/', 'en', '/about/'],
    ['/about', 'de', '/de/about'],
    ['/de/about', 'en', '/about'],
    ['/', 'de', '/de'],
    ['/de/', 'cs', '/cs/'],
    ['/de/', 'en', '/'],
    ['/de', 'en', '/'],
  ]
  it.each(cases)('%s in %s is %s', async (from, tag, to) => {
    _registerI18nConfig({ locales: ['en', 'de', 'cs'], defaultLocale: 'en' })
    window.history.replaceState(null, '', from)
    await switchLocale(tag)
    expect(loaded).toEqual([to])
  })

  it.each(['/de/about/', '/de/about', '/de/'])('switching to the locale already on %s loads nothing', async (from) => {
    _registerI18nConfig({ locales: ['en', 'de', 'cs'], defaultLocale: 'en' })
    window.history.replaceState(null, '', from)
    await switchLocale('de')
    expect(loaded).toEqual([])
  })
})

// Only a configured locale reaches the cookie or the navigation.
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

  it('rejects with a [Pyreon] error without i18n routing, writing nothing, and never throws from the call', async () => {
    captureCookies()
    const result = switchLocale('de')
    await expect(result).rejects.toThrow(/^\[Pyreon\] switchLocale\(\) needs i18n routing/)
    expect(cookies).toEqual([])
  })

  it.each(['fr', 'de; x=1', 'de\r\nx', '../de', '//example.com', ''])(
    'rejects %j: no cookie, no navigation',
    async (tag) => {
      _registerI18nConfig(config)
      captureCookies()
      window.history.replaceState(null, '', '/about')
      const result = switchLocale(tag)
      await expect(result).rejects.toThrow(/^\[Pyreon\] switchLocale\(.*not one of the configured locales/s)
      expect(cookies).toEqual([])
      expect(window.location.pathname).toBe('/about')
      expect(loaded).toEqual([])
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

  it('stores the choice only when the navigation arrived in that locale', async () => {
    _registerI18nConfig(config)
    captureCookies()
    let answer: boolean | string = false
    const router = createRouter({
      mode: 'memory',
      url: '/about',
      routes: ['/about', '/de/about', '/login', '/de/login'].map((path) => ({ path, component: Page })),
    })
    router.beforeEach((to) => (to.path === '/de/about' ? answer : true))
    setActiveRouter(router as never)

    await expect(switchLocale('de'), 'refused').resolves.toBeUndefined()
    expect([router.currentRoute().path, cookies]).toEqual(['/about', []])
    answer = '/login'
    await switchLocale('de')
    expect([router.currentRoute().path, cookies], 'redirected out of the locale').toEqual(['/login', []])
    await router.push('/about')
    answer = '/de/login'
    await switchLocale('de')
    expect(router.currentRoute().path).toBe('/de/login')
    expect(cookies).toEqual(['locale=de; path=/; max-age=31536000; SameSite=Lax'])
  })

  it.each([
    ['a page in the new locale', '/de', ['locale=de; path=/; max-age=31536000; SameSite=Lax']],
    ['a page in the old locale', '/', []],
  ])('a click while it is on its way: %s decides', async (_what, next, stored) => {
    _registerI18nConfig(config)
    captureCookies()
    let open = (): void => {}
    const router = createRouter({ mode: 'memory', url: '/about', routes })
    router.beforeEach((to) => (to.path === '/de/about' ? new Promise((r) => (open = () => r(true))) : true))
    setActiveRouter(router as never)
    const switched = switchLocale('de')
    await Promise.resolve()
    await router.push(next)
    open()
    await switched
    expect([router.currentRoute().path, cookies]).toEqual([next, stored])
    // Decided once: a later page does not store it.
    cookies.length = 0
    await router.push('/')
    await router.push('/de')
    expect(cookies).toEqual([])
  })

  it('stores nothing when the navigation fails', async () => {
    _registerI18nConfig(config)
    captureCookies()
    const router = createRouter({ mode: 'memory', url: '/about', routes, onError: () => undefined })
    router.push = (() => Promise.reject(new Error('offline'))) as typeof router.push
    setActiveRouter(router as never)
    await expect(switchLocale('de')).resolves.toBeUndefined()
    expect(cookies).toEqual([])
  })

  it('a current path that starts with two slashes stays a path on this site', async () => {
    _registerI18nConfig(config)
    captureCookies()
    // The new path starts with one slash.
    const router = createRouter({ routes: [{ path: '/:rest*', component: Page }], mode: 'memory', url: '//example.com/x' })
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

describe('routeLocale: the routed locale as a signal', () => {
  const config: I18nRoutingConfig = { locales: ['en', 'de', 'ar'], defaultLocale: 'en' }

  it('reads the URL locale; peek and _v agree', () => {
    _registerI18nConfig(config)
    window.history.replaceState(null, '', '/ar/about')
    expect([routeLocale(), routeLocale.peek(), (routeLocale as unknown as { _v: string })._v]).toEqual(['ar', 'ar', 'ar'])
    window.history.replaceState(null, '', '/about')
    expect(routeLocale()).toBe('en')
  })

  it('a navigation or a query change that keeps the locale re-runs no reader and calls no listener', async () => {
    _registerI18nConfig(config)
    const router = createRouter({
      mode: 'memory',
      url: '/de/about',
      routes: ['/about', '/de/about', '/de/other', '/ar/about'].map((path) => ({ path, component: Page })),
    })
    setActiveRouter(router as never)
    const ran: string[] = []
    const heard: string[] = []
    const reader = effect(() => {
      ran.push(routeLocale())
    })
    const stop = routeLocale.subscribe(() => heard.push(routeLocale()))
    await router.push('/de/other')
    await router.push('/de/other?q=1')
    await router.push('/de/about')
    expect([ran, heard]).toEqual([['de'], []])
    await router.push('/ar/about')
    await router.push('/about')
    expect([ran, heard]).toEqual([['de', 'ar', 'en'], ['ar', 'en']])
    stop()
    reader.dispose()
  })

  it('outlives the component that read it first', async () => {
    _registerI18nConfig(config)
    const router = createRouter({ mode: 'memory', url: '/de/about', routes })
    setActiveRouter(router as never)
    const First = () => {
      // In setup, so whatever the read creates would belong to this component.
      const locale = useLocale()
      return h('p', null, locale)
    }
    mount(h(First, null), document.createElement('div'))()
    await router.push('/about')
    expect(routeLocale()).toBe('en')
  })

  it('set and update switch the locale through switchLocale (unconfigured tags refused)', async () => {
    _registerI18nConfig(config)
    window.history.replaceState(null, '', '/about')
    routeLocale.set('de')
    await Promise.resolve()
    expect(window.location.pathname).toBe('/de/about')
    routeLocale.update((l) => (l === 'de' ? 'ar' : 'de'))
    await Promise.resolve()
    expect(window.location.pathname).toBe('/ar/about')
    expect(document.cookie).toMatch(/(^|; )locale=ar(;|$)/)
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
