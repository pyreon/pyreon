/**
 * #5146: on the CLIENT, guards (middleware, loaders, `afterEach`) that start
 * each other's navigation with `push()` / `replace()` are stopped.
 *
 * A chain is a run of navigations where each one starts while the previous is
 * still in flight, or from inside a step call (the step token). It ends as
 * soon as a navigation settles with nothing pending. Within one chain, more
 * than 10 starts of the same target (or more than 10 navigations started from
 * inside step calls) stop it: that push rejects with a `[Pyreon]` error naming
 * the routes and the steps that ran, and the router stays usable on its last
 * committed route. The app-code sequences in `guard-push-loop.test.tsx` must
 * keep passing.
 */
import { createRouter } from '../index'
import { setActiveRouter } from '../router'
import type { RouteRecord, Router } from '../types'

const Page = () => null
const settle = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms))

let errors: unknown[]
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  errors = []
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  setActiveRouter(null)
})

/** `router.push(path)` from a step, its rejection kept for the assertions. */
function pushFrom(holder: { router: Router | null }, path: string): void {
  holder.router!.push(path).catch((err: unknown) => errors.push(err))
}

/** The loop error collected from a step's push, as text. */
function loopMessage(): string {
  expect(errors).toHaveLength(1)
  return String((errors[0] as Error).message)
}

async function expectUsable(router: Router, at: string): Promise<void> {
  expect(router.currentRoute().path).toBe(at)
  expect(router.loading()).toBe(false)
  expect(await router.push('/free')).toBe('committed')
  expect(router.currentRoute().path).toBe('/free')
}

describe('client: navigations that start one another are stopped (#5146)', () => {
  test('sync ping-pong: two guards that push each other and return false', async () => {
    const holder: { router: Router | null } = { router: null }
    let runs = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/free', component: Page },
      {
        path: '/a',
        component: Page,
        beforeEnter: () => {
          if (++runs < 500) pushFrom(holder, '/b')
          return false
        },
      },
      {
        path: '/b',
        component: Page,
        beforeEnter: () => {
          if (++runs < 500) pushFrom(holder, '/a')
          return false
        },
      },
    ]
    const router = createRouter({ routes, mode: 'history' })
    holder.router = router
    await router.push('/')
    await router.push('/a')
    await settle(10)
    expect(runs).toBeLessThan(30)
    const message = loopMessage()
    expect(message).toMatch(/^\[Pyreon\] Navigation to "\/[ab]" stopped/)
    expect(message).toContain('/a → /b')
    expect(message).toContain('beforeEnter (/a)')
    expect(message).toContain('beforeEnter (/b)')
    await expectUsable(router, '/')
    router.destroy()
  })

  test('afterEach ping-pong: each commit pushes the other route', async () => {
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/free', component: Page },
      { path: '/a', component: Page },
      { path: '/b', component: Page },
    ]
    const router = createRouter({ routes, mode: 'history' })
    await router.push('/')
    let runs = 0
    const stop = router.afterEach(function pingPong(to) {
      if (to.path === '/free' || ++runs > 500) return
      router.push(to.path === '/a' ? '/b' : '/a').catch((err: unknown) => errors.push(err))
    })
    await router.push('/a')
    await settle(10)
    expect(runs).toBeLessThan(30)
    const message = loopMessage()
    expect(message).toContain('pingPong (/a)')
    expect(message).toContain('pingPong (/b)')
    expect(['/a', '/b']).toContain(router.currentRoute().path)
    expect(router.loading()).toBe(false)
    stop()
    expect(await router.push('/free')).toBe('committed')
    router.destroy()
  })

  test('async A → B → A: guards that await before pushing', async () => {
    const holder: { router: Router | null } = { router: null }
    let runs = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/free', component: Page },
      {
        path: '/a',
        component: Page,
        beforeEnter: async () => {
          await settle(1)
          if (++runs < 500) pushFrom(holder, '/b')
          return false
        },
      },
      {
        path: '/b',
        component: Page,
        beforeEnter: async () => {
          await Promise.resolve()
          if (++runs < 500) pushFrom(holder, '/a')
          return false
        },
      },
    ]
    const router = createRouter({ routes, mode: 'history' })
    holder.router = router
    await router.push('/')
    void router.push('/a')
    await settle(200)
    expect(runs).toBeLessThan(30)
    expect(loopMessage()).toMatch(/started it 11 times \(\/a → \/b → \/[ab]\)/)
    await expectUsable(router, '/')
    router.destroy()
  })

  test('a guard that pushes a new target each time is stopped by depth (11 step calls deep)', async () => {
    const holder: { router: Router | null } = { router: null }
    let runs = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/free', component: Page },
      {
        path: '/next',
        component: Page,
        beforeEnter: function nextPage(to) {
          if (++runs < 500) pushFrom(holder, `/next?n=${Number(to.query.n ?? 0) + 1}`)
          return false
        },
      },
    ]
    const router = createRouter({ routes, mode: 'history' })
    holder.router = router
    await router.push('/')
    await router.push('/next')
    await settle(10)
    expect(runs).toBe(11)
    expect(loopMessage()).toMatch(/kept starting from guards.*nextPage \(\/next\)/)
    await expectUsable(router, '/')
    router.destroy()
  })

  test('a three-route cycle', async () => {
    const holder: { router: Router | null } = { router: null }
    let runs = 0
    const next: Record<string, string> = { '/a': '/b', '/b': '/c', '/c': '/a' }
    const routes: RouteRecord[] = [{ path: '/', component: Page }, { path: '/free', component: Page }]
    for (const path of ['/a', '/b', '/c']) {
      routes.push({
        path,
        component: Page,
        beforeEnter: async () => {
          await Promise.resolve()
          if (++runs < 500) pushFrom(holder, next[path]!)
          return false
        },
      })
    }
    const router = createRouter({ routes, mode: 'history' })
    holder.router = router
    await router.push('/')
    void router.push('/a')
    await settle(50)
    expect(runs).toBeLessThan(40)
    expect(loopMessage()).toMatch(/\((\/[abc]) → (\/[abc]) → (\/[abc]) → \/[abc]\)/)
    await expectUsable(router, '/')
    router.destroy()
  })
})

