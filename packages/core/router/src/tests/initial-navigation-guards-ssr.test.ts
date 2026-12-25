// @vitest-environment node
import { isServer } from '@pyreon/reactivity'
import { prefetchLoaderData, serializeLoaderData } from '../loader'
import { isNotFoundError, notFound } from '../not-found'
import { getRedirectInfo, redirect } from '../redirect'
import { preloadRoute, runServerLoaders } from '../server-loaders'
import { createRouter } from '../router'
import { guardNotFoundPages } from '../guard-not-found'
import { lazy } from '../types'
import type { RouteRecord, Router, RouterInstance, RouterOptions } from '../types'

// Server half of the initial-navigation guard contract: an SSR host calls
// `preloadRoute(router, url)` before rendering, so a guard decision there must reach
// the response — a redirect is thrown as the same `redirect()` a loader throws.
const Page = () => null

const routes = (enter?: RouteRecord['beforeEnter']): RouteRecord[] => [
  { path: '/', component: Page },
  { path: '/login', component: Page },
  { path: '/admin', component: Page, ...(enter ? { beforeEnter: enter } : {}) },
]

const gateOf = (router: unknown) => (router as RouterInstance)._initialGate()
const loaderDataOf = (router: unknown) => (router as RouterInstance)._loaderData

/** Silence (and expose) the dev warning the router prints for a throwing guard. */
function quietWarn() {
  return vi.spyOn(console, 'warn').mockImplementation(() => {})
}

describe('initial navigation guards on the server', () => {
  it('runs in a real server environment', () => {
    expect(isServer).toBe(true)
  })

  it('a guard redirect becomes a thrown redirect() from preload', async () => {
    const router = createRouter({ routes: routes(() => '/login'), url: '/admin', mode: 'history' })
    const err = await preloadRoute(router, '/admin').then(() => null, (e: unknown) => e)
    expect(getRedirectInfo(err)?.url).toBe('/login')
  })

  it('a cancelling guard hides the route from the render', async () => {
    const router = createRouter({ routes: routes(), url: '/admin', beforeEach: [(to) => to.path !== '/admin'] })
    await preloadRoute(router, '/admin')
    expect(gateOf(router)).toBe(true)
  })
})

