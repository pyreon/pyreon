/**
 * Each loader keeps its own data. A cache key does not name a loader: a layout
 * and its index page share a path, so they share the default key, and two
 * routes can use one `loaderKey`. A record must still never get the data of
 * another record's loader, in the cache, in a shared in-flight run, or in the
 * data the server sends to the browser.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateLoaderData, prefetchLoaderData, serializeLoaderData, stringifyLoaderData } from '../loader'
import { queryReadKeys } from '../query-read-keys'
import { createRouter } from '../router'
import type { RouteLoaderFn, RouteRecord, RouterInstance, RouterOptions } from '../types'

const C = () => null
const tick = (ms = 10) => new Promise<void>((r) => setTimeout(r, ms))

const routers: RouterInstance[] = []

afterEach(() => {
  for (const r of routers.splice(0)) r.destroy()
})

function make(routes: RouteRecord[], url = '/', extra: Partial<RouterOptions> = {}): RouterInstance {
  const router = createRouter({ routes, url, ...extra } as RouterOptions) as unknown as RouterInstance
  routers.push(router)
  return router
}

/** A loader that answers `<name> <run number>`. */
function counted(name: string) {
  let runs = 0
  return vi.fn(async () => `${name} ${++runs}`)
}

/** Lets a prefetch run the loader, where the router asks for that. */
const PREFETCH = { prefetchLoader: true }

/** `/team` as three records at ONE path: a layout, a nested layout and the index page. */
function team(extra: Partial<RouteRecord> = {}) {
  const loaders = { layout: counted('layout'), nested: counted('nested'), index: counted('index') }
  const index: RouteRecord = { path: '/team', component: C, loader: loaders.index, ...PREFETCH, ...extra }
  const nested: RouteRecord = { path: '/team', component: C, loader: loaders.nested, children: [index], ...PREFETCH, ...extra }
  const layout: RouteRecord = { path: '/team', component: C, loader: loaders.layout, children: [nested], ...PREFETCH, ...extra }
  const routes: RouteRecord[] = [{ path: '/', component: C }, layout, { path: '/other', component: C }]
  const shown = (router: RouterInstance) => [layout, nested, index].map((r) => router._loaderData.get(r))

  return { routes, loaders, shown }
}

describe('a layout, a nested layout and the index page at one path', () => {
  const keyings: [string, Partial<RouterOptions>][] = [
    ['the default keys', {}],
    ['queryReadKeys()', { loaderKeys: queryReadKeys() }],
  ]
  for (const [name, options] of keyings) {
    it(`each get their own data, on the first visit and from the cache (${name})`, async () => {
      const { routes, loaders, shown } = team()
      const router = make(routes, '/', options)
      await router.push('/team')
      expect(shown(router)).toEqual(['layout 1', 'nested 1', 'index 1'])
      await router.push('/other')
      await router.push('/team')
      expect(shown(router)).toEqual(['layout 1', 'nested 1', 'index 1'])
      expect(loaders.layout).toHaveBeenCalledTimes(1)
      expect(loaders.nested).toHaveBeenCalledTimes(1)
      expect(loaders.index).toHaveBeenCalledTimes(1)
    })
  }

  it('a layout that needs data again does not take the page’s cached data', async () => {
    // Only the page's entry is in the cache when the layout asks (gcTime 0
    // keeps the layout's own entry from answering).
    const page: RouteRecord = { path: '/team', component: C, loader: counted('page') }
    const layout: RouteRecord = { path: '/team', component: C, loader: counted('layout'), children: [page], gcTime: 0 }
    const router = make([{ path: '/', component: C }, layout])
    await router.push('/team')
    await router.push('/')
    await router.push('/team')
    expect(router._loaderData.get(layout)).toBe('layout 2')
    expect(router._loaderData.get(page)).toBe('page 1')
  })

  it('a prefetch fills each one’s entry, and the click runs nothing again', async () => {
    const { routes, loaders, shown } = team()
    const router = make(routes)
    await prefetchLoaderData(router, '/team')
    // Before the click: the prefetch alone ran each loader and kept each answer.
    for (const loader of Object.values(loaders)) expect(loader).toHaveBeenCalledTimes(1)
    expect(shown(router)).toEqual(['layout 1', 'nested 1', 'index 1'])
    await router.push('/team')
    expect(shown(router)).toEqual(['layout 1', 'nested 1', 'index 1'])
    for (const loader of Object.values(loaders)) expect(loader).toHaveBeenCalledTimes(1)
  })

  it('a click while the prefetch is still running joins each one’s own run', async () => {
    const { routes, loaders, shown } = team()
    const router = make(routes)
    const prefetch = prefetchLoaderData(router, '/team')
    await vi.waitFor(() => expect(loaders.layout).toHaveBeenCalled())
    // All three run because of the prefetch: nothing was clicked yet.
    for (const loader of Object.values(loaders)) expect(loader).toHaveBeenCalledTimes(1)
    await Promise.all([prefetch, router.push('/team')])
    expect(shown(router)).toEqual(['layout 1', 'nested 1', 'index 1'])
    for (const loader of Object.values(loaders)) expect(loader).toHaveBeenCalledTimes(1)
  })

  it('staleWhileRevalidate refreshes each one with its own answer', async () => {
    const { routes, shown } = team({ staleWhileRevalidate: true })
    const router = make(routes)
    await router.push('/team')
    expect(shown(router)).toEqual(['layout 1', 'nested 1', 'index 1'])
    await router.push('/team?again=1')
    await tick()
    expect(shown(router)).toEqual(['layout 2', 'nested 2', 'index 2'])
  })

  it('revalidate() loads each one again', async () => {
    const { routes, shown } = team()
    const router = make(routes)
    await router.push('/team')
    await router.revalidate()
    expect(shown(router)).toEqual(['layout 2', 'nested 2', 'index 2'])
  })
})

