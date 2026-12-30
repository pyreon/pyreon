/**
 * One rule decides whether a loader may run outside a navigation: the guards
 * approved exactly the URL the router is at (path AND query), or the route
 * opted in with `prefetchLoader`. Every caller asks it: `preloadRoute`,
 * `prefetchLoaderData`, `runServerLoaders` and `revalidate()`.
 *
 * Every refused case below uses a guard that refuses, and a loader that
 * records being run.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { hydrateLoaderData, prefetchLoaderData } from '../loader'
import { notFound } from '../not-found'
import { createRouter } from '../router'
import { preloadRoute, runServerLoaders } from '../server-loaders'
import type { RouteRecord, RouterInstance } from '../types'

const Page = () => null
const DIFFERENT_URL = 'created at a different URL'

/** `/admin` is refused; `/q` is refused for `?tab=secret` only; `/` and `/open` have no guard. */
function routes(log: string[]): RouteRecord[] {
  const load = (name: string) => async (): Promise<string> => {
    log.push(name)
    return name
  }

  return [
    { path: '/', component: Page, loader: load('home') },
    { path: '/open', component: Page, loader: load('open') },
    { path: '/admin', component: Page, beforeEnter: () => false, loader: load('admin') },
    { path: '/api', component: Page, beforeEnter: () => false, serverLoader: load('server') },
    {
      path: '/q',
      component: Page,
      beforeEnter: (to) => to.query.tab !== 'secret',
      loaderKey: ({ query }) => `/q?tab=${query.tab}`,
      loader: async ({ query }) => {
        log.push(`q:${query.tab}`)
        return query.tab
      },
    },
  ]
}

const make = (log: string[], url: string): RouterInstance =>
  createRouter({ routes: routes(log), mode: 'memory', url }) as unknown as RouterInstance

describe('preloadRoute runs loaders for the URL of its router only', () => {
  it('a guarded route the router was not created at: throws, names the fix, and runs nothing', async () => {
    const log: string[] = []
    const request = new Request('https://site.test/', { headers: { cookie: 'session=visitor' } })
    const err = (await preloadRoute(make(log, '/'), '/admin', request).catch((e: unknown) => e)) as Error
    expect(err.message).toContain(DIFFERENT_URL)
    expect(err.message).toContain('createRouter({ routes, url: path })')
    expect(err.message).toContain('router.preloadComponents(path)')
    expect(log).toEqual([])
  })

  it('another query of its URL throws too: a guard may read the query', async () => {
    const log: string[] = []
    await expect(preloadRoute(make(log, '/q?tab=public'), '/q?tab=secret')).rejects.toThrow(DIFFERENT_URL)
    expect(log).toEqual([])
  })

  it('its own URL as it was asked for, with two slashes at its end, is no other one', async () => {
    const router = createRouter({ routes: routes([]), mode: 'history', url: '/open//' })
    await expect(preloadRoute(router, '/open//')).resolves.not.toThrow()
  })

  it('its own URL runs, with the hash and the trailing slash aside', async () => {
    for (const path of ['/q?tab=public', '/q/?tab=public', '/q?tab=public#part']) {
      const log: string[] = []
      await preloadRoute(make(log, '/q?tab=public'), path)
      expect(log).toEqual(['q:public'])
    }
  })

  it('after a navigation its URL is the current one, not the first', async () => {
    const log: string[] = []
    const router = make(log, '/')
    await router.push('/open')
    log.length = 0
    await expect(preloadRoute(router, '/')).rejects.toThrow(DIFFERENT_URL)
    expect(log).toEqual([])
    await preloadRoute(router, '/open')
    expect(log).toEqual(['open'])
  })
})

describe('runServerLoaders follows the same rule', () => {
  it('another path or query throws, and a refused own URL runs nothing', async () => {
    const log: string[] = []
    await expect(runServerLoaders(make(log, '/'), '/api')).rejects.toThrow(DIFFERENT_URL)
    await expect(runServerLoaders(make(log, '/api?a=1'), '/api?a=2')).rejects.toThrow(DIFFERENT_URL)
    const own = await runServerLoaders(make(log, '/api'), '/api')
    expect(own.kind).toBe('denied')
    expect(log).toEqual([])
  })
})

describe('prefetchLoaderData compares the whole URL', () => {
  it('another query of the page on screen is a prefetch: its loader does not run', async () => {
    const log: string[] = []
    const router = make(log, '/')
    await router.push('/q?tab=public')
    expect(log.at(-1)).toBe('q:public')
    log.length = 0
    await prefetchLoaderData(router, '/q?tab=secret')
    expect(log).toEqual([])
  })

  it('the first URL is not approved for ever: after leaving it, it is a prefetch', async () => {
    const log: string[] = []
    const router = make(log, '/q?tab=public')
    await router.preloadComponents('/q?tab=public')
    await router.push('/open')
    log.length = 0
    await prefetchLoaderData(router, '/q?tab=public')
    expect(log).toEqual([])
  })

  it("an opted-in prefetch of another query does not replace the page on screen's not-found state", async () => {
    const tree: RouteRecord[] = [
      { path: '/', component: Page },
      {
        path: '/item',
        component: Page,
        prefetchLoader: true,
        loaderKey: ({ query }) => `/item?id=${query.id}`,
        loader: async ({ query }) => (query.id === 'missing' ? notFound() : query.id),
      },
    ]
    const router = createRouter({ routes: tree, mode: 'memory', url: '/' }) as unknown as RouterInstance
    await router.push('/item?id=1')
    await prefetchLoaderData(router, '/item?id=missing')
    expect(router._loaderNotFound.peek()).toBeNull()
    expect(router._loaderData.get(tree[1]!)).toBe('1')
  })
})

describe('revalidate() on a URL the guards refused', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('runs no local loader', async () => {
    const log: string[] = []
    window.history.replaceState(null, '', '/admin')
    const router = createRouter({ routes: routes(log), mode: 'history' }) as unknown as RouterInstance
    hydrateLoaderData(router, {})
    await router.preloadComponents('/admin')
    expect(router._initialGate.peek()).toBe(true)
    await router.revalidate()
    expect(log).toEqual([])
    router.destroy()
  })

  it('runs them on an approved one', async () => {
    const log: string[] = []
    const router = make(log, '/open')
    await router.preloadComponents('/open')
    await router.revalidate()
    expect(log).toEqual(['open'])
  })
  it('starts the guards first when called in the tick of createRouter + beforeEach', async () => {
    const log: string[] = []
    const router = make(log, '/open')
    router.beforeEach(() => {
      log.push('guard')
      return false
    })
    await router.revalidate()
    await router.isReady()
    expect(log).toEqual(['guard'])
    router.destroy()
  })

  it('a guard may wait for it: no deadlock', async () => {
    const log: string[] = []
    const router = make(log, '/open')
    router.beforeEach(async () => {
      await router.revalidate()
      log.push('guard')
    })
    await router.isReady()
    // The loader of the first page, once the guard let it in.
    expect(log).toEqual(['guard', 'open'])
    router.destroy()
  })
})
