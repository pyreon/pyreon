/**
 * #5106 review round 2, the CLIENT half:
 *  - the ONE rule for a data request's `from` (what the server's guards see):
 *    a navigation to another location sends the route it leaves; reloading
 *    the route on screen (revalidate, a replace of the current URL, the SPA
 *    cold start) sends the `from` of the navigation that committed it, or
 *    none (START); after a guard redirect A → B, B's `from` is the route on
 *    screen when the navigation to A started.
 *  - a guard's `notFound()` behaves like a loader's on the client too.
 */
import { lazy } from '../types'
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { RouterProvider, RouterView } from '../index'
import { hydrateLoaderData } from '../loader'
import { createRouter } from '../router'
import { notFound } from '../not-found'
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
  ({ path, component: Page, hasServerLoader: true, ...extra }) as RouteRecord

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

describe("a guard's notFound() on the client", () => {
  const nfRoutes = (): RouteRecord[] => [
    { path: '/', component: Page, notFoundComponent: Page, children: [] },
    { path: '/x', component: Page, beforeEnter: () => notFound(), loader: vi.fn(async () => 1) },
  ]

  it('a navigation commits into the not-found state instead of cancelling', async () => {
    const r = nfRoutes()
    const router = createRouter({ routes: r, mode: 'memory', url: '/' })
    expect(await router.push('/x')).toBe('committed')
    expect(router.currentRoute().path).toBe('/x')
    expect(router.currentRoute().isNotFound).toBe(true)
    expect(r[1]!.loader).not.toHaveBeenCalled()
  })

  it('the initial navigation (hydrating a server 404) shows the not-found chain, the gate open', async () => {
    const router = createRouter({ routes: nfRoutes(), mode: 'memory', url: '/x' }) as unknown as RouterInstance
    expect(await router.preloadComponents('/x')).toBe(false)
    expect(router._initialGate()).toBe(false)
    expect(router.currentRoute().isNotFound).toBe(true)
  })
})

