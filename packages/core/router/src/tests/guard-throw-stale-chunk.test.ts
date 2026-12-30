/**
 * #5103: a guard (or route middleware) that throws on a client navigation.
 *
 * zero emits a lazy page's `guard` export as a thunk over the page's dynamic
 * import. After a deploy that chunk is gone, the import rejects, and the
 * navigation used to be cancelled silently: no document load (the tab stays
 * on the old build), no `onError`, nothing in a production console.
 *
 * - A stale chunk leaves the SPA through the router's document-load funnel,
 *   the one a stale lazy `search` uses (#5092): the server serves the
 *   new build and gates the URL itself.
 * - Any other throw is reported (`onError`, the dev console) and the
 *   navigation is still cancelled: nothing of the target renders.
 * - The initial navigation: a stale chunk reloads the page once; any other
 *   throw is reported and the gate stays shut.
 *
 * Server behaviour is unchanged (a guard that throws fails closed); see
 * `guard-throw-server.test.ts`.
 */
import { h } from '@pyreon/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lazy } from '../lazy'
import { createRouter } from '../router'
import type { RouteMiddleware, RouteRecord, RouterInstance, RouterOptions } from '../types'

const STALE = 'Failed to fetch dynamically imported module: https://app.example/assets/page-abc123.js'
const stale = () => Promise.reject(new TypeError(STALE))
const Page = () => h('p', null, 'page')

function routesWith(extra: Partial<RouteRecord>): RouteRecord[] {
  return [
    { path: '/', component: Page },
    { path: '/g', component: lazy(async () => () => h('p', null, 'leaf')), ...extra },
  ]
}

let assign: ReturnType<typeof vi.spyOn>
let replace: ReturnType<typeof vi.spyOn>
let reload: ReturnType<typeof vi.spyOn>
let consoleError: ReturnType<typeof vi.spyOn>
let consoleWarn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
  replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {})
  reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

async function atHome(routes: RouteRecord[], onError?: RouterOptions['onError']): Promise<RouterInstance> {
  const router = createRouter({ mode: 'history', routes, ...(onError ? { onError } : {}) }) as RouterInstance
  await router.push('/')
  return router
}

describe('a stale guard chunk loads the target as a document (#5103)', () => {
  it('beforeEnter (zero lazy guard thunk): document load, nothing commits, no error report', async () => {
    const onError = vi.fn()
    const router = await atHome(routesWith({ beforeEnter: stale }), onError)
    try {
      await router.push('/g?tag=a&tag=b')
      expect(assign).toHaveBeenCalledTimes(1)
      expect(assign).toHaveBeenCalledWith(`${window.location.origin}/g?tag=a&tag=b`)
      expect(router.currentRoute().path).toBe('/')
      expect(onError).not.toHaveBeenCalled()
    } finally {
      router.destroy()
    }
  })

  it('replace() keeps the history entry (location.replace)', async () => {
    const router = await atHome(routesWith({ beforeEnter: stale }))
    try {
      await router.replace('/g')
      expect(replace).toHaveBeenCalledWith(`${window.location.origin}/g`)
      expect(assign).not.toHaveBeenCalled()
    } finally {
      router.destroy()
    }
  })

  it('another address is loaded each time', async () => {
    const onError = vi.fn()
    const router = await atHome(routesWith({ beforeEnter: stale }), onError)
    try {
      await router.push('/g')
      await router.push('/g')
      expect(assign.mock.calls).toEqual([[`${window.location.origin}/g`], [`${window.location.origin}/g`]])
      expect(reload).not.toHaveBeenCalled()
      expect(onError).not.toHaveBeenCalled()
    } finally {
      router.destroy()
    }
  })

  it('Back to it, where the browser has the address already: one reload in a minute, then a report', async () => {
    for (const expected of [
      [1, 0],
      [1, 1],
    ]) {
      window.history.replaceState(null, '', '/')
      const onError = vi.fn()
      const router = await atHome(routesWith({ beforeEnter: stale }), onError)
      try {
        window.history.replaceState(null, '', '/g')
        window.dispatchEvent(new PopStateEvent('popstate'))
        await vi.waitFor(() => {
          expect(router._busy()).toBe(0)
          expect([reload.mock.calls.length, onError.mock.calls.length]).toEqual(expected)
        })
        expect(assign).not.toHaveBeenCalled()
      } finally {
        router.destroy()
      }
    }
  })

  it('a global guard and a beforeLeave guard: same funnel', async () => {
    const router = await atHome(routesWith({}))
    const off = router.beforeEach((to) => (to.path === '/g' ? stale() : true))
    try {
      await router.push('/g')
      expect(assign).toHaveBeenCalledTimes(1)
    } finally {
      off()
      router.destroy()
    }
  })

  it('route middleware whose chunk is stale: same funnel', async () => {
    const mw: RouteMiddleware = () => stale()
    const router = await atHome(routesWith({ middleware: mw }))
    try {
      await router.push('/g')
      expect(assign).toHaveBeenCalledWith(`${window.location.origin}/g`)
      expect(router.currentRoute().path).toBe('/')
    } finally {
      router.destroy()
    }
  })

  it('a superseded navigation whose guard chunk failed does nothing', async () => {
    let fail!: (e: unknown) => void
    const router = await atHome(routesWith({ beforeEnter: () => new Promise<boolean>((_, rej) => (fail = rej)) }))
    try {
      const first = router.push('/g')
      await Promise.resolve()
      await router.push('/')
      fail(new TypeError(STALE))
      expect(await first).toBe('superseded')
      expect(assign).not.toHaveBeenCalled()
    } finally {
      router.destroy()
    }
  })
})

