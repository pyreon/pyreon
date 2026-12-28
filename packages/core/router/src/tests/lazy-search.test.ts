// A `search` that lives in a lazily loaded module (#5085,
// `lazySearch`). Matching is synchronous, so before the schema's
// module has loaded a resolved route has an EMPTY `search`; the
// router loads it in the async part of a navigation (before guards and
// loaders, before commit), in `preloadComponents` (SSR / hydration), when
// RouterView loads the route's lazy component, and in prefetch. A component of
// the route never renders before that. A plain function stays synchronous.
import { type ComponentFn, h } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { prefetchLoaderData } from '../loader'
import { defineSearch, lazy, lazySearch, resolveRoute, RouterProvider, RouterView, useSearch } from '../index'
import { createRouter, setActiveRouter } from '../router'
import { runServerLoaders } from '../server-loaders'
import type { LoaderContext, RouteRecord, Router, RouterInstance } from '../types'

const settle = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

let router: Router | null = null

afterEach(() => {
  vi.useRealTimers()
  sessionStorage.clear()
  router?.destroy()
  router = null
  setActiveRouter(null)
  document.body.innerHTML = ''
})

/**
 * A route chunk is retried with the router's one policy (3 retries, backing
 * off 500 ms, 1 s, 2 s) before a navigation gives up. Tests that exercise a
 * FAILED chunk fake the timers and run past the backoff.
 */
const FAILS_FOR_GOOD = 4
const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

async function pastRetries<T>(work: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(4000)
  return work
}

const toPage = (raw: Record<string, string>) => ({ page: Number(raw.page ?? '1') })

/** A lazy validator whose "module" loads after `delay` ms; counts loads. */
function lazyValidator(delay = 1, fail = 0) {
  const state = { loads: 0, failuresLeft: fail }
  const validator = lazySearch(async () => {
    state.loads++
    await settle(delay)
    if (state.failuresLeft > 0) {
      state.failuresLeft--
      throw new Error('chunk failed')
    }

    return toPage
  })

  return { validator, state }
}

const home: RouteRecord = { path: '/', component: () => h('p', null, 'home') }

