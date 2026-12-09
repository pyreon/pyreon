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

describe("a guard's notFound() denies its record on the client too", () => {
  const RootNF = () => null
  const AdminNF = () => null
  function tree(adminGuard: (() => never) | undefined, imported: { n: number }): RouteRecord[] {
    return [
      {
        path: '/',
        component: Page,
        notFoundComponent: RootNF,
        children: [
          { path: 'home', component: Page },
          {
            path: 'admin',
            component: lazy(() => {
              imported.n++
              return Promise.resolve({ default: Page })
            }),
            notFoundComponent: AdminNF,
            ...(adminGuard ? { beforeEnter: adminGuard } : {}),
            children: [{ path: 'users', component: Page, notFoundComponent: AdminNF }],
          },
        ],
      },
    ]
  }
  const deny = (): never => notFound()
  const leaf = (r: { currentRoute: () => { matched: RouteRecord[] } }) => r.currentRoute().matched.at(-1)?.component

  it('a navigation renders the root not-found inside the root layout only', async () => {
    const imported = { n: 0 }
    const router = createRouter({ routes: tree(deny, imported), mode: 'memory', url: '/home' })
    expect(await router.push('/admin/users')).toBe('committed')
    expect(router.currentRoute().matched.map((r) => r.path)[0]).toBe('/')
    expect(router.currentRoute().matched).toHaveLength(2)
    expect(leaf(router)).toBe(RootNF)
    expect(imported.n).toBe(0)
  })

  it('the initial navigation (hydration) does the same and loads no admin module', async () => {
    const imported = { n: 0 }
    const router = createRouter({ routes: tree(deny, imported), mode: 'memory', url: '/admin/users' })
    expect(await router.preloadComponents('/admin/users')).toBe(false)
    expect(leaf(router)).toBe(RootNF)
    expect(imported.n).toBe(0)
  })

  it('a global beforeEach notFound() leaves nothing of the target chain', async () => {
    const imported = { n: 0 }
    const router = createRouter({ routes: tree(undefined, imported), mode: 'memory', url: '/home', beforeEach: [(to) => (to.path === '/admin/users' ? deny() : true)] })
    expect(await router.push('/admin/users')).toBe('committed')
    expect(router.currentRoute().isNotFound).toBe(true)
    expect(router.currentRoute().matched).toEqual([])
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
