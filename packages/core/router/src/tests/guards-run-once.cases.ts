/**
 * Every navigation guard and hook runs once per navigation, also when one of them is removed meanwhile.
 * Run on the server, in happy-dom and in Chromium (`guards-run-once*.test.*`).
 */
import { describe, expect, test } from 'vitest'
import { effect, isClient, signal } from '@pyreon/reactivity'
import { createRouter } from '../router'
import type { NavigationGuard, RouteRecord, Router, RouterInstance, RouterOptions } from '../types'

const Page = () => null
const wait = () => new Promise<void>((r) => setTimeout(r, 1))

export const routes = (extra: Partial<RouteRecord> = {}): RouteRecord[] => [
  { path: '/', component: Page },
  { path: '/a', component: Page },
  { path: '/login', component: Page },
  { path: '/private', component: Page, ...extra },
]

const make = (options: Partial<RouterOptions> = {}): Router => createRouter({ mode: 'memory', url: '/', routes: routes(), ...options })

/**
 * Two effects that register `[refresh, auth]` again on every change of the user, and a `refresh` that stores a new user
 * on every run: `auth` is replaced before its turn each time.
 */
function reRegistering(router: Router): { log: string[]; stop: () => void } {
  const log: string[] = []
  const user = signal({})
  const offs: Record<string, () => void> = {}
  const keep = (name: string, guard: NavigationGuard) =>
    effect(() => {
      user()
      offs[name]?.()
      // A new function each time, as a component registers one.
      offs[name] = router.beforeEach((to, from) => guard(to, from))
    })
  const effects = [
    keep('refresh', async () => {
      log.push('refresh')
      await wait()
      user.set({})
    }),
    keep('auth', (to) => {
      log.push('auth')
      return to.path !== '/private'
    }),
  ]

  return { log, stop: () => effects.forEach((e) => e.dispose()) }
}

