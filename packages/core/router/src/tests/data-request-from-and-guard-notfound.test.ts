/**
 * #5106 review round 2, the CLIENT half:
 *  - the ONE rule for a data request's `from` (what the server's guards see):
 *    a navigation to another location sends the route it leaves; reloading
 *    the route on screen (revalidate, a replace of the current URL, the SPA
 *    cold start) sends the `from` of the navigation that committed it, or
 *    none (START); after a guard redirect A → B, B's `from` is the route on
 *    screen when the navigation to A started.
 *  - #5114, the browser half: a client guard's `notFound()` renders the
 *    not-found page above the record that denied IN PLACE (no document load)
 *    once that page's own guards approve, and cancels as before when there is
 *    none; a hydrating browser looks the server's page up for the path the
 *    loader-data blob carries, with the same resolver.
 */
import { createRouter } from '../router'
import { guardNotFoundPages } from '../guard-not-found'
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
          { path: 'gone/:id', component: Marked('GONE'), prefetchLoader: true, loader: async () => (loaders.push('gone'), notFound()) },
          { path: '(.*)', component: CatchAll, loader: async () => (loaders.push('catch-all'), 'C') },
        ],
      },
      { path: '/other', component: Page },
      { path: '/login', component: Page },
    ]

    return { routes, loaders, RootNf, ShopNf, CatchAll }
  }

  const chain = (router: RouterInstance) => router.currentRoute().matched.map((m) => m.component)

  let assign: ReturnType<typeof vi.spyOn>
  let replace: ReturnType<typeof vi.spyOn>
  let reload: ReturnType<typeof vi.spyOn>
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    window.history.replaceState(null, '', '/')
    assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {})
    reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
    window.history.replaceState(null, '', '/')
  })

  const noDocumentLoad = () => {
    expect(assign).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  }

  /** A router on `url` whose initial navigation settled. */
  async function at(routes: RouteRecord[], url = '/home'): Promise<RouterInstance> {
    window.history.replaceState(null, '', url)
    const router = createRouter({ routes, mode: 'history', guardNotFound: guardNotFoundPages() }) as unknown as RouterInstance
    await router.preloadComponents(url)

    return router
  }

  describe('a navigation renders the page in place', () => {
    it('push: the not-found page above the denier commits, the URL moves, no document load; its layout loaders run, nothing of the denied route', async () => {
      const { routes, loaders, RootNf } = probe()
      const router = await at(routes)
      loaders.length = 0
      const length = window.history.length
      expect(await router.push('/dash?tag=a')).toBe('committed')
      const r = router.currentRoute()
      expect(r.path).toBe('/dash')
      expect(r.query).toEqual({ tag: 'a' })
      expect(r.isNotFound).toBe(true)
      expect(chain(router)).toEqual([routes[0]!.component, RootNf])
      expect(r.meta.title).toBe('ROOT TITLE')
      expect(window.location.pathname + window.location.search).toBe('/dash?tag=a')
      expect(window.history.length).toBe(length + 1)
      expect(loaders).toEqual(['root'])
      expect(router._loaderData.get(routes[0]!)).toBe('R')
      noDocumentLoad()
      // The next navigation leaves the page.
      expect(await router.push('/home')).toBe('committed')
      expect(router.currentRoute().isNotFound).not.toBe(true)
      expect(router._guardNotFound).toBeUndefined()
    })

    it('replace keeps the entry; a deeper layout gives its own page', async () => {
      const { routes, ShopNf } = probe()
      const router = await at(routes)
      const length = window.history.length
      expect(await router.replace('/shop/item')).toBe('committed')
      expect(window.history.length).toBe(length)
      expect(chain(router)).toEqual([routes[0]!.component, routes[0]!.children![2]!.component, ShopNf])
      noDocumentLoad()
    })

    it('route middleware and a global guard: the same page', async () => {
      const a = probe({ groupDenies: false })
      a.routes[0]!.children![1]!.middleware = deny
      const r1 = await at(a.routes)
      expect(await r1.push('/dash')).toBe('committed')
      expect(chain(r1)).toEqual([a.routes[0]!.component, a.RootNf])
      // A global guard has no layout above it: only a layout-less page would do.
      const b = probe({ groupDenies: false })
      const r2 = await at(b.routes)
      r2.beforeEach((to) => (to.path === '/dash' ? notFound() : true))
      expect(await r2.push('/dash')).toBe('cancelled')
      expect(r2.currentRoute().path).toBe('/home')
      noDocumentLoad()
    })

    it('no not-found page above the denier: cancelled as before, no document load, also after a server render', async () => {
      const routes: RouteRecord[] = [
        { path: '/', component: Page, children: [{ path: 'home', component: Page }, { path: 's', component: Page, beforeEnter: deny }] },
      ]
      window.history.replaceState(null, '', '/home')
      const router = createRouter({ routes, mode: 'history', guardNotFound: guardNotFoundPages() }) as unknown as RouterInstance
      // A server-rendered page: the router hydrates the server's loader data.
      expect(hydrateLoaderData(router, {})).toBe(true)
      await router.preloadComponents('/home')
      expect(await router.push('/s')).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/home')
      expect(window.location.pathname).toBe('/home')
      noDocumentLoad()
    })

    it('a memory and a hash router render it too', async () => {
      for (const mode of ['memory', 'hash'] as const) {
        const { routes, RootNf } = probe()
        const router = createRouter({ routes, mode, url: '/home', guardNotFound: guardNotFoundPages() }) as unknown as RouterInstance
        await router.preloadComponents('/home')
        expect(await router.push('/dash')).toBe('committed')
        expect(chain(router)).toEqual([routes[0]!.component, RootNf])
      }
      noDocumentLoad()
    })

    it('the initial navigation (a cold start, no server render): the page, the gate opens', async () => {
      const { routes, loaders, RootNf } = probe()
      const router = createRouter({ routes, mode: 'history', url: '/dash', guardNotFound: guardNotFoundPages() }) as unknown as RouterInstance
      // The route is refused, and that is the answer at once; the page follows.
      expect(await router.preloadComponents('/dash')).toBe(false)
      await router.isReady()
      expect(router._initialGate()).toBe(false)
      expect(chain(router)).toEqual([routes[0]!.component, RootNf])
      // As on a click: the layout of the page loads, nothing of the refused route does.
      expect(loaders).toEqual(['root'])
      noDocumentLoad()
    })
  })

  describe("the page's own guards decide (MF1)", () => {
    it('a layout above a denying middleware: its beforeEnter runs, with the page as `to`; a redirect wins', async () => {
      const { routes } = probe({ groupDenies: false })
      routes[0]!.children![1]!.children![0]!.middleware = deny
      const seen: Array<boolean | undefined> = []
      routes[0]!.beforeEnter = (to) => (seen.push(to.isNotFound), to.path === '/dash' ? '/login' : true)
      const router = await at(routes)
      seen.length = 0
      await router.push('/dash')
      expect(router.currentRoute().path).toBe('/login')
      expect(seen).toEqual([true])
      noDocumentLoad()
    })

    it('a cancel wins: nothing commits, no loader runs', async () => {
      const { routes, loaders } = probe({ groupDenies: false })
      routes[0]!.children![1]!.middleware = deny
      routes[0]!.beforeEnter = (to) => to.path !== '/dash'
      const router = await at(routes)
      loaders.length = 0
      expect(await router.push('/dash')).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/home')
      expect(loaders).toEqual([])
    })

    it("one run: the root's beforeEnter that approved the route does not run again; the global guards, not yet run, run once for the page", async () => {
      const { routes } = probe()
      let rootRuns = 0
      routes[0]!.beforeEnter = () => (rootRuns++, true)
      const router = await at(routes)
      rootRuns = 0
      const globals: Array<boolean | undefined> = []
      router.beforeEach((to) => (globals.push(to.isNotFound), to.isNotFound === true ? '/login' : true))
      await router.push('/dash')
      expect(router.currentRoute().path).toBe('/login')
      // The group's beforeEnter denied before the global guards: they run
      // once, for the page (`true`); the redirect's own navigation to /login
      // runs them again (`undefined`).
      expect(globals).toEqual([true, undefined])
      expect(rootRuns).toBe(1)
    })

    it("another notFound() from the page's guards moves the denier up", async () => {
      const { routes, RootNf } = probe()
      const shop = routes[0]!.children![2]!
      // The item's middleware denies first, so the shop's guard runs for the page.
      shop.children![0]!.middleware = deny
      shop.beforeEnter = (to) => (to.isNotFound === true ? notFound() : true)
      const router = await at(routes)
      expect(await router.push('/shop/item')).toBe('committed')
      expect(chain(router)).toEqual([routes[0]!.component, RootNf])
    })

    it("a page guard that throws anything else: the navigation's error, as on any route (reported, cancelled)", async () => {
      const { routes } = probe()
      const boom = new Error('boom')
      routes[0]!.children![2]!.children![0]!.middleware = deny
      routes[0]!.children![2]!.beforeEnter = (to) => {
        if (to.isNotFound === true) throw boom
        return true
      }
      const onError = vi.fn()
      window.history.replaceState(null, '', '/home')
      const router = createRouter({ routes, mode: 'history', onError, guardNotFound: guardNotFoundPages() }) as unknown as RouterInstance
      await router.preloadComponents('/home')
      expect(await router.push('/shop/item')).toBe('cancelled')
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0]![0]).toBe(boom)
      expect(router.currentRoute().path).toBe('/home')
    })
  })

  describe("server loaders on the page's chain (the data endpoint)", () => {
    function endpoint(status: number, body: Record<string, unknown>): ReturnType<typeof vi.fn> {
      const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
      vi.stubGlobal('fetch', fetch)

      return fetch
    }

    it("the server's 404 with the same page's data: applied, the page commits (one request)", async () => {
      const { routes, RootNf } = probe({ remoteRoot: true })
      const router = await at(routes, '/other')
      const fetch = endpoint(404, { error: 'not found', at: '/', data: { 0: 'SERVER ROOT' } })
      expect(await router.push('/dash')).toBe('committed')
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(chain(router)).toEqual([routes[0]!.component, RootNf])
      expect(router._loaderData.get(routes[0]!)).toBe('SERVER ROOT')
      noDocumentLoad()
    })

    it('another page, a bare 404 or a 403: cancelled, as before', async () => {
      for (const [status, body] of [
        [404, { error: 'not found', at: '/shop', data: { 0: 'X' } }],
        [404, { error: 'not found' }],
        [403, { error: 'navigation denied' }],
      ] as const) {
        const { routes } = probe({ remoteRoot: true })
        const router = await at(routes, '/other')
        endpoint(status, body)
        expect(await router.push('/dash'), JSON.stringify(body)).toBe('cancelled')
        expect(router.currentRoute().path).toBe('/other')
      }
      noDocumentLoad()
    })

    it('a page the browser did not choose (only the server denies): cancelled', async () => {
      const { routes } = probe({ groupDenies: false, remoteRoot: true })
      const router = await at(routes, '/other')
      endpoint(404, { error: 'not found', at: '/', data: { 0: 'X' } })
      expect(await router.push('/dash')).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/other')
    })
  })

  describe('hydrating the page the server answered', () => {
    /** The server rendered the chain it chose; the blob carries the path it looked it up for. */
    async function landOn(routes: RouteRecord[], blob: Record<string, unknown>, url = '/dash', value = true): Promise<RouterInstance> {
      window.history.replaceState(null, '', url)
      const router = createRouter({ routes, mode: 'history', ...(value ? { guardNotFound: guardNotFoundPages() } : {}) }) as unknown as RouterInstance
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
      expect(chain(router)).toEqual([routes[0]!.component, RootNf])
      expect(r.meta.title).toBe('ROOT TITLE')
      expect(router._initialGate()).toBe(false)
      expect(router._loaderData.get(routes[0]!)).toBe('R')
      expect(loaders).toEqual([])
      noDocumentLoad()
    })

    it('a browser router without the value still hydrates the page the server sent (never a blank page); its next denial cancels', async () => {
      const { routes, RootNf } = probe()
      const router = await landOn(routes, { '/': 'R', __pyreonNotFound: '/' }, '/dash', false)
      expect(router._initialGate()).toBe(false)
      expect(chain(router)).toEqual([routes[0]!.component, RootNf])
      expect(router.currentRoute().isNotFound).toBe(true)
      expect(await router.push('/home')).toBe('committed')
      expect(await router.push('/shop/item')).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/home')
      noDocumentLoad()
    })

    it("a deeper layout's page, looked up for its path", async () => {
      const { routes, ShopNf } = probe()
      const router = await landOn(routes, { __pyreonNotFound: '/shop' }, '/shop/item')
      expect(chain(router)).toEqual([routes[0]!.component, routes[0]!.children![2]!.component, ShopNf])
      noDocumentLoad()
    })

    it('an unknown or stale path (a deploy changed the tree), or a value the server never writes: a not-found page, never a throw', async () => {
      for (const where of ['/nowhere/at/all', '/dash', '', 'x', '/:lang', '//', 7, null, { 0: 0 }, ['/shop']]) {
        const { routes, RootNf } = probe()
        const router = await landOn(routes, { __pyreonNotFound: where })
        // A value that names no page: the browser's own guard refuses, and the page follows.
        await router.isReady()
        const r = router.currentRoute()
        expect(r.isNotFound, String(where)).toBe(true)
        expect(chain(router), String(where)).toEqual([routes[0]!.component, RootNf])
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
      expect(chain(router)).toEqual([routes[0]!.component, RootNf])
    })
  })

  describe("without the guardNotFound value: main's behaviour", () => {
    it('a navigation cancels, no document load', async () => {
      const { routes } = probe()
      window.history.replaceState(null, '', '/home')
      const router = createRouter({ routes, mode: 'history' }) as unknown as RouterInstance
      await router.preloadComponents('/home')
      expect(await router.push('/dash')).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/home')
      expect(router._guardNotFound).toBeUndefined()
      noDocumentLoad()
    })

    it('a cold start cancels: the gate stays shut, no page', async () => {
      const { routes } = probe()
      const router = createRouter({ routes, mode: 'memory', url: '/dash' }) as unknown as RouterInstance
      expect(await router.preloadComponents('/dash')).toBe(false)
      expect(router._initialGate()).toBe(true)
      expect(router.currentRoute().matched).toEqual([])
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
      guardNotFound: guardNotFoundPages(),
    })
    await router.preloadComponents('/a')
    expect(await router.push('/b')).toBe('cancelled')
    expect(router.currentRoute().path).toBe('/a')
    expect(warn).toHaveBeenCalled()
  })
})