describe('client: what is not a loop is never stopped (#5146)', () => {
  test('30 rapid pushes with distinct queries while a slow loader runs: the last commits', async () => {
    const onError = vi.fn()
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/search', component: Page, loader: () => new Promise((r) => setTimeout(() => r(1), 5)) },
    ]
    const router = createRouter({ routes, mode: 'history', onError })
    await router.push('/')
    const out: Array<Promise<string>> = []
    for (let i = 0; i < 30; i++) {
      out.push(router.push(`/search?q=${i}`))
      await settle(1)
    }
    const results = await Promise.all(out)
    await settle(20)
    expect(results.at(-1)).toBe('committed')
    expect(router.currentRoute().query.q).toBe('29')
    expect(onError).not.toHaveBeenCalled()
    router.destroy()
  })

  test('30 clicks on a denied link, each after the previous settled', async () => {
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/denied', component: Page, beforeEnter: () => false },
    ]
    const router = createRouter({ routes, mode: 'history' })
    await router.push('/')
    for (let i = 0; i < 30; i++) expect(await router.push('/denied')).toBe('cancelled')
    expect(router.currentRoute().path).toBe('/')
    router.destroy()
  })

  test('30 clicks on a link whose guard pushes elsewhere once, each after the previous settled', async () => {
    const holder: { router: Router | null } = { router: null }
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/login', component: Page },
      {
        path: '/account',
        component: Page,
        beforeEnter: () => {
          pushFrom(holder, '/login')
          return false
        },
      },
    ]
    const router = createRouter({ routes, mode: 'history' })
    holder.router = router
    for (let i = 0; i < 30; i++) {
      await router.push('/')
      await router.push('/account')
      await settle()
      expect(router.currentRoute().path).toBe('/login')
    }
    expect(errors).toEqual([])
    router.destroy()
  })

  test('a single redirect chain of 9 hops commits', async () => {
    const routes: RouteRecord[] = [{ path: '/', component: Page }, { path: '/end', component: Page }]
    for (let i = 0; i < 9; i++) routes.push({ path: `/h${i}`, component: Page, beforeEnter: () => (i === 8 ? '/end' : `/h${i + 1}`) })
    const router = createRouter({ routes, mode: 'history' })
    await router.push('/')
    expect(await router.push('/h0')).toBe('committed')
    expect(router.currentRoute().path).toBe('/end')
    router.destroy()
  })

  test('a retry of the same target after an error, 15 times', async () => {
    const onError = vi.fn()
    let fail = true
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      {
        path: '/flaky',
        component: Page,
        beforeEnter: () => {
          if (fail) throw new Error('offline')
          return true
        },
      },
    ]
    const router = createRouter({ routes, mode: 'history', onError })
    await router.push('/')
    for (let i = 0; i < 15; i++) await router.push('/flaky').catch(() => 'threw')
    fail = false
    expect(await router.push('/flaky')).toBe('committed')
    router.destroy()
  })
})