export function guardCases(): void {
  describe('beforeEach', () => {
    test.each([
      ['at once', false],
      ['after a wait', true],
    ])('a guard that removes itself %s: the one after it runs', async (_when, waits) => {
      const log: string[] = []
      const router = make()
      const off = router.beforeEach(async () => {
        log.push('once')
        if (waits) await wait()
        off()
      })
      router.beforeEach((to) => {
        log.push(`auth ${to.path}`)
        return to.path !== '/private'
      })
      router.beforeEach((to) => void log.push(`last ${to.path}`))
      expect(await router.push('/private')).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/')
      expect(await router.push('/a')).toBe('committed')
      expect(log).toEqual(['once', 'auth /private', 'auth /a', 'last /a'])
    })

    test('one that is removed before its turn does not run, and the others do', async () => {
      const log: string[] = []
      const router = make()
      router.beforeEach(() => {
        log.push('first')
        off()
      })
      const off = router.beforeEach(() => void log.push('removed'))
      router.beforeEach(() => void log.push('last'))
      await router.push('/a')
      expect(log).toEqual(['first', 'last'])
    })

    test.each([
      ['the same function', false],
      ['a new function', true],
    ])('one that is removed and registered again meanwhile (%s) runs', async (_what, fresh) => {
      const router = make()
      let asked = 0
      const auth: NavigationGuard = (to) => (asked++, to.path !== '/private')
      router.beforeEach(async () => {
        off()
        await wait()
      })
      let off = router.beforeEach(auth)
      // The turn of `auth` has passed when it is registered again.
      const offLast = router.beforeEach(async () => {
        await wait()
        offLast()
        off = router.beforeEach(fresh ? (to, from) => auth(to, from) : auth)
      })
      expect(await router.push('/private')).toBe('cancelled')
      expect(asked).toBe(1)
    })

    test('one that a waiting guard installs runs in the same navigation', async () => {
      const router = make()
      const off = router.beforeEach(async () => {
        off()
        await wait()
        router.beforeEach((to) => to.path !== '/private')
      })
      expect(await router.push('/private')).toBe('cancelled')
    })

    test('a guard installs one that installs the one that decides', async () => {
      const log: string[] = []
      const router = make()
      const installs = (name: string, next: () => void): NavigationGuard => {
        let done = false
        return async () => {
          log.push(name)
          if (done) return
          done = true
          await wait()
          next()
        }
      }
      const auth: NavigationGuard = (to) => (log.push('auth'), to.path !== '/private')
      router.beforeEach(installs('a', () => router.beforeEach(installs('b', () => router.beforeEach(auth)))))
      expect(await router.push('/private')).toBe('cancelled')
      expect(log).toEqual(['a', 'b', 'auth'])
    })

    test('guards that are registered again whenever one of them runs: the later one decides', async () => {
      const router = make()
      const { log, stop } = reRegistering(router)
      for (const [path, result] of [['/private', 'cancelled'], ['/a', 'committed']] as const) {
        log.length = 0
        expect(await router.push(path)).toBe(result)
        expect(log).toEqual(['refresh', 'refresh', 'auth'])
      }
      stop()
    })

    test('guards that keep adding more: the navigation is refused, with an error that says why', async () => {
      const errors: unknown[] = []
      const router = make({ onError: (error) => void errors.push(error) })
      let runs = 0
      const add = (): void =>
        void router.beforeEach(() => {
          if (++runs > 50) throw new Error('goes on for ever')
          add()
        })
      add()
      expect(await router.push('/private')).toBe('cancelled')
      expect(router.currentRoute().path).toBe('/')
      expect(runs).toBe(10)
      // `onError` hears of a guard's throw in the browser only (`stepThrew`); the server's test is the failed request.
      expect(errors.map((e) => /^\[Pyreon\] The navigation was cancelled: .*keep adding more.*Register each one once/.test((e as Error).message))).toEqual(isClient ? [true] : [])
    })

    test('one that installs its successor each time it runs ends', async () => {
      const router = make()
      let runs = 0
      const arm = (): void => {
        const off = router.beforeEach(() => {
          off()
          arm()
          if (++runs > 50) throw new Error('goes on for ever')
        })
      }
      arm()
      expect(await router.push('/a')).toBe('committed')
      expect(runs).toBe(2)
    })

    test('a redirect in between: every navigation asks every guard', async () => {
      const log: string[] = []
      const router = make()
      const off = router.beforeEach((to) => {
        log.push(`once ${to.path}`)
        off()
        return to.path === '/a' ? '/private' : undefined
      })
      router.beforeEach(async (to) => {
        log.push(`auth ${to.path}`)
        await wait()
        return to.path === '/private' ? '/login' : undefined
      })
      expect(await router.push('/a')).toBe('committed')
      expect(router.currentRoute().path).toBe('/login')
      expect(log).toEqual(['once /a', 'auth /private', 'auth /login'])
    })

    test('a function registered twice stays registered when the first remover is called twice', async () => {
      const router = make()
      const auth: NavigationGuard = (to) => to.path !== '/private'
      const off = router.beforeEach(auth)
      router.beforeEach(auth)
      off()
      off()
      expect(await router.push('/private')).toBe('cancelled')
    })

    test('destroy() during a guard ends the navigation', async () => {
      const router = make()
      let asked = false
      router.beforeEach(async () => {
        await wait()
        router.destroy()
      })
      router.beforeEach(() => ((asked = true), false))
      expect(await router.push('/private')).toBe('superseded')
      expect([router.currentRoute().path, asked]).toEqual(['/', false])
    })
  })

  test('the first navigation asks every guard too', async () => {
    const asked: string[] = []
    const off: NavigationGuard = async () => {
      asked.push('once')
      await wait()
      remove()
    }
    const router = make({ url: '/private' })
    const remove = router.beforeEach(off)
    router.beforeEach(() => {
      asked.push('auth')
      return false
    })
    await router.isReady()
    expect(asked).toEqual(['once', 'auth'])
    expect((router as unknown as RouterInstance)._initialGate(), 'nothing of the page is shown').toBe(true)
  })

  test('the first navigation: guards that are registered again whenever one of them runs: the later one decides', async () => {
    const router = make({ url: '/private' })
    const { log, stop } = reRegistering(router)
    await router.isReady()
    expect(log).toEqual(['refresh', 'refresh', 'auth'])
    expect((router as unknown as RouterInstance)._initialGate()).toBe(true)
    stop()
  })

  test('beforeEnter: false is no guard, on the first navigation and on a later one', async () => {
    const guarded = routes({ beforeEnter: false as never })
    const first = make({ url: '/private', routes: guarded, beforeEach: [() => true] })
    await first.isReady()
    expect((first as unknown as RouterInstance)._initialGate()).toBe(false)
    expect(await make({ routes: guarded }).push('/private')).toBe('committed')
  })

  test.each(['beforeEnter', 'middleware'] as const)('an entry that leaves the %s list of a route: the next one runs', async (key) => {
    const log: string[] = []
    const list: (() => unknown)[] = [
      () => {
        log.push('once')
        list.shift()
      },
      () => {
        log.push('auth')
        return false
      },
    ]
    for (const url of ['/', '/private']) {
      log.length = 0
      list.splice(0, 9, () => (log.push('once'), void list.shift()), () => (log.push('auth'), false))
      const router = make({ url, routes: routes({ [key]: list as never }) })
      await (url === '/' ? router.push('/private') : router.isReady())
      expect(log, `from ${url}`).toEqual(['once', 'auth'])
    }
  })

  test('beforeLeave: an entry that leaves the list does not take the next one with it', async () => {
    const log: string[] = []
    const list: NavigationGuard[] = [() => (log.push('once'), void list.shift()), () => (log.push('ask'), false)]
    const router = make({ routes: [{ path: '/', component: Page, beforeLeave: list }, { path: '/a', component: Page }] })
    await router.push('/')
    expect(await router.push('/a')).toBe('cancelled')
    expect(log).toEqual(['once', 'ask'])
  })

  test('afterEach: a hook that removes itself, one that is gone, and one that is added', async () => {
    const log: string[] = []
    const router = make()
    const off = router.afterEach(() => {
      log.push('once')
      off()
      offGone()
      router.afterEach(() => void log.push('added'))
    })
    router.afterEach(() => void log.push('second'))
    const offGone = router.afterEach(() => void log.push('gone'))
    await router.push('/a')
    expect(log).toEqual(['once', 'second'])
    await router.push('/')
    expect(log.slice(2)).toEqual(['second', 'added'])
  })

  test('blockers: one that registers itself again is asked once, and the next one is asked', async () => {
    const router = make() as unknown as RouterInstance
    let asked = 0
    const again = async () => {
      if (++asked > 50) throw new Error('goes on for ever')
      router._blockers.delete(again)
      router._blockers.add(again)

      return false
    }
    router._blockers.add(again)
    router._blockers.add(() => true)
    expect(await router.push('/a')).toBe('cancelled')
    router._blockers.clear()
    router._blockers.add(again)
    asked = 0
    expect(await router.push('/a')).toBe('committed')
    expect(asked).toBe(1)
  })

  test('blockers: one adds one that adds the one that blocks, and ones that keep adding more refuse', async () => {
    const router = make() as unknown as RouterInstance
    const blockers = router._blockers
    const adds = (next: () => void) => async () => {
      await wait()
      next()
      return false
    }
    const last = () => true
    const second = adds(() => blockers.add(last))
    blockers.add(adds(() => blockers.add(second)))
    expect(await router.push('/a')).toBe('cancelled')

    blockers.clear()
    const endless = (): void => void blockers.add(adds(endless))
    endless()
    await expect(router.push('/a')).rejects.toThrow('[Pyreon] The navigation was cancelled')
    expect([router.currentRoute().path, router.pending()]).toEqual(['/', false])
  })
}