describe('one loaderKey', () => {
  const loaderKey = () => 'user-1'

  it('on a layout and its page: each gets its own data', async () => {
    const { routes, shown } = team({ loaderKey })
    const router = make(routes)
    await router.push('/team')
    expect(shown(router)).toEqual(['layout 1', 'nested 1', 'index 1'])
  })

  it('on two pages with different loaders: each gets its own data', async () => {
    const profile: RouteRecord = { path: '/profile', component: C, loader: counted('profile'), loaderKey }
    const orders: RouteRecord = { path: '/orders', component: C, loader: counted('orders'), loaderKey }
    const router = make([{ path: '/', component: C }, profile, orders])
    await router.push('/profile')
    expect(router._loaderData.get(profile)).toBe('profile 1')
    await router.push('/orders')
    expect(router._loaderData.get(orders)).toBe('orders 1')
  })

  it('on two pages with the SAME loader: one run, shared', async () => {
    const loader = counted('user')
    const profile: RouteRecord = { path: '/profile', component: C, loader, loaderKey }
    const account: RouteRecord = { path: '/account', component: C, loader, loaderKey }
    const router = make([{ path: '/', component: C }, profile, account])
    await router.push('/profile')
    await router.push('/account')
    expect(router._loaderData.get(account)).toBe('user 1')
    expect(loader).toHaveBeenCalledTimes(1)
  })
})

describe('invalidateLoader() takes the key as the app wrote it', () => {
  function pages() {
    const profile = counted('profile')
    const orders = counted('orders')
    const kept = counted('kept')
    const page = (path: string, loader: RouteLoaderFn, key: string): RouteRecord => ({
      path,
      component: C,
      loader,
      loaderKey: () => key,
    })
    const router = make([
      { path: '/', component: C },
      page('/profile', profile, 'user:1'),
      page('/orders', orders, 'user:1'),
      page('/kept', kept, 'user:2'),
    ])
    const visitAll = async () => {
      for (const path of ['/profile', '/orders', '/kept', '/']) await router.push(path)
    }
    const runs = () => [profile, orders, kept].map((l) => l.mock.calls.length)

    return { router, visitAll, runs }
  }

  it('a key drops the entry of every loader that uses it, and no other', async () => {
    const { router, visitAll, runs } = pages()
    await visitAll()
    router.invalidateLoader('user:1')
    await visitAll()
    expect(runs()).toEqual([2, 2, 1])
  })

  it('part of a key is not a match', async () => {
    const { router, visitAll, runs } = pages()
    await visitAll()
    router.invalidateLoader('1')
    router.invalidateLoader('user')
    await visitAll()
    expect(runs()).toEqual([1, 1, 1])
  })

  it('a predicate sees the plain keys', async () => {
    const { router, visitAll, runs } = pages()
    await visitAll()
    const seen: string[] = []
    router.invalidateLoader((key) => {
      seen.push(key)
      return key === 'user:2'
    })
    expect(seen.sort()).toEqual(['user:1', 'user:1', 'user:2'])
    await visitAll()
    expect(runs()).toEqual([1, 1, 2])
  })

  it('the default key drops the layout and the page', async () => {
    const { routes, shown } = team()
    const router = make(routes)
    await router.push('/team')
    await router.push('/')
    router.invalidateLoader('/team:{}')
    await router.push('/team')
    expect(shown(router)).toEqual(['layout 2', 'nested 2', 'index 2'])
  })

  it('without a key, and on destroy(), nothing is left', async () => {
    const { routes } = team()
    const router = make(routes)
    await router.push('/team')
    expect(router._loaderCache.size).toBe(3)
    router.invalidateLoader()
    expect(router._loaderCache.size).toBe(0)
    await router.push('/')
    await router.push('/team')
    router.destroy()
    expect([router._loaderCache.size, router._loaderInflight.size, router._loaderData.size]).toEqual([0, 0, 0])
  })
})

describe('the data the server sends to the browser', () => {
  /** Render-side store → the text in the page → a new router in the browser. */
  function transfer(data: (string | undefined | null)[]) {
    const chain = (): RouteRecord[] => {
      const records: RouteRecord[] = data.map(() => ({ path: '/team', component: C }))
      for (let i = 0; i < records.length - 1; i++) records[i]!.children = [records[i + 1]!]
      return records
    }
    const onServer = chain()
    const server = make([onServer[0]!], '/team', { mode: 'history' })
    // `null` here: this record has no loader.
    onServer.forEach((r, i) => data[i] !== null && server._loaderData.set(r, data[i]))
    const inBrowser = chain()
    const client = make([inBrowser[0]!], '/team', { mode: 'history' })
    hydrateLoaderData(client, JSON.parse(stringifyLoaderData(serializeLoaderData(server))))

    return inBrowser.map((r) => client._loaderData.get(r))
  }

  it('three levels with a loader', () => {
    expect(transfer(['layout', 'nested', 'index'])).toEqual(['layout', 'nested', 'index'])
  })

  it('a layout without a loader above a layout and a page with one', () => {
    expect(transfer([null, 'nested', 'index'])).toEqual([undefined, 'nested', 'index'])
  })

  it('a layout without a loader between two records with one', () => {
    expect(transfer(['layout', null, 'index'])).toEqual(['layout', undefined, 'index'])
  })

  it('a page without data does not get the layout’s', () => {
    expect(transfer(['layout', null])).toEqual(['layout', undefined])
    expect(transfer(['layout', undefined])).toEqual(['layout', undefined])
  })
})
