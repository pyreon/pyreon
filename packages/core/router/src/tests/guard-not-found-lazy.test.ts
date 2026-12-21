/**
 * #5114 round 2: the browser side of a guard's not-found page loads on the
 * first denial in the browser (`lazyGuardNotFoundPages`), so a guard-less app
 * does not ship it and a hydrated guard page does not load it.
 *  - loaded once, on the first denial; never for hydrating a page the server
 *    rendered (the blob names it);
 *  - a chunk that fails to load cancels the navigation as a router without
 *    the option does: one dev warning, no unhandled rejection; the next
 *    denial tries again;
 *  - a navigation that starts while the chunk loads wins.
 * And the page's own guards refusing it (a cancel, a thrown error, sync or
 * async, a layout's `beforeEnter` or a global guard) cancels a client
 * navigation; the server half is `guard-not-found-refused-ssr.test.ts`.
 */
import * as pagesModule from '../guard-not-found'
import { guardNotFoundPages } from '../guard-not-found'
import { lazyGuardNotFoundPages } from '../guard-not-found-lazy'
import { hydrateLoaderData } from '../loader'
import { notFound } from '../not-found'
import { createRouter } from '../router'
import type { GuardNotFoundPages, RouteRecord, RouterInstance } from '../types'

const Page = () => null
const RootNf = () => null
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 1))

/** root (its not-found page) > /home, /dash (denies), /other. */
function app(): RouteRecord[] {
  return [
    {
      path: '/',
      component: Page,
      notFoundComponent: RootNf,
      children: [
        { path: 'home', component: Page },
        { path: 'dash', component: Page, beforeEnter: () => notFound() },
        { path: 'other', component: Page },
      ],
    },
  ]
}

async function at(guardNotFound: GuardNotFoundPages, routes = app(), url = '/home'): Promise<RouterInstance> {
  window.history.replaceState(null, '', url)
  const router = createRouter({ routes, mode: 'history', guardNotFound }) as unknown as RouterInstance
  await router.preloadComponents(url)

  return router
}

