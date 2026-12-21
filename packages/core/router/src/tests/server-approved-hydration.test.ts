/**
 * #5262: a page the server rendered after ITS run of the initial route's
 * guards approved it shows, and hydrates, while the browser's guards run.
 * The server says so in the loader-data blob (`__pyreonApproved`); without it
 * (a SPA, a page the server refused, an older server) nothing of the route is
 * exposed until the browser's guards approve (#5108). Real-Chromium node
 * identity: `@pyreon/server`'s `guarded-route-hydration.browser.test.ts`.
 */
import { hydrateLoaderData, serializeLoaderData } from '../loader'
import { preloadRoute } from '../server-loaders'
import { createRouter } from '../router'
import { lazyValidateSearch } from '../index'
import type { RouteRecord, RouterInstance } from '../types'

const Page = () => null
const later = <T>(value: T, ms = 30): Promise<T> => new Promise((r) => setTimeout(() => r(value), ms))

afterEach(() => {
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

/** The browser's router on `url`, hydrated from `blob` (as `startClient` does). */
function hydrated(routes: RouteRecord[], url: string, blob: Record<string, unknown>): RouterInstance {
  window.history.replaceState(null, '', url)
  const router = createRouter({ routes, mode: 'history' }) as unknown as RouterInstance
  hydrateLoaderData(router, blob)

  return router
}

describe('the server says it approved the route (serializeLoaderData)', () => {
  it('a guarded route the server approved: marked; an unguarded one: not', async () => {
    const routes: RouteRecord[] = [
      { path: '/a', component: Page, beforeEnter: () => true },
      { path: '/b', component: Page },
    ]
    const a = createRouter({ routes, url: '/a', mode: 'history' }) as unknown as RouterInstance
    await preloadRoute(a, '/a')
    expect(serializeLoaderData(a)).toEqual({ __pyreonApproved: true })
    const b = createRouter({ routes, url: '/b', mode: 'history' }) as unknown as RouterInstance
    await preloadRoute(b, '/b')
    expect(serializeLoaderData(b)).toEqual({})
  })

  it('a global guard counts; a refused route says nothing', async () => {
    const routes: RouteRecord[] = [{ path: '/a', component: Page }]
    const ok = createRouter({ routes, url: '/a', mode: 'history', beforeEach: [() => true] }) as unknown as RouterInstance
    await preloadRoute(ok, '/a')
    expect(serializeLoaderData(ok)).toEqual({ __pyreonApproved: true })
    const no = createRouter({ routes, url: '/a', mode: 'history', beforeEach: [() => false] }) as unknown as RouterInstance
    await preloadRoute(no, '/a')
    expect(serializeLoaderData(no)).toEqual({})
  })
})

describe('the browser hydrating a page the server approved', () => {
  it('the route is exposed at once; the guards still run; it stays when they approve', async () => {
    let decided = false
    const guard = vi.fn(() => later(true).then((v) => ((decided = true), v)))
    const routes: RouteRecord[] = [{ path: '/a', component: Page, meta: { title: 'A' }, beforeEnter: guard }]
    const router = hydrated(routes, '/a', { __pyreonApproved: true })
    expect(router._initialGate()).toBe(false)
    expect(router.currentRoute().matched.map((m) => m.component)).toEqual([Page])
    expect(router.currentRoute().meta.title).toBe('A')
    // Components load without waiting for the browser's guards.
    expect(await router.preloadComponents('/a')).toBe(true)
    expect(decided).toBe(false)
    expect(router._initialGate()).toBe(false)
    await later(null, 60)
    expect(decided).toBe(true)
    expect(guard).toHaveBeenCalledTimes(1)
    expect(router._initialGate()).toBe(false)
    expect(router.currentRoute().path).toBe('/a')
  })

  it('a browser guard that refuses: nothing of the route is exposed any more', async () => {
    const routes: RouteRecord[] = [{ path: '/a', component: Page, beforeEnter: () => false }]
    const router = hydrated(routes, '/a', { __pyreonApproved: true })
    expect(router._initialGate()).toBe(false)
    await later(null, 10)
    expect(router._initialGate()).toBe(true)
    expect(router.currentRoute().matched).toEqual([])
  })

  it('a browser guard that throws: shut, and the failure is reported', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const routes: RouteRecord[] = [
      {
        path: '/a',
        component: Page,
        beforeEnter: () => {
          throw new Error('browser guard failed')
        },
      },
    ]
    const router = hydrated(routes, '/a', { __pyreonApproved: true })
    await later(null, 10)
    expect(router._initialGate()).toBe(true)
    expect(error).toHaveBeenCalled()
  })

  it("a browser guard that redirects: the target replaces the server's page", async () => {
    const routes: RouteRecord[] = [
      { path: '/a', component: Page, beforeEnter: () => '/login' },
      { path: '/login', component: Page },
    ]
    const router = hydrated(routes, '/a', { __pyreonApproved: true })
    await later(null, 10)
    expect(router.currentRoute().path).toBe('/login')
    expect(router._initialGate()).toBe(false)
    expect(window.location.pathname).toBe('/login')
  })

  it('a lazy validateSearch that fails to load: shut, reported (the preparation step)', async () => {
    vi.useFakeTimers()
    try {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const validateSearch = lazyValidateSearch(() => Promise.reject(new Error('chunk failed')))
      const routes: RouteRecord[] = [{ path: '/a', component: Page, validateSearch }]
      const router = hydrated(routes, '/a', { __pyreonApproved: true })
      expect(router._initialGate()).toBe(false)
      // Past the loader's retries.
      await vi.advanceTimersByTimeAsync(10_000)
      expect(router._initialGate()).toBe(true)
      expect(error).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('without the mark nothing changes (#5108)', () => {
  it('a SPA or a page the server did not approve: nothing exposed until the browser approves', async () => {
    const routes: RouteRecord[] = [{ path: '/a', component: Page, beforeEnter: () => later(true) }]
    const router = hydrated(routes, '/a', {})
    expect(router._initialGate()).toBe(true)
    expect(router.currentRoute().matched).toEqual([])
    expect(await router.preloadComponents('/a')).toBe(true)
    expect(router._initialGate()).toBe(false)
  })

  it('a value other than true is not the mark', () => {
    const routes: RouteRecord[] = [{ path: '/a', component: Page, beforeEnter: () => true }]
    const router = hydrated(routes, '/a', { __pyreonApproved: 'yes' })
    expect(router._initialGate()).toBe(true)
  })
})