// A guard or route middleware that THROWS on the server fails CLOSED (#5102):
// preload rejects with the error, so every host answers its error path (500)
// instead of the route, no loader runs, and the gate stays set so a render
// that ignored the rejection would still show nothing.
describe('a throwing guard or middleware on the server fails closed', () => {
  const secretLoader = (ran: { n: number }) => async () => {
    ran.n++
    return { secret: 'LOADER-DATA-42' }
  }

  const cases: Array<[string, (ran: { n: number }) => RouteRecord[], Partial<Parameters<typeof createRouter>[0]>?]> = [
    [
      'beforeEnter throws synchronously (browser-only read)',
      (ran) => [
        { path: '/', component: Page },
        {
          path: '/admin',
          component: Page,
          beforeEnter: () => (globalThis as unknown as { localStorage: Storage }).localStorage.getItem('a') === '1',
          loader: secretLoader(ran),
        },
      ],
    ],
    [
      'beforeEnter returns a rejected promise (auth service down)',
      (ran) => [
        { path: '/', component: Page },
        {
          path: '/admin',
          component: Page,
          beforeEnter: () => Promise.reject(new Error('auth service down')),
          loader: secretLoader(ran),
        },
      ],
    ],
    [
      'route middleware throws',
      (ran) => [
        { path: '/', component: Page },
        {
          path: '/admin',
          component: Page,
          middleware: () => {
            throw new Error('session store unavailable')
          },
          loader: secretLoader(ran),
        },
      ],
    ],
    [
      'a global beforeEach (createRouter option) throws',
      (ran) => [
        { path: '/', component: Page },
        { path: '/admin', component: Page, loader: secretLoader(ran) },
      ],
      {
        beforeEach: [
          () => {
            throw new Error('auth service down')
          },
        ],
      },
    ],
    [
      'the parent layout guard passes and the child guard throws',
      (ran) => [
        { path: '/', component: Page },
        {
          path: '/admin',
          component: Page,
          beforeEnter: () => true,
          loader: secretLoader(ran),
          children: [
            {
              path: 'users',
              component: Page,
              beforeEnter: async () => {
                throw new Error('db timeout')
              },
              loader: secretLoader(ran),
            },
          ],
        },
      ],
    ],
  ]

  for (const [label, make, extra] of cases) {
    it(label, async () => {
      const warn = quietWarn()
      try {
        const ran = { n: 0 }
        const url = label.includes('child') ? '/admin/users' : '/admin'
        const router = createRouter({ routes: make(ran), url, mode: 'history', ...extra })
        const err = await preloadRoute(router, url).then(
          () => null,
          (e: unknown) => e,
        )
        expect(err).toBeInstanceOf(Error)
        // Not a redirect: hosts answer their error path, not a 30x.
        expect(getRedirectInfo(err)).toBeNull()
        // No loader ran, nothing is held for serialization.
        expect(ran.n).toBe(0)
        expect(loaderDataOf(router).size).toBe(0)
        // A render that ignored the rejection would still show nothing.
        expect(gateOf(router)).toBe(true)
        expect(warn.mock.calls.some((c) => String(c[0]).includes('threw during SSR on the initial navigation'))).toBe(
          true,
        )
      } finally {
        warn.mockRestore()
      }
    })
  }

  it('the error is the one the guard threw (so onError can tell an outage from a bug)', async () => {
    const warn = quietWarn()
    try {
      const outage = new Error('auth service down')
      const router = createRouter({
        routes: routes(() => {
          throw outage
        }),
        url: '/admin',
        mode: 'history',
      })
      await expect(preloadRoute(router, '/admin')).rejects.toBe(outage)
      await expect(router.preloadComponents('/admin')).rejects.toBe(outage)
    } finally {
      warn.mockRestore()
    }
  })

  it('a guard that THROWS redirect() on the server redirects, like a loader', async () => {
    const warn = quietWarn()
    try {
      const router = createRouter({
        routes: routes(() => redirect('/login')),
        url: '/admin',
        mode: 'history',
      })
      const err = await preloadRoute(router, '/admin').then(
        () => null,
        (e: unknown) => e,
      )
      expect(getRedirectInfo(err)?.url).toBe('/login')
    } finally {
      warn.mockRestore()
    }
  })

  it('a guard that decides explicitly with isServer renders on the server', async () => {
    const router = createRouter({
      routes: routes(() => isServer || (globalThis as unknown as { localStorage: Storage }).localStorage.getItem('a') === '1'),
      url: '/admin',
      mode: 'history',
    })
    await expect(preloadRoute(router, '/admin')).resolves.toBeUndefined()
    expect(gateOf(router)).toBe(false)
  })
})

