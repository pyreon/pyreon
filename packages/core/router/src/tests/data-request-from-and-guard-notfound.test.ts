/**
 * #5106 review round 2, the CLIENT half:
 *  - the ONE rule for a data request's `from` (what the server's guards see):
 *    a navigation to another location sends the route it leaves; reloading
 *    the route on screen (revalidate, a replace of the current URL, the SPA
 *    cold start) sends the `from` of the navigation that committed it, or
 *    none (START); after a guard redirect A → B, B's `from` is the route on
 *    screen when the navigation to A started.
 *  - #5114, the browser half: the SERVER chooses a guard's not-found page and
 *    sends the path it looked the page up for; the browser looks it up for the
 *    same path (the loader notFound() rule). A client
 *    guard's `notFound()` in a server-rendered app loads the document (the
 *    server renders the page); in a pure SPA it cancels, as before.
 */
import { createRouter } from '../router'
import { hydrateLoaderData, prefetchLoaderData } from '../loader'
import { notFound } from '../not-found'
import { serverData } from '../server-data'
import type { RouteRecord, RouterInstance } from '../types'

const Page = () => null

/** Every data request's `from` parameter (`null` = none sent). */
function stubDataEndpoint(): Array<string | null> {
  const froms: Array<string | null> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      froms.push(new URL(String(url), 'http://x').searchParams.get('from'))
      return new Response(JSON.stringify({ data: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }),
  )

  return froms
}

const remote = (path: string, extra: Partial<RouteRecord> = {}): RouteRecord =>
  ({ path, component: Page, hasServerLoader: true, serverData: serverData(), ...extra }) as RouteRecord

function routes(): RouteRecord[] {
  return [
    { path: '/', component: Page },
    { path: '/step1', component: Page },
    remote('/step2'),
    remote('/step3'),
    { path: '/a', component: Page, beforeEnter: () => '/step2' },
  ]
}

afterEach(() => vi.unstubAllGlobals())

describe('the `from` a data request sends', () => {
  it('push sends the route it leaves; revalidate and a replace of the current URL send the committed `from`', async () => {
    const froms = stubDataEndpoint()
    const router = createRouter({ routes: routes(), mode: 'memory', url: '/step1' })
    await router.push('/step2')
    await router.revalidate()
    await router.replace('/step2')
    expect(froms).toEqual(['/step1', '/step1', '/step1'])
  })

  it('back (a traversal) sends the route it leaves', async () => {
    const froms = stubDataEndpoint()
    const router = createRouter({ routes: routes(), mode: 'memory', url: '/step1' })
    await router.push('/step2')
    await router.push('/step3')
    router.back()
    await vi.waitFor(() => expect(router.currentRoute().path).toBe('/step2'))
    expect(froms).toEqual(['/step1', '/step2', '/step3'])
  })

  it('nothing committed yet (hydrated or cold-start page): revalidate and a replace of the current URL send no `from`', async () => {
    const froms = stubDataEndpoint()
    const router = createRouter({ routes: routes(), mode: 'memory', url: '/step2' })
    await router.revalidate()
    await router.replace('/step2')
    expect(froms).toEqual([null, null])
  })

  it('after a guard redirect A → B, B sends the route on screen when the navigation to A started', async () => {
    const froms = stubDataEndpoint()
    const router = createRouter({ routes: routes(), mode: 'memory', url: '/step1' })
    await router.push('/a')
    expect(router.currentRoute().path).toBe('/step2')
    await router.revalidate()
    expect(froms).toEqual(['/step1', '/step1'])
  })
})

