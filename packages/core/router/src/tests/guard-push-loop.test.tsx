/**
 * The redirect cap on the CLIENT (#5112, review of #5140).
 *
 * The server half of #5112 (a `push()` from a guard joins the chain of the
 * navigation whose guard started it) lives in `guard-push-loop-ssr.test.ts`.
 * The client does not inherit the server's depth: app code there legitimately starts
 * navigations from navigations (an `afterEach` that normalises the URL, a run
 * of `replace()` calls separated by microtasks), and an earlier timing-based
 * client cap cancelled those with a false "redirect loop". On the client only
 * RETURNED redirects are capped, and the capped navigation is reported
 * through `onError`. Navigations that start one another are stopped by the
 * client's own chain rule (#5146, `guard-push-chain.test.tsx`); the app-code
 * sequences below must never meet it.
 */
import { createRouter } from '../index'
import { setActiveRouter } from '../router'
import type { RouteRecord, Router } from '../types'

const Page = () => null

const settle = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms))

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

describe('client: returned redirects are capped and reported', () => {
  test('guards that RETURN each other\'s path stop at the cap, reported once', async () => {
    const onError = vi.fn()
    let runs = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/a', component: Page, beforeEnter: () => (++runs > 60 ? true : '/b') },
      { path: '/b', component: Page, beforeEnter: () => (++runs > 60 ? true : '/a') },
    ]
    const router = createRouter({ routes, mode: 'history', onError })
    await router.push('/')
    expect(await router.push('/a')).toBe('cancelled')
    await settle()
    expect(runs).toBe(11)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(String((onError.mock.calls[0]![0] as Error).message)).toMatch(/more than 10 redirects/)
    expect(router.currentRoute().path).toBe('/')
    expect(router.loading()).toBe(false)
    router.destroy()
  })

  test('a guard that pushes ONCE: the pushed navigation commits', async () => {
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

  test('a push from a guard at redirect depth 10 starts its own count (no inheritance on the client)', async () => {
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
    expect(router.currentRoute().path).toBe('/c')
    expect(onError).not.toHaveBeenCalled()
    expect(router.loading()).toBe(false)
    router.destroy()
  })
})

// Navigations app code starts from other navigations or back to back are
// never a "redirect loop" on the client.
describe('client: app-code navigation sequences are never capped', () => {
  test('L6: an afterEach that normalises the URL with replace(), plus 12 awaited pushes, ends on the normalised URL', async () => {
    const onError = vi.fn()
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/a', component: Page },
      { path: '/b', component: Page },
    ]
    const router = createRouter({ routes, mode: 'history', onError })
    await router.push('/')
    router.afterEach((to) => {
      if (!to.query.n) void router.replace(`${to.path}?n=1`)
    })
    for (let i = 1; i <= 12; i++) await router.push(i % 2 ? '/a' : '/b')
    await settle(30)
    expect(window.location.pathname + window.location.search).toBe('/b?n=1')
    expect(router.currentRoute().query.n).toBe('1')
    expect(onError).not.toHaveBeenCalled()
    expect(router.loading()).toBe(false)
    router.destroy()
  })

  test('L5: 12 replace() calls separated by microtasks: the last commits, nothing reported', async () => {
    const onError = vi.fn()
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/list', component: Page },
    ]
    const router = createRouter({ routes, mode: 'history', onError })
    await router.push('/list')
    for (let i = 1; i <= 12; i++) {
      void router.replace(`/list?f=${i}`)
      await Promise.resolve()
    }
    await settle(30)
    expect(window.location.search).toBe('?f=12')
    expect(router.currentRoute().query.f).toBe('12')
    expect(onError).not.toHaveBeenCalled()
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
      await settle(2)
    }
    await settle(30)
    expect(onError).not.toHaveBeenCalled()
    expect(router.currentRoute().query.q).toBe('14')
    expect(router.loading()).toBe(false)
    router.destroy()
  })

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