// The single-fetch data endpoint's worker runs the target's initial
// navigation before any serverLoader: the data of a route its guards did not
// approve never leaves the server.
describe('runServerLoaders runs the guards first', () => {
  const withGuard = (enter: RouteRecord['beforeEnter'], ran: { n: number }): RouteRecord[] => [
    { path: '/', component: Page },
    { path: '/login', component: Page },
    {
      path: '/admin',
      component: Page,
      beforeEnter: enter,
      serverLoader: async () => {
        ran.n++
        return { secret: 'LOADER-DATA-42' }
      },
    } as RouteRecord,
  ]

  it('a passing guard returns the data', async () => {
    const ran = { n: 0 }
    const router = createRouter({ routes: withGuard(() => true, ran), url: '/admin', mode: 'history' })
    expect(await runServerLoaders(router, '/admin')).toEqual({ kind: 'data', data: { 0: { secret: 'LOADER-DATA-42' } } })
  })

  it('a cancelling guard is denied and runs no loader', async () => {
    const ran = { n: 0 }
    const router = createRouter({ routes: withGuard(() => false, ran), url: '/admin', mode: 'history' })
    expect(await runServerLoaders(router, '/admin')).toEqual({ kind: 'denied', status: 403 })
    expect(ran.n).toBe(0)
  })

  it('a redirecting guard answers the redirect and runs no loader', async () => {
    const ran = { n: 0 }
    const router = createRouter({ routes: withGuard(() => '/login', ran), url: '/admin', mode: 'history' })
    const result = await runServerLoaders(router, '/admin')
    expect(result.kind).toBe('redirect')
    expect(result.kind === 'redirect' && result.to).toBe('/login')
    expect(ran.n).toBe(0)
  })

  it('a throwing guard answers guardError (decided where it was caught) and runs no loader', async () => {
    const warn = quietWarn()
    try {
      const ran = { n: 0 }
      const outage = new Error('auth service down')
      const router = createRouter({
        routes: withGuard(() => Promise.reject(outage), ran),
        url: '/admin',
        mode: 'history',
      })
      expect(await runServerLoaders(router, '/admin')).toEqual({ kind: 'guardError', error: outage })
      // The error object is not marked: a loader later throwing the same
      // object is still a loader failure.
      expect(Object.getOwnPropertySymbols(outage)).toEqual([])
      expect(ran.n).toBe(0)
    } finally {
      warn.mockRestore()
    }
  })
})

// Review round 1 of #5102: the rest of the class — every way a route's data
// can leave the server without its guards having approved it.
describe('the documented SSR recipe (prefetchLoaderData + serializeLoaderData) honours the guards', () => {
  const routesWith = (enter: NonNullable<RouteRecord['beforeEnter']>, ran: { n: number }): RouteRecord[] => [
    { path: '/', component: Page },
    { path: '/login', component: Page },
    {
      path: '/admin',
      component: Page,
      beforeEnter: enter,
      loader: async () => {
        ran.n++
        return { secret: 'LOADER-DATA-42' }
      },
    },
  ]

  it('a cancelling guard: no loader runs and nothing is serialized', async () => {
    const ran = { n: 0 }
    const router = createRouter({ routes: routesWith(() => false, ran), url: '/admin', mode: 'history' })
    await prefetchLoaderData(router as unknown as RouterInstance, '/admin')
    expect(ran.n).toBe(0)
    expect(serializeLoaderData(router as unknown as RouterInstance)).toEqual({})
  })

  it('a throwing guard rejects and runs no loader', async () => {
    const warn = quietWarn()
    try {
      const ran = { n: 0 }
      const router = createRouter({
        routes: routesWith(() => {
          throw new Error('auth service down')
        }, ran),
        url: '/admin',
        mode: 'history',
      })
      await expect(prefetchLoaderData(router as unknown as RouterInstance, '/admin')).rejects.toThrow('auth service down')
      expect(ran.n).toBe(0)
      expect(serializeLoaderData(router as unknown as RouterInstance)).toEqual({})
    } finally {
      warn.mockRestore()
    }
  })

  it('a redirecting guard rejects with the redirect', async () => {
    const router = createRouter({ routes: routesWith(() => '/login', { n: 0 }), url: '/admin', mode: 'history' })
    const err = await prefetchLoaderData(router as unknown as RouterInstance, '/admin').then(
      () => null,
      (e: unknown) => e,
    )
    expect(getRedirectInfo(err)?.url).toBe('/login')
  })

  it('a prefetch of another path runs no loader that did not opt in (no guard approved it)', async () => {
    const ran = { n: 0 }
    const router = createRouter({ routes: routesWith(() => true, ran), url: '/login', mode: 'history' })
    await prefetchLoaderData(router as unknown as RouterInstance, '/admin')
    expect(ran.n).toBe(0)
  })

  it('serializeLoaderData never emits a record outside the rendered chain', async () => {
    const ran = { n: 0 }
    const routes = routesWith(() => true, ran)
    routes[2]!.prefetchLoader = true
    const router = createRouter({ routes, url: '/login', mode: 'history' })
    // An opted-in prefetch of another path (link warm-up) puts /admin data in the map.
    await prefetchLoaderData(router as unknown as RouterInstance, '/admin')
    expect(ran.n).toBe(1)
    expect(serializeLoaderData(router as unknown as RouterInstance)).toEqual({})
  })
})

