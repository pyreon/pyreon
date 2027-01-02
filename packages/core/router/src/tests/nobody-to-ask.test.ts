/**
 * A navigation that nobody can be asked about does not walk over its steps (`askSteps`). Here is that it is only then: one
 * guard, wherever it stands, is asked as before, and so is an `onBeforeRouteLeave` that comes while the new page loads.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { h, onUnmount, Show } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { RouterProvider, RouterView } from '../components'
import { notFound } from '../not-found'
import { createRouter, onBeforeRouteLeave, onBeforeRouteUpdate, useBlocker, useRouter } from '../router'
import type { NavigationGuard, ResolvedRoute, RouteRecord, RouterOptions } from '../types'

type Names = 'from' | 'to' | 'old layout' | 'new layout'

/** `/old/from` → `/new/to`, each in a layout of its own. Nobody is there to be asked, but for what a test adds. */
function open({ records = {}, inside = {}, ...options }: { records?: Partial<Record<Names, Partial<RouteRecord>>>; inside?: Partial<Record<Names, () => unknown>> } & Partial<RouterOptions> = {}) {
  const view = (name: Names) => () => {
    const more = inside[name]?.()

    return h('div', null, name, more as string, h(RouterView, {}))
  }
  const record = (name: Names, path: string, children?: RouteRecord[]): RouteRecord =>
    ({ path, component: view(name), ...(children && { children }), ...records[name] }) as RouteRecord
  const router = createRouter({
    mode: 'memory',
    url: '/old/from',
    routes: [record('old layout', '/old', [record('from', 'from')]), record('new layout', '/new', [record('to', 'to')])],
    ...options,
  })
  const el = document.createElement('div')
  const unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)

  return { router, el, close: () => (unmount(), router.destroy()) }
}

const pause = () => new Promise<void>((done) => setTimeout(done, 1))

afterEach(() => vi.restoreAllMocks())

describe('one guard in the whole app is asked once, and can refuse', () => {
  type Place = (guard: NavigationGuard) => Parameters<typeof open>[0]
  const inBody = (name: Names, register: () => unknown): Parameters<typeof open>[0] => ({ inside: { [name]: () => void register() } })
  const places: Record<string, Place> = {
    'a global one, in the options': (guard) => ({ beforeEach: [guard] }),
    '`beforeLeave` of the page that is left': (guard) => ({ records: { from: { beforeLeave: guard } } }),
    '`beforeLeave` of its layout': (guard) => ({ records: { 'old layout': { beforeLeave: [guard] } } }),
    '`beforeEnter` of the page that comes': (guard) => ({ records: { to: { beforeEnter: guard } } }),
    '`beforeEnter` of its layout': (guard) => ({ records: { 'new layout': { beforeEnter: [guard] } } }),
    '`middleware` of the page that comes': (guard) => ({ records: { to: { middleware: ({ to, from }) => guard(to, from) as undefined } } }),
    '`middleware` of its layout': (guard) => ({ records: { 'new layout': { middleware: [({ to, from }) => guard(to, from) as undefined] } } }),
    '`onBeforeRouteLeave` in the page': (guard) => inBody('from', () => onBeforeRouteLeave(guard)),
    '`onBeforeRouteLeave` in its layout': (guard) => inBody('old layout', () => onBeforeRouteLeave(guard)),
    '`useBlocker` in the page': (guard) => inBody('from', () => useBlocker(async (to, from) => (await guard(to, from)) === false)),
    '`useBlocker` in its layout': (guard) => inBody('old layout', () => useBlocker(async (to, from) => (await guard(to, from)) === false)),
  }

  test.each(Object.keys(places))('%s', async (place) => {
    const asked: string[] = []
    let answer: boolean | undefined = false
    const app = open(
      places[place]!((to) => {
        if (to.path === '/new/to') asked.push(to.path)

        return to.path === '/new/to' ? answer : undefined
      }),
    )
    await app.router.isReady()
    expect(await app.router.push('/new/to')).toBe('cancelled')
    expect([asked, app.router.currentRoute().path, app.el.textContent]).toEqual([['/new/to'], '/old/from', 'old layoutfrom'])
    answer = undefined
    expect(await app.router.push('/new/to')).toBe('committed')
    expect([asked, app.router.currentRoute().path, app.el.textContent]).toEqual([['/new/to', '/new/to'], '/new/to', 'new layoutto'])
    app.close()
  })

  test('`onBeforeRouteUpdate` in a layout that stays', async () => {
    const asked: string[] = []
    const Layout = () => {
      onBeforeRouteUpdate((to) => {
        asked.push(to.path)

        return false
      })

      return h(RouterView, {})
    }
    const app = open({ url: '/in/a', routes: [{ path: '/in', component: Layout, children: [{ path: 'a', component: () => 'a' }, { path: 'b', component: () => 'b' }] }] })
    await app.router.isReady()
    expect([await app.router.push('/in/b'), asked, app.el.textContent]).toEqual(['cancelled', ['/in/b'], 'a'])
    app.close()
  })
})

