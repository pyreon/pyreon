/**
 * #5114 round 2: the browser side of a guard's not-found page loads on the
 * first denial in the browser (`lazyGuardNotFoundPages`), so a guard-less app
 * does not ship it and a hydrated guard page does not load it.
 *  - loaded once, on the first denial; never for hydrating a page the server
 *    rendered (the blob names it), nor for a throw that can have no page (any
 *    other error, a `beforeLeave`);
 *  - a refused first load does not wait for it, nor for a chunk that never
 *    arrives: nothing of the route is approved, and the page follows;
 *  - a chunk that fails to load (after the route chunk retries) fails the
 *    navigation as a route chunk does: a stale deploy loads the target as a
 *    document, anything else is reported and cancels; no unhandled
 *    rejection; the next denial tries again;
 *  - a navigation that starts while the chunk loads wins.
 * And the page's own guards refusing it (a cancel, a thrown error, sync or
 * async, a layout's `beforeEnter` or a global guard) cancels a client
 * navigation (a thrown error is reported, as on any route); the server half is `guard-not-found-refused-ssr.test.ts`.
 */
import * as pagesModule from '../guard-not-found'
import { guardNotFoundPages } from '../guard-not-found'
import { lazyGuardNotFoundPages } from '../guard-not-found-lazy'
import { hydrateLoaderData } from '../loader'
import { notFound } from '../not-found'
import { redirect } from '../redirect'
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

  it.each([
    ['on a click', '/home'],
    ['on the first load', '/broken'],
  ])('a guard that throws anything else does not load it, %s: its own error is reported', async (_, start) => {
    const failure = new Error('the guard is broken')
    const onError = vi.fn()
    // A chunk that never arrives: the answer must not wait for it.
    const load = vi.fn(() => new Promise<typeof pagesModule>(() => {}))
    const routes = app()
    routes[0]!.children!.push({
      path: 'broken',
      component: Page,
      beforeEnter: () => {
        throw failure
      },
    })
    window.history.replaceState(null, '', start)
    const router = createRouter({ routes, mode: 'history', onError, guardNotFound: lazyGuardNotFoundPages(load) }) as unknown as RouterInstance
    const loaded = router.preloadComponents(start)
    const outcome = start === '/home' ? loaded.then(() => router.push('/broken')) : loaded
    expect(await Promise.race([outcome, new Promise((r) => setTimeout(() => r('still waiting'), 50))])).toBe(start === '/home' ? 'cancelled' : false)
    expect(load).not.toHaveBeenCalled()
    expect(onError.mock.calls.map(([error]) => error)).toEqual([failure])
  })

  it('a `beforeLeave` that throws notFound() does not load it: it can have no page', async () => {
    const load = vi.fn(() => new Promise<typeof pagesModule>(() => {}))
    const routes = app()
    routes[0]!.children![0]!.beforeLeave = () => notFound()
    const router = await at(lazyGuardNotFoundPages(load), routes)
    expect(await Promise.race([router.push('/other'), new Promise((r) => setTimeout(() => r('still waiting'), 50))])).toBe('cancelled')
    expect(load).not.toHaveBeenCalled()
  })

  it('a refused first load is answered while the chunk loads: nothing of the route, then the page', async () => {
    let arrive!: () => void
    const chunk = new Promise<void>((r) => {
      arrive = r
    })
    window.history.replaceState(null, '', '/dash')
    const router = createRouter({
      routes: app(),
      mode: 'history',
      guardNotFound: lazyGuardNotFoundPages(async () => (await chunk, pagesModule)),
    }) as unknown as RouterInstance
    let isReady = false
    void router.isReady().then(() => (isReady = true))
    expect(await Promise.race([router.preloadComponents('/dash'), new Promise((r) => setTimeout(() => r('still waiting'), 50))])).toBe(false)
    expect(router.currentRoute().matched).toEqual([])
    // The navigation itself goes on until the page is there.
    expect([router.pending(), isReady]).toEqual([true, false])
    arrive()
    await router.isReady()
    expect(router.currentRoute().matched.at(-1)!.component).toBe(RootNf)
    expect(router.pending()).toBe(false)
  })

  it.each([
    ['the first load', false],
    ['the first load and its replay', true],
  ])('a refused first load whose chunk never arrives stays refused (%s): reported once, no error state, no reload', async (_, replay) => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    const replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      for (const failure of [new Error('offline'), new TypeError('Failed to fetch dynamically imported module')]) {
        const onError = vi.fn()
        const load = vi.fn<() => Promise<typeof pagesModule>>(async () => {
          throw failure
        })
        window.history.replaceState(null, '', '/dash')
        const router = createRouter({ routes: app(), mode: 'history', onError, guardNotFound: lazyGuardNotFoundPages(load) }) as unknown as RouterInstance
        expect(await router.preloadComponents('/dash')).toBe(false)
        // What zero's client does with a page that came without loader data.
        const replayed = replay ? router.replace('/dash') : undefined
        await vi.advanceTimersByTimeAsync(4000)
        if (replay) expect(await replayed).toBe('cancelled')
        expect(load).toHaveBeenCalledTimes(4)
        expect(onError.mock.calls.map(([error]) => error)).toEqual([failure])
        expect(router.currentRoute().matched).toEqual([])
        expect(router._initialError.peek()).toBeNull()
      }
      expect([reload, assign, replace].map((f) => f.mock.calls.length)).toEqual([0, 0, 0])
    } finally {
      vi.useRealTimers()
    }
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

  it('a stale chunk (after a deploy) loads the target as a document, as a stale route chunk does; nothing commits', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      const onError = vi.fn()
      const load = vi.fn<() => Promise<typeof pagesModule>>(async () => {
        throw new TypeError('Failed to fetch dynamically imported module')
      })
      window.history.replaceState(null, '', '/home')
      const router = createRouter({ routes: app(), mode: 'history', onError, guardNotFound: lazyGuardNotFoundPages(load) }) as unknown as RouterInstance
      await router.preloadComponents('/home')
      const pushed = router.push('/dash')
      await vi.advanceTimersByTimeAsync(4000)
      await pushed
      // The route chunk retry policy: the first load and three retries.
      expect(load).toHaveBeenCalledTimes(4)
      expect(assign).toHaveBeenCalledWith(`${window.location.origin}/dash`)
      expect(router.currentRoute().path).toBe('/home')
      expect(onError).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('a chunk that fails otherwise: reported once (onError), the navigation cancelled, no unhandled rejection; the next denial loads again', async () => {
    const unhandled = vi.fn()
    proc.on('unhandledRejection', unhandled)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      const failure = new Error('offline')
      const onError = vi.fn()
      const load = vi.fn<() => Promise<typeof pagesModule>>(async () => {
        throw failure
      })
      window.history.replaceState(null, '', '/home')
      const router = createRouter({ routes: app(), mode: 'history', onError, guardNotFound: lazyGuardNotFoundPages(load) }) as unknown as RouterInstance
      await router.preloadComponents('/home')
      const pushed = router.push('/dash')
      await vi.advanceTimersByTimeAsync(4000)
      expect(await pushed).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/home')
      expect(window.location.pathname).toBe('/home')
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0]![0]).toBe(failure)
      load.mockImplementation(async () => pagesModule)
      expect(await router.push('/dash')).toBe('committed')
      expect(load).toHaveBeenCalledTimes(5)
      await vi.advanceTimersByTimeAsync(10)
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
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

  it("a thrown error is the navigation's error, as on any route: reported (onError), not swallowed", async () => {
    const failure = new Error('guard failed')
    const onError = vi.fn()
    window.history.replaceState(null, '', '/home')
    const router = createRouter({
      routes: routes(() => {
        throw failure
      }, 'beforeEnter'),
      mode: 'history',
      onError,
      guardNotFound: guardNotFoundPages(),
    }) as unknown as RouterInstance
    await router.preloadComponents('/home')
    expect(await router.push('/app/p/1')).toBe('cancelled')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0]![0]).toBe(failure)
  })

  it.each(['beforeEnter', 'global'] as const)('on the first load an error of the page is reported once and shows no error state, a thrown redirect() is not reported (%s)', async (where) => {
    const failure = new Error('guard failed')
    for (const [thrower, reported] of [
      [() => redirect('/home'), []],
      [
        () => {
          throw failure
        },
        [failure],
      ],
    ] as const) {
      const onError = vi.fn()
      window.history.replaceState(null, '', '/app/p/1')
      const router = createRouter({ routes: routes(thrower, where), mode: 'history', onError, guardNotFound: guardNotFoundPages() }) as unknown as RouterInstance
      if (where === 'global') router.beforeEach((to) => (to.isNotFound === true ? thrower() : true))
      await router.isReady()
      expect(onError.mock.calls.map(([error]) => error)).toEqual(reported)
      expect(router._initialError.peek()).toBeNull()
      expect(router.currentRoute().matched).toEqual([])
    }
  })

  it('a cancel is not reported: the denial stays bare', async () => {
    const onError = vi.fn()
    window.history.replaceState(null, '', '/home')
    const router = createRouter({ routes: routes(() => false, 'beforeEnter'), mode: 'history', onError, guardNotFound: guardNotFoundPages() }) as unknown as RouterInstance
    await router.preloadComponents('/home')
    expect(await router.push('/app/p/1')).toBe('cancelled')
    expect(onError).not.toHaveBeenCalled()
  })
})

describe('guardNotFoundPages(): one run per denied navigation', () => {
  it('a global guard runs once per denied push, not again for the page', async () => {
    const order: string[] = []
    const router = await at(guardNotFoundPages())
    router.beforeEach((to) => (order.push(to.isNotFound === true ? 'page' : 'route'), true))
    order.length = 0
    expect(await router.push('/dash')).toBe('committed')
    // `/dash`'s beforeEnter denies before the global guards: they run once, for the page.
    expect(order).toEqual(['page'])
  })
})