describe('lazySearch', () => {
  it('a plain function search stays synchronous (no behaviour change)', () => {
    router = createRouter({ routes: [home, { path: '/s', component: () => null, search: defineSearch(toPage) }], url: '/s?page=2' })
    expect(router.currentRoute().search).toEqual({ page: 2 })
  })

  it('a navigation resolves it before guards see to.search, and the committed route is validated', async () => {
    const { validator, state } = lazyValidator()
    const seen: unknown[] = []
    router = createRouter({ routes: [home, { path: '/s', component: () => null, search: validator }], url: '/' })
    // Before any load there is no search: the text of the address is never one.
    expect((router as RouterInstance)._resolve('/s?page=2').search).toEqual({})
    router.beforeEach((to) => {
      seen.push(to.search)
      return true
    })
    expect(await router.push('/s?page=2')).toBe('committed')
    expect(seen).toEqual([{ page: 2 }])
    expect(router.currentRoute().search).toEqual({ page: 2 })
    // Loaded once; later navigations validate synchronously.
    await router.push('/s?page=3')
    expect(state.loads).toBe(1)
    expect(router.currentRoute().search).toEqual({ page: 3 })
  })

  it('preloadComponents (SSR, SSG, the hydrating client) resolves it before the first render', async () => {
    const { validator } = lazyValidator()
    router = createRouter({ routes: [home, { path: '/s', component: () => null, search: validator }], url: '/s?page=4' })
    expect(router.currentRoute().search).toEqual({})
    await router.preloadComponents('/s?page=4')
    expect(router.currentRoute().search).toEqual({ page: 4 })
  })

  it('prefetchLoaderData warms it', async () => {
    const { validator, state } = lazyValidator()
    router = createRouter({ routes: [home, { path: '/s', component: () => null, search: validator }], url: '/' })
    await prefetchLoaderData(router as RouterInstance, '/s?page=5')
    expect(state.loads).toBe(1)
    expect((router as RouterInstance)._resolve('/s?page=5').search).toEqual({ page: 5 })
  })

  it('a lazily loaded page rendered by RouterView never sees the raw search (cold mount, no navigation)', async () => {
    const { validator } = lazyValidator(5)
    const seen: unknown[] = []
    const Page = () => {
      const search = useSearch<{ page: number }>()
      effect(() => {
        seen.push(search())
      })

      return h('p', null, 'page')
    }
    window.history.replaceState(null, '', '/s?page=6')
    router = createRouter({
      mode: 'history',
      routes: [home, { path: '/s', component: lazy(async () => Page), search: validator }],
    })
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    await settle(30)
    expect(el.textContent).toBe('page')
    expect(seen).toEqual([{ page: 6 }])
  })

  // Round 5: a failure in any step before the guards NEVER commits and never
  // opens the initial gate — committing to show an error boundary rendered a
  // guarded layout (and, after a later prefetch, its leaf) with no guard run.
  function guardedAdmin(fail: number, error: () => Error = () => new Error('chunk failed')) {
    const state = { loads: 0, failuresLeft: fail, guardRuns: 0 }
    const validator = lazySearch(async () => {
      state.loads++
      await settle(1)
      if (state.failuresLeft > 0) {
        state.failuresLeft--
        throw error()
      }

      return toPage
    })
    const routes: RouteRecord[] = [
      home,
      {
        path: '/admin',
        component: () => h('section', null, 'ADMIN-LAYOUT', h(RouterView, null)),
        beforeEnter: () => {
          state.guardRuns++
          return '/'
        },
        children: [{ path: 'users', component: lazy(async () => () => h('p', null, 'SECRET-LEAF')), search: validator }],
      },
    ]

    return { routes, state }
  }

  it('a validator chunk that fails commits NOTHING; a later prefetch cannot make the route appear; a retry runs the guards', async () => {
    const { routes, state } = guardedAdmin(FAILS_FOR_GOOD)
    window.history.replaceState(null, '', '/')
    router = createRouter({ routes, mode: 'history' })
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    fakeTimers()
    await vi.advanceTimersByTimeAsync(0)
    expect(await pastRetries(router.push('/admin/users?page=2'))).toBe('cancelled')
    expect(state.loads).toBe(FAILS_FOR_GOOD)
    expect(router.currentRoute().path).toBe('/')
    expect(el.textContent).toBe('home')
    // A hover-prefetch afterwards resolves the validator — and must not show
    // anything of the route.
    await pastRetries(prefetchLoaderData(router as RouterInstance, '/admin/users?page=2'))
    await vi.advanceTimersByTimeAsync(5)
    expect(el.textContent).toBe('home')
    expect(state.guardRuns).toBe(0)
    // The next attempt runs the whole pipeline: the parent's guard redirects.
    await pastRetries(router.push('/admin/users?page=2'))
    expect(state.guardRuns).toBe(1)
    expect(router.currentRoute().path).toBe('/')
    expect(el.textContent).toBe('home')
  })

  it('a deep link whose validator chunk fails keeps the initial gate shut and rejects preloadComponents (SSR answers an error)', async () => {
    const { routes, state } = guardedAdmin(FAILS_FOR_GOOD)
    router = createRouter({ routes, url: '/admin/users?page=2' })
    fakeTimers()
    const preload = router.preloadComponents('/admin/users?page=2')
    preload.catch(() => {})
    await expect(pastRetries(preload)).rejects.toThrow(/chunk failed/)
    expect(state.guardRuns).toBe(0)
    expect((router as RouterInstance)._initialGate()).toBe(true)
  })

  it('a stale chunk (after a deploy) leaves the SPA through the one funnel: assign on push, replace on replace, reload when the URL is already on screen', async () => {
    // Three navigations, each giving up after the retries.
    const { routes } = guardedAdmin(3 * FAILS_FOR_GOOD, () => new TypeError('Failed to fetch dynamically imported module'))
    window.history.replaceState(null, '', '/')
    router = createRouter({ routes, mode: 'history' })
    await router.push('/') // a committed navigation: not the cold start
    const calls: string[] = []
    const spies = [
      vi.spyOn(window.location, 'assign').mockImplementation((u: string | URL) => void calls.push(`assign ${String(u)}`)),
      vi.spyOn(window.location, 'replace').mockImplementation((u: string | URL) => void calls.push(`replace ${String(u)}`)),
      vi.spyOn(window.location, 'reload').mockImplementation(() => void calls.push('reload')),
    ]
    fakeTimers()
    try {
      expect(await pastRetries(router.push('/admin/users?page=2'))).toBe('committed')
      expect(await pastRetries(router.replace('/admin/users?page=3'))).toBe('committed')
      // Back/Forward: the browser already shows the target URL.
      window.history.replaceState(null, '', '/admin/users?page=4')
      window.dispatchEvent(new PopStateEvent('popstate'))
      await vi.advanceTimersByTimeAsync(4010)
      expect(calls).toEqual([
        `assign ${window.location.origin}/admin/users?page=2`,
        `replace ${window.location.origin}/admin/users?page=3`,
        'reload',
      ])
      // Nothing of the route committed, and the traversal did not undo the URL.
      expect(router.currentRoute().path).toBe('/')
      expect(window.location.pathname).toBe('/admin/users')
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })

  it('a failed initial navigation on the client is reported (onError, console) and isReady() still resolves', async () => {
    const { routes } = guardedAdmin(FAILS_FOR_GOOD)
    window.history.replaceState(null, '', '/admin/users?page=2')
    const errors: unknown[] = []
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    fakeTimers()
    try {
      router = createRouter({ routes, mode: 'history', onError: (e) => void errors.push(e) })
      // isReady() resolves (it never rejects): the failure is reported and
      // RouterView renders the error state (next test).
      await pastRetries(router.isReady())
      expect(errors).toHaveLength(1)
      expect(String(errors[0])).toMatch(/chunk failed/)
      expect(consoleSpy.mock.calls.some((c) => /Reload the page; after a deploy the old chunks are gone/.test(String(c[0])))).toBe(true)
      expect((router as RouterInstance)._initialGate()).toBe(true)
    } finally {
      consoleSpy.mockRestore()
    }
  })

  // Round 7: the failure is VISIBLE. RouterView renders the route's
  // errorComponent (else a default alert) — never a blank page and never the
  // guarded content. A route whose ONLY async work is its lazy validator takes
  // the same path (hasWork counts pending validators).
  for (const [label, guarded] of [
    ['a guarded route', true],
    ['a route whose only async work is its lazy validator', false],
  ] as const) {
    it(`a failed initial navigation renders an error state, not a blank page (${label})`, async () => {
      const { validator, state } = lazyValidator(1, FAILS_FOR_GOOD)
      const leaf: RouteRecord = { path: '/s', component: () => h('p', null, 'SECRET'), search: validator }
      const routes: RouteRecord[] = [home, guarded ? { ...leaf, beforeEnter: () => true } : leaf]
      window.history.replaceState(null, '', '/s?page=2')
      const errors: unknown[] = []
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      fakeTimers()
      try {
        router = createRouter({ routes, mode: 'history', onError: (e) => void errors.push(e) })
        const el = document.createElement('div')
        document.body.appendChild(el)
        mount(h(RouterProvider, { router }, h(RouterView, null)), el)
        await pastRetries(router.isReady())
        await vi.advanceTimersByTimeAsync(10)
        expect(state.loads).toBe(FAILS_FOR_GOOD)
        expect(errors).toHaveLength(1)
        expect(el.textContent).not.toContain('SECRET')
        expect(el.querySelector('[role="alert"]')?.textContent).toMatch(/could not be loaded/)
      } finally {
        consoleSpy.mockRestore()
      }
    })
  }

  it("the route's errorComponent renders the initial failure", async () => {
    const { validator } = lazyValidator(1, FAILS_FOR_GOOD)
    const routes: RouteRecord[] = [
      home,
      {
        path: '/s',
        component: () => h('p', null, 'SECRET'),
        search: validator,
        errorComponent: ((p: { error: unknown }) => h('p', { class: 'mine' }, `oops: ${String(p.error)}`)) as ComponentFn,
      },
    ]
    window.history.replaceState(null, '', '/s')
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    fakeTimers()
    try {
      router = createRouter({ routes, mode: 'history' })
      const el = document.createElement('div')
      document.body.appendChild(el)
      mount(h(RouterProvider, { router }, h(RouterView, null)), el)
      await pastRetries(router.isReady())
      await vi.advanceTimersByTimeAsync(10)
      expect(el.querySelector('.mine')?.textContent).toMatch(/oops: Error: chunk failed/)
    } finally {
      consoleSpy.mockRestore()
    }
  })

  // Round 8: the error state belongs to the failed initial navigation only.
  // The first route that commits replaces it (a no-match page, then home).
  it('the error state clears on the first commit after it', async () => {
    const { validator } = lazyValidator(1, FAILS_FOR_GOOD)
    const routes: RouteRecord[] = [home, { path: '/s', component: () => h('p', null, 'SECRET'), search: validator }]
    window.history.replaceState(null, '', '/s')
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    fakeTimers()
    try {
      router = createRouter({ routes, mode: 'history', onError: () => undefined })
      const el = document.createElement('div')
      document.body.appendChild(el)
      mount(h(RouterProvider, { router }, h(RouterView, null)), el)
      await pastRetries(router.isReady())
      await vi.advanceTimersByTimeAsync(10)
      expect(el.querySelector('[role="alert"]')).not.toBeNull()
      await router.push('/nomatch')
      await vi.advanceTimersByTimeAsync(10)
      expect(el.querySelector('[role="alert"]')).toBeNull()
      await router.push('/')
      await vi.advanceTimersByTimeAsync(10)
      expect(el.textContent).toBe('home')
    } finally {
      consoleSpy.mockRestore()
    }
  })

  it("the route's errorComponent gets the same props as every error page (params, query, error, reset)", async () => {
    const { validator } = lazyValidator(1, FAILS_FOR_GOOD)
    const routes: RouteRecord[] = [
      home,
      {
        path: '/s',
        component: () => h('p', null, 'SECRET'),
        search: validator,
        errorComponent: ((p: { query: Record<string, string>; reset: unknown }) =>
          h('p', { class: 'mine' }, `page=${p.query.page} reset=${typeof p.reset}`)) as ComponentFn,
      },
    ]
    window.history.replaceState(null, '', '/s?page=7')
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    fakeTimers()
    try {
      router = createRouter({ routes, mode: 'history', onError: () => undefined })
      const el = document.createElement('div')
      document.body.appendChild(el)
      mount(h(RouterProvider, { router }, h(RouterView, null)), el)
      await pastRetries(router.isReady())
      await vi.advanceTimersByTimeAsync(10)
      expect(el.querySelector('.mine')?.textContent).toBe('page=7 reset=function')
    } finally {
      consoleSpy.mockRestore()
    }
  })

  // Round 9: only the cold-start replay of an already failed initial
  // navigation is deduped. A second, DIFFERENT failure before anything is on
  // screen (the visitor clicks another broken route) is reported, and the
  // error state shows the latest failure.
  it('a second failure before anything is on screen is reported, and the error state shows it', async () => {
    const a = lazyValidator(1, FAILS_FOR_GOOD)
    const b = lazyValidator(1, FAILS_FOR_GOOD)
    const routes: RouteRecord[] = [
      home,
      { path: '/a', component: () => h('p', null, 'A'), search: a.validator, errorComponent: ((p: { error: unknown }) => h('p', { class: 'err' }, `A: ${String(p.error)}`)) as ComponentFn },
      { path: '/b', component: () => h('p', null, 'B'), search: b.validator },
    ]
    window.history.replaceState(null, '', '/a')
    const errors: unknown[] = []
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    fakeTimers()
    try {
      router = createRouter({ routes, mode: 'history', onError: (e) => void errors.push(e) })
      await pastRetries(router.isReady())
      expect(errors).toHaveLength(1)
      expect(await pastRetries(router.push('/b'))).toBe('cancelled')
      expect(errors).toHaveLength(2)
      expect((router as RouterInstance)._initialError()?.error).toBe(errors[1])
    } finally {
      consoleSpy.mockRestore()
    }
  })

  // Round 9: the stale-chunk reload rule covers the cold-start chain's final
  // target too (a guard redirect from the URL on screen to a route whose
  // chunk is gone), not only the URL on screen.
  it('a stale chunk on the cold-start redirect target reloads once instead of showing the error state', async () => {
    const stale = () => new TypeError('Failed to fetch dynamically imported module')
    const state = { loads: 0 }
    const validator = lazySearch(async () => {
      state.loads++
      await settle(1)
      throw stale()
    })
    const routes: RouteRecord[] = [
      home,
      { path: '/old', component: () => h('p', null, 'OLD'), beforeEnter: () => '/s' },
      { path: '/s', component: () => h('p', null, 'S'), search: validator },
    ]
    window.history.replaceState(null, '', '/old')
    const reloads: string[] = []
    const reloadSpy = vi.spyOn(window.location, 'reload').mockImplementation(() => void reloads.push('reload'))
    const errors: unknown[] = []
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    fakeTimers()
    try {
      router = createRouter({ routes, mode: 'history', onError: (e) => void errors.push(e) })
      await pastRetries(router.isReady())
      await vi.advanceTimersByTimeAsync(4000)
      expect(reloads).toEqual(['reload'])
      expect(errors).toEqual([])
    } finally {
      reloadSpy.mockRestore()
      consoleSpy.mockRestore()
    }
  })

  // Round 7 (3): a stale chunk on the hydrating client reloads ONCE (no
  // report: the reload is the remedy); the reloaded document, still failing
  // within the window, reports exactly once instead of reloading again.
  it('a stale chunk on a deep link reloads once; the reloaded page reports exactly once', async () => {
    const stale = () => new TypeError('Failed to fetch dynamically imported module')
    const reloads: string[] = []
    const reloadSpy = vi.spyOn(window.location, 'reload').mockImplementation(() => void reloads.push('reload'))
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    fakeTimers()
    const load = async () => {
      const { routes } = guardedAdmin(FAILS_FOR_GOOD, stale)
      window.history.replaceState(null, '', '/admin/users?page=2')
      const errors: unknown[] = []
      const r = createRouter({ routes, mode: 'history', onError: (e) => void errors.push(e) })
      await pastRetries(r.isReady())
      r.destroy()

      return errors
    }
    try {
      expect(await load()).toEqual([])
      expect(reloads).toEqual(['reload'])
      const second = await load()
      expect(second).toHaveLength(1)
      expect(reloads).toEqual(['reload'])
    } finally {
      reloadSpy.mockRestore()
      consoleSpy.mockRestore()
    }
  })


  it('order: blockers → validator load → middleware → beforeEnter → beforeEach → loader → commit (push, replace, popstate)', async () => {
    const log: string[] = []
    const validator = lazySearch(async () => {
      log.push('validator')
      return toPage
    })
    const routes: RouteRecord[] = [
      home,
      {
        path: '/s',
        component: () => null,
        search: validator,
        middleware: () => {
          log.push('middleware')
        },
        beforeEnter: () => (log.push('beforeEnter'), true),
        // Keyed on the search, so every step here is a cache miss and the loader runs.
        loader: async ({ search }: LoaderContext<typeof toPage>) => (log.push('loader'), search.page),
      },
    ]
    window.history.replaceState(null, '', '/')
    router = createRouter({
      routes,
      mode: 'history',
      beforeEach: [(to) => (to.path === '/s' && log.push('beforeEach'), true)],
      afterEach: [(to) => void (to.path === '/s' && log.push('commit'))],
    })
    ;(router as RouterInstance)._blockers.add((to) => (to.path === '/s' && log.push('blocker'), false))
    await router.push('/s?page=1')
    expect(log).toEqual(['blocker', 'validator', 'middleware', 'beforeEnter', 'beforeEach', 'loader', 'commit'])
    log.length = 0
    await router.replace('/s?page=2')
    expect(log).toEqual(['blocker', 'middleware', 'beforeEnter', 'beforeEach', 'loader', 'commit'])
    await router.push('/')
    log.length = 0
    window.history.replaceState(null, '', '/s?page=3')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await settle(10)
    expect(log).toEqual(['blocker', 'middleware', 'beforeEnter', 'beforeEach', 'loader', 'commit'])
  })

  it('a blocker that refuses stops the navigation before the validator loads', async () => {
    const { validator, state } = lazyValidator()
    router = createRouter({ routes: [home, { path: '/s', component: () => null, search: validator }], url: '/' })
    ;(router as RouterInstance)._blockers.add(() => true)
    expect(await router.push('/s?page=2')).toBe('cancelled')
    expect(state.loads).toBe(0)
  })

  it('an HMR set() during the first load wins over that load', async () => {
    let release: (fn: (r: Record<string, string>) => { from: string }) => void = () => {}
    const search = lazySearch(() => new Promise<(r: Record<string, string>) => { from: string }>((res) => (release = res)))
    const loading = search._defineSearch.load!()
    search._defineSearch.set!(() => ({ from: 'hmr' }))
    release(() => ({ from: 'load' }))
    await loading
    const routes = [{ path: '/s', component: () => null, search }]
    expect(resolveRoute('/s', routes).search).toEqual({ from: 'hmr' })
  })


  // Round 4 (M1): ONE preparation step for every pipeline — a deep link (SSR,
  // the hydrating client) and a click give guards and middleware the same
  // validated `to.search`.
  it('a deep link and a click hand route middleware, beforeEnter and beforeEach the same validated search', async () => {
    const run = async (how: 'ssr' | 'hydrate' | 'push') => {
      const { validator } = lazyValidator()
      const seen: string[] = []
      const routes: RouteRecord[] = [
        home,
        {
          path: '/s',
          component: () => null,
          search: validator,
          middleware: (ctx) => {
            seen.push(`mw ${JSON.stringify(ctx.to.search)}`)
          },
          beforeEnter: (to) => (seen.push(`enter ${JSON.stringify(to.search)}`), true),
        },
      ]
      const r = createRouter({
        routes,
        url: how === 'push' ? '/' : '/s?page=2',
        beforeEach: [(to) => (seen.push(`each ${JSON.stringify(to.search)}`), true)],
      })
      if (how === 'push') {
        await r.push('/s?page=2')
      } else {
        // SSR (preloadRoute) and the hydrating client both run this first.
        await r.preloadComponents('/s?page=2')
      }
      const final = r.currentRoute().search
      r.destroy()

      return { seen: seen.filter((l) => !l.endsWith('{}')), final }
    }
    const expected = ['mw {"page":2}', 'enter {"page":2}', 'each {"page":2}']
    for (const how of ['ssr', 'hydrate', 'push'] as const) {
      const res = await run(how)
      expect(res.seen, how).toEqual(expected)
      expect(res.final, how).toEqual({ page: 2 })
    }
  })

  // Round 4 (S1): RouterView loads a lazy chunk ONCE, whatever navigates
  // meanwhile (a query-only replace, the validator resolving).
  it('a query-only navigation while a lazy page loads does not load it again', async () => {
    let loads = 0
    window.history.replaceState(null, '', '/p')
    router = createRouter({
      mode: 'history',
      routes: [
        home,
        {
          path: '/p',
          component: lazy(async () => {
            loads++
            await settle(15)
            return () => h('p', null, 'page')
          }),
        },
      ],
    })
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    await settle(1)
    await router.replace('/p?q=a')
    await settle(30)
    expect(loads).toBe(1)
    expect(el.textContent).toBe('page')
  })

  it('a cold mount with a lazy validator loads the component once', async () => {
    let loads = 0
    const { validator } = lazyValidator(5)
    window.history.replaceState(null, '', '/s?page=1')
    router = createRouter({
      mode: 'history',
      routes: [
        home,
        {
          path: '/s',
          component: lazy(async () => {
            loads++
            return () => h('p', null, 'page')
          }),
          search: validator,
        },
      ],
    })
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    await settle(30)
    expect(loads).toBe(1)
  })

  // Round 4 (N2): resolving ANOTHER route's validator (a hover prefetch)
  // does not re-run readers of the route on screen.
  it('prefetching another route’s validator does not re-run currentRoute() readers', async () => {
    const { validator } = lazyValidator()
    router = createRouter({ routes: [home, { path: '/s', component: () => null, search: validator }], url: '/' })
    let runs = 0
    const stop = effect(() => {
      router!.currentRoute()
      runs++
    })
    await prefetchLoaderData(router as RouterInstance, '/s?page=5')
    expect(runs).toBe(1)
    stop.dispose()
  })

  // Round 4 (S4): editing `search` in dev takes effect without a reload.
  it('an HMR swap of the route module replaces its lazy validator and re-validates the route', async () => {
    const { validator } = lazyValidator()
    const routes: RouteRecord[] = [
      home,
      { path: '/s', component: lazy(async () => () => null, { hmrId: '/app/src/routes/s.tsx' }), search: validator },
    ]
    router = createRouter({ routes, url: '/' })
    await router.push('/s?page=2')
    expect(router.currentRoute().search).toEqual({ page: 2 })
    const swapped = (router as RouterInstance)._hmrSwap!('/app/src/routes/s.tsx', {
      default: () => null,
      search: (raw: Record<string, string>) => ({ page: Number(raw.page) * 10 }),
    })
    expect(swapped).toBe(true)
    expect(router.currentRoute().search).toEqual({ page: 20 })
    // Another module's `search` is none of this page's.
    expect((router as RouterInstance)._hmrSwap!('/app/src/routes/t.tsx', { default: () => null, search: () => ({ page: 0 }) })).toBe(false)
    expect(router.currentRoute().search).toEqual({ page: 20 })
  })

  it('an HMR swap to a `lazySearch` loads it, and reads the address again then', async () => {
    const onError = vi.fn()
    const page = lazy(async () => () => null, { hmrId: '/app/src/routes/s.tsx' })
    router = createRouter({ routes: [home, { path: '/s', component: page, search: lazyValidator().validator }], url: '/', onError })
    await router.push('/s?page=2')
    const swap = (load: () => Promise<(raw: Record<string, string>) => { page: number }>) =>
      (router as RouterInstance)._hmrSwap!('/app/src/routes/s.tsx', { default: () => null, search: lazySearch(load) })
    swap(async () => (raw) => ({ page: Number(raw.page) * 10 }))
    expect(router.currentRoute().search).toEqual({ page: 2 })
    await vi.waitFor(() => expect(router!.currentRoute().search).toEqual({ page: 20 }))
    expect(onError).not.toHaveBeenCalled()
    // Two edits, and the first takes longer to load: the newer one stays.
    let first = () => {}
    swap(() => new Promise((resolve) => (first = () => resolve(() => ({ page: 1 })))))
    swap(async () => (raw) => ({ page: Number(raw.page) * 100 }))
    await vi.waitFor(() => expect(router!.currentRoute().search).toEqual({ page: 200 }))
    first()
    await settle()
    expect(router.currentRoute().search).toEqual({ page: 200 })
    // One that fails is reported, and the page keeps the search it has.
    const failed = new Error('chunk failed')
    swap(async () => Promise.reject(failed))
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(failed, expect.objectContaining({ path: '/s' })))
    expect(router.currentRoute().search).toEqual({ page: 200 })
  })

  it('a loaded search that refuses the address makes the navigation arrive at the not-found page', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const seen: unknown[] = []
    const validator = lazySearch(async () => () => {
      throw new Error('invalid')
    })
    const loader = vi.fn(async () => 'data')
    router = createRouter({ routes: [{ path: '/', component: () => null, notFoundComponent: () => null, children: [{ path: '/s', component: () => null, search: validator, loader }] }], url: '/' })
    router.beforeEach((to) => {
      seen.push(to.isNotFound, to.search)

      return true
    })
    await router.push('/s?page=x')
    expect(router.currentRoute()).toMatchObject({ path: '/s', isNotFound: true, search: {} })
    expect(seen).toEqual([true, {}])
    expect(loader).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('the catch-all route a refused search shows gets its own lazy search', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const refuses = lazySearch(async () => () => {
      throw new Error('invalid')
    })
    const loader = vi.fn(async (ctx: LoaderContext<{ page: number }>) => ctx.search.page)
    router = createRouter({
      routes: [
        home,
        { path: '/s', component: () => null, search: refuses },
        { path: '*', component: () => null, search: lazySearch(async () => toPage), loader },
      ],
      url: '/',
    })
    await router.push('/s?page=7')
    expect(router.currentRoute()).toMatchObject({ path: '/s', matched: [{ path: '*' }], search: { page: 7 } })
    expect(loader).toHaveBeenCalledTimes(1)
    expect(loader.mock.calls[0]![0].search).toEqual({ page: 7 })
    warn.mockRestore()
  })

  it('a navigation superseded while its validator loads never commits', async () => {
    const { validator } = lazyValidator(10)
    router = createRouter({
      routes: [home, { path: '/s', component: () => null, search: validator }, { path: '/t', component: () => null }],
      url: '/',
    })
    const slow = router.push('/s?page=2')
    expect(await router.push('/t')).toBe('committed')
    expect(await slow).toBe('superseded')
    expect(router.currentRoute().path).toBe('/t')
  })
})

