/**
 * #5106 review round 2, the CLIENT half:
 *  - the ONE rule for a data request's `from` (what the server's guards see):
 *    a navigation to another location sends the route it leaves; reloading
 *    the route on screen (revalidate, a replace of the current URL, the SPA
 *    cold start) sends the `from` of the navigation that committed it, or
 *    none (START); after a guard redirect A → B, B's `from` is the route on
 *    screen when the navigation to A started.
 *  - a guard's `notFound()` on the client cancels (the server answers a bare
 *    404; a not-found PAGE comes from a loader's `notFound()`).
 */
import { createRouter } from '../router'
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

describe("a guard's notFound() on the client cancels (as on main; a not-found PAGE comes from a loader)", () => {
  const nfRoutes = (loader: () => Promise<number>): RouteRecord[] => [
    { path: '/', component: Page, notFoundComponent: Page, children: [] },
    { path: '/x', component: Page, beforeEnter: () => notFound(), loader },
  ]

  it('a navigation is cancelled: the URL and route stay, no loader runs', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const loader = vi.fn(async () => 1)
      const router = createRouter({ routes: nfRoutes(loader), mode: 'memory', url: '/' })
      expect(await router.push('/x')).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/')
      expect(router.currentRoute().isNotFound).not.toBe(true)
      expect(loader).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('the initial navigation is cancelled: nothing approved, the gate stays set', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const loader = vi.fn(async () => 1)
      const router = createRouter({ routes: nfRoutes(loader), mode: 'memory', url: '/x' }) as unknown as RouterInstance
      expect(await router.preloadComponents('/x')).toBe(false)
      expect(router._initialGate()).toBe(true)
      expect(loader).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('a beforeLeave guard that throws notFound() cancels too', async () => {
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
    } finally {
      warn.mockRestore()
    }
  })
})
