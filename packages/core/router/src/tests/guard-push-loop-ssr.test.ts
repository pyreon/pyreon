// @vitest-environment node
/**
 * #5112 on the server: guards that `push()` each other used to loop forever
 * in microtasks. One request pegged a core and starved every timer of the
 * process; after #5106 the request itself answered a redirect, but the pushed
 * navigations kept looping detached from it.
 *
 * Now the pushed navigations inherit the redirect depth and run INSIDE the
 * request: preload waits for them. A chain that ends answers a redirect to
 * where it ended; a chain that hits the cap rejects, so the host answers its
 * error path (500, no-store) and nothing keeps running after it.
 */
import { isServer } from '@pyreon/reactivity'
import { getRedirectInfo } from '../redirect'
import { createRouter } from '../router'
import { preloadRoute, runServerLoaders } from '../server-loaders'
import type { NavigationGuard, RouteRecord, Router } from '../types'

const Page = () => null
const LIMIT = 60

function loopRoutes(holder: { router: Router | null; calls: number }, async: boolean): RouteRecord[] {
  const pushTo =
    (target: string): NavigationGuard =>
    async () => {
      if (async) await Promise.resolve()
      if (++holder.calls > LIMIT) return true
      void holder.router!.push(target)

      return false
    }

  return [
    { path: '/', component: Page },
    { path: '/a', component: Page, beforeEnter: pushTo('/b'), serverLoader: async () => ({ secret: 'A' }) },
    { path: '/b', component: Page, beforeEnter: pushTo('/a') },
  ]
}

const macrotask = () => new Promise<void>((r) => setTimeout(r, 0))

describe('#5112: guard push loops on the server', () => {
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => warn.mockRestore())

  it('runs in a real server environment', () => {
    expect(isServer).toBe(true)
  })

  for (const async of [false, true]) {
    it(`preloadRoute rejects at the cap and leaves nothing running (${async ? 'async' : 'sync'} guards)`, async () => {
      const holder: { router: Router | null; calls: number } = { router: null, calls: 0 }
      const router = createRouter({ routes: loopRoutes(holder, async), url: '/a', mode: 'history' })
      holder.router = router
      let timerFired = false
      setTimeout(() => {
        timerFired = true
      }, 0)
      const err = await preloadRoute(router, '/a').then(
        () => null,
        (e: unknown) => e,
      )
      expect(getRedirectInfo(err)).toBeNull()
      expect(String((err as Error)?.message)).toMatch(/more than 10 redirects/)
      // Depth 0 (the initial navigation) through 10 ran their guard; no more.
      expect(holder.calls).toBe(11)
      // Nothing detached: no guard runs after the request settled.
      await macrotask()
      await macrotask()
      expect(holder.calls).toBe(11)
      expect(timerFired).toBe(true)
      expect(router.pending()).toBe(false)
    })
  }

  it('runServerLoaders answers guardError at the cap, and no loader runs', async () => {
    const holder: { router: Router | null; calls: number } = { router: null, calls: 0 }
    const routes = loopRoutes(holder, false)
    let loaderRan = 0
    routes[1]!.serverLoader = async () => {
      loaderRan++
      return { secret: 'A' }
    }
    const router = createRouter({ routes, url: '/a', mode: 'history' })
    holder.router = router
    const result = await runServerLoaders(router, '/a')
    expect(result.kind).toBe('guardError')
    expect(loaderRan).toBe(0)
    await macrotask()
    expect(holder.calls).toBe(11)
  })

  it('a guard that pushes once still answers a redirect to the pushed path, after it ran', async () => {
    const holder: { router: Router | null } = { router: null }
    let newGuardRan = false
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      {
        path: '/old',
        component: Page,
        beforeEnter: () => {
          void holder.router!.push('/new')
          return false
        },
      },
      {
        path: '/new',
        component: Page,
        beforeEnter: async () => {
          await macrotask()
          newGuardRan = true
          return true
        },
      },
    ]
    const router = createRouter({ routes, url: '/old', mode: 'history' })
    holder.router = router
    const err = await preloadRoute(router, '/old').then(
      () => null,
      (e: unknown) => e,
    )
    expect(getRedirectInfo(err)?.url).toBe('/new')
    // The pushed navigation ran inside the request, not after it.
    expect(newGuardRan).toBe(true)
  })

  it('a pushed navigation that redirects again answers the final target', async () => {
    const holder: { router: Router | null } = { router: null }
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/login', component: Page },
      {
        path: '/old',
        component: Page,
        beforeEnter: () => {
          void holder.router!.push('/new')
          return false
        },
      },
      { path: '/new', component: Page, beforeEnter: () => '/login' },
    ]
    const router = createRouter({ routes, url: '/old', mode: 'history' })
    holder.router = router
    const err = await preloadRoute(router, '/old').then(
      () => null,
      (e: unknown) => e,
    )
    expect(getRedirectInfo(err)?.url).toBe('/login')
  })
})
