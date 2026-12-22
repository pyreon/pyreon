/**
 * `invalidateLoader()` while a loader is still running. A result whose run
 * started before the invalidation must not be cached afterwards, joined by a
 * later caller, or committed. The sequence that matters: something loads as
 * Alice, she signs out (`invalidateLoader()`), and Bob navigates.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { prefetchLoaderData } from '../loader'
import { createRouter, setActiveRouter } from '../router'
import { serverData } from '../server-data'
import type { RouteRecord, RouterInstance } from '../types'

const Page = () => null

afterEach(() => {
  setActiveRouter(null)
  vi.unstubAllGlobals()
})

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
  await new Promise((r) => setTimeout(r, 0))
}

/** A backend that answers for the user signed in when the request STARTED, when told to. */
function backend() {
  const state = { user: 'alice', runs: 0, release: [] as (() => void)[] }
  const load = async (): Promise<string> => {
    state.runs++
    const user = state.user
    await new Promise<void>((r) => state.release.push(r))

    return `data of ${user}`
  }
  const releaseAll = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      for (const r of state.release.splice(0)) r()
      await settle()
    }
  }

  return { state, load, releaseAll }
}

function setup(extra: Partial<RouteRecord> = {}) {
  const api = backend()
  const record: RouteRecord = { path: '/me', component: Page, loader: api.load, ...extra }
  const router = createRouter({
    routes: [{ path: '/', component: Page }, record],
    mode: 'memory',
    url: '/',
  }) as unknown as RouterInstance

  return { ...api, record, router, shown: () => router._loaderData.get(record) }
}

describe('invalidateLoader() during a load', () => {
  it.each([
    ['no argument', undefined],
    ['the key', 'me'],
    ['a predicate', (key: string) => key === 'me'],
  ] as const)('prefetch as Alice, sign out + invalidate, Bob navigates: he sees his own data (%s)', async (_name, what) => {
    const { state, releaseAll, router, shown } = setup({ loaderKey: () => 'me' })
    const prefetch = prefetchLoaderData(router, '/me')
    await settle()
    state.user = 'bob'
    router.invalidateLoader(what as string)
    await releaseAll()
    await prefetch
    expect(router._loaderCache.size).toBe(0)
    expect(shown()).toBeUndefined()
    const nav = router.push('/me')
    await settle()
    await releaseAll()
    expect(await nav).toBe('committed')
    expect(shown()).toBe('data of bob')
    expect(state.runs).toBe(2)
  })

  it('Bob navigates while the old load still runs: it is not joined', async () => {
    const { state, releaseAll, router, shown } = setup()
    const prefetch = prefetchLoaderData(router, '/me')
    await settle()
    state.user = 'bob'
    router.invalidateLoader()
    const nav = router.push('/me')
    await settle()
    await releaseAll()
    await prefetch
    await nav
    expect(shown()).toBe('data of bob')
    expect(router._loaderCache.size).toBe(1)
  })

  it('a navigation already waiting for the load runs it again and commits the new answer', async () => {
    const { state, releaseAll, router, shown } = setup()
    const nav = router.push('/me')
    await settle()
    state.user = 'bob'
    router.invalidateLoader()
    await releaseAll()
    expect(await nav).toBe('committed')
    expect(shown()).toBe('data of bob')
  })

  it('a chain: a loader that had already finished runs again when its key is invalidated while a sibling loads', async () => {
    const slow = backend()
    const state = { user: 'alice', runs: 0 }
    const layout: RouteRecord = {
      path: '/app',
      component: Page,
      loaderKey: () => 'session',
      loader: async () => {
        state.runs++
        return state.user
      },
      children: [{ path: 'page', component: Page, loaderKey: () => 'page', loader: slow.load }],
    }
    const router = createRouter({ routes: [{ path: '/', component: Page }, layout], mode: 'memory', url: '/' }) as unknown as RouterInstance
    const nav = router.push('/app/page')
    await settle()
    state.user = 'bob'
    router.invalidateLoader('session')
    await slow.releaseAll()
    expect(await nav).toBe('committed')
    expect(router._loaderData.get(layout)).toBe('bob')
    expect(state.runs).toBe(2)
    // The page's own loader is not concerned: its answer came from the cache.
    expect(slow.state.runs).toBe(1)
  })

  it('invalidating another key changes nothing: the load is cached and committed', async () => {
    const { state, releaseAll, router, shown } = setup({ loaderKey: () => 'me' })
    const nav = router.push('/me')
    await settle()
    router.invalidateLoader('other')
    await releaseAll()
    expect(await nav).toBe('committed')
    expect(shown()).toBe('data of alice')
    expect(state.runs).toBe(1)
    expect(router._loaderCache.has('me')).toBe(true)
  })

  it('a loader that invalidates its own key on every run fails the navigation instead of looping', async () => {
    let runs = 0
    const router = createRouter({
      routes: [
        { path: '/', component: Page },
        {
          path: '/loop',
          component: Page,
          loader: async () => {
            runs++
            router.invalidateLoader()
            return runs
          },
        },
      ],
      mode: 'memory',
      url: '/',
    })
    await expect(router.push('/loop')).rejects.toThrow('were invalidated during each of 5 runs')
    expect(runs).toBe(5)
    expect(router.currentRoute().path).toBe('/')
  })
})

