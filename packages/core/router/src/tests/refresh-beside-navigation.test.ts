/**
 * A refresh (`revalidate()`, or the one of a `staleWhileRevalidate` page) is for what is on the screen. A navigation that is
 * refused does not touch it, one that brings another page ends it, and of two answers for one address the later load counts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { notFound } from '../not-found'
import { redirect } from '../redirect'
import { resetScope } from '@pyreon/reactivity'
import { prefetchLoaderData } from '../loader'
import { queryReadKeys } from '../query-read-keys'
import { createRouter } from '../router'
import { serverData } from '../server-data'
import type { LoaderContext, RouteRecord, RouterInstance, RouterOptions } from '../types'

const Page = () => null
const made: RouterInstance[] = []
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const later = (ms: number) => vi.advanceTimersByTimeAsync(ms)

function make(options: Omit<RouterOptions, 'mode'>): RouterInstance {
  const router = createRouter({ mode: 'memory', ...options }) as RouterInstance
  made.push(router)

  return router
}

/** What the page (or the layout, `depth` 0 of two) on the screen has loaded. */
const dataOf = (router: RouterInstance, depth = -1): unknown => router._loaderData.get(router.currentRoute().matched.at(depth)!)

beforeEach(() => {
  vi.useFakeTimers()
  for (const kind of ['warn', 'error'] as const) vi.spyOn(console, kind).mockImplementation(() => {})
})

