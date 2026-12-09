// @vitest-environment node
import { isServer } from '@pyreon/reactivity'
import { getRedirectInfo, redirect } from '../redirect'
import { preloadRoute, runServerLoaders } from '../server-loaders'
import { createRouter } from '../router'
import type { RouteRecord, RouterInstance } from '../types'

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
    expect(await runServerLoaders(router, '/admin')).toEqual({ kind: 'denied' })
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

  it('a throwing guard rejects and runs no loader', async () => {
    const warn = quietWarn()
    try {
      const ran = { n: 0 }
      const router = createRouter({
        routes: withGuard(() => Promise.reject(new Error('auth service down')), ran),
        url: '/admin',
        mode: 'history',
      })
      await expect(runServerLoaders(router, '/admin')).rejects.toThrow('auth service down')
      expect(ran.n).toBe(0)
    } finally {
      warn.mockRestore()
    }
  })
})
