/**
 * A navigation started from inside another navigation's guard, route
 * middleware or route `redirect` function counts toward that navigation's
 * redirect cap (#5112).
 *
 * Before the fix, `router.push()` from a guard started a NEW navigation at
 * depth 0, so two guards that push each other (or one guard that pushes its
 * own route) looped forever in microtasks and locked the tab. Each guard here
 * stops pushing after `LIMIT` calls, so the old behaviour fails the
 * assertions instead of hanging the test run.
 *
 * The capped navigation is cancelled and reported through `onError`. A
 * navigation the USER starts (a RouterLink click, Back/Forward) while a guard
 * runs is not part of the chain and starts its own count.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { createRouter, RouterLink, RouterProvider } from '../index'
import { setActiveRouter } from '../router'
import type { NavigationGuard, RouteMiddleware, RouteRecord, Router } from '../types'

const Page = () => null
/** A guard pushing past this many calls means the cap did not apply. */
const LIMIT = 60
/** Navigations depth 0..10 run their guards; depth 11 is capped before any. */
const CAPPED_AFTER = 11

const settle = () => new Promise<void>((r) => setTimeout(r, 0))

interface Loop {
  router: Router
  calls: () => number
  onError: ReturnType<typeof vi.fn>
}

type Kind = 'push' | 'replace'

/** Run `go` (sync or async) from a guard, then refuse the navigation. */
function pusher(
  holder: { router: Router | null; calls: number },
  target: string,
  kind: Kind,
  async: boolean,
): NavigationGuard {
  const step = (): false | true => {
    if (++holder.calls > LIMIT) return true
    void holder.router![kind](target)
    return false
  }

  return async
    ? async () => {
        await Promise.resolve()
        await new Promise<void>((r) => queueMicrotask(r))
        return step()
      }
    : step
}

function loop(build: (holder: { router: Router | null; calls: number }) => RouteRecord[]): Loop {
  const holder: { router: Router | null; calls: number } = { router: null, calls: 0 }
  const onError = vi.fn()
  const router = createRouter({ routes: build(holder), mode: 'history', onError })
  holder.router = router

  return { router, calls: () => holder.calls, onError }
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  setActiveRouter(null)
  document.body.innerHTML = ''
})

async function expectCapped(l: Loop, start: () => Promise<unknown>): Promise<void> {
  await l.router.push('/')
  await start()
  await settle()
  await settle()
  expect(l.calls()).toBe(CAPPED_AFTER)
  // Reported once, as a cancelled navigation: nothing of the loop committed.
  expect(l.onError).toHaveBeenCalledTimes(1)
  const [err] = l.onError.mock.calls[0]!
  expect(String((err as Error).message)).toMatch(/more than 10 redirects/)
  expect(l.router.currentRoute().path).toBe('/')
  expect(l.router.loading()).toBe(false)
  l.router.destroy()
}