afterEach(() => {
  for (const router of made.splice(0)) router.destroy()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** `/user/:id` with a loader that takes 10 ms and says what `db` had when it started. */
function users(extra: Partial<RouteRecord> = {}, options: Partial<RouterOptions> = {}) {
  const db = { version: 1 }
  const signals: AbortSignal[] = []
  const onError = vi.fn()
  const loader = vi.fn(async ({ params, signal }: LoaderContext) => {
    signals.push(signal)
    const answer = `user ${params.id} v${db.version}`
    await wait(10)
    signal.throwIfAborted()

    return answer
  })
  const routes: RouteRecord[] = [
    { path: '/', component: Page },
    { path: '/user/:id', component: Page, loader, ...extra },
    { path: '/stay', component: Page, beforeEnter: async () => (await wait(5), false) },
    { path: '/slow', component: Page, beforeEnter: async () => (await wait(20), true) },
    { path: '/hold', component: Page, beforeEnter: async () => (await wait(20), false) },
    { path: '/broken', component: Page, loader: () => Promise.reject(new Error('down')) },
    { path: '/login', component: Page },
  ]
  const router = make({ routes, onError, ...options })

  return { db, signals, onError, loader, router }
}

async function open(router: RouterInstance, path: string): Promise<void> {
  const push = router.push(path)
  await later(50)
  expect(await push).toBe('committed')
}

describe('a navigation that is refused', () => {
  it.each([
    ['starts later', 0, 3],
    ['starts before', 3, 0],
  ])('and %s: the refresh brings its data', async (_, refreshAt, clickAt) => {
    const { db, router, onError, signals } = users()
    await open(router, '/user/1')
    db.version = 2
    let refresh!: Promise<void>
    let click!: Promise<unknown>
    setTimeout(() => void (refresh = router.revalidate()), refreshAt)
    setTimeout(() => void (click = router.push('/stay')), clickAt)
    await later(50)
    expect(await click).toBe('cancelled')
    await refresh
    expect(dataOf(router)).toBe('user 1 v2')
    expect(signals.at(-1)!.aborted).toBe(false)
    expect(onError).not.toHaveBeenCalled()
  })

  it('behind its guards, by a loader that fails: the refresh of a stale page brings its data, too', async () => {
    const { db, router, signals } = users({ staleWhileRevalidate: true, gcTime: 0 }, { onError: () => false })
    await open(router, '/user/1')
    await open(router, '/')
    db.version = 2
    const back = router.push('/user/1')
    await later(2)
    expect([await back, dataOf(router)]).toEqual(['committed', 'user 1 v1'])
    const click = router.push('/broken')
    await later(2)
    expect(await click).toBe('cancelled')
    await later(50)
    expect([dataOf(router), signals.at(-1)!.aborted]).toEqual(['user 1 v2', false])
  })
})

describe('a navigation that brings another page', () => {
  it.each([0, 3, 12])('the refresh that started %s ms after it ends, and changes nothing there', async (after) => {
    const { db, router, onError, signals } = users()
    await open(router, '/user/1')
    const click = router.push('/user/2')
    await later(after)
    const isThere = after > 10
    db.version = 2
    const refresh = router.revalidate()
    await later(50)
    expect(await click).toBe('committed')
    await expect(refresh).resolves.toBeUndefined()
    expect(dataOf(router)).toBe(isThere ? 'user 2 v2' : 'user 2 v1')
    expect(onError).not.toHaveBeenCalled()
    expect(signals.at(-1)!.aborted).toBe(!isThere)
  })

  it.each([
    ['fails', () => new Error('down')],
    ['says that there is no such page', () => notFound],
    ['goes elsewhere', () => redirect],
  ])('what the refresh of the page before says is nothing to it: its loader %s', async (_, what) => {
    let isOver = false
    const { router, onError } = users({
      loader: async ({ params, path }: LoaderContext) => {
        await wait(10)
        if (!isOver || params.id !== '1') return `${path} is there`
        const thrown = what()
        if (thrown === notFound) notFound()
        if (thrown === redirect) redirect('/login')
        throw thrown
      },
    })
    await open(router, '/user/1')
    isOver = true
    const refresh = router.revalidate()
    await later(1)
    const click = router.push('/')
    await later(50)
    expect(await click).toBe('committed')
    await expect(refresh).resolves.toBeUndefined()
    expect(router.currentRoute().path).toBe('/')
    expect(router.currentRoute().isNotFound).toBeFalsy()
    expect(onError).not.toHaveBeenCalled()
  })
})

it.each([
  ['refuses', '/stay', '/login'],
  ['goes on', '/slow', '/slow'],
])('its loader says where to go while a navigation runs that %s: the navigation goes first', async (_, to, end) => {
  let isSignedOut = false
  const { router } = users({
    loader: async () => {
      await wait(2)
      if (isSignedOut) redirect('/login')

      return 'data'
    },
  })
  await open(router, '/user/1')
  isSignedOut = true
  const refresh = router.revalidate()
  const click = router.push(to)
  await later(3)
  expect(router.currentRoute().path).toBe('/user/1')
  await later(50)
  await click
  await refresh
  expect(router.currentRoute().path).toBe(end)
})

describe('a step of a navigation that waits for a refresh, whose loader says where to go', () => {
  /** `/form` with a loader that says `/login` once the session is over, and `step` between it and `/next`. */
  async function form(place: string, answer: boolean) {
    let isSignedOut = false
    const visits: string[] = []
    const refresh = async (): Promise<boolean> => {
      isSignedOut = true
      await router.revalidate()

      return answer
    }
    const login = async () => {
      await wait(1)
      if (isSignedOut) redirect('/login')

      return 'data'
    }
    const at = (name: string): boolean => name === place && !!router
    let router!: RouterInstance
    router = make({
      routes: [
        { path: '/', component: Page },
        { path: '/form', component: Page, loader: login, gcTime: 0, beforeLeave: () => (at('beforeLeave') ? refresh() : true) },
        {
          path: '/next',
          component: Page,
          beforeEnter: () => (at('beforeEnter') ? refresh() : true),
          middleware: async () => {
            if (at('middleware') && !(await refresh())) return false
          },
          ...(place === 'the loader of the next page' && { loader: () => refresh() }),
        },
        { path: '/login', component: Page },
      ],
      afterEach: [({ path }) => void visits.push(path)],
    })
    await open(router, '/form')
    router.beforeEach(({ path }) => (at('beforeEach') && path === '/next' ? refresh() : true))
    if (place === 'a blocker') router._blockers.add(async ({ path }) => path === '/next' && !(await refresh()))
    visits.length = 0

    return { router, visits, refresh }
  }

  const STEPS = ['beforeLeave', 'a blocker', 'beforeEach', 'beforeEnter', 'middleware', 'the loader of the next page']

  it.each(STEPS)('%s: the navigation goes on, and the page that said so has left', async (place) => {
    const { router, visits } = await form(place, true)
    const click = router.push('/next')
    await later(50)
    expect([await click, visits]).toEqual(['committed', ['/next']])
  })

  it.each(STEPS.slice(1, -1))('%s, and refuses then: the refresh goes to its page afterwards', async (place) => {
    const { router, visits } = await form(place, false)
    const click = router.push('/next')
    await later(50)
    expect([await click, visits]).toEqual(['cancelled', ['/login']])
  })

  it('beforeLeave, and refuses each time: it is asked once more, for the page that the refresh says', async () => {
    const { router, visits } = await form('beforeLeave', false)
    const asked = vi.spyOn(router, 'revalidate')
    const click = router.push('/next')
    await later(500)
    expect([await click, visits, asked.mock.calls.length]).toEqual(['cancelled', [], 2])
    // The same for the next click, and when more than one refresh says so.
    const again = router.push('/next')
    const more = [router.revalidate(), router.revalidate()]
    await later(500)
    await Promise.all([again, ...more])
    expect([visits, asked.mock.calls.length]).toEqual([[], 6])
  })

  it('and the page waits for that same refresh before it lets the visitor go', async () => {
    let saving: Promise<void> | undefined
    let isSignedOut = false
    const { router } = users({
      loader: async () => {
        await wait(1)
        if (isSignedOut) redirect('/login')
      },
      beforeLeave: async () => void (await saving),
    })
    await open(router, '/user/1')
    isSignedOut = true
    saving = router.revalidate()
    await later(20)
    await saving
    expect(router.currentRoute().path).toBe('/login')
  })

  it('two refreshes say something else: the one that started later is followed', async () => {
    let [target, ms] = ['', 1]
    const { router } = users({
      gcTime: 0,
      loader: async () => {
        const to = target
        await wait(ms)
        if (to) redirect(to)
      },
    })
    await open(router, '/user/1')
    ;[target, ms] = ['/', 10]
    const click = router.push('/hold')
    const older = router.revalidate()
    await later(1)
    ;[target, ms] = ['/login', 2]
    const newer = router.revalidate()
    await later(50)
    await Promise.all([click, older, newer])
    expect(router.currentRoute().path).toBe('/login')
  })

  it.each(['resetScope()', 'destroy()'])('%s ends what it said', async (how) => {
    let isSignedOut = false
    const { router } = users({ gcTime: 0, loader: async () => (isSignedOut ? redirect('/login') : 'data'), beforeEnter: () => !isSignedOut })
    await open(router, '/user/1')
    isSignedOut = true
    const click = router.push('/stay')
    await Promise.all([router.revalidate(), later(1)])
    // The page is refused now, so nothing newer has been loaded for it.
    const reset = how === 'destroy()' ? router.destroy() : resetScope('test')
    await later(50)
    await Promise.all([reset, click])
    // Nor does the next navigation that is refused bring it back.
    await Promise.all([router.push('/stay'), later(50)])
    expect(router._currentPath.peek()).toBe('/user/1')
  })

  it('and that navigation leaves for another site: nothing more happens on this page', async () => {
    const leave = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    window.history.replaceState(null, '', '/page')
    let isSignedOut = false
    const router = createRouter({
      mode: 'history',
      routes: [
        { path: '/page', component: Page, gcTime: 0, loader: async () => (isSignedOut ? redirect('/login') : 'data') },
        { path: '/out', component: Page, beforeEnter: async () => (await wait(5), 'https://login.example.com/') },
        { path: '/login', component: Page },
      ],
    }) as RouterInstance
    made.push(router)
    await Promise.all([router.replace('/page'), later(5)])
    isSignedOut = true
    const click = router.push('/out')
    await Promise.all([router.revalidate(), later(50)])
    await click
    expect([leave.mock.calls.length, router.currentRoute().path]).toEqual([1, '/page'])
  })
})

it('of two refreshes the one that started later counts, also when it is the first to end', async () => {
  let [version, ms] = [1, 1]
  const { router } = users({
    loader: async () => {
      const answer = `v${version}`
      await wait(ms)

      return answer
    },
  })
  await open(router, '/user/1')
  ;[version, ms] = [2, 20]
  const first = router.revalidate()
  await later(1)
  ;[version, ms] = [3, 5]
  const second = router.revalidate()
  await later(50)
  await Promise.all([first, second])
  expect(dataOf(router)).toBe('v3')
})

it.each([
  ['a refresh', (router: RouterInstance) => router.revalidate()],
  ['a click after invalidateLoader()', (router: RouterInstance) => (router.invalidateLoader(), router.replace('/user/1'))],
])('a prefetch that started before %s and ends after it changes nothing', async (_, load) => {
  let [version, ms] = [1, 1]
  const { router } = users({
    gcTime: 0,
    prefetchLoader: true,
    loader: async () => {
      const answer = `v${version}`
      await wait(ms)

      return answer
    },
  })
  await open(router, '/user/1')
  ;[version, ms] = [2, 20]
  const hover = prefetchLoaderData(router, '/user/1')
  await later(1)
  ;[version, ms] = [3, 5]
  const own = load(router)
  await later(10)
  expect(dataOf(router)).toBe('v3')
  await later(50)
  await Promise.all([hover, own])
  expect(dataOf(router)).toBe('v3')
})

it('a reset ends it', async () => {
  const { router, signals, onError } = users()
  await open(router, '/user/1')
  const refresh = router.revalidate()
  await later(1)
  const before = signals.at(-1)!
  const reset = resetScope('test')
  expect(before.aborted).toBe(true)
  await later(50)
  await reset
  await expect(refresh).resolves.toBeUndefined()
  expect(onError).not.toHaveBeenCalled()
})

describe('a layout that stays', () => {
  const fail = (): never => {
    throw new Error('down')
  }

  /** The layout answers after `ms.layout`; its pages, all of one record, after `ms.page` or 10 ms, when `say` does not throw. */
  function team(ms: { layout: number; page?: number }, say: (id: string) => void = () => {}) {
    const db = { version: 1 }
    const onError = vi.fn()
    const layout = async () => {
      const answer = `team v${db.version}`
      await wait(ms.layout)

      return answer
    }
    const page = async ({ params }: LoaderContext) => {
      const answer = `${params.id} v${db.version}`
      await wait(ms.page ?? 10)
      say(params.id!)

      return answer
    }
    const router = make({
      onError,
      routes: [
        { path: '/', component: Page },
        { path: '/team', component: Page, loader: layout, loaderKey: () => 'team', children: [{ path: ':id', component: Page, gcTime: 0, loader: page }] },
      ],
    })

    return { db, router, onError }
  }

  it.each([2, 30])('has the data of the refresh, when that takes %s ms and the navigation 10', async (layout) => {
    const ms = { layout: 1 }
    const { db, router } = team(ms)
    await open(router, '/team/news')
    ms.layout = layout
    const click = router.push('/team/jobs')
    await later(1)
    db.version = 2
    const refresh = router.revalidate()
    await later(60)
    expect(await click).toBe('committed')
    await refresh
    expect([dataOf(router, 0), dataOf(router)]).toEqual(['team v2', 'jobs v1'])
  })

  describe('at another query', () => {
    /** What the view at `depth` gets: what is there for the address on the screen. */
    const shownAt = (router: RouterInstance, depth: number): unknown => {
      const route = router.currentRoute()
      const record = route.matched[depth]!

      return router._loaderDataKeys.get(record) === router._loaderKeyOf(record, route) ? router._loaderData.get(record) : 'of another address'
    }

    /** The layout answers after `ms`, its page after 10, both with the query that they were asked for. */
    function list(ms: number, options: Partial<RouterOptions> = {}, extra: Partial<RouteRecord> = {}) {
      const db = { version: 1 }
      const signals: AbortSignal[] = []
      const layout = vi.fn(async ({ signal }: LoaderContext) => {
        signals.push(signal)
        const answer = `team v${db.version}`
        await wait(ms)

        return answer
      })
      const page = async ({ query }: LoaderContext) => {
        const answer = `page ${query.page} v${db.version}`
        await wait(10)

        return answer
      }
      const jobs = vi.fn(async () => 'jobs')
      const routes: RouteRecord[] = [
        { path: '/', component: Page },
        { path: '/team', component: Page, loader: layout, ...extra, children: [{ path: 'list', component: Page, loader: page }, { path: 'jobs', component: Page, loader: jobs }] },
      ]

      return { db, layout, jobs, signals, router: make({ routes, ...options }) }
    }

    it.each<[string, number, Partial<RouterOptions>]>([
      ['the refresh takes longer than the click', 20, {}],
      ['the click takes longer than the refresh', 1, {}],
      ['the keys are of what each loader reads', 20, { loaderKeys: queryReadKeys() }],
    ])('has the data of a refresh that started after the click, and so has its page: %s', async (_, ms, options) => {
      const { db, router } = list(ms, options)
      await open(router, '/team/list?page=1')
      const click = router.push('/team/list?page=2')
      await later(1)
      db.version = 2
      const refresh = router.revalidate().then(() => shownAt(router, 0))
      await later(80)
      expect(await click).toBe('committed')
      expect([shownAt(router, 0), shownAt(router, 1)]).toEqual(['team v2', 'page 2 v2'])
      // Whoever waits for the refresh has to wait for it at the new query, when it was still on its way.
      if (ms > 1) expect(await refresh).toBe('team v2')
    })

    it('has it also when the page below it is another one, which does not load again', async () => {
      const { db, router, jobs } = list(20)
      await open(router, '/team/list?page=1')
      const click = router.push('/team/jobs')
      await later(1)
      db.version = 2
      const refresh = router.revalidate()
      await later(80)
      expect(await click).toBe('committed')
      await refresh
      expect(shownAt(router, 0)).toBe('team v2')
      expect(jobs).toHaveBeenCalledTimes(1)
    })

    it('goes on with the load that runs, when its key has no query', async () => {
      const { db, router, layout } = list(20, {}, { loaderKey: () => 'team' })
      await open(router, '/team/list?page=1')
      layout.mockClear()
      const click = router.push('/team/list?page=2')
      await later(1)
      db.version = 2
      const refresh = router.revalidate()
      await later(80)
      expect(await click).toBe('committed')
      await refresh
      expect([shownAt(router, 0), shownAt(router, 1)]).toEqual(['team v2', 'page 2 v2'])
      expect(layout).toHaveBeenCalledTimes(1)
    })

    it('does not ask again for a page with other params', async () => {
      const { db, loader, router } = users()
      await open(router, '/user/1?tab=a')
      const click = router.push('/user/2?tab=b')
      await later(1)
      db.version = 2
      loader.mockClear()
      const refresh = router.revalidate()
      await later(80)
      expect(await click).toBe('committed')
      await refresh
      // The refresh itself, of the page that has left.
      expect(loader).toHaveBeenCalledTimes(1)
    })

    it('goes where its loader says then', async () => {
      const { router, layout } = list(20)
      await open(router, '/team/list?page=1')
      const click = router.push('/team/list?page=2')
      await later(1)
      layout.mockImplementation(async () => (await wait(20), redirect('/')))
      const refresh = router.revalidate()
      await later(80)
      expect(await click).toBe('committed')
      await refresh
      expect(router.currentRoute().path).toBe('/')
    })

    it('loads once for a click that started after the refresh, and its `signal` ends the older load', async () => {
      const { db, router, layout, signals } = list(20)
      await open(router, '/team/list?page=1')
      layout.mockClear()
      signals.length = 0
      db.version = 2
      const refresh = router.revalidate()
      await later(1)
      const click = router.push('/team/list?page=2')
      await later(80)
      expect(await click).toBe('committed')
      await refresh
      expect([shownAt(router, 0), shownAt(router, 1)]).toEqual(['team v2', 'page 2 v2'])
      expect(layout).toHaveBeenCalledTimes(2)
    })
  })

  it.each([
    ['fails', () => fail()],
    ['says that there is no such page', notFound],
    ['goes elsewhere', () => redirect('/')],
  ] as [string, () => never][])('and what the page that has left says is nothing to the page that came: its loader %s', async (_, what) => {
    let isOver = false
    const { db, router, onError } = team({ layout: 1 }, (id) => void (isOver && id === 'news' && what()))
    await open(router, '/team/news')
    const click = router.push('/team/jobs')
    await later(5)
    isOver = true
    db.version = 2
    const refresh = router.revalidate()
    await later(60)
    expect(await click).toBe('committed')
    await expect(refresh).resolves.toBeUndefined()
    expect([dataOf(router, 0), dataOf(router)]).toEqual(['team v2', 'jobs v1'])
    expect([router.currentRoute().path, router.currentRoute().isNotFound ?? false]).toEqual(['/team/jobs', false])
    expect(onError).not.toHaveBeenCalled()
  })

  it('and a loader of the page that failed just before the page was left is not reported on the next one', async () => {
    const ms = { layout: 1, page: 10 }
    let isOver = false
    const { db, router, onError } = team(ms, (id) => void (isOver && id === 'news' && fail()))
    await open(router, '/team/news')
    const click = router.push('/team/jobs')
    await later(1)
    Object.assign(ms, { layout: 30, page: 2 })
    isOver = true
    db.version = 2
    const refresh = router.revalidate()
    await later(5)
    expect(router.currentRoute().path).toBe('/team/news')
    await later(60)
    expect(await click).toBe('committed')
    await expect(refresh).resolves.toBeUndefined()
    expect([dataOf(router, 0), dataOf(router)]).toEqual(['team v2', 'jobs v1'])
    expect(onError).not.toHaveBeenCalled()
  })
})

it('the signal of a page that has left is aborted, the one of a layout that stays is not', async () => {
  const signals: Record<string, AbortSignal> = {}
  const load = async ({ path, signal }: LoaderContext, name = path) => {
    signals[name] = signal
    await wait(10)

    return name
  }
  const router = make({
    routes: [
      {
        path: '/team',
        component: Page,
        loaderKey: () => 'team',
        loader: (ctx) => load(ctx, 'team'),
        children: ['news', 'jobs'].map((path) => ({ path, component: Page, loader: (ctx) => load(ctx) })),
      },
    ],
  })
  await open(router, '/team/news')
  const click = router.push('/team/jobs')
  await later(5)
  const refresh = router.revalidate()
  await later(6)
  expect(await click).toBe('committed')
  expect([signals['/team/news']!.aborted, signals.team!.aborted]).toEqual([true, false])
  await later(20)
  await refresh
  // The loader of the page has answered all the same, and nobody keeps that.
  expect([...router._loaderData.values()].sort()).toEqual(['/team/jobs', 'team'])
})

it('each stale record has a refresh of its own: the one of a page that has left says nothing any more', async () => {
  const onError = vi.fn()
  const signals: Record<string, AbortSignal[]> = { team: [], news: [] }
  let version = 1
  const load = (name: string) => async ({ signal }: LoaderContext) => {
    signals[name]!.push(signal)
    const answer = `${name} v${version}`
    await wait(10)
    if (version > 1 && name === 'news') throw new Error('down')

    return answer
  }
  const router = make({
    onError,
    routes: [
      { path: '/', component: Page },
      {
        path: '/team',
        component: Page,
        loader: load('team'),
        staleWhileRevalidate: true,
        children: [
          { path: 'news', component: Page, loader: load('news'), staleWhileRevalidate: true },
          { path: 'jobs', component: Page },
        ],
      },
    ],
  })
  await open(router, '/team/news')
  await open(router, '/')
  version = 2
  const back = router.push('/team/news')
  await later(1)
  const click = router.push('/team/jobs')
  await later(1)
  expect([await back, await click, dataOf(router, 0)]).toEqual(['committed', 'committed', 'team v1'])
  expect([signals.news!.at(-1)!.aborted, signals.team!.slice(1).map(({ aborted }) => aborted)]).toEqual([true, [false, false]])
  await later(50)
  expect([dataOf(router, 0), onError.mock.calls.length]).toEqual(['team v2', 0])
})

describe('data from the server', () => {
  interface Answer {
    status?: number
    /** An error: the server cannot be reached. A text: a web page, not data. */
    body: unknown
    ms?: number
  }

  /** `answer`: what the server says to a request for `path`, 10 ms later if it names no other time. The pages are of one record. */
  function remote(answer: (path: string) => Answer, page: Partial<RouteRecord> = { hasServerLoader: true }) {
    const fetched = vi.fn(async (url: string) => {
      const { status = 200, body, ms = 10 } = answer(new URL(url, 'http://x').searchParams.get('path')!)
      await wait(ms)
      if (body instanceof Error) throw body

      return typeof body === 'string' ? new Response(body, { status, headers: { 'content-type': 'text/html' } }) : Response.json(body, { status })
    })
    vi.stubGlobal('fetch', fetched)
    const onError = vi.fn()
    const router = make({
      onError,
      serverData: serverData(),
      routes: [
        { path: '/', component: Page },
        { path: '/team', component: Page, hasServerLoader: true, loaderKey: () => 'team', children: [{ path: ':id', component: Page, ...page }] },
      ],
    })

    return { router, onError }
  }

  it.each<[string, Answer]>([
    ['refuses the page that has left', { status: 403, body: { error: 'navigation denied' } }],
    ['says that there is no such page any more', { body: { notFound: true } }],
    ['fails', { status: 500, body: { error: 'down', failed: 'loader' } }],
    ['cannot be reached', { body: new TypeError('Failed to fetch') }],
    ['answers with a web page', { body: '<!doctype html><p>Sign in' }],
  ])('the server %s: nothing changes on the page that came', async (_, over) => {
    let isOver = false
    const { router, onError } = remote((path) => (isOver && path === '/team/news' ? over : { body: { data: { 0: 'team', 1: path } } }))
    await open(router, '/team/news')
    const click = router.push('/team/jobs')
    await later(5)
    isOver = true
    const refresh = router.revalidate()
    await later(60)
    expect(await click).toBe('committed')
    await expect(refresh).resolves.toBeUndefined()
    expect([dataOf(router, 0), dataOf(router)]).toEqual(['team', '/team/jobs'])
    expect([router._initialGate.peek(), router.currentRoute().isNotFound ?? false, onError.mock.calls.length]).toEqual([false, false, 0])
  })

  it.each(['push', 'replace'] as const)('a slow refresh, and %s() to the same address after it: the older answer changes nothing', async (how) => {
    const now = { version: 1, ms: 1 }
    const { router } = remote((path) => ({ ms: now.ms, body: { data: { 0: `team v${now.version}`, 1: `${path} v${now.version}` } } }))
    await open(router, '/team/news')
    Object.assign(now, { version: 2, ms: 30 })
    const refresh = router.revalidate()
    await later(1)
    Object.assign(now, { version: 3, ms: 2 })
    const click = router[how]('/team/news')
    await later(5)
    await click
    expect([dataOf(router, 0), dataOf(router)]).toEqual(['team v3', '/team/news v3'])
    await later(50)
    await refresh
    expect([dataOf(router, 0), dataOf(router)]).toEqual(['team v3', '/team/news v3'])
  })

  it.each([
    ['refuses', { status: 403, body: { error: 'navigation denied' } }],
    ['says that there is no such page', { body: { notFound: true } }],
    ['says where to go', { body: { redirect: { to: '/', status: 302 } } }],
  ])('a slow refresh that %s, when a later load has answered: it is not followed', async (_, over) => {
    const now: { answer: Answer } = { answer: { body: { data: { 0: 'team', 1: 'news' } } } }
    const { router, onError } = remote(() => now.answer)
    await open(router, '/team/news')
    now.answer = { ...over, ms: 30 }
    const slow = router.revalidate()
    await later(1)
    now.answer = { body: { data: { 0: 'team 2', 1: 'news 2' } }, ms: 2 }
    const quick = router.revalidate()
    await later(60)
    await Promise.all([slow, quick])
    expect([dataOf(router, 0), dataOf(router), router.currentRoute().path]).toEqual(['team 2', 'news 2', '/team/news'])
    expect([router._initialGate.peek(), router.currentRoute().isNotFound ?? false, onError.mock.calls.length]).toEqual([false, false, 0])
  })

  it.each([
    ['refused', '/stay', 1],
    ['one that brings another page', '/other', 0],
  ])('a refusal while a navigation runs hides the data at once, and loads the page after it (%s)', async (_, path, loads) => {
    // The mark of `reloadOnce`; happy-dom reloads nothing.
    const reload = vi.fn()
    const store = new Map<string, string>()
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, text: string) => void (store.set(key, text), reload()) })
    let isOver = false
    vi.stubGlobal('fetch', async () => (await wait(1), isOver ? Response.json({ error: 'navigation denied' }, { status: 403 }) : Response.json({ data: { 0: 'data' } })))
    window.history.replaceState(null, '', '/page')
    const router = createRouter({
      mode: 'history',
      onError: () => undefined,
      serverData: serverData(),
      routes: [
        { path: '/page', component: Page, hasServerLoader: true },
        { path: '/other', component: Page, beforeEnter: async () => (await wait(10), true) },
        { path: '/stay', component: Page, beforeEnter: async () => (await wait(10), false) },
      ],
    }) as RouterInstance
    made.push(router)
    await Promise.all([router.replace('/page'), later(10)])
    expect([dataOf(router), router._initialGate.peek()]).toEqual(['data', false])
    isOver = true
    const click = router.push(path)
    const refresh = router.revalidate()
    await later(3)
    expect([router._initialGate.peek(), reload.mock.calls.length]).toEqual([true, 0])
    await later(30)
    await Promise.all([click, refresh])
    expect([router._initialGate.peek(), reload.mock.calls.length]).toEqual([loads === 1, loads])
  })

  it.each<[string, Answer]>([
    ['data', { body: { data: { 1: 'news 2' } } }],
    ['a refusal', { status: 403, body: { error: 'navigation denied' } }],
    ['a failure', { status: 500, body: { error: 'down', failed: 'loader' } }],
    ['a page that is gone', { body: { notFound: true } }],
  ])('%s for the page that has left: the loader in the browser of a layout that stays runs', async (_, over) => {
    let version = 1
    vi.stubGlobal('fetch', async (url: string) => {
      const isNews = new URL(url, 'http://x').searchParams.get('path') === '/team/news'
      const { status = 200, body }: Answer = version > 1 && isNews ? over : { body: { data: { 1: isNews ? 'news' : 'jobs' } } }
      await wait(10)

      return Response.json(body, { status })
    })
    const layout = vi.fn(async (): Promise<string> => {
      const answer = `team v${version}`
      await wait(5)

      return answer
    })
    const onError = vi.fn()
    const router = make({
      onError,
      serverData: serverData(),
      routes: [{ path: '/team', component: Page, loaderKey: () => 'team', gcTime: 0, loader: layout, children: [{ path: ':id', component: Page, hasServerLoader: true }] }],
    })
    await open(router, '/team/news')
    const click = router.push('/team/jobs')
    // The server has answered the click, and the loader of the layout runs for it.
    await later(12)
    version = 2
    const refresh = router.revalidate()
    await later(60)
    expect(await click).toBe('committed')
    await expect(refresh).resolves.toBeUndefined()
    expect([dataOf(router, 0), dataOf(router), onError.mock.calls.length]).toEqual(['team v2', 'jobs', 0])
    expect([router._initialGate.peek(), router.currentRoute().isNotFound ?? false]).toEqual([false, false])
    // For the first page, the click and the refresh.
    expect(layout).toHaveBeenCalledTimes(3)
  })

  it('a click to a part of the same page is no other page, also when the server has nothing but middleware for it', async () => {
    let isOver = false
    vi.stubGlobal('fetch', async () => (await wait(10), isOver ? Response.json({ error: 'navigation denied' }, { status: 403 }) : Response.json({ data: {} })))
    const router = make({ onError: () => undefined, serverData: serverData(), routes: [{ path: '/page', component: Page, hasServerMiddleware: true }] })
    await open(router, '/page')
    isOver = true
    const refresh = router.revalidate()
    const click = router.push('/page#part')
    await later(1)
    expect([await click, router._initialGate.peek()]).toEqual(['committed', false])
    await later(20)
    await refresh
    expect(router._initialGate.peek()).toBe(true)
  })

  it('the layout that stays has the newer data', async () => {
    let version = 1
    const { router } = remote((path) => ({ body: { data: { 0: `team v${version}`, 1: path } } }))
    await open(router, '/team/news')
    const click = router.push('/team/jobs')
    await later(5)
    version = 2
    const refresh = router.revalidate()
    await later(60)
    expect(await click).toBe('committed')
    await refresh
    expect([dataOf(router, 0), dataOf(router)]).toEqual(['team v2', '/team/jobs'])
  })

  it('the page that came shows its error until data for it comes, not for the page that has left', async () => {
    let isOver = false
    const { router } = remote((path) => {
      if (!isOver) return { body: { data: { 0: 'team', 1: path } } }

      return path === '/team/news' ? { body: { data: { 0: 'team', 1: path } }, ms: 30 } : { status: 403, body: { error: 'navigation denied' } }
    })
    await open(router, '/team/news')
    const click = router.push('/team/jobs')
    await later(5)
    isOver = true
    const before = router.revalidate()
    await later(6)
    expect(await click).toBe('committed')
    const own = router.revalidate()
    await later(12)
    await own
    const error = router._initialError.peek()
    expect(error).not.toBeNull()
    await later(30)
    await before
    expect(router._initialError.peek()).toBe(error)
  })

  it('a page that came without data on the server stays the not-found page, when the page before it has none any more, too', async () => {
    let isOver = false
    const loader = async ({ path }: LoaderContext): Promise<string> => (await wait(isOver && path === '/team/news' ? 30 : 0), path)
    const { router } = remote(() => ({ body: isOver ? { notFound: true } : { data: { 0: 'team' } } }), { loader, gcTime: 0 })
    await open(router, '/team/news')
    isOver = true
    const refresh = router.revalidate()
    await later(15)
    const click = router.push('/team/jobs')
    await later(12)
    expect(await click).toBe('committed')
    expect([router.currentRoute().path, router.currentRoute().isNotFound]).toEqual(['/team/jobs', true])
    await later(30)
    await refresh
    expect(router.currentRoute().isNotFound).toBe(true)
  })

  it('a server that failed for a page is not reported after it was left, while its loader in the browser still ran', async () => {
    let isOver = false
    const loader = async ({ path }: LoaderContext): Promise<string> => (await wait(isOver && path === '/team/news' ? 30 : 10), path)
    const { router, onError } = remote(
      (path) => (isOver && path === '/team/news' ? { status: 500, body: { error: 'down', failed: 'loader' }, ms: 2 } : { body: { data: { 0: 'team' } } }),
      { loader, gcTime: 0 },
    )
    await open(router, '/team/news')
    const click = router.push('/team/jobs')
    await later(1)
    isOver = true
    const refresh = router.revalidate()
    await later(5)
    expect(router.currentRoute().path).toBe('/team/news')
    await later(60)
    expect(await click).toBe('committed')
    await expect(refresh).resolves.toBeUndefined()
    expect([dataOf(router, 0), dataOf(router), onError.mock.calls.length]).toEqual(['team', '/team/jobs', 0])
  })

  it('a loader in the browser does not start for a page that has left while the server was asked', async () => {
    const loader = vi.fn(async ({ path }: LoaderContext) => path)
    const { router } = remote(() => ({ body: { data: { 0: 'team' } } }), { loader, gcTime: 0 })
    await open(router, '/team/news')
    const click = router.push('/team/jobs')
    await later(5)
    const refresh = router.revalidate()
    await later(60)
    expect(await click).toBe('committed')
    await refresh
    expect(loader.mock.calls.map(([{ path }]) => path)).toEqual(['/team/news', '/team/jobs'])
  })
})

