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
import { afterEach, describe, expect, it } from 'vitest'
import { prefetchLoaderData } from '../loader'
import { lazy, lazyValidateSearch, RouterProvider, RouterView, useValidatedSearch } from '../index'
import { createRouter, setActiveRouter } from '../router'
import type { RouteRecord, Router, RouterInstance } from '../types'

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

  it('a module that fails to load fails the navigation into the error boundary; guards never see the raw search; a retry works', async () => {
    const { validator, state } = lazyValidator(1, 1)
    const guardSaw: unknown[] = []
    const routes: RouteRecord[] = [
      home,
      { path: '/s', component: lazy(async () => () => null), validateSearch: validator, beforeEnter: (to) => (guardSaw.push(to.search), true) },
    ]
    router = createRouter({ routes, url: '/' })
    expect(await router.push('/s?page=2')).toBe('committed')
    expect(guardSaw).toEqual([])
    expect((router as RouterInstance)._erroredChunks.has(routes[1]!)).toBe(true)
    await router.push('/')
    await router.push('/s?page=3')
    expect(state.loads).toBe(2)
    expect(guardSaw).toEqual([{ page: 3 }])
    expect((router as RouterInstance)._erroredChunks.has(routes[1]!)).toBe(false)
    expect(router.currentRoute().search).toEqual({ page: 3 })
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