describe('#5112: navigations started from a guard inherit the redirect depth', () => {
  for (const kind of ['push', 'replace'] as const) {
    for (const async of [false, true]) {
      const label = `${kind}, ${async ? 'async' : 'sync'} guards`

      test(`A <-> B (${label})`, async () => {
        const l = loop((holder) => [
          { path: '/', component: Page },
          { path: '/a', component: Page, beforeEnter: pusher(holder, '/b', kind, async) },
          { path: '/b', component: Page, beforeEnter: pusher(holder, '/a', kind, async) },
        ])
        await expectCapped(l, () => l.router.push('/a'))
      })

      test(`a guard that pushes its own route (${label})`, async () => {
        const l = loop((holder) => [
          { path: '/', component: Page },
          { path: '/a', component: Page, beforeEnter: pusher(holder, '/a', kind, async) },
        ])
        await expectCapped(l, () => l.router.push('/a'))
      })
    }
  }

  test('route middleware on A pushes B, a guard on B pushes A', async () => {
    const l = loop((holder) => {
      const mw: RouteMiddleware = () => {
        if (++holder.calls > LIMIT) return
        void holder.router!.push('/b')
        return false
      }

      return [
        { path: '/', component: Page },
        { path: '/a', component: Page, middleware: mw },
        { path: '/b', component: Page, beforeEnter: pusher(holder, '/a', 'push', true) },
      ]
    })
    await expectCapped(l, () => l.router.push('/a'))
  })

  test('a global beforeEach that keeps pushing', async () => {
    const holder: { router: Router | null; calls: number } = { router: null, calls: 0 }
    const onError = vi.fn()
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/a', component: Page },
      { path: '/b', component: Page },
    ]
    const router = createRouter({ routes, mode: 'history', onError })
    holder.router = router
    await router.push('/')
    router.beforeEach((to) => {
      if (to.path === '/') return true
      return pusher(holder, to.path === '/a' ? '/b' : '/a', 'push', false)(to, to)
    })
    await expectCapped({ router, calls: () => holder.calls, onError }, () => router.push('/a'))
  })

  test('a guard that pushes ONCE is not affected (the pushed navigation commits)', async () => {
    const onError = vi.fn()
    const holder: { router: Router | null } = { router: null }
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      {
        path: '/old',
        component: Page,
        beforeEnter: () => {
          void holder.router!.push('/new')
          return false
        },
      },
      { path: '/new', component: Page },
    ]
    const router = createRouter({ routes, mode: 'history', onError })
    holder.router = router
    await router.push('/')
    expect(await router.push('/old')).toBe('superseded')
    await settle()
    expect(router.currentRoute().path).toBe('/new')
    expect(onError).not.toHaveBeenCalled()
    expect(router.loading()).toBe(false)
    router.destroy()
  })
})

describe('#5112: a navigation the user starts during a guard starts its own count', () => {
  /**
   * /r0 → /r1 → … → /r10 by RETURNED paths, so the navigation to /r10 runs at
   * depth 10, the last depth allowed. Its guard waits on `release`. A
   * navigation that inherited from it would be at depth 11: capped.
   */
  function deepChain(): {
    router: Router
    release: () => void
    onError: ReturnType<typeof vi.fn>
  } {
    let release!: () => void
    const gate = new Promise<boolean>((r) => {
      release = () => r(true)
    })
    const routes: RouteRecord[] = [{ path: '/', component: Page }, { path: '/c', component: Page }]
    for (let i = 0; i < 10; i++) routes.push({ path: `/r${i}`, component: Page, beforeEnter: () => `/r${i + 1}` })
    routes.push({ path: '/r10', component: Page, beforeEnter: () => gate })
    const onError = vi.fn()
    const router = createRouter({ routes, mode: 'history', onError })

    return { router, release, onError }
  }

  test('a RouterLink click while the depth-10 guard runs commits', async () => {
    const { router, release, onError } = deepChain()
    setActiveRouter(router as never)
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(RouterLink, { to: '/c' }, 'C')), el)
    await router.push('/')
    const chain = router.push('/r0')
    await settle()
    expect(router.loading()).toBe(true) // the /r10 guard is waiting
    el.querySelector('a')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await settle()
    expect(router.currentRoute().path).toBe('/c')
    expect(onError).not.toHaveBeenCalled()
    release()
    expect(await chain).toBe('superseded')
    expect(router.currentRoute().path).toBe('/c')
    expect(router.loading()).toBe(false)
    router.destroy()
  })

  test('Back while the depth-10 guard runs commits the traversal', async () => {
    const { router, release, onError } = deepChain()
    await router.push('/')
    await router.push('/c')
    const chain = router.push('/r0')
    await settle()
    const popped = new Promise<void>((r) => window.addEventListener('popstate', () => r(), { once: true }))
    window.history.back()
    await popped
    await settle()
    expect(router.currentRoute().path).toBe('/')
    expect(onError).not.toHaveBeenCalled()
    release()
    expect(await chain).toBe('superseded')
    expect(router.loading()).toBe(false)
    router.destroy()
  })

  test('a push from app code in a later task (a timer, an input handler) starts its own count', async () => {
    const { router, release, onError } = deepChain()
    await router.push('/')
    const chain = router.push('/r0')
    await settle()
    // Not a RouterLink: a programmatic push, but in a task of its own.
    expect(await router.push('/c')).toBe('committed')
    expect(onError).not.toHaveBeenCalled()
    release()
    expect(await chain).toBe('superseded')
    expect(router.loading()).toBe(false)
    router.destroy()
  })

  test('typing: a replace per keystroke while every navigation waits on a slow async guard is never capped', async () => {
    const onError = vi.fn()
    const router = createRouter({
      mode: 'history',
      routes: [{ path: '/', component: Page }],
      onError,
      beforeEach: [() => new Promise<boolean>((r) => setTimeout(() => r(true), 8))],
    })
    await router.push('/')
    // 15 keystrokes, each landing while the previous navigation's guard waits.
    for (let i = 0; i < 15; i++) {
      void router.replace(`/?q=${i}`)
      await new Promise<void>((r) => setTimeout(r, 2))
    }
    await new Promise<void>((r) => setTimeout(r, 30))
    expect(onError).not.toHaveBeenCalled()
    expect(router.currentRoute().query.q).toBe('14')
    expect(router.loading()).toBe(false)
    router.destroy()
  })

  test('a programmatic push from inside that same guard IS part of the chain (capped)', async () => {
    const holder: { router: Router | null } = { router: null }
    const routes: RouteRecord[] = [{ path: '/', component: Page }, { path: '/c', component: Page }]
    for (let i = 0; i < 10; i++) routes.push({ path: `/r${i}`, component: Page, beforeEnter: () => `/r${i + 1}` })
    routes.push({
      path: '/r10',
      component: Page,
      beforeEnter: async () => {
        await Promise.resolve()
        void holder.router!.push('/c')
        return false
      },
    })
    const onError = vi.fn()
    const router = createRouter({ routes, mode: 'history', onError })
    holder.router = router
    await router.push('/')
    await router.push('/r0')
    await settle()
    expect(router.currentRoute().path).toBe('/')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(router.loading()).toBe(false)
    router.destroy()
  })
})