// The Node process, typed as far as this file uses it (the router's types carry no `@types/node`).
const proc = (globalThis as unknown as {
  process: { on(event: string, fn: (r: unknown) => void): void; off(event: string, fn: (r: unknown) => void): void }
}).process

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('lazyGuardNotFoundPages', () => {
  it('loads the page selection on the first denial, once, and renders the page', async () => {
    const load = vi.fn(async () => pagesModule)
    const router = await at(lazyGuardNotFoundPages(load))
    expect(load).not.toHaveBeenCalled()
    expect(await router.push('/dash')).toBe('committed')
    expect(router.currentRoute().isNotFound).toBe(true)
    expect(router.currentRoute().matched.at(-1)!.component).toBe(RootNf)
    await router.push('/home')
    expect(await router.push('/dash')).toBe('committed')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('hydrating a guard page the server rendered does not load it', async () => {
    const load = vi.fn(async () => pagesModule)
    window.history.replaceState(null, '', '/dash')
    const router = createRouter({ routes: app(), mode: 'history', guardNotFound: lazyGuardNotFoundPages(load) })
    hydrateLoaderData(router as never, { __pyreonNotFound: '/' })
    await (router as unknown as RouterInstance).preloadComponents('/dash')
    expect((router as unknown as RouterInstance).currentRoute().isNotFound).toBe(true)
    expect(load).not.toHaveBeenCalled()
  })

  it('a browser router WITHOUT the option still hydrates a guard page the server sent (a hand-built client)', async () => {
    window.history.replaceState(null, '', '/dash')
    const router = createRouter({ routes: app(), mode: 'history' }) as unknown as RouterInstance
    hydrateLoaderData(router as never, { __pyreonNotFound: '/' })
    await router.preloadComponents('/dash')
    expect(router.currentRoute().path).toBe('/dash')
    expect(router.currentRoute().isNotFound).toBe(true)
    expect(router.currentRoute().matched.at(-1)!.component).toBe(RootNf)
    // A denial in the browser without the option: the navigation is cancelled.
    await router.push('/home')
    expect(await router.push('/dash')).toBe('cancelled')
  })

  it('a chunk that fails to load: the navigation is cancelled, one warning, no unhandled rejection; the next denial retries', async () => {
    const unhandled = vi.fn()
    proc.on('unhandledRejection', unhandled)
    try {
      const load = vi.fn<() => Promise<typeof pagesModule>>(async () => {
        throw new TypeError('Failed to fetch dynamically imported module')
      })
      const router = await at(lazyGuardNotFoundPages(load))
      expect(await router.push('/dash')).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/home')
      expect(window.location.pathname).toBe('/home')
      expect(warn.mock.calls.filter((c: unknown[]) => String(c[0]).includes('could not load'))).toHaveLength(1)
      load.mockImplementation(async () => pagesModule)
      expect(await router.push('/dash')).toBe('committed')
      expect(load).toHaveBeenCalledTimes(2)
      await tick()
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      proc.off('unhandledRejection', unhandled)
    }
  })

  it('a navigation that starts while the chunk loads wins', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    const router = await at(lazyGuardNotFoundPages(async () => (await gate, pagesModule)))
    const denied = router.push('/dash')
    await tick()
    const newer = router.push('/other')
    release()
    expect(await newer).toBe('committed')
    expect(await denied).toBe('superseded')
    expect(router.currentRoute().path).toBe('/other')
    expect(router.currentRoute().isNotFound).not.toBe(true)
  })
})

describe("the not-found page's own guards refuse it", () => {
  const refusals: Record<string, () => boolean | Promise<boolean>> = {
    'returns false': () => false,
    'resolves false': async () => (await tick(), false),
    'throws an Error': () => {
      throw new Error('guard failed')
    },
    'rejects with an Error': async () => {
      await tick()
      throw new Error('guard failed')
    },
  }
  /** /app (its not-found page) > p/:id, whose middleware denies; `refuse` on /app's beforeEnter or globally. */
  const routes = (refuse: () => boolean | Promise<boolean>, where: 'beforeEnter' | 'global'): RouteRecord[] => [
    { path: '/home', component: Page },
    {
      path: '/app',
      component: Page,
      notFoundComponent: RootNf,
      ...(where === 'beforeEnter' ? { beforeEnter: (to) => (to.isNotFound === true ? refuse() : true) } : {}),
      children: [{ path: 'p/:id', component: Page, middleware: () => notFound() }],
    },
  ]

  for (const [what, refuse] of Object.entries(refusals)) {
    for (const where of ['beforeEnter', 'global'] as const) {
      it(`${where} ${what}: a client navigation is cancelled`, async () => {
        const router = await at(guardNotFoundPages(), routes(refuse, where))
        if (where === 'global') router.beforeEach((to) => (to.isNotFound === true ? refuse() : true))
        expect(await router.push('/app/p/1')).toBe('cancelled')
        expect(router.currentRoute().path).toBe('/home')
      })

    }
  }

  it('a thrown error is named in a dev warning', async () => {
    const router = await at(
      guardNotFoundPages(),
      routes(() => {
        throw new Error('guard failed')
      }, 'beforeEnter'),
    )
    await router.push('/app/p/1')
    expect(warn.mock.calls.some((c: unknown[]) => String(c[0]).includes('threw, so the guard\'s notFound() is answered without a page'))).toBe(true)
  })
})

describe('guardNotFoundPages({ onDenial })', () => {
  it("runs at each denial that has a page, before the page's guards", async () => {
    const order: string[] = []
    const router = await at(guardNotFoundPages({ onDenial: () => void order.push('denial') }))
    router.beforeEach((to) => (to.isNotFound === true && order.push('page-guard'), true))
    order.length = 0
    expect(await router.push('/dash')).toBe('committed')
    expect(order).toEqual(['denial', 'page-guard'])
  })
})