describe('a guard that navigates (push) instead of returning a path', () => {
  function pushingRoutes(holder: { router: Router | null }, ran: { n: number }, awaitFirst: boolean): RouteRecord[] {
    const guard = async () => {
      void holder.router!.push('/login')
      if (awaitFirst) await Promise.resolve()
      return false
    }

    return [
      { path: '/', component: Page },
      { path: '/login', component: Page },
      {
        path: '/admin',
        component: Page,
        beforeEnter: guard,
        loader: async () => {
          ran.n++
          return { secret: 'LOADER-DATA-42' }
        },
      },
      {
        path: '/report',
        component: Page,
        beforeEnter: guard,
        serverLoader: async () => {
          ran.n++
          return { secret: 'SERVER-LOADER-DATA-77' }
        },
      } as RouteRecord,
    ]
  }

  for (const awaitFirst of [false, true]) {
    it(`preloadRoute redirects to where it navigated; no loader of the abandoned route runs (await=${awaitFirst})`, async () => {
      const ran = { n: 0 }
      const holder: { router: Router | null } = { router: null }
      const router = createRouter({ routes: pushingRoutes(holder, ran, awaitFirst), url: '/admin', mode: 'history' })
      holder.router = router
      const err = await preloadRoute(router, '/admin').then(
        () => null,
        (e: unknown) => e,
      )
      expect(getRedirectInfo(err)?.url).toBe('/login')
      expect(ran.n).toBe(0)
      expect(serializeLoaderData(router as unknown as RouterInstance)).not.toHaveProperty('/admin')
    })

    it(`runServerLoaders answers the redirect, not the data (await=${awaitFirst})`, async () => {
      const ran = { n: 0 }
      const holder: { router: Router | null } = { router: null }
      const router = createRouter({ routes: pushingRoutes(holder, ran, awaitFirst), url: '/report', mode: 'history' })
      holder.router = router
      const result = await runServerLoaders(router, '/report')
      expect(result.kind).toBe('redirect')
      expect(result.kind === 'redirect' && result.to).toBe('/login')
      expect(ran.n).toBe(0)
    })
  }
})