test('a `loaderKey` that throws for a layout that stays ends the navigation before a guard is asked', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const asked: string[] = []
  const onError = vi.fn()
  const app = open({
    url: '/in/a',
    onError,
    routes: [
      {
        path: '/in',
        component: () => h(RouterView, {}),
        loader: async () => 1,
        loaderKey: ({ query }) => {
          if (query.broken) throw new Error('no key')

          return 'in'
        },
        children: [
          { path: 'a', component: () => 'a' },
          { path: 'b', component: () => 'b', beforeEnter: (to) => void asked.push(to.path) },
        ],
      },
    ],
  })
  await app.router.isReady()
  expect([await app.router.push('/in/b?broken=1'), asked, app.el.textContent]).toEqual(['cancelled', [], 'a'])
  expect(onError.mock.calls.map(([error]) => (error as Error).message)).toEqual(['no key'])
  expect([await app.router.push('/in/b'), asked, app.el.textContent]).toEqual(['committed', ['/in/b'], 'b'])
  app.close()
})

describe('a guard that comes or goes while the navigation runs', () => {
  /** What a loader of the new page does, behind the first steps. */
  const whileLoading = (run: () => unknown): Partial<Record<Names, Partial<RouteRecord>>> => ({
    to: {
      loader: async () => {
        await pause()
        run()
        await pause()

        return 1
      },
    },
  })
  /** A part of the page on the screen that has a guard of its own. */
  const part = (isOpen: () => boolean, guard: NavigationGuard) => {
    const Part = () => {
      onBeforeRouteLeave(guard)

      return ', a part'
    }

    return h(Show, { when: isOpen }, h(Part, null))
  }

  test('one that an effect of the page registers when the navigation starts is asked', async () => {
    const asked: string[] = []
    const app = open({
      inside: {
        from: () => {
          const router = useRouter()
          let remove: (() => void) | undefined
          const watch = effect(() => {
            remove?.()
            remove = router.pending() ? router.beforeEach((to) => (to.path === '/new/to' ? (asked.push(to.path), false) : undefined)) : undefined
          })
          onUnmount(() => watch.dispose())
        },
      },
    })
    await app.router.isReady()
    expect([await app.router.push('/new/to'), asked, app.el.textContent]).toEqual(['cancelled', ['/new/to'], 'old layoutfrom'])
    app.close()
  })

  test.each(['from', 'old layout'] as const)('a part of the %s that opens while the new page loads is asked, once', async (name) => {
    const asked: string[] = []
    const isOpen = signal(false)
    let answer = false
    const app = open({
      records: whileLoading(() => isOpen.set(true)),
      inside: { [name]: () => part(isOpen, (to) => (asked.push(to.path), answer)) },
    })
    await app.router.isReady()
    expect([await app.router.push('/new/to'), asked]).toEqual(['cancelled', ['/new/to']])
    expect(app.el.textContent).toContain(', a part')
    answer = true
    expect([await app.router.push('/new/to'), asked]).toEqual(['committed', ['/new/to', '/new/to']])
    app.close()
  })

  test('one that goes while the new page loads has been asked, and one that goes before its turn is not', async () => {
    const asked: string[] = []
    const isOpen = signal(true)
    const app = open({
      records: whileLoading(() => isOpen.set(false)),
      inside: { from: () => part(isOpen, (to) => void asked.push(to.path)) },
    })
    await app.router.isReady()
    const end = app.router.push('/new/to')
    expect([await end, asked]).toEqual(['committed', ['/new/to']])
    expect(await app.router.push('/old/from')).toBe('committed')
    isOpen.set(true)
    const again = app.router.push('/new/to')
    isOpen.set(false)
    expect([await again, asked]).toEqual(['committed', ['/new/to']])
    app.close()
  })

  test('the page that a loader brings instead (`notFound()`) is asked about as well', async () => {
    const asked: string[] = []
    const isOpen = signal(false)
    const app = open({
      records: {
        to: {
          loader: async () => {
            isOpen.set(true)
            await pause()
            notFound()
          },
        },
      },
      inside: { from: () => part(isOpen, (to) => (asked.push(to.path), false)) },
    })
    await app.router.isReady()
    expect([await app.router.push('/new/to'), asked]).toEqual(['cancelled', ['/new/to']])
    app.close()
  })
})

/**
 * The short way against the long one: the same app twice, with guards here and there that answer, come and go by the
 * same numbers. In the second one every record has an empty list of steps, so the walk always runs.
 */