// Edges of the first navigation's failure handling.
describe('lazySearch: first-navigation edges', () => {
  it('a navigation started while the initial validator loads supersedes it: no report, the new route shows', async () => {
    const { validator } = lazyValidator(50)
    const routes: RouteRecord[] = [home, { path: '/s', component: () => h('p', null, 'S'), search: validator }]
    window.history.replaceState(null, '', '/s?page=2')
    const errors: unknown[] = []
    router = createRouter({ routes, mode: 'history', onError: (e) => void errors.push(e) })
    await settle()
    expect(await router.push('/')).toBe('committed')
    await settle(80)
    expect(router.currentRoute().path).toBe('/')
    expect(errors).toEqual([])
  })

  it('preloadComponents of the initial route while a stale-chunk reload is under way fetches nothing', async () => {
    const state = { loads: 0 }
    const validator = lazySearch(async () => {
      state.loads++
      await settle(1)
      throw new TypeError('Failed to fetch dynamically imported module')
    })
    const routes: RouteRecord[] = [
      home,
      { path: '/admin', component: () => h('section', null, h(RouterView, null)), beforeEnter: () => true, children: [{ path: 'users', component: () => h('p', null, 'leaf'), search: validator }] },
    ]
    window.history.replaceState(null, '', '/admin/users?page=2')
    const reloadSpy = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    fakeTimers()
    try {
      router = createRouter({ routes, mode: 'history' })
      await pastRetries(router.isReady())
      expect(reloadSpy).toHaveBeenCalledTimes(1)
      const loads = state.loads
      expect(await router.preloadComponents('/admin/users?page=2')).toBe(false)
      expect(state.loads).toBe(loads)
    } finally {
      reloadSpy.mockRestore()
    }
  })

  it("the error page's reset() reloads the document", async () => {
    const { validator } = lazyValidator(1, FAILS_FOR_GOOD)
    let reset: (() => void) | null = null
    const routes: RouteRecord[] = [
      home,
      {
        path: '/s',
        component: () => h('p', null, 'S'),
        search: validator,
        errorComponent: ((p: { reset: () => void }) => {
          reset = p.reset
          return h('p', null, 'err')
        }) as ComponentFn,
      },
    ]
    window.history.replaceState(null, '', '/s')
    const reloadSpy = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    fakeTimers()
    try {
      router = createRouter({ routes, mode: 'history', onError: () => undefined })
      const el = document.createElement('div')
      document.body.appendChild(el)
      mount(h(RouterProvider, { router }, h(RouterView, null)), el)
      await pastRetries(router.isReady())
      await vi.advanceTimersByTimeAsync(10)
      reset!()
      expect(reloadSpy).toHaveBeenCalledTimes(1)
    } finally {
      reloadSpy.mockRestore()
      consoleSpy.mockRestore()
    }
  })

  it('a production build names the missing serverData() in a short message', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      router = createRouter({
        routes: [home, { path: '/remote', component: () => null, hasServerLoader: true }],
        url: '/',
      })
      const outcome = await router.push('/remote').then(String, (e: unknown) => String(e))
      expect(outcome).toMatch(/serverData\(\) missing/)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

// #5092 merged with #5106: the data endpoint's worker runs the route's
// preparation (its lazy validator) inside the initial navigation, BEFORE the
// guards, and tells a failed preparation apart from a guard's failure.
describe('lazySearch: runServerLoaders', () => {
  it('the guard sees the validated search and the server loader runs after it', async () => {
    const { validator } = lazyValidator()
    const seen: unknown[] = []
    const serverLoader = vi.fn(async () => ({ ok: true }))
    router = createRouter({
      routes: [
        home,
        { path: '/r', component: () => null, search: validator, beforeEnter: (to) => void seen.push({ ...to.search }), serverLoader },
      ],
      url: '/r?page=5',
    })
    const result = await runServerLoaders(router, '/r?page=5')
    expect(result).toEqual({ kind: 'data', data: { 0: { ok: true } } })
    expect(seen).toEqual([{ page: 5 }])
    expect(serverLoader).toHaveBeenCalledTimes(1)
  })

  it("a validator chunk that fails is { kind: 'prepareError' }: no guard and no server loader ran", async () => {
    const { validator } = lazyValidator(1, FAILS_FOR_GOOD)
    const guard = vi.fn(() => true)
    const serverLoader = vi.fn(async () => ({ secret: 1 }))
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      router = createRouter({
        routes: [home, { path: '/r', component: () => null, search: validator, beforeEnter: guard, serverLoader }],
        url: '/r?page=5',
      })
      fakeTimers()
      const result = await pastRetries(runServerLoaders(router, '/r?page=5'))
      expect(result.kind).toBe('prepareError')
      expect(((result as { error: Error }).error).message).toBe('chunk failed')
      expect(guard).not.toHaveBeenCalled()
      expect(serverLoader).not.toHaveBeenCalled()
    } finally {
      consoleSpy.mockRestore()
    }
  })
})