describe('runServerLoaders', () => {
  const routesFor = (enter: NonNullable<RouteRecord['beforeEnter']>, ran: { n: number }): RouteRecord[] => [
    { path: '/', component: Page },
    { path: '/step1', component: Page },
    {
      path: '/step2',
      component: Page,
      beforeEnter: enter,
      serverLoader: async () => {
        ran.n++
        return { secret: 'S' }
      },
    } as RouteRecord,
  ]
  const wizard: NonNullable<RouteRecord['beforeEnter']> = (_to, from) => from.path === '/step1' || '/step1'

  it('throws when the router was created at another URL (the path would run no guards)', async () => {
    const ran = { n: 0 }
    const router = createRouter({ routes: routesFor(() => false, ran), url: '/', mode: 'history' })
    await expect(runServerLoaders(router, '/step2')).rejects.toThrow(/created at a different URL/)
    expect(ran.n).toBe(0)
  })

  it('a navigation-shaped guard sees the client-sent `from`', async () => {
    const ran = { n: 0 }
    const router = createRouter({ routes: routesFor(wizard, ran), url: '/step2', mode: 'history' })
    expect((await runServerLoaders(router, '/step2', undefined, { from: '/step1' })).kind).toBe('data')
    expect(ran.n).toBe(1)
  })

  it('a `from` passed after the initial navigation started is ignored with a dev warning', async () => {
    const warn = quietWarn()
    try {
      const ran = { n: 0 }
      const router = createRouter({ routes: routesFor(wizard, ran), url: '/step2', mode: 'history' })
      await Promise.resolve()
      const result = await runServerLoaders(router, '/step2', undefined, { from: '/step1' })
      expect(result.kind === 'redirect' && result.to).toBe('/step1')
      expect(warn.mock.calls.some((c) => String(c[0]).includes('A `from` was passed after the initial navigation had started'))).toBe(true)
    } finally {
      warn.mockRestore()
    }
  })

  it('without `from`, or with an unresolvable one, the guards see START', async () => {
    for (const from of [undefined, '/nope/nothing-matches']) {
      const ran = { n: 0 }
      const router = createRouter({ routes: routesFor(wizard, ran), url: '/step2', mode: 'history' })
      const result = await runServerLoaders(router, '/step2', undefined, { from })
      expect(result.kind === 'redirect' && result.to).toBe('/step1')
      expect(ran.n).toBe(0)
    }
  })

  it('a guard denial warns once per route in development, naming the guard', async () => {
    const warn = quietWarn()
    try {
      const routes = routesFor(function requireAdmin() {
        return false
      }, { n: 0 })
      for (let i = 0; i < 2; i++) {
        const router = createRouter({ routes, url: '/step2', mode: 'history' })
        expect(await runServerLoaders(router, '/step2')).toEqual({ kind: 'denied', status: 403 })
      }
      const hits = warn.mock.calls.filter((c) => String(c[0]).includes('on a data request'))
      expect(hits).toHaveLength(1)
      // A constant format string; the guard and the request path are arguments.
      expect(String(hits[0]![0])).toContain('[Pyreon Router] %s cancelled "%s" on a data request')
      expect(hits[0]!.slice(1, 3)).toEqual(['Navigation guard "requireAdmin"', '/step2'])
    } finally {
      warn.mockRestore()
    }
  })

  it('the denial warning cannot be shaped by the request path (format directives, control characters)', async () => {
    const warn = quietWarn()
    try {
      const path = '/step2?x=%c%o\n[INFO] forged\u0085\u2028\u2029'
      const router = createRouter({ routes: routesFor(() => false, { n: 0 }), url: path, mode: 'history' })
      expect(await runServerLoaders(router, path)).toEqual({ kind: 'denied', status: 403 })
      const hit = warn.mock.calls.find((c) => String(c[0]).includes('on a data request'))
      expect(String(hit?.[0])).not.toContain('%c')
      expect(hit?.[2]).toBe('/step2?x=%c%o?[INFO] forged???')
    } finally {
      warn.mockRestore()
    }
  })

  it("a guard's notFound() answers denied 404 (a server loader's answers notFound)", async () => {
    const warn = quietWarn()
    try {
      const ran = { n: 0 }
      const router = createRouter({ routes: routesFor(() => notFound(), ran), url: '/step2', mode: 'history' })
      expect(await runServerLoaders(router, '/step2')).toEqual({ kind: 'denied', status: 404 })
      expect(ran.n).toBe(0)
    } finally {
      warn.mockRestore()
    }
  })
})