// Review of #5140: the cap counts CAUSALITY (a navigation started while a
// step that can navigate is running), never concurrency. Navigations started
// back to back by app code (a burst of replace() calls in one task) are each
// a chain of their own, exactly as on main: the last one commits.
describe('#5140 review: a burst of navigations in one task is not a chain', () => {
  for (const guarded of [false, true]) {
    test(`12 synchronous replace() calls ${guarded ? '(an async guard on the route)' : '(no guards)'}: the last commits, nothing reported`, async () => {
      const onError = vi.fn()
      const routes: RouteRecord[] = [
        { path: '/', component: Page },
        {
          path: '/list',
          component: Page,
          ...(guarded ? { beforeEnter: () => new Promise<boolean>((r) => setTimeout(() => r(true), 5)) } : {}),
        },
      ]
      const router = createRouter({ routes, mode: 'history', onError })
      await router.push('/list')
      const results: Array<Promise<string>> = []
      for (let i = 1; i <= 12; i++) results.push(router.replace(`/list?f=${i}`))
      const out = await Promise.all(results)
      await new Promise<void>((r) => setTimeout(r, 30))
      expect(out.at(-1)).toBe('committed')
      // None is cancelled: each one commits or is superseded by the next.
      expect(out.every((o) => o === 'committed' || o === 'superseded')).toBe(true)
      expect(router.currentRoute().query.f).toBe('12')
      expect(window.location.search).toBe('?f=12')
      expect(onError).not.toHaveBeenCalled()
      expect(router.loading()).toBe(false)
      router.destroy()
    })
  }

  test('12 synchronous push() calls from a click handler commit the last one', async () => {
    const onError = vi.fn()
    const router = createRouter({ routes: [{ path: '/', component: Page }], mode: 'history', onError })
    await router.push('/')
    const out = await Promise.all(Array.from({ length: 12 }, (_, i) => router.push(`/?n=${i}`)))
    expect(out.at(-1)).toBe('committed')
    expect(router.currentRoute().query.n).toBe('11')
    expect(onError).not.toHaveBeenCalled()
    router.destroy()
  })
})
