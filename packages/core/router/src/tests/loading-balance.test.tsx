/**
 * `loading()` / `useTransition()` count navigations in flight, and every
 * increment has exactly one decrement, whatever the outcome (#5104, #5109).
 *
 * - #5104: a throw from a route `redirect` function, a blocker, route
 *   middleware or the commit (a browser that refuses `pushState`)
 *   rejected the navigation without releasing its count: `loading()` stayed
 *   true for the page's life.
 * - #5109: RouterView bumped the loading counter to re-render once a lazy
 *   route component loaded (and when it failed for good) and never took it
 *   back, so `loading()` stayed true after ANY lazy route rendered.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { createRouter, lazy, RouterProvider, RouterView, useTransition } from '../index'
import { setActiveRouter } from '../router'
import type { RouteRecord, Router, RouterInstance } from '../types'

const Page = () => null
const settle = (ms = 20) => new Promise<void>((r) => setTimeout(r, ms))

let warn: ReturnType<typeof vi.spyOn>
let error: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  error.mockRestore()
  setActiveRouter(null)
  document.body.innerHTML = ''
})

function mountView(router: Router): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  mount(h(RouterProvider, { router }, h(RouterView, null)), el)

  return el
}

describe('#5104: a throwing step releases its loading count', () => {
  const cases: Array<[string, RouteRecord]> = [
    [
      'route middleware',
      {
        path: '/x',
        component: Page,
        middleware: () => {
          throw new Error('step threw')
        },
      },
    ],
    [
      'async route middleware',
      {
        path: '/x',
        component: Page,
        middleware: async () => {
          throw new Error('step threw')
        },
      },
    ],
    [
      'a route redirect function',
      {
        path: '/x',
        component: Page,
        redirect: () => {
          throw new Error('step threw')
        },
      },
    ],
  ]
  for (const [label, record] of cases) {
    test(label, async () => {
      const onError = vi.fn()
      const router = createRouter({ mode: 'history', routes: [{ path: '/', component: Page }, record], onError })
      await router.push('/')
      if (record.middleware) {
        // A client middleware throw is handled like a guard throw (#5103):
        // cancelled and reported, never a rejection.
        expect(await router.push('/x')).toBe('cancelled')
        expect(onError).toHaveBeenCalledTimes(1)
      } else {
        await expect(router.push('/x')).rejects.toThrow('step threw')
      }
      expect(router.loading()).toBe(false)
      expect(router.currentRoute().path).toBe('/')
      // The next navigation still works.
      expect(await router.push('/')).toBe('committed')
      expect(router.loading()).toBe(false)
      router.destroy()
    })
  }

  test('a blocker that throws', async () => {
    const router = createRouter({
      mode: 'history',
      routes: [
        { path: '/', component: Page },
        { path: '/x', component: Page },
      ],
    }) as unknown as RouterInstance
    await router.push('/')
    const blocker = () => {
      throw new Error('step threw')
    }
    router._blockers.add(blocker)
    await expect(router.push('/x')).rejects.toThrow('step threw')
    expect(router.loading()).toBe(false)
    router._blockers.delete(blocker)
    expect(await router.push('/x')).toBe('committed')
    expect(router.loading()).toBe(false)
    router.destroy()
  })

  test('a throw during the commit (the browser refuses pushState)', async () => {
    const router = createRouter({
      mode: 'history',
      routes: [
        { path: '/', component: Page },
        { path: '/x', component: Page },
      ],
    })
    await router.push('/')
    // Safari throws a SecurityError past 100 history writes in 10 seconds.
    const push = vi.spyOn(window.history, 'pushState').mockImplementationOnce(() => {
      throw new DOMException('Attempt to use history.pushState() more than 100 times', 'SecurityError')
    })
    await expect(router.push('/x')).rejects.toThrow(/pushState/)
    expect(router.loading()).toBe(false)
    push.mockRestore()
    router.destroy()
  })

  test('cancel, supersede and a redirect chain all end at false', async () => {
    let release!: (v: boolean) => void
    const slow = new Promise<boolean>((r) => {
      release = r
    })
    const router = createRouter({
      mode: 'history',
      routes: [
        { path: '/', component: Page },
        { path: '/no', component: Page, beforeEnter: () => false },
        { path: '/slow', component: Page, beforeEnter: () => slow },
        { path: '/r', component: Page, redirect: '/r2' },
        { path: '/r2', component: Page, beforeEnter: () => '/' },
      ],
    })
    await router.push('/')
    expect(await router.push('/no')).toBe('cancelled')
    expect(router.loading()).toBe(false)
    const pending = router.push('/slow')
    expect(router.loading()).toBe(true)
    expect(await router.push('/r')).toBe('committed')
    release(true)
    expect(await pending).toBe('superseded')
    expect(router.loading()).toBe(false)
    router.destroy()
  })

  test('useTransition() follows the same count', async () => {
    const router = createRouter({
      mode: 'history',
      routes: [
        { path: '/', component: Page },
        {
          path: '/x',
          component: Page,
          middleware: () => {
            throw new Error('step threw')
          },
        },
      ],
    })
    setActiveRouter(router as never)
    const pending = useTransition()
    await router.push('/')
    await router.push('/x').catch(() => {})
    expect(pending()).toBe(false)
    router.destroy()
  })
})

describe('#5109: a lazy route component loading does not touch the loading count', () => {
  test('success: loading() is false once the lazy route rendered', async () => {
    const router = createRouter({ routes: [{ path: '/', component: lazy(async () => () => h('p', null, 'page')) }], url: '/' })
    const el = mountView(router)
    await settle()
    expect(el.textContent).toBe('page')
    expect(router.loading()).toBe(false)
    router.destroy()
  })

  test('several lazy routes in a row', async () => {
    window.history.replaceState(null, '', '/')
    const routes: RouteRecord[] = ['/', '/a', '/b'].map((path) => ({
      path,
      component: lazy(async () => () => h('p', null, path)),
    }))
    const router = createRouter({ routes, mode: 'history' })
    const el = mountView(router)
    await settle()
    for (const p of ['/a', '/b']) {
      await router.push(p)
      await settle()
      expect(el.textContent).toBe(p)
    }
    expect(router.loading()).toBe(false)
    router.destroy()
  })

  test('failure for good: the error component shows and loading() is false', async () => {
    vi.useFakeTimers()
    try {
      const router = createRouter({
        routes: [
          {
            path: '/',
            component: lazy(() => Promise.reject(new Error('chunk boom')), {
              error: () => h('p', null, 'failed'),
            }),
          },
        ],
        url: '/',
      })
      const el = mountView(router)
      // Past the shared retry backoff (500 ms, 1 s, 2 s).
      for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(1000)
      expect(el.textContent).toBe('failed')
      expect(router.loading()).toBe(false)
      router.destroy()
    } finally {
      vi.useRealTimers()
    }
  })
})