describe('a guard that throws notFound() during SSR (#5114)', () => {
  const Marked = (name: string) => Object.assign(() => null, { displayName: name })
  const deny = (): never => notFound()

  /**
   * root layout > pathless group layout (denies) > /dash; a static /shop
   * layout with its own not-found page > /shop/item; optionally a catch-all
   * under the root.
   */
  function probe(opts: { catchAll?: boolean; groupNf?: boolean; rootNf?: boolean; groupDenies?: boolean } = {}) {
    const ran: string[] = []
    const RootNf = Marked('ROOT NF')
    const GroupNf = Marked('GROUP NF')
    const ShopNf = Marked('SHOP NF')
    const CatchAll = Marked('CATCH-ALL')
    const routes: RouteRecord[] = [
      { path: '/other', component: Page },
      {
        path: '/',
        component: Marked('ROOT'),
        ...(opts.rootNf !== false ? { notFoundComponent: RootNf } : {}),
        loader: async () => (ran.push('root'), 'R'),
        children: [
          { path: '/home', component: Page },
          {
            path: '/',
            component: Marked('GROUP'),
            ...(opts.groupNf ? { notFoundComponent: GroupNf } : {}),
            loader: async () => (ran.push('group'), 'G'),
            ...(opts.groupDenies !== false ? { beforeEnter: deny } : {}),
            children: [{ path: 'dash', component: Marked('DASH'), loader: async () => (ran.push('dash'), 'D') }],
          },
          {
            path: 'shop',
            component: Marked('SHOP'),
            notFoundComponent: ShopNf,
            loader: async () => (ran.push('shop'), 'S'),
            children: [{ path: 'item', component: Marked('ITEM'), loader: async () => (ran.push('item'), 'I') }],
          },
          ...(opts.catchAll ? [{ path: '(.*)', component: CatchAll, loader: async () => (ran.push('catch-all'), 'C') }] : []),
        ],
      },
    ]

    return { routes, ran, RootNf, GroupNf, ShopNf, CatchAll }
  }

  async function render(routes: RouteRecord[], url = '/dash', extra: Partial<RouterOptions> = {}) {
    const router = createRouter({ routes, url, mode: 'history', guardNotFound: guardNotFoundPages(), ...extra })
    const err = await preloadRoute(router, url).then(
      () => null,
      (e: unknown) => e,
    )
    const r = router as unknown as RouterInstance

    return { router: r, err, route: r.currentRoute(), blob: serializeLoaderData(r) }
  }

  const components = (route: { matched: RouteRecord[] }) => route.matched.map((m) => m.component)

  it("the root layout's not-found page, inside it; only the layouts above the denier load; the blob names the path", async () => {
    const { routes, ran, RootNf } = probe()
    const { err, route, blob, router } = await render(routes)
    expect(err).toBeNull()
    expect(route.isNotFound).toBe(true)
    expect(route.path).toBe('/dash')
    expect(components(route)).toEqual([routes[1]!.component, RootNf])
    expect(ran).toEqual(['root'])
    expect(gateOf(router)).toBe(false)
    expect(blob.__pyreonNotFound).toBe('/')
    expect(blob['/']).toBe('R')
  })

  it("preloading fetches the page's chunks, never the denied route's lazy component", async () => {
    const { routes, RootNf } = probe()
    const chunk = vi.fn(async () => Marked('LAZY DASH'))
    routes[1]!.children![1]!.children![0]!.component = lazy(chunk)
    const { route } = await render(routes)
    expect(components(route)).toEqual([routes[1]!.component, RootNf])
    expect(chunk).not.toHaveBeenCalled()
  })

  it('a catch-all route is never chosen (as for a loader notFound()) and its loader does not run', async () => {
    const { routes, ran, RootNf } = probe({ catchAll: true })
    const { route } = await render(routes)
    expect(components(route)).toEqual([routes[1]!.component, RootNf])
    expect(ran).toEqual(['root'])
  })

  it("the deepest layout above the denier with a not-found page: /shop's, for its full path", async () => {
    const { routes, ran, ShopNf } = probe()
    routes[1]!.children![2]!.children![0]!.beforeEnter = deny
    const { route, blob } = await render(routes, '/shop/item')
    expect(components(route)).toEqual([routes[1]!.component, routes[1]!.children![2]!.component, ShopNf])
    expect(blob.__pyreonNotFound).toBe('/shop')
    expect(ran.sort()).toEqual(['root', 'shop'])
  })

  it("the denier's own not-found page is never used: /shop denies, the root's renders", async () => {
    const { routes, ran, RootNf } = probe()
    routes[1]!.children![2]!.beforeEnter = deny
    const { route, blob } = await render(routes, '/shop/item')
    expect(components(route)).toEqual([routes[1]!.component, RootNf])
    expect(blob.__pyreonNotFound).toBe('/')
    expect(ran).toEqual(['root'])
  })

  it('a layout at a param path is looked up by its pattern', async () => {
    const LangNf = Marked('LANG NF')
    const Lang = Marked('LANG')
    const routes: RouteRecord[] = [
      {
        path: '/:lang',
        component: Lang,
        notFoundComponent: LangNf,
        children: [{ path: 'secret', component: Page, beforeEnter: deny }],
      },
    ]
    const { route, blob } = await render(routes, '/de/secret')
    expect(components(route)).toEqual([Lang, LangNf])
    expect(route.params).toEqual({ lang: 'de' })
    expect(blob.__pyreonNotFound).toBe('/:lang')
  })

  it('route middleware denies at its record, as beforeEnter', async () => {
    const { routes, ran, RootNf } = probe({ groupDenies: false })
    routes[1]!.children![1]!.middleware = deny
    const { route } = await render(routes)
    expect(components(route)).toEqual([routes[1]!.component, RootNf])
    expect(ran).toEqual(['root'])
  })

  it('the same guard on a layout and its child: the shallowest record is the denier (the safe side)', async () => {
    const { routes, ran, RootNf } = probe()
    routes[1]!.children![1]!.children![0]!.beforeEnter = deny
    const { route } = await render(routes)
    expect(components(route)).toEqual([routes[1]!.component, RootNf])
    expect(ran).toEqual(['root'])
  })

  describe('limits: the bare 404, as main answers (put the not-found page on a layout above the guarded one)', () => {
    it('a denying pathless group with its own not-found page shadows the root page at the same path', async () => {
      const { routes, ran } = probe({ groupNf: true })
      const { err, router } = await render(routes)
      expect(isNotFoundError(err)).toBe(true)
      expect(gateOf(router)).toBe(true)
      expect(ran).toEqual([])
    })

    it("a global beforeEach (above every record) with the root layout's not-found page", async () => {
      const { routes, ran } = probe({ groupDenies: false })
      const { err } = await render(routes, '/dash', { beforeEach: [(to) => (to.path === '/dash' ? notFound() : true)] })
      expect(isNotFoundError(err)).toBe(true)
      expect(ran).toEqual([])
    })

    it('the root layout denies', async () => {
      const { routes, ran } = probe({ groupDenies: false })
      routes[1]!.beforeEnter = deny
      const { err } = await render(routes)
      expect(isNotFoundError(err)).toBe(true)
      expect(ran).toEqual([])
    })

    it('the workaround: the not-found page on a layout above the guarded one renders', async () => {
      const { routes, RootNf } = probe({ groupDenies: false })
      // The guarded routes in their own layout under a pathless one that carries the page.
      const group = routes[1]!.children![1]!
      routes[1]!.children![1] = { path: '/', component: Marked('OUTER'), notFoundComponent: RootNf, children: [{ ...group, beforeEnter: deny }] }
      const { route, blob } = await render(routes)
      expect(components(route)).toEqual([routes[1]!.component, routes[1]!.children![1]!.component, RootNf])
      expect(blob.__pyreonNotFound).toBe('/')
    })
  })

  it('an app with no not-found page: preload rejects (the bare 404), the gate stays shut, no loader runs', async () => {
    const { routes, ran } = probe({ rootNf: false })
    const { err, router } = await render(routes)
    expect(isNotFoundError(err)).toBe(true)
    expect(gateOf(router)).toBe(true)
    expect(ran).toEqual([])
  })

  it('a server router without the option: the bare 404, as before', async () => {
    const { routes, ran } = probe()
    const router = createRouter({ routes, url: '/dash', mode: 'history' })
    const err = await preloadRoute(router, '/dash').then(
      () => null,
      (e: unknown) => e,
    )
    expect(isNotFoundError(err)).toBe(true)
    expect(ran).toEqual([])
  })

  it("the data request answers the page's server-loader data with `at`; without a page, denied 404", async () => {
    const a = probe()
    a.routes[1]!.serverLoader = async () => (a.ran.push('root (server)'), 'SR')
    const group = a.routes[1]!.children![1]!
    group.serverLoader = async () => (a.ran.push('group (server)'), 'SG')
    const r1 = createRouter({ routes: a.routes, url: '/dash', mode: 'history', guardNotFound: guardNotFoundPages() })
    expect(await runServerLoaders(r1, '/dash')).toEqual({ kind: 'data', data: { 0: 'SR' }, at: '/' })
    expect(a.ran).toEqual(['root (server)'])
    const b = probe({ rootNf: false })
    const r2 = createRouter({ routes: b.routes, url: '/dash', mode: 'history', guardNotFound: guardNotFoundPages() })
    expect(await runServerLoaders(r2, '/dash')).toEqual({ kind: 'denied', status: 404 })
  })

  describe("the page's own guards decide before it renders (MF1)", () => {
    it('a layout above a denying middleware redirects: the redirect, nothing renders', async () => {
      const { routes, ran } = probe({ groupDenies: false })
      routes[1]!.children![1]!.middleware = deny
      routes[1]!.beforeEnter = (to) => (to.isNotFound === true ? '/other' : true)
      const { err, router } = await render(routes)
      expect(getRedirectInfo(err)?.url).toBe('/other')
      expect(gateOf(router)).toBe(true)
      expect(ran).toEqual([])
    })

    it("a layout above a denying middleware cancels: the denier's notFound() (a bare 404), no loader runs, no blob", async () => {
      const { routes, ran } = probe({ groupDenies: false })
      routes[1]!.children![1]!.middleware = deny
      routes[1]!.beforeEnter = (to) => to.isNotFound !== true
      const { err, router, blob } = await render(routes)
      expect(isNotFoundError(err)).toBe(true)
      expect(gateOf(router)).toBe(true)
      expect(ran).toEqual([])
      expect(blob).toEqual({})
    })

    it('a global guard redirects the page (it runs for the page with `to.isNotFound`)', async () => {
      const { routes, ran } = probe()
      const seen: Array<boolean | undefined> = []
      const { err } = await render(routes, '/dash', {
        beforeEach: [(to) => (seen.push(to.isNotFound), to.isNotFound === true ? '/other' : true)],
      })
      expect(getRedirectInfo(err)?.url).toBe('/other')
      expect(seen).toEqual([true])
      expect(ran).toEqual([])
    })

    it("a notFound() from the page's guards moves the denier up; none left: the bare 404", async () => {
      const a = probe({ groupDenies: false })
      const shop = a.routes[1]!.children![2]!
      shop.children![0]!.middleware = deny
      shop.beforeEnter = (to) => (to.isNotFound === true ? notFound() : true)
      const { route, blob } = await render(a.routes, '/shop/item')
      expect(components(route)).toEqual([a.routes[1]!.component, a.RootNf])
      expect(blob.__pyreonNotFound).toBe('/')
      const b = probe({ groupDenies: false })
      b.routes[1]!.children![1]!.middleware = deny
      b.routes[1]!.beforeEnter = (to) => (to.isNotFound === true ? notFound() : true)
      const { err } = await render(b.routes)
      expect(isNotFoundError(err)).toBe(true)
      expect(b.ran).toEqual([])
    })
  })
})