describe("a guard's notFound() in the browser (#5114)", () => {
  const Marked = (name: string) => Object.assign(() => null, { displayName: name })
  const deny = (): never => notFound()

  /**
   * root layout (its not-found page) > pathless group layout (denies) > /dash;
   * a static /shop layout with its own not-found page; /gone/:id whose loader
   * throws notFound(); a catch-all under the root.
   */
  function probe(opts: { groupDenies?: boolean; remoteRoot?: boolean } = {}) {
    const loaders: string[] = []
    const RootNf = Marked('ROOT NF')
    const ShopNf = Marked('SHOP NF')
    const CatchAll = Marked('CATCH-ALL')
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: Marked('ROOT'),
        notFoundComponent: RootNf,
        meta: { title: 'ROOT TITLE' },
        ...(opts.remoteRoot ? { hasServerLoader: true, serverData: serverData() } : { loader: async () => (loaders.push('root'), 'R') }),
        children: [
          { path: '/home', component: Page },
          {
            path: '/',
            component: Marked('GROUP'),
            meta: { title: 'GROUP SECRET TITLE' },
            loader: async () => (loaders.push('group'), 'G'),
            ...(opts.groupDenies !== false ? { beforeEnter: deny } : {}),
            children: [{ path: 'dash', component: Marked('DASH'), loader: async () => (loaders.push('dash'), 'D') }],
          },
          { path: 'shop', component: Marked('SHOP'), notFoundComponent: ShopNf, children: [{ path: 'item', component: Page, beforeEnter: deny }] },
          { path: 'gone/:id', component: Marked('GONE'), loader: async () => (loaders.push('gone'), notFound()) },
          { path: '(.*)', component: CatchAll, loader: async () => (loaders.push('catch-all'), 'C') },
        ],
      },
      { path: '/other', component: Page },
    ]

    return { routes, loaders, RootNf, ShopNf, CatchAll }
  }

  let assign: ReturnType<typeof vi.spyOn>
  let replace: ReturnType<typeof vi.spyOn>
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    window.history.replaceState(null, '', '/')
    assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {})
    vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
    window.history.replaceState(null, '', '/')
  })

  describe('a pure SPA keeps cancelling (the stated limit)', () => {
    it('a navigation is cancelled, even with a not-found page: nothing commits, no loader runs, no document load', async () => {
      const { routes, loaders } = probe()
      const router = createRouter({ routes, mode: 'history', url: '/home' }) as unknown as RouterInstance
      await router.preloadComponents('/home')
      loaders.length = 0
      expect(await router.push('/dash')).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/home')
      expect(router.currentRoute().isNotFound).not.toBe(true)
      expect(loaders).toEqual([])
      expect(assign).not.toHaveBeenCalled()
      expect(replace).not.toHaveBeenCalled()
    })

    it('the initial navigation is cancelled: the gate stays shut, no loader runs', async () => {
      const { routes, loaders } = probe()
      const router = createRouter({ routes, mode: 'history', url: '/dash' }) as unknown as RouterInstance
      expect(await router.preloadComponents('/dash')).toBe(false)
      expect(router._initialGate()).toBe(true)
      expect(loaders).toEqual([])
      expect(assign).not.toHaveBeenCalled()
    })

    it('the workaround: a guard that navigates to a not-found route renders it', async () => {
      const { routes, CatchAll } = probe({ groupDenies: false })
      routes[0]!.children![1]!.beforeEnter = (to) => (to.path === '/dash' ? '/missing' : true)
      const router = createRouter({ routes, mode: 'history', url: '/home' })
      await router.push('/dash')
      expect(router.currentRoute().path).toBe('/missing')
      expect(router.currentRoute().matched.at(-1)!.component).toBe(CatchAll)
    })

    it('a guardNotFound option on a browser router changes nothing (the server chooses)', async () => {
      const { routes } = probe()
      const pick = vi.fn((): string => '/')
      const router = createRouter({ routes, mode: 'history', url: '/dash', guardNotFound: pick })
      expect(await router.preloadComponents('/dash')).toBe(false)
      expect(pick).not.toHaveBeenCalled()
    })
  })

  describe('a server-rendered app loads the document', () => {
    async function hydrated(routes: RouteRecord[], url = '/home'): Promise<RouterInstance> {
      window.history.replaceState(null, '', url)
      const router = createRouter({ routes, mode: 'history' }) as unknown as RouterInstance
      router._serverRendered = true
      await router.preloadComponents(url)

      return router
    }

    it('push: one document load of the same-origin URL, as asked (query kept); nothing commits, no loader runs', async () => {
      const { routes, loaders } = probe()
      const router = await hydrated(routes)
      loaders.length = 0
      expect(await router.push('/dash?tag=a&tag=b')).toBe('committed')
      expect(assign).toHaveBeenCalledTimes(1)
      expect(assign).toHaveBeenCalledWith(`${window.location.origin}/dash?tag=a&tag=b`)
      expect(replace).not.toHaveBeenCalled()
      // The URL is the browser's to move (the load pushes ONE entry): the
      // router neither commits nor writes history.
      expect(router.currentRoute().path).toBe('/home')
      expect(window.location.pathname).toBe('/home')
      expect(loaders).toEqual([])
    })

    it('replace: location.replace (the entry is kept)', async () => {
      const router = await hydrated(probe().routes)
      await router.replace('/dash')
      expect(replace).toHaveBeenCalledWith(`${window.location.origin}/dash`)
      expect(assign).not.toHaveBeenCalled()
    })

    it('a global guard and route middleware: the same', async () => {
      const a = probe({ groupDenies: false })
      a.routes[0]!.children![1]!.middleware = deny
      const r1 = await hydrated(a.routes)
      await r1.push('/dash')
      const b = probe({ groupDenies: false })
      const r2 = await hydrated(b.routes)
      r2.beforeEach((to) => (to.path === '/dash' ? notFound() : true))
      await r2.push('/dash')
      expect(assign.mock.calls).toEqual([[`${window.location.origin}/dash`], [`${window.location.origin}/dash`]])
    })

    it('the page on screen is never loaded again (it would loop): cancelled', async () => {
      const { routes } = probe({ groupDenies: false })
      let denyNow = false
      routes[0]!.children![1]!.beforeEnter = () => (denyNow ? notFound() : true)
      const router = await hydrated(routes, '/dash')
      denyNow = true
      expect(await router.replace('/dash')).toBe('cancelled')
      expect(assign).not.toHaveBeenCalled()
      expect(replace).not.toHaveBeenCalled()
    })

    it('a memory or hash router never leaves the page: cancelled', async () => {
      for (const mode of ['memory', 'hash'] as const) {
        const router = createRouter({ routes: probe().routes, mode, url: '/home' }) as unknown as RouterInstance
        router._serverRendered = true
        expect(await router.push('/dash')).toBe('cancelled')
      }
      expect(assign).not.toHaveBeenCalled()
    })

    it('a server guard that denies a data request with a not-found page: a document load', async () => {
      const { routes } = probe({ groupDenies: false, remoteRoot: true })
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(JSON.stringify({ error: 'not found', document: true }), {
              status: 404,
              headers: { 'Content-Type': 'application/json' },
            }),
        ),
      )
      const router = await hydrated(routes)
      await router.push('/dash')
      expect(assign).toHaveBeenCalledWith(`${window.location.origin}/dash`)
      expect(router.currentRoute().path).toBe('/home')
    })
  })

  describe('hydrating the page the server answered (no loop)', () => {
    /** The page the document load lands on: the server rendered the chain it chose. */
    async function landOn(routes: RouteRecord[], blob: Record<string, unknown>, url = '/dash'): Promise<RouterInstance> {
      window.history.replaceState(null, '', url)
      const router = createRouter({ routes, mode: 'history' }) as unknown as RouterInstance
      expect(hydrateLoaderData(router, blob)).toBe(true)
      await router.preloadComponents(url)

      return router
    }

    it('a guard that denies on both sides: the server page hydrates, the gate opens, no navigation', async () => {
      const { routes, loaders, RootNf } = probe()
      const router = await landOn(routes, { '/': 'R', __pyreonNotFound: '/' })
      const r = router.currentRoute()
      expect(r.path).toBe('/dash')
      expect(r.isNotFound).toBe(true)
      expect(r.matched.map((m) => m.component)).toEqual([routes[0]!.component, RootNf])
      expect(r.meta.title).toBe('ROOT TITLE')
      expect(router._initialGate()).toBe(false)
      expect(router._loaderData.get(routes[0]!)).toBe('R')
      expect(loaders).toEqual([])
      expect(assign).not.toHaveBeenCalled()
      expect(replace).not.toHaveBeenCalled()
      // The next navigation leaves the state.
      expect(await router.push('/home')).toBe('committed')
      expect(router.currentRoute().isNotFound).not.toBe(true)
      expect(router._guardNotFound).toBeUndefined()
    })

    it("a deeper layout's page, looked up for its path", async () => {
      const { routes, ShopNf } = probe()
      const router = await landOn(routes, { __pyreonNotFound: '/shop' }, '/shop/item')
      expect(router.currentRoute().matched.map((m) => m.component)).toEqual([routes[0]!.component, routes[0]!.children![2]!.component, ShopNf])
      expect(assign).not.toHaveBeenCalled()
    })

    it("a guard that denies only in the browser: the server's page wins (it rendered the real route)", async () => {
      const { routes, loaders } = probe()
      const router = await landOn(routes, { '/': 'R', '/#1': 'G', dash: 'D' })
      const r = router.currentRoute()
      expect(r.isNotFound).not.toBe(true)
      expect(r.matched.at(-1)!.path).toBe('dash')
      expect(router._initialGate()).toBe(false)
      expect(loaders).toEqual([])
      expect(assign).not.toHaveBeenCalled()
      expect(replace).not.toHaveBeenCalled()
    })

    it('an unknown or stale path (a deploy changed the tree), or a value the server never writes: a not-found page, never a throw', async () => {
      for (const at of ['/nowhere/at/all', '/dash', '', 'x', '/:lang', '//', 7, null, { 0: 0 }, ['/shop']]) {
        const { routes, RootNf } = probe()
        const router = await landOn(routes, { __pyreonNotFound: at })
        const r = router.currentRoute()
        expect(r.isNotFound, String(at)).toBe(true)
        expect(r.matched.map((m) => m.component), String(at)).toEqual([routes[0]!.component, RootNf])
      }
      // An app with no not-found page at all: an empty chain (RouterView renders nothing).
      const router = await landOn([{ path: '/', component: Page }, { path: '/dash', component: Page }], { __pyreonNotFound: '/' })
      expect(router.currentRoute().matched).toEqual([])
      expect(router.currentRoute().isNotFound).toBe(true)
    })

    it("prefetching another path whose loader throws notFound() does not flip the guard's page (#5261 is the loader page's case)", async () => {
      const { routes, loaders, RootNf } = probe()
      const router = await landOn(routes, { __pyreonNotFound: '/' })
      await prefetchLoaderData(router, '/gone/2')
      expect(loaders).toContain('gone')
      expect(loaders).not.toContain('group')
      const r = router.currentRoute()
      expect(r.isNotFound).toBe(true)
      expect(r.matched.map((m) => m.component)).toEqual([routes[0]!.component, RootNf])
      expect(r.matched.map((m) => m.component)).not.toContain(routes[0]!.children![1]!.component)
    })
  })

  it('a beforeLeave guard that throws notFound() cancels (it is about the route it leaves)', async () => {
    const router = createRouter({
      routes: [
        { path: '/', component: Page, notFoundComponent: Page, children: [] },
        { path: '/a', component: Page, beforeLeave: () => notFound() },
        { path: '/b', component: Page },
      ],
      mode: 'memory',
      url: '/a',
    })
    await router.preloadComponents('/a')
    expect(await router.push('/b')).toBe('cancelled')
    expect(router.currentRoute().path).toBe('/a')
    expect(warn).toHaveBeenCalled()
  })
})
