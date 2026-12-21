/**
 * #5146: on the CLIENT, guards (middleware, loaders, `afterEach`) that start
 * each other's navigation with `push()` / `replace()` SYNCHRONOUSLY are
 * stopped: a navigation started 11 step calls deep rejects with a `[Pyreon]`
 * error (naming the routes and steps in development) and the router stays
 * usable on its last committed route.
 *
 * A loop through an `await` is never stopped: from outside it looks the same
 * as a person typing or dragging faster than the loader. Development warns
 * once when 500 navigations start with none committing. The app-code
 * sequences in `guard-push-loop.test.tsx` must keep passing.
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

/** The development warning for a chain of 500 starts with no commit, once. */
function expectAsyncLoopWarnedOnce(): void {
  const hits = warn.mock.calls.filter((c: unknown[]) => String(c[0]).includes('500 navigations started without one committing'))
  expect(hits).toHaveLength(1)
}

/** An async loop never rejects: it runs to the guards' own end. */
async function expectSpunOut(router: Router, runs: () => number, total: number): Promise<void> {
  await vi.waitFor(() => expect(runs()).toBe(total), { timeout: 8000, interval: 20 })
  await vi.waitFor(() => expect(router.loading()).toBe(false), { timeout: 2000, interval: 10 })
  expect(errors).toEqual([])
  expectAsyncLoopWarnedOnce()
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
    // No route here has a redirect: none is named.
    expect(message).not.toContain('redirect (')
    await expectUsable(router, '/')
    router.destroy()
  })

  test('the dev report names only the steps that navigated, not a loader of a navigation that joined the chain', async () => {
    const holder: { router: Router | null } = { router: null }
    let runs = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/free', component: Page },
      { path: '/slow', component: Page, loader: () => settle(30) },
      {
        path: '/a',
        component: Page,
        beforeEnter: function toB() {
          if (++runs < 500) pushFrom(holder, '/b')
          return false
        },
      },
      {
        path: '/b',
        component: Page,
        beforeEnter: function toA() {
          if (++runs < 500) pushFrom(holder, '/a')
          return false
        },
      },
    ]
    const router = createRouter({ routes, mode: 'history' })
    holder.router = router
    await router.push('/')
    // An unrelated navigation is loading when the loop starts, so in
    // development the loop's first push joins its chain.
    void router.push('/slow')
    await settle(1)
    expect(router.loading()).toBe(true)
    void router.push('/a')
    await settle(60)
    const steps = loopMessage().split('Steps that started them: ')[1]!.split('. ')[0]!
    expect(steps.split(', ').sort()).toEqual(['toA (/b)', 'toB (/a)'])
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

  test('async A → B → A: guards that await before pushing are not stopped; development warns once', async () => {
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
          if (++runs < 900) pushFrom(holder, '/b')
          return false
        },
      },
      {
        path: '/b',
        component: Page,
        beforeEnter: async () => {
          await Promise.resolve()
          if (++runs < 900) pushFrom(holder, '/a')
          return false
        },
      },
    ]
    const router = createRouter({ routes, mode: 'history' })
    holder.router = router
    await router.push('/')
    void router.push('/a')
    // An await between the guard and its push: never stopped (main's
    // behaviour); development warns once, naming the last targets.
    await expectSpunOut(router, () => runs, 900)
    expect(String(warn.mock.calls.find((c: unknown[]) => String(c[0]).includes('500 navigations'))?.[0])).toMatch(/\/[ab] → \/[ab]/)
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
    expect(loopMessage()).toMatch(/kept starting navigations from one another.*nextPage \(\/next\)/)
    await expectUsable(router, '/')
    router.destroy()
  })

  test('a mixed loop (one guard pushes synchronously, the other after an await): not stopped; development warns once', async () => {
    const holder: { router: Router | null } = { router: null }
    let runs = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/free', component: Page },
      {
        path: '/a',
        component: Page,
        beforeEnter: () => {
          if (++runs < 900) pushFrom(holder, '/b')
          return false
        },
      },
      {
        path: '/b',
        component: Page,
        beforeEnter: async () => {
          await Promise.resolve()
          if (++runs < 900) pushFrom(holder, '/a')
          return false
        },
      },
    ]
    const router = createRouter({ routes, mode: 'history' })
    holder.router = router
    await router.push('/')
    void router.push('/a')
    // Depth never passes 1 (the await resets it), so nothing stops it.
    await expectSpunOut(router, () => runs, 900)
    await expectUsable(router, '/')
    router.destroy()
  })

  test('an async three-route cycle: not stopped; development warns once', async () => {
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
          if (++runs < 900) pushFrom(holder, next[path]!)
          return false
        },
      })
    }
    const router = createRouter({ routes, mode: 'history' })
    holder.router = router
    await router.push('/')
    void router.push('/a')
    await expectSpunOut(router, () => runs, 900)
    await expectUsable(router, '/')
    router.destroy()
  })

  test('an async guard that pushes a new counter query each hop: not stopped; development warns once', async () => {
    const holder: { router: Router | null } = { router: null }
    let runs = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/free', component: Page },
      {
        path: '/count',
        component: Page,
        beforeEnter: async (to) => {
          await Promise.resolve()
          if (++runs < 700) pushFrom(holder, `/count?n=${Number(to.query.n ?? 0) + 1}`)
          return false
        },
      },
    ]
    const router = createRouter({ routes, mode: 'history' })
    holder.router = router
    await router.push('/')
    void router.push('/count')
    await expectSpunOut(router, () => runs, 700)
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

  test('rage-clicking a slow link: 12 pushes 20 ms apart, the last commits, nothing rejects', async () => {
    const onError = vi.fn()
    let loads = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/slow', component: Page, loader: () => new Promise((r) => setTimeout(() => r(++loads), 400)) },
    ]
    const router = createRouter({ routes, mode: 'history', onError })
    await router.push('/')
    const out: Array<Promise<string>> = []
    for (let i = 0; i < 12; i++) {
      out.push(router.push('/slow'))
      await settle(20)
    }
    const results = await Promise.all(out)
    expect(results.at(-1)).toBe('committed')
    expect(results.slice(0, -1)).toEqual(Array(11).fill('superseded'))
    // Each click restarts the navigation, as before: the loader runs again.
    expect(loads).toBe(12)
    expect(onError).not.toHaveBeenCalled()
    expect(router.currentRoute().path).toBe('/slow')
    router.destroy()
  })

  test('a held key on one link: 200 identical pushes, the last commits, nothing rejects', async () => {
    let loads = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/slow', component: Page, loader: () => new Promise((r) => setTimeout(() => r(++loads), 30)) },
    ]
    const router = createRouter({ routes, mode: 'history' })
    await router.push('/')
    const out: Array<Promise<string>> = []
    for (let i = 0; i < 200; i++) out.push(router.push('/slow'))
    const results = await Promise.all(out)
    expect(results.at(-1)).toBe('committed')
    expect(new Set(results.slice(0, -1))).toEqual(new Set(['superseded']))
    expect(loads).toBeGreaterThan(0)
    router.destroy()
  })

  test('a loader that hangs, then the same link again: the second push runs it again and commits', async () => {
    let calls = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/d', component: Page, loader: () => (++calls === 1 ? new Promise(() => {}) : Promise.resolve('data')) },
    ]
    const router = createRouter({ routes, mode: 'history' })
    await router.push('/')
    const first = router.push('/d')
    await settle()
    expect(await router.push('/d')).toBe('committed')
    expect(calls).toBe(2)
    // The first stays pending on its loader, as on main; it never commits.
    void first
    expect(router.currentRoute().path).toBe('/d')
    router.destroy()
  })

  test('a slider bound to the URL: 600 replace() calls faster than a 50 ms loader never reject; the URL ends at the last value', async () => {
    const rejected: unknown[] = []
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/s', component: Page, loader: () => new Promise((r) => setTimeout(() => r(1), 50)) },
    ]
    const router = createRouter({ routes, mode: 'history' })
    await router.push('/')
    const out: Array<Promise<unknown>> = []
    for (let i = 0; i < 600; i++) {
      out.push(router.replace(`/s?q=${i}`).catch((err: unknown) => rejected.push(err)))
      await settle(2)
    }
    await Promise.all(out)
    expect(rejected).toEqual([])
    expect(router.currentRoute().query.q).toBe('599')
    router.destroy()
  }, 15_000)

  test('typing into an input bound to the URL: 600 pushes faster than a 100 ms loader never reject; the URL ends at the last value', async () => {
    const rejected: unknown[] = []
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/search', component: Page, loader: () => new Promise((r) => setTimeout(() => r(1), 100)) },
    ]
    const router = createRouter({ routes, mode: 'history' })
    await router.push('/')
    const out: Array<Promise<unknown>> = []
    for (let i = 0; i < 600; i++) {
      out.push(router.push(`/search?q=${'k'.repeat(i % 7)}${i}`).catch((err: unknown) => rejected.push(err)))
      await settle(3)
    }
    await Promise.all(out)
    expect(rejected).toEqual([])
    expect(router.currentRoute().query.q).toBe('kkkk599')
    router.destroy()
  }, 15_000)

  test('toggling a filter 22 times while a 1 s loader runs: the last commits', async () => {
    const onError = vi.fn()
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/list', component: Page, loader: () => new Promise((r) => setTimeout(() => r(1), 1000)) },
    ]
    const router = createRouter({ routes, mode: 'history', onError })
    await router.push('/')
    const out: Array<Promise<string>> = []
    for (let i = 0; i < 22; i++) {
      out.push(router.push(i % 2 === 0 ? '/list?f=1' : '/list'))
      await settle(5)
    }
    const results = await Promise.all(out)
    expect(results.at(-1)).toBe('committed')
    expect(results.slice(0, -1)).toEqual(Array(21).fill('superseded'))
    expect(router.currentRoute().query).toEqual({})
    expect(onError).not.toHaveBeenCalled()
    router.destroy()
  }, 10_000)

  test('a navigation that never settles does not poison the session: 260 visits each to /x and /y commit (more than the 500 starts)', async () => {
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/hang', component: Page, loader: () => new Promise(() => {}) },
      { path: '/x', component: Page },
      { path: '/y', component: Page },
    ]
    const router = createRouter({ routes, mode: 'history' })
    await router.push('/')
    void router.push('/hang')
    await settle()
    for (let i = 0; i < 260; i++) {
      expect(await router.push('/x')).toBe('committed')
      expect(await router.push('/y')).toBe('committed')
    }
    router.destroy()
  })
})