/** A generator with a full 32-bit state (mulberry32). */
function random(seed: number): () => number {
  let state = seed

  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

describe('random clicks and refreshes', () => {
  interface Loaded {
    path: string
    since: number
  }

  const addressOf = ({ path, query }: Pick<LoaderContext, 'path' | 'query'>): string => (query.q ? `${path}?q=${query.q}` : path)

  /**
   * One router and 2 to 7 clicks (`push()`, `replace()` of the address on the screen, some refused) and refreshes, with pauses.
   * `delivered`: what the server sent for a load that nothing had ended.
   */
  async function play(next: () => number, isRemote: boolean, hasQuery: boolean) {
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!
    let clock = 0
    const delivered: Loaded[] = []
    const load = async (path: string): Promise<Loaded> => {
      const answer = { path, since: ++clock }
      await wait(pick([0, 1, 3, 8]))

      return answer
    }
    const beforeEnter = async (): Promise<boolean> => (await wait(pick([0, 2, 5])), next() < 0.6)
    let clicks = 0
    let isRefresh = false
    vi.stubGlobal('fetch', async (url: string, { signal }: { signal: AbortSignal }) => {
      // The next click ends a click at once, and its request a moment later.
      const click = isRefresh ? 0 : clicks
      const answer = await load(new URL(url, 'http://x').searchParams.get('path')!)
      const json = async () => {
        if (!signal.aborted && (!click || click === clicks)) delivered.push(answer)

        return { data: { 0: answer, 1: answer } }
      }

      // Read at once: a real one takes a moment, in which a click can end the load.
      return Object.assign(Response.json({}), { json })
    })
    const data = (isStale = false): Partial<RouteRecord> =>
      isRemote ? { hasServerLoader: true } : { loader: (to: LoaderContext) => load(addressOf(to)), ...(hasQuery && { gcTime: 0 }), ...(isStale && { staleWhileRevalidate: true }) }
    const layout: Partial<RouteRecord> = { ...(isRemote ? data() : { ...data(), loader: () => load('around') }), ...(!hasQuery && { loaderKey: () => 'around' }) }
    const router = make({
      serverData: serverData(),
      routes: [
        {
          path: '/',
          component: Page,
          ...layout,
          children: [
            { path: 'u/:id', component: Page, beforeEnter, ...data(next() < 0.3) },
            { path: 'x', component: Page, beforeEnter, ...data() },
          ],
        },
      ],
    })
    const steps: string[] = []
    /** The address of the last refresh, and when it was. */
    let last = { path: '', since: 0 }
    for (let left = 2 + Math.floor(next() * 6); left > 0; left--) {
      const ms = pick([0, 1, 2, 4, 9, 20])
      await later(ms)
      const at = addressOf(router.currentRoute())
      let what = pick(['refresh', 'refresh', 'refresh', 'replace', '/u/1', '/u/2', '/x'])
      if (hasQuery && what.startsWith('/')) what += pick(['', '?q=1', '?q=2'])
      steps.push(`${ms} ${what}`)
      if (what === 'refresh') {
        last = { path: at, since: clock }
        isRefresh = true
        void router.revalidate()
        isRefresh = false
      } else {
        clicks++
        void (what === 'replace' ? router.replace(at) : router.push(what))
      }
    }
    await later(60)

    return { router, steps: steps.join(', '), last, delivered }
  }

  it.each([
    ['loaders in the browser', false, false, 21],
    ['data from the server', true, false, 22],
    ['loaders in the browser, and clicks to another query', false, true, 23],
    ['data from the server, and clicks to another query', true, true, 24],
  ])('%s: what shows is of its own address, and no later answer is lost', async (_, isRemote, hasQuery, seed) => {
    const next = random(seed)
    const wrong: string[] = []
    const seen = new Set<string>()
    for (let run = 0; run < 400; run++) {
      const { router, steps, last, delivered } = await play(next, isRemote, hasQuery)
      seen.add(steps)
      const { matched } = router.currentRoute()
      const path = addressOf(router.currentRoute())
      const [around, own] = [0, 1].map((depth) => router._loaderData.get(matched[depth]!) as Loaded | undefined)
      const say = (what: string): number => wrong.push(`${what} at ${path}: ${steps}`)
      if (matched.length === 2) {
        if (own?.path !== path) say('data of another address')
        else if (last.path === path && own.since <= last.since) say('older than the last refresh')
        // One request is one load, so nothing can come for a page that then does not show.
        else if (isRemote && own.since !== Math.max(...delivered.filter((one) => one.path === path).map(({ since }) => since))) say('not the last answer')
      }
      // The layout stays all the time, so every refresh is for it too, wherever the visitor was.
      if (last.since > 0 && !(around!.since > last.since)) say('the layout is older than the last refresh')
      if (isRemote && delivered.length > 0 && around?.since !== Math.max(...delivered.map(({ since }) => since))) say('the layout does not have the last answer')
      router.destroy()
    }
    expect(wrong.join('\n')).toBe('')
    // Not the same few cases again and again.
    expect(seen.size).toBeGreaterThan(350)
  })
})