describe("a guard's notFound() is answered on the client exactly like an unmatched URL", () => {
  const RootNF = () => null
  const AdminNF = () => null
  function tree(opts: { adminGuard?: boolean; childGuard?: boolean }, counts: { imported: number; root: number; guarded: number }): RouteRecord[] {
    const deny = (): never => notFound()
    return [
      {
        path: '/',
        component: Page,
        notFoundComponent: RootNF,
        loader: async () => {
          counts.root++
          return { user: 'alice' }
        },
        children: [
          { path: 'home', component: Page },
          {
            path: 'admin',
            component: lazy(() => {
              counts.imported++
              return Promise.resolve({ default: Page })
            }),
            notFoundComponent: AdminNF,
            meta: { title: 'ADMIN SECRET TITLE' },
            ...(opts.adminGuard ? { beforeEnter: deny } : {}),
            loader: async () => {
              counts.guarded++
              return 1
            },
            children: [{ path: 'users', component: Page, notFoundComponent: AdminNF, ...(opts.childGuard ? { beforeEnter: deny } : {}) }],
          },
        ],
      },
    ]
  }
  const shape = (r: { currentRoute: () => { matched: RouteRecord[]; isNotFound?: boolean; meta: unknown } }) => ({
    chain: r.currentRoute().matched.map((m) => m.component),
    isNotFound: r.currentRoute().isNotFound,
    meta: r.currentRoute().meta,
  })

  async function unmatchedBaseline() {
    const counts = { imported: 0, root: 0, guarded: 0 }
    const router = createRouter({ routes: tree({}, counts), mode: 'memory', url: '/home' })
    await router.push('/__definitely-not-a-route__')

    return { shape: shape(router), counts }
  }

  for (const [label, opts] of [
    ['the admin layout guard', { adminGuard: true }],
    ['a child guard under a passing admin layout', { childGuard: true }],
  ] as const) {
    it(`${label}: a navigation commits what an unmatched URL commits`, async () => {
      const base = await unmatchedBaseline()
      expect(base.shape.chain.at(-1)).toBe(RootNF)
      const counts = { imported: 0, root: 0, guarded: 0 }
      const router = createRouter({ routes: tree(opts, counts), mode: 'memory', url: '/home' })
      expect(await router.push('/admin/users')).toBe('committed')
      expect(router.currentRoute().path).toBe('/admin/users')
      expect(shape(router)).toEqual(base.shape)
      expect(counts).toEqual(base.counts)
    })
  }

  it('the initial navigation (hydration) does the same and loads no admin module', async () => {
    const counts = { imported: 0, root: 0, guarded: 0 }
    const router = createRouter({ routes: tree({ adminGuard: true }, counts), mode: 'memory', url: '/admin/users' })
    expect(await router.preloadComponents('/admin/users')).toBe(false)
    expect(router.currentRoute().matched.at(-1)?.component).toBe(RootNF)
    expect(counts.imported).toBe(0)
  })

  it('a global beforeEach notFound() commits what an unmatched URL commits', async () => {
    const base = await unmatchedBaseline()
    const counts = { imported: 0, root: 0, guarded: 0 }
    const router = createRouter({
      routes: tree({}, counts),
      mode: 'memory',
      url: '/home',
      beforeEach: [(to) => (to.path === '/admin/users' ? notFound() : true)],
    })
    expect(await router.push('/admin/users')).toBe('committed')
    expect(shape(router)).toEqual(base.shape)
    expect(counts).toEqual(base.counts)
  })

  it('the data endpoint answering { notFound: "route" } (a SERVER guard) commits the unmatched state, the client guard passing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ notFound: 'route' })))
    const base = await unmatchedBaseline()
    const counts = { imported: 0, root: 0, guarded: 0 }
    const routes = tree({}, counts)
    // The page has a server loader; its guard runs only on the server.
    const users = routes[0]!.children![1]!.children![0]! as RouteRecord
    users.hasServerLoader = true
    const router = createRouter({ routes, mode: 'memory', url: '/home' })
    expect(await router.push('/admin/users')).toBe('committed')
    expect(router.currentRoute().path).toBe('/admin/users')
    expect(shape(router)).toEqual(base.shape)
    expect(counts.guarded).toBe(0)
  })

  it('a real mount after hydrating the unmatched marker shows the root not-found, never the admin layout', async () => {
    const Root = () => h('div', null, 'ROOT LAYOUT ', h(RouterView, null))
    const counts = { imported: 0 }
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: Root,
        notFoundComponent: () => h('p', null, 'ROOT NF'),
        children: [
          {
            path: 'admin',
            component: lazy(() => {
              counts.imported++
              return Promise.resolve({ default: () => h('div', null, 'ADMIN LAYOUT ', h(RouterView, null)) })
            }),
            notFoundComponent: () => h('p', null, 'ADMIN NF'),
            children: [{ path: 'users', component: () => h('p', null, 'USERS') }],
          },
        ],
      },
    ]
    const router = createRouter({ routes, mode: 'memory', url: '/admin/users' }) as unknown as RouterInstance
    hydrateLoaderData(router, { __pyreonUnmatched: true })
    await router.preloadComponents('/admin/users')
    const el = document.createElement('div')
    const dispose = mount(h(RouterProvider, { router: router as never }, h(RouterView, null)), el)
    try {
      expect(el.textContent).toContain('ROOT LAYOUT')
      expect(el.textContent).toContain('ROOT NF')
      expect(el.textContent).not.toContain('ADMIN')
      expect(counts.imported).toBe(0)
    } finally {
      dispose()
    }
  })

  it('hydrating a blob with the unmatched marker shows the unmatched chain, even when the client guard passes', async () => {
    const counts = { imported: 0, root: 0, guarded: 0 }
    const router = createRouter({ routes: tree({}, counts), mode: 'memory', url: '/admin/users' }) as unknown as RouterInstance
    expect(hydrateLoaderData(router, { __pyreonUnmatched: true, '/': { user: 'alice' } })).toBe(true)
    await router.preloadComponents('/admin/users')
    expect(router.currentRoute().matched.at(-1)?.component).toBe(RootNF)
    expect(router.currentRoute().meta).toEqual({})
    expect(counts.imported).toBe(0)
  })

  it('a beforeLeave guard that throws notFound() cancels (it has no say over the target)', async () => {
    const router = createRouter({
      routes: [
        { path: '/', component: Page },
        { path: '/a', component: Page, beforeLeave: () => notFound() },
        { path: '/b', component: Page },
      ],
      mode: 'memory',
      url: '/a',
    })
    await router.preloadComponents('/a')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(await router.push('/b')).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/a')
      expect(router.currentRoute().isNotFound).not.toBe(true)
    } finally {
      warn.mockRestore()
    }
  })
})
