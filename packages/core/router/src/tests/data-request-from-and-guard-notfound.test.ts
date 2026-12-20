/**
 * #5106 review round 2, the CLIENT half:
 *  - the ONE rule for a data request's `from` (what the server's guards see):
 *    a navigation to another location sends the route it leaves; reloading
 *    the route on screen (revalidate, a replace of the current URL, the SPA
 *    cold start) sends the `from` of the navigation that committed it, or
 *    none (START); after a guard redirect A → B, B's `from` is the route on
 *    screen when the navigation to A started.
 *  - #5114: a guard's `notFound()` on the client renders the not-found page
 *    above the denier, as the server does (or cancels when the app has none).
 */
import { createRouter } from '../router'
import { hydrateLoaderData } from '../loader'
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

describe("a guard's notFound() on the client renders the not-found page above the denier (#5114)", () => {
  const Marked = (name: string) => Object.assign(() => null, { displayName: name })
  const deny = (): never => notFound()

  /** root layout > group layout (denies on `group`) > /dash, plus a catch-all under the root. */
  function probe(opts: { catchAll?: boolean; groupDenies?: boolean; remoteRoot?: boolean } = {}) {
    const loaders: string[] = []
    const RootNf = Marked('ROOT NF')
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
            notFoundComponent: Marked('GROUP NF'),
            meta: { title: 'GROUP SECRET TITLE' },
            loader: async () => (loaders.push('group'), 'G'),
            ...(opts.groupDenies !== false ? { beforeEnter: deny } : {}),
            children: [{ path: 'dash', component: Marked('DASH'), loader: async () => (loaders.push('dash'), 'D') }],
          },
          ...(opts.catchAll ? [{ path: '(.*)', component: CatchAll, loader: async () => (loaders.push('catch-all'), 'C') }] : []),
        ],
      },
    ]

    return { routes, loaders, RootNf, CatchAll }
  }

  it('a navigation commits the catch-all inside the root layout (what an unmatched URL renders); no loader of the denied chain runs', async () => {
    const { routes, loaders, CatchAll } = probe({ catchAll: true })
    const router = createRouter({ routes, mode: 'memory', url: '/home' }) as unknown as RouterInstance
    await router.preloadComponents('/home')
    loaders.length = 0
    expect(await router.push('/dash')).toBe('committed')
    const r = router.currentRoute()
    expect(r.path).toBe('/dash')
    expect(r.isNotFound).toBe(true)
    expect(r.matched.map((m) => m.component)).toEqual([routes[0]!.component, CatchAll])
    expect(r.meta.title).toBe('ROOT TITLE')
    expect(loaders.sort()).toEqual(['catch-all', 'root'])
    // The next navigation leaves the state.
    expect(await router.push('/home')).toBe('committed')
    expect(router.currentRoute().isNotFound).not.toBe(true)
  })

  it('without a catch-all: the deepest notFoundComponent above the denier, inside its layouts', async () => {
    const { routes, loaders, RootNf } = probe()
    const router = createRouter({ routes, mode: 'memory', url: '/home' })
    expect(await router.push('/dash')).toBe('committed')
    const r = router.currentRoute()
    expect(r.matched.map((m) => m.component)).toEqual([routes[0]!.component, RootNf])
    expect(r.meta.title).toBe('ROOT TITLE')
    expect(loaders).not.toContain('group')
    expect(loaders).not.toContain('dash')
  })

  it('the root denies: the top-level not-found page, bare (no layout of the denied chain, no loader)', async () => {
    const { routes, loaders, RootNf } = probe({ groupDenies: false })
    routes[0]!.beforeEnter = (to) => (to.path === '/dash' ? notFound() : true)
    const router = createRouter({ routes, mode: 'memory', url: '/' })
    loaders.length = 0
    expect(await router.push('/dash')).toBe('committed')
    const r = router.currentRoute()
    expect(r.matched.map((m) => m.component)).not.toContain(routes[0]!.component)
    expect(r.matched.at(-1)!.component).toBe(RootNf)
    expect(r.meta.title).toBeUndefined()
    expect(loaders).toEqual([])
  })

  it('a global beforeEach and route middleware: the same rule (the global guard sits above every record)', async () => {
    const { routes, RootNf } = probe({ groupDenies: false })
    const router = createRouter({ routes, mode: 'memory', url: '/', beforeEach: [(to) => (to.path === '/dash' ? notFound() : true)] })
    expect(await router.push('/dash')).toBe('committed')
    expect(router.currentRoute().matched.at(-1)!.component).toBe(RootNf)
    expect(router.currentRoute().matched.map((m) => m.component)).not.toContain(routes[0]!.component)

    const mw = probe({ groupDenies: false })
    mw.routes[0]!.children![1]!.middleware = deny
    const r2 = createRouter({ routes: mw.routes, mode: 'memory', url: '/home' })
    expect(await r2.push('/dash')).toBe('committed')
    expect(r2.currentRoute().matched.map((m) => m.component)).toEqual([mw.routes[0]!.component, mw.RootNf])
    expect(mw.loaders).not.toContain('group')
  })

  it('an app with no not-found page: the navigation is cancelled (as before)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const loader = vi.fn(async () => 1)
      const router = createRouter({
        routes: [
          { path: '/', component: Page },
          { path: '/x', component: Page, beforeEnter: () => notFound(), loader },
        ],
        mode: 'memory',
        url: '/',
      })
      expect(await router.push('/x')).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/')
      expect(loader).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('the initial navigation (SPA): the not-found page is approved, the gate opens', async () => {
    const { routes, loaders, CatchAll } = probe({ catchAll: true })
    const router = createRouter({ routes, mode: 'memory', url: '/dash' }) as unknown as RouterInstance
    expect(await router.preloadComponents('/dash')).toBe(true)
    expect(router._initialGate()).toBe(false)
    expect(router.currentRoute().matched.at(-1)!.component).toBe(CatchAll)
    expect(loaders).not.toContain('group')
  })

  it('hydration keeps the chain the server rendered, even when the client guard lets it through', async () => {
    // The server's guard denied at record 1 (the group); this client's does not.
    const { routes, RootNf } = probe({ groupDenies: false })
    const router = createRouter({ routes, mode: 'memory', url: '/dash' }) as unknown as RouterInstance
    expect(hydrateLoaderData(router, { '/': 'R', __pyreonGuardNotFound: 1 })).toBe(true)
    await router.preloadComponents('/dash')
    const r = router.currentRoute()
    expect(r.isNotFound).toBe(true)
    expect(r.matched.map((m) => m.component)).toEqual([routes[0]!.component, RootNf])
    expect(router._loaderData.get(routes[0]!)).toBe('R')
  })

  it('the data endpoint answers the not-found page: one request, its data applied, its isomorphic loaders run', async () => {
    // The server's guard denies; the client's does not know (a server-only check).
    const { routes, loaders, CatchAll } = probe({ catchAll: true, groupDenies: false, remoteRoot: true })
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(String(url))
        return new Response(JSON.stringify({ error: 'not found', guardNotFound: 1, data: { 0: { user: 'alice' } } }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        })
      }),
    )
    const router = createRouter({ routes, mode: 'memory', url: '/home' }) as unknown as RouterInstance
    await router.preloadComponents('/home')
    urls.length = 0
    loaders.length = 0
    expect(await router.push('/dash')).toBe('committed')
    expect(urls).toHaveLength(1)
    const r = router.currentRoute()
    expect(r.isNotFound).toBe(true)
    expect(r.matched.map((m) => m.component)).toEqual([routes[0]!.component, CatchAll])
    expect(router._loaderData.get(routes[0]!)).toEqual({ user: 'alice' })
    expect(loaders).toEqual(['catch-all'])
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
  })
})