describe('any other guard throw is reported, and the navigation is still cancelled (#5103)', () => {
  it('onError receives the error and the target; nothing commits; no document load', async () => {
    const onError = vi.fn()
    const boom = new Error('auth service down')
    const router = await atHome(
      routesWith({
        beforeEnter: () => {
          throw boom
        },
      }),
      onError,
    )
    try {
      expect(await router.push('/g')).toBe('cancelled')
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0]![0]).toBe(boom)
      expect((onError.mock.calls[0]![1] as { path: string }).path).toBe('/g')
      expect(router.currentRoute().path).toBe('/')
      expect(assign).not.toHaveBeenCalled()
    } finally {
      router.destroy()
    }
  })

  it('without onError: the dev console names the path and the error', async () => {
    const boom = new Error('auth service down')
    const router = await atHome(routesWith({ beforeEnter: () => Promise.reject(boom) }))
    try {
      expect(await router.push('/g')).toBe('cancelled')
      const call = consoleError.mock.calls.find((c: unknown[]) => c.includes(boom))
      expect(call).toBeDefined()
      expect(call).toContain('/g')
      expect(assign).not.toHaveBeenCalled()
    } finally {
      router.destroy()
    }
  })

  it('a hash router never document-loads: the stale chunk is reported instead', async () => {
    const onError = vi.fn()
    const router = createRouter({ mode: 'hash', routes: routesWith({ beforeEnter: stale }), onError }) as RouterInstance
    try {
      await router.push('/')
      expect(await router.push('/g')).toBe('cancelled')
      expect(assign).not.toHaveBeenCalled()
      expect(onError).toHaveBeenCalledTimes(1)
    } finally {
      router.destroy()
      window.location.hash = ''
    }
  })
})

describe('the initial navigation (#5103)', () => {
  it('a stale guard chunk on the URL the document loaded reloads once', async () => {
    window.history.replaceState(null, '', '/g')
    const router = createRouter({ mode: 'history', routes: routesWith({ beforeEnter: stale }) }) as RouterInstance
    try {
      await router._startInitialNavigation()
      await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
      expect(router._initialGate()).toBe(true)
    } finally {
      router.destroy()
    }
  })

  it('any other initial guard throw reaches onError; the gate stays shut', async () => {
    window.history.replaceState(null, '', '/g')
    const onError = vi.fn()
    const boom = new Error('auth service down')
    const router = createRouter({
      mode: 'history',
      routes: routesWith({ beforeEnter: () => Promise.reject(boom) }),
      onError,
    }) as RouterInstance
    try {
      await router._startInitialNavigation()
      expect(onError).toHaveBeenCalledWith(boom, expect.objectContaining({ path: '/g' }))
      expect(router._initialGate()).toBe(true)
      expect(reload).not.toHaveBeenCalled()
    } finally {
      router.destroy()
    }
  })
})

// Silence unused-spy lint: the warn spy keeps dev warnings out of the output.
void consoleWarn

describe('a stale lazy LOADER chunk takes the same document load (#5143 review)', () => {
  // zero emits a lazy page's `loader` as `(ctx) => import(page).then((m) => m.loader(ctx))`.
  it('push: document load of the target, nothing commits, no error report', async () => {
    const onError = vi.fn()
    const router = await atHome(routesWith({ loader: stale }), onError)
    try {
      await router.push('/g?tag=a&tag=b')
      expect(assign).toHaveBeenCalledWith(`${window.location.origin}/g?tag=a&tag=b`)
      expect(router.currentRoute().path).toBe('/')
      expect(onError).not.toHaveBeenCalled()
    } finally {
      router.destroy()
    }
  })

  it('revalidate(): reported, it rejects, the data on screen stays, no document load', async () => {
    const onError = vi.fn()
    let fresh = true
    const loader = () => (fresh ? Promise.resolve('data') : stale())
    const router = await atHome(routesWith({ loader }), onError)
    try {
      expect(await router.push('/g')).toBe('committed')
      fresh = false
      await expect(router.revalidate()).rejects.toThrow('Failed to fetch dynamically imported module')
      expect(onError).toHaveBeenCalledTimes(1)
      expect(assign).not.toHaveBeenCalled()
      expect(reload).not.toHaveBeenCalled()
      expect(router.currentRoute().path).toBe('/g')
    } finally {
      router.destroy()
    }
  })

  it('a loader that throws anything else still commits with no data and reports it, as before', async () => {
    const onError = vi.fn()
    const router = await atHome(routesWith({ loader: () => Promise.reject(new Error('api down')) }), onError)
    try {
      expect(await router.push('/g')).toBe('committed')
      expect(assign).not.toHaveBeenCalled()
      expect(onError).toHaveBeenCalledTimes(1)
    } finally {
      router.destroy()
    }
  })
})
