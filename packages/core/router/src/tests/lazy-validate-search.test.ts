// A `validateSearch` that lives in a lazily loaded module (#5085,
// `lazyValidateSearch`). Matching is synchronous, so before the validator's
// module has loaded a resolved route carries the RAW query as `search`; the
// router loads it in the async part of a navigation (before guards and
// loaders, before commit), in `preloadComponents` (SSR / hydration), when
// RouterView loads the route's lazy component, and in prefetch. A component of
// the route never observes the raw search. A plain function stays synchronous.
import { h } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { prefetchLoaderData } from '../loader'
import { lazy, lazyValidateSearch, RouterProvider, RouterView, useValidatedSearch } from '../index'
import { createRouter, setActiveRouter } from '../router'
import type { RouteRecord, Router, RouterInstance } from '../types'
import { _lazySearchState } from '../types'

const settle = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

let router: Router | null = null

afterEach(() => {
  router?.destroy()
  router = null
  setActiveRouter(null)
  document.body.innerHTML = ''
})

const toPage = (raw: Record<string, string>) => ({ page: Number(raw.page ?? '1') })

/** A lazy validator whose "module" loads after `delay` ms; counts loads. */
function lazyValidator(delay = 1, fail = 0) {
  const state = { loads: 0, failuresLeft: fail }
  const validator = lazyValidateSearch(async () => {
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

describe('lazyValidateSearch', () => {
  it('a plain function validateSearch stays synchronous (no behaviour change)', () => {
    router = createRouter({ routes: [home, { path: '/s', component: () => null, validateSearch: toPage }], url: '/s?page=2' })
    expect(router.currentRoute().search).toEqual({ page: 2 })
  })

  it('a navigation resolves it before guards see to.search, and the committed route is validated', async () => {
    const { validator, state } = lazyValidator()
    const seen: unknown[] = []
    router = createRouter({ routes: [home, { path: '/s', component: () => null, validateSearch: validator }], url: '/' })
    // Before any load: matching yields the raw query.
    expect((router as RouterInstance)._resolve('/s?page=2').search).toEqual({ page: '2' })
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
    router = createRouter({ routes: [home, { path: '/s', component: () => null, validateSearch: validator }], url: '/s?page=4' })
    expect(router.currentRoute().search).toEqual({ page: '4' })
    await router.preloadComponents('/s?page=4')
    expect(router.currentRoute().search).toEqual({ page: 4 })
  })

  it('prefetchLoaderData warms it', async () => {
    const { validator, state } = lazyValidator()
    router = createRouter({ routes: [home, { path: '/s', component: () => null, validateSearch: validator }], url: '/' })
    await prefetchLoaderData(router as RouterInstance, '/s?page=5')
    expect(state.loads).toBe(1)
    expect((router as RouterInstance)._resolve('/s?page=5').search).toEqual({ page: 5 })
  })

  it('a lazily loaded page rendered by RouterView never sees the raw search (cold mount, no navigation)', async () => {
    const { validator } = lazyValidator(5)
    const seen: unknown[] = []
    const Page = () => {
      const search = useValidatedSearch<{ page: number }>()
      effect(() => {
        seen.push(search())
      })

      return h('p', null, 'page')
    }
    window.history.replaceState(null, '', '/s?page=6')
    router = createRouter({
      mode: 'history',
      routes: [home, { path: '/s', component: lazy(async () => Page), validateSearch: validator }],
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
    const validator = lazyValidateSearch(async () => {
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
        children: [{ path: 'users', component: lazy(async () => () => h('p', null, 'SECRET-LEAF')), validateSearch: validator }],
      },
    ]

    return { routes, state }
  }

  it('a validator chunk that fails commits NOTHING; a later prefetch cannot make the route appear; a retry runs the guards', async () => {
    const { routes, state } = guardedAdmin(1)
    window.history.replaceState(null, '', '/')
    router = createRouter({ routes, mode: 'history' })
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    await settle()
    expect(await router.push('/admin/users?page=2')).toBe('cancelled')
    expect(router.currentRoute().path).toBe('/')
    expect(el.textContent).toBe('home')
    // A hover-prefetch afterwards resolves the validator — and must not show
    // anything of the route.
    await prefetchLoaderData(router as RouterInstance, '/admin/users?page=2')
    await settle(5)
    expect(el.textContent).toBe('home')
    expect(state.guardRuns).toBe(0)
    // The next attempt runs the whole pipeline: the parent's guard redirects.
    await router.push('/admin/users?page=2')
    expect(state.guardRuns).toBe(1)
    expect(router.currentRoute().path).toBe('/')
    expect(el.textContent).toBe('home')
  })

  it('a deep link whose validator chunk fails keeps the initial gate shut and rejects preloadComponents (SSR answers an error)', async () => {
    const { routes, state } = guardedAdmin(1)
    router = createRouter({ routes, url: '/admin/users?page=2' })
    await expect(router.preloadComponents('/admin/users?page=2')).rejects.toThrow(/chunk failed/)
    expect(state.guardRuns).toBe(0)
    expect((router as RouterInstance)._initialGate()).toBe(true)
  })

  it('a stale chunk (after a deploy) leaves the SPA through the one funnel: assign on push, replace on replace, reload when the URL is already on screen', async () => {
    const { routes } = guardedAdmin(3, () => new TypeError('Failed to fetch dynamically imported module'))
    window.history.replaceState(null, '', '/')
    router = createRouter({ routes, mode: 'history' })
    await router.push('/') // a committed navigation: not the cold start
    const calls: string[] = []
    const spies = [
      vi.spyOn(window.location, 'assign').mockImplementation((u: string | URL) => void calls.push(`assign ${String(u)}`)),
      vi.spyOn(window.location, 'replace').mockImplementation((u: string | URL) => void calls.push(`replace ${String(u)}`)),
      vi.spyOn(window.location, 'reload').mockImplementation(() => void calls.push('reload')),
    ]
    try {
      expect(await router.push('/admin/users?page=2')).toBe('committed')
      expect(await router.replace('/admin/users?page=3')).toBe('committed')
      // Back/Forward: the browser already shows the target URL.
      window.history.replaceState(null, '', '/admin/users?page=4')
      window.dispatchEvent(new PopStateEvent('popstate'))
      await settle(10)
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

  it('a failed initial navigation on the client is reported (onError, console), never a silent blank route', async () => {
    const { routes } = guardedAdmin(1)
    window.history.replaceState(null, '', '/admin/users?page=2')
    const errors: unknown[] = []
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      router = createRouter({ routes, mode: 'history', onError: (e) => void errors.push(e) })
      await router.isReady()
      expect(errors).toHaveLength(1)
      expect(String(errors[0])).toMatch(/chunk failed/)
      expect(consoleSpy.mock.calls.some((c) => /Reload the page; after a deploy the old chunks are gone/.test(String(c[0])))).toBe(true)
      expect((router as RouterInstance)._initialGate()).toBe(true)
    } finally {
      consoleSpy.mockRestore()
    }
  })


  it('order: blockers → validator load → middleware → beforeEnter → beforeEach → loader → commit (push, replace, popstate)', async () => {
    const log: string[] = []
    const validator = lazyValidateSearch(async () => {
      log.push('validator')
      return toPage
    })
    const routes: RouteRecord[] = [
      home,
      {
        path: '/s',
        component: () => null,
        validateSearch: validator,
        middleware: () => {
          log.push('middleware')
        },
        beforeEnter: () => (log.push('beforeEnter'), true),
        // Reads the query, so every step here is a cache miss and the loader runs.
        loader: async ({ query }) => (log.push('loader'), query.page),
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
    router = createRouter({ routes: [home, { path: '/s', component: () => null, validateSearch: validator }], url: '/' })
    ;(router as RouterInstance)._blockers.add(() => true)
    expect(await router.push('/s?page=2')).toBe('cancelled')
    expect(state.loads).toBe(0)
  })

  it('an HMR set() during the first load wins over that load', async () => {
    let release: (fn: (r: Record<string, string>) => Record<string, unknown>) => void = () => {}
    const validator = lazyValidateSearch(() => new Promise((res) => (release = res)))
    const state = _lazySearchState({ path: '/s', component: () => null, validateSearch: validator })!
    const loading = state.load()
    state.set(() => ({ from: 'hmr' }))
    release(() => ({ from: 'load' }))
    await loading
    expect(validator({})).toEqual({ from: 'hmr' })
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
          validateSearch: validator,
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
          validateSearch: validator,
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
    router = createRouter({ routes: [home, { path: '/s', component: () => null, validateSearch: validator }], url: '/' })
    let runs = 0
    const stop = effect(() => {
      router!.currentRoute()
      runs++
    })
    await prefetchLoaderData(router as RouterInstance, '/s?page=5')
    expect(runs).toBe(1)
    stop.dispose()
  })

  // Round 4 (S4): editing `validateSearch` in dev takes effect without a reload.
  it('an HMR swap of the route module replaces its lazy validator and re-validates the route', async () => {
    const { validator } = lazyValidator()
    const routes: RouteRecord[] = [
      home,
      { path: '/s', component: lazy(async () => () => null, { hmrId: '/app/src/routes/s.tsx' }), validateSearch: validator },
    ]
    router = createRouter({ routes, url: '/' })
    await router.push('/s?page=2')
    expect(router.currentRoute().search).toEqual({ page: 2 })
    const swapped = (router as RouterInstance)._hmrSwap!('/app/src/routes/s.tsx', {
      default: () => null,
      validateSearch: (raw: Record<string, string>) => ({ page: Number(raw.page) * 10 }),
    })
    expect(swapped).toBe(true)
    expect(router.currentRoute().search).toEqual({ page: 20 })
  })

  it('a resolved validator that throws keeps today’s behaviour: the raw query', async () => {
    const validator = lazyValidateSearch(async () => () => {
      throw new Error('invalid')
    })
    router = createRouter({ routes: [home, { path: '/s', component: () => null, validateSearch: validator }], url: '/' })
    await router.push('/s?page=x')
    expect(router.currentRoute().search).toEqual({ page: 'x' })
  })

  it('a navigation superseded while its validator loads never commits', async () => {
    const { validator } = lazyValidator(10)
    router = createRouter({
      routes: [home, { path: '/s', component: () => null, validateSearch: validator }, { path: '/t', component: () => null }],
      url: '/',
    })
    const slow = router.push('/s?page=2')
    expect(await router.push('/t')).toBe('committed')
    expect(await slow).toBe('superseded')
    expect(router.currentRoute().path).toBe('/t')
  })
})