describe('an older run that answers last never replaces newer data', () => {
  const visits = () => {
    const state = { version: 0, waiting: [] as (() => void)[] }
    // Ignores `ctx.signal`, as many loaders do.
    const loader = (): Promise<string> =>
      new Promise((r) => {
        const data = `v${state.version}`
        state.waiting.push(() => r(data))
      })
    const record: RouteRecord = { path: '/me', component: Page, loader }
    const router = createRouter({ routes: [{ path: '/', component: Page }, record], mode: 'memory', url: '/' }) as unknown as RouterInstance

    return { state, router, shown: () => router._loaderData.get(record) }
  }

  it('an aborted visit answers after the next one: the cache keeps the newer data (no invalidation)', async () => {
    const { state, router, shown } = visits()
    void router.push('/me')
    await settle()
    await router.push('/')
    state.version = 1
    const second = router.push('/me')
    await settle()
    state.waiting[1]!()
    await second
    expect(shown()).toBe('v1')
    await router.push('/')
    state.waiting[0]!()
    await settle()
    await router.push('/me')
    expect(shown()).toBe('v1')
    expect(state.waiting).toHaveLength(2)
  })

  it('two revalidate() calls: the first answers last, the page keeps the newer data, both callers wait for it', async () => {
    const { state, router, shown } = visits()
    const visit = router.push('/me')
    await settle()
    state.waiting[0]!()
    await visit
    state.version = 1
    const first = router.revalidate()
    await settle()
    state.version = 2
    let firstDone = false
    void first.then(() => (firstDone = true))
    const second = router.revalidate()
    await settle()
    state.waiting[2]!()
    await second
    expect(shown()).toBe('v2')
    state.waiting[1]!()
    await first
    expect(firstDone).toBe(true)
    expect(shown()).toBe('v2')
    await router.push('/')
    await router.push('/me')
    expect(shown()).toBe('v2')
  })
})

describe('invalidateLoader() and staleWhileRevalidate', () => {
  it('the next visit waits for fresh data instead of showing the invalidated copy; later visits are stale-first again', async () => {
    const { state, releaseAll, router, shown } = setup({ staleWhileRevalidate: true })
    const visit = async (): Promise<unknown> => {
      const nav = router.push('/me')
      await settle()
      await releaseAll()

      return nav
    }
    await visit()
    expect(shown()).toBe('data of alice')
    await router.push('/')
    state.user = 'bob'
    router.invalidateLoader()
    const nav = router.push('/me')
    await settle()
    // Not committed with Alice's copy.
    expect(router.currentRoute().path).toBe('/')
    await releaseAll()
    await nav
    expect(shown()).toBe('data of bob')
    await router.push('/')
    const back = router.push('/me')
    await settle()
    expect(router.currentRoute().path).toBe('/me')
    await releaseAll()
    await back
  })

  it('a background revalidation that started before the invalidation is dropped', async () => {
    const { state, releaseAll, router, shown } = setup({ staleWhileRevalidate: true })
    const first = router.push('/me')
    await settle()
    await releaseAll()
    await first
    await router.push('/')
    state.user = 'mallory'
    await router.push('/me')
    await settle()
    router.invalidateLoader()
    await releaseAll()
    expect(shown()).toBe('data of alice')
    expect(router._loaderCache.size).toBe(0)
  })
})

describe('invalidateLoader() and server loaders', () => {
  it('a data request in flight is asked again before the navigation commits', async () => {
    const state = { user: 'alice', release: [] as (() => void)[] }
    const fetchMock = vi.fn(async () => {
      const user = state.user
      await new Promise<void>((r) => state.release.push(r))

      return new Response(JSON.stringify({ data: { 0: user } }), { headers: { 'content-type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const record = { path: '/me', component: Page, hasServerLoader: true } as RouteRecord
    const router = createRouter({
      routes: [{ path: '/', component: Page }, record],
      mode: 'memory',
      url: '/',
      serverData: serverData(),
    }) as unknown as RouterInstance
    const nav = router.push('/me')
    await settle()
    state.user = 'bob'
    router.invalidateLoader()
    for (let i = 0; i < 3; i++) {
      for (const r of state.release.splice(0)) r()
      await settle()
    }
    expect(await nav).toBe('committed')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(router._loaderData.get(record)).toBe('bob')
  })
})