describe('the short way and the long one come to the same', () => {
  async function log(table: number, isLong: boolean): Promise<string[]> {
    const lines: string[] = []
    const times: Record<string, number> = {}
    /** A number below `n` for a question, the same one in both apps. */
    const pick = (question: string, n: number): number => {
      let hash = table * 7919 + 17
      for (const char of question) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
      hash = Math.imul(hash ^ (hash >>> 15), 2246822519)

      return ((hash ^ (hash >>> 13)) >>> 0) % n
    }
    const pages = ['/', '/a', '/a/x', '/a/y', '/a/1', '/a/2', '/b', '/b/x', '/nowhere']
    const isOpen = signal(false)
    const removers: (() => void)[] = []
    // A third of the apps have no guard of their own at all.
    const isHere = (place: string): boolean => table % 3 > 0 && pick(place, table % 3 === 1 ? 9 : 4) === 0
    const act = (key: string): void => {
      const what = table % 3 === 0 ? 9 : pick(`${key} does`, 9)
      if (what === 0) removers.push(router.beforeEach(guard('late')))
      if (what === 1) removers.shift()?.()
      if (what === 2) isOpen.update((was) => !was)
    }
    const guard =
      (name: string) =>
      async (to: ResolvedRoute, from: ResolvedRoute): Promise<false | string | undefined> => {
        const key = `${name} ${(times[name] = (times[name] ?? 0) + 1)}`
        lines.push(`${key}: ${from.path} → ${to.path}`)
        for (let i = pick(`${key} waits`, 4); i > 0; i--) await undefined
        act(key)
        const answer = pick(`${key} says`, 10)

        return answer === 0 ? false : answer === 1 ? '/b' : undefined
      }
    const record = (name: string, path: string, children?: RouteRecord[]): RouteRecord => {
      const Part = () => (onBeforeRouteLeave(guard(`${name} part`)), 'part')
      const steps = (field: string) => (isHere(`${name} ${field}`) ? guard(`${name} ${field}`) : isLong ? [] : undefined)
      const middleware = isHere(`${name} middleware`) ? guard(`${name} middleware`) : undefined

      return {
        path,
        component: () => {
          onUnmount(() => void lines.push(`${name} gone`))
          if (isHere(`${name} leaves`)) onBeforeRouteLeave(guard(`${name} leaves`))

          return h('div', null, name, isHere(`${name} has a part`) ? h(Show, { when: isOpen }, h(Part, null)) : null, h(RouterView, {}))
        },
        beforeLeave: steps('beforeLeave'),
        beforeEnter: steps('beforeEnter'),
        middleware: middleware ? ({ to, from }: { to: ResolvedRoute; from: ResolvedRoute }) => middleware(to, from) : isLong ? [] : undefined,
        ...(children && { children }),
        ...(pick(`${name} has data`, 3) === 0 && {
          loader: async () => {
            const key = `${name} data ${(times[name] = (times[name] ?? 0) + 1)}`
            lines.push(key)
            act(key)
            for (let i = pick(`${key} waits`, 4); i > 0; i--) await undefined
            act(`${key} again`)
            if (pick(`${key} says`, 8) === 0) notFound()

            return key
          },
        }),
      } as RouteRecord
    }
    const router = createRouter({
      mode: 'memory',
      url: '/',
      routes: [record('home', '/'), record('a', '/a', [record('a.x', 'x'), record('a.y', 'y'), record('a.id', ':id')]), record('b', '/b', [record('b.x', 'x')])],
      beforeEach: isHere('global') ? [guard('global')] : [],
    })
    router.afterEach((to, from) => void lines.push(`after ${from.path} → ${to.path}`))
    const el = document.createElement('div')
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
    await router.isReady()
    for (let step = 0; step < 6; step++) {
      const next = router.push(pages[pick(`step ${step}`, pages.length)]!)
      // Sometimes another one starts before it has come to its end.
      for (let i = pick(`step ${step} waits`, 20); i > 0; i--) await undefined
      const other = pick(`step ${step} twice`, 4) === 0 ? router.push(pages[pick(`step ${step} again`, pages.length)]!) : undefined
      lines.push(`${await next} ${await other} at ${router.currentRoute().path}: ${el.textContent}`)
    }
    unmount()
    router.destroy()

    return lines
  }

  test('in 300 apps', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const ends: Record<string, number> = {}
    let asked = 0
    for (let table = 0; table < 300; table++) {
      const short = await log(table, false)
      expect({ table, lines: short }).toEqual({ table, lines: await log(table, true) })
      for (const line of short) {
        const end = /^(committed|cancelled|superseded) /.exec(line)?.[1]
        if (end) ends[end] = (ends[end] ?? 0) + 1
        else if (/^[^:]+ \d+: /.test(line)) asked++
      }
    }
    // Every end came often enough to mean something, and guards were asked.
    expect([ends.committed! > 500, ends.cancelled! > 50, ends.superseded! > 50, asked > 500]).toEqual([true, true, true, true])
  }, 60_000)
})
