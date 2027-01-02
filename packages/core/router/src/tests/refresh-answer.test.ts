/**
 * What the loaders of a refresh say that is more than data (where to go, that there is nothing, a failure) counts as long as
 * what it is about is on the screen under the same key, whatever else a click has changed meanwhile.
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RouterProvider, RouterView } from '../components'
import { notFound } from '../not-found'
import { redirect } from '../redirect'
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

const SAYS = ['where to go', 'that there is nothing', 'a failure'] as const

const WAYS = [
  ['another query', '/app/list?q=2', 'page'],
  ['another query', '/app/list?q=2', 'layout'],
  ['another page', '/app/more', 'layout'],
] as const

/** Click to `to`, refresh beside it, and what is there when both have ended. */
async function clickAndRefresh(router: RouterInstance, to: string, before: () => void) {
  const open = router.push('/app/list?q=1')
  await later(50)
  expect(await open).toBe('committed')
  const click = router.push(to)
  await later(1)
  before()
  const refresh = router.revalidate().then(() => 'done', (error: Error) => error.message)
  await later(100)
  expect(await click).toBe('committed')
  const route = router.currentRoute()

  return { refresh: await refresh, path: route.path, isNotFound: route.isNotFound ?? false, q: route.query.q, router }
}

const dataOf = (router: RouterInstance, who: string): unknown => router._loaderData.get(router.currentRoute().matched[who === 'layout' ? 0 : 1]!)

const WHEN = [
  ['after', 30],
  ['before', 2],
] as const

const KEYS = [
  ['under its key', (who: string) => ({ loaderKey: () => who })],
  ['under its key, and the click loads it too', (who: string) => ({ loaderKey: () => who, gcTime: 0 })],
  ['under the key of its address', () => ({})],
] as const

const CASES = WAYS.flatMap(([what, to, who]) =>
  SAYS.flatMap((says) => WHEN.flatMap(([when, ms]) => KEYS.map(([how, keyOf]) => ({ what, to, who, says, when, ms, how, keep: keyOf(who) })))),
)

describe('a click that started before the refresh', () => {
  it.each(CASES)('brings $what, the $who stays $how: its loader says $says, $when the click has ended', async ({ to, who, says, when, ms, keep }) => {
    let isOver = false
    const onError = vi.fn()
    const speaker = async () => {
      const over = isOver
      await wait(over ? ms : 5)
      if (!over) return who
      if (says === 'where to go') redirect('/login')
      if (says === 'that there is nothing') notFound()
      throw new Error('down')
    }
    const other = async ({ path }: LoaderContext) => (await wait(isOver ? Math.min(ms, 10) : 10), path)
    const own = { loader: speaker, ...keep }
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/login', component: Page },
      {
        path: '/app',
        component: Page,
        ...(who === 'layout' ? own : { loader: other }),
        children: [
          { path: 'list', component: Page, ...(who === 'page' ? own : { loader: other }) },
          { path: 'more', component: Page, loader: other },
        ],
      },
    ]
    const end = await clickAndRefresh(make({ routes, onError }), to, () => (isOver = true))
    // At another key it runs again, when the click has ended: that is a failure of its own.
    const failures = when === 'before' && !('loaderKey' in keep) ? ['down', 'down'] : ['down']
    expect([end.refresh, end.path, end.isNotFound, onError.mock.calls.map(([error]) => error.message)]).toEqual([
      says === 'a failure' ? 'down' : 'done',
      says === 'where to go' ? '/login' : to.replace(/\?.*/, ''),
      says === 'that there is nothing',
      says === 'a failure' ? failures : [],
    ])
    if (says === 'a failure') expect(dataOf(end.router, who)).toBe(who)
  })
})

/** `/page` and `/other`, whose loader says at once that there is nothing when `isOver` is set, and `/stay`, which refuses. */
function pages(extra: Partial<RouteRecord> = {}) {
  const now = { isOver: false }
  const loader = async () => {
    if (now.isOver) notFound()
    await wait(1)

    return 'there'
  }
  const routes: RouteRecord[] = [
    { path: '/page', component: Page, loader, ...extra },
    { path: '/other', component: Page, beforeEnter: async () => (await wait(10), true) },
    { path: '/stay', component: Page, beforeEnter: async () => (await wait(10), false) },
  ]

  return { now, router: make({ routes }) }
}

it('a page that has nothing any more, and leaves: that is not said of the one that comes', async () => {
  const { now, router } = pages()
  await Promise.all([router.push('/page'), later(10)])
  const click = router.push('/other')
  now.isOver = true
  const refresh = router.revalidate()
  await later(2)
  expect([router.currentRoute().path, router.currentRoute().isNotFound]).toEqual(['/page', true])
  await later(20)
  expect([await click, await refresh]).toEqual(['committed', undefined])
  expect([router.currentRoute().path, router.currentRoute().isNotFound ?? false]).toEqual(['/other', false])
})

const fail = async (): Promise<never> => {
  throw new Error('down')
}

it.each([
  ['a guard of that page', { beforeEnter: fail }],
  ['the request for its data', { hasServerLoader: true }],
])('where to go, and %s fails: `onError` hears of it once, for that page, and the page stays', async (_, login) => {
  vi.stubGlobal('fetch', fail)
  let isOver = false
  const onError = vi.fn()
  const router = make({
    onError,
    serverData: serverData(),
    routes: [
      { path: '/page', component: Page, loader: async () => (isOver ? redirect('/login') : 'there') },
      { path: '/login', component: Page, ...login },
    ],
  })
  await Promise.all([router.push('/page'), later(10)])
  isOver = true
  const refresh = router.revalidate()
  await later(10)
  await expect(refresh).resolves.toBeUndefined()
  expect(onError.mock.calls.map(([error, route]) => [error.message, route.path])).toEqual([['down', '/login']])
  expect([router.currentRoute().path, router._loaderData.get(router.currentRoute().matched[0]!)]).toEqual(['/page', 'there'])
})

it('a page that had nothing beside a click that was refused: the next click to it asks again', async () => {
  const { now, router } = pages({ staleWhileRevalidate: true, gcTime: 0, loaderKey: () => 'page' })
  await Promise.all([router.push('/page'), later(10)])
  const stay = router.push('/stay')
  now.isOver = true
  const refresh = router.revalidate()
  await later(20)
  expect([await stay, await refresh, router.currentRoute().isNotFound]).toEqual(['cancelled', undefined, true])
  now.isOver = false
  await Promise.all([router.push('/page?q=2'), later(20)])
  const route = router.currentRoute()
  expect([route.isNotFound ?? false, router._loaderData.get(route.matched[0]!)]).toEqual([false, 'there'])
})

describe('data from the server: a click that started before the refresh', () => {
  const ANSWERS: Record<string, [body: unknown, status: number]> = {
    'where to go': [{ redirect: { to: '/login', status: 302 } }, 200],
    'that there is nothing': [{ notFound: true }, 200],
    'a failure': [{ error: 'down', failed: 'loader' }, 500],
    'a refusal': [{ error: 'navigation denied' }, 403],
  }
  const cases = WAYS.flatMap(([what, to, who]) => Object.keys(ANSWERS).flatMap((says) => WHEN.map(([when, ms]) => ({ what, to, who, says, when, ms }))))

  it.each(cases)('brings $what, the $who stays, and the server says $says, $when the click has ended', async ({ what, to, who, says, when, ms }) => {
    let isOver = false
    vi.stubGlobal('fetch', async (url: string) => {
      const over = isOver
      const path = new URL(url, 'http://x').searchParams.get('path')!
      await wait(over ? ms : 10)
      const [body, status] = over && path !== '/login' ? ANSWERS[says]! : [{ data: { 0: 'layout', 1: who === 'page' ? 'page' : path } }, 200]

      return Response.json(body, { status })
    })
    const onError = vi.fn()
    const own = { hasServerLoader: true, loaderKey: () => who }
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/login', component: Page },
      {
        path: '/app',
        component: Page,
        ...(who === 'layout' && own),
        children: [
          { path: 'list', component: Page, ...(who === 'page' && own) },
          { path: 'more', component: Page },
        ],
      },
    ]
    const end = await clickAndRefresh(make({ routes, onError, serverData: serverData() }), to, () => (isOver = true))
    const isFailure = says === 'a failure'
    const isRefusal = says === 'a refusal'
    // One that refuses the page that has left is asked about the page that came.
    const refusals = when === 'before' && what === 'another page' ? 2 : 1
    expect([end.refresh, end.path, end.isNotFound, end.router._initialGate.peek(), onError.mock.calls.length]).toEqual([
      isFailure ? expect.stringContaining('HTTP 500') : 'done',
      says === 'where to go' ? '/login' : to.replace(/\?.*/, ''),
      says === 'that there is nothing',
      isRefusal,
      isRefusal ? refusals : Number(isFailure),
    ])
    if (isFailure) expect(dataOf(end.router, who)).toBe(who)
  })

  /** A layout and its pages with server loaders. `answer`: what the server says to the request number `nth`, and after how long. */
  function team(answer: (path: string, nth: number) => { ms: number; isRefused?: boolean }, layout: Partial<RouteRecord> = { hasServerLoader: true, loaderKey: () => 'team' }) {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      const path = new URL(url, 'http://x').searchParams.get('path')!
      const nth = asked.push(path)
      const { ms, isRefused } = answer(path, nth)
      await wait(ms)

      return isRefused ? Response.json({ error: 'down', failed: 'loader' }, { status: 500 }) : Response.json({ data: { 0: `team ${nth}`, 1: path } })
    })
    const onError = vi.fn()
    const router = make({
      onError,
      serverData: serverData(),
      routes: [
        { path: '/', component: Page },
        { path: '/team', component: Page, ...layout, children: [{ path: ':id', component: Page, hasServerLoader: true }] },
        { path: '/stay', component: Page, beforeEnter: async () => (await wait(20), false) },
      ],
    })

    return { asked, onError, router }
  }

  const rhythms = [12, 20, 25, 31].flatMap((every) => [
    { every, layout: 'a loader on the server', own: undefined },
    { every, layout: 'only middleware there', own: { hasServerMiddleware: true } },
  ])

  it.each(rhythms)('the page of the refresh has left, and a layout with $layout stays: the server is asked once more, also with five clicks in a row, one every $every ms', async ({ every, own }) => {
    // Each click takes 10 ms; the refresh, and what it asks again, 24.
    let isRefresh = false
    const { asked, router, onError } = team((_, nth) => ({ ms: isRefresh ? 24 : 10, isRefused: isRefresh && nth > 2 }), own)
    const open = router.push('/team/0')
    await later(50)
    await open
    const clicks = [router.push('/team/1')]
    await later(1)
    isRefresh = true
    const refresh = router.revalidate().catch(() => {})
    await later(0)
    isRefresh = false
    const before = asked.length
    for (let i = 2; i < 7; i++) {
      // What starts between two clicks is the refresh.
      await later(every - 1)
      isRefresh = false
      clicks.push(router.push(`/team/${i}`))
      await later(1)
      isRefresh = true
    }
    await later(100)
    await refresh
    expect(await Promise.all(clicks)).toEqual(Array(6).fill('committed'))
    // The five clicks, and what was asked beside them.
    expect(asked.length - before - 5).toBeLessThanOrEqual(1)
    expect(onError.mock.calls.length).toBeLessThanOrEqual(1)
    expect(dataOf(router, 'page')).toBe('/team/6')
  })

  /** `/app` and its pages: `a` and `b` have data from the server. `answer`: what it says to the request number `nth` after `open()`, and after how long. */
  function app(layout: Partial<RouteRecord>, answer: (nth: number) => [says: string, ms: number]) {
    const asked: string[] = []
    const signals: AbortSignal[] = []
    let isOpen = false
    vi.stubGlobal('fetch', async (url: string, { signal }: { signal: AbortSignal }) => {
      const nth = asked.push(new URL(url, 'http://x').searchParams.get('path')!)
      signals[nth] = signal
      const [says, ms] = isOpen ? answer(nth) : ['data', 1]
      await wait(ms)
      if (says === 'nothing') throw new TypeError('Failed to fetch')
      const [body, status] = ANSWERS[says] ?? [{ data: { 1: nth } }, 200]

      return Response.json(body, { status })
    })
    const children: RouteRecord[] = [
      { path: 'a', component: Page, hasServerLoader: true },
      { path: 'b', component: Page, hasServerLoader: true },
      { path: 'c', component: Page, beforeEnter: async () => (await wait(10), true) },
      { path: 'm', component: Page, hasServerMiddleware: true },
      { path: 'q', component: Page, loader: async ({ query }) => (await wait(10), query.n) },
      { path: 'stay', component: Page, beforeEnter: async () => (await wait(20), false) },
    ]
    const routes: RouteRecord[] = [
      { path: '/app', component: Page, ...layout, children },
      { path: '/login', component: Page },
      { path: '/other', component: Page, hasServerLoader: true },
    ]
    const router = make({ routes, onError: () => undefined, serverData: serverData() })
    const open = async (path: string) => {
      await Promise.all([router.push(path), later(50)])
      asked.length = 0
      isOpen = true
    }

    return { asked, open, router, signals }
  }

  /** Whether the page shows, and where. */
  const shown = (router: RouterInstance) => `${router.currentRoute().path}${router._initialGate.peek() ? ' (refused)' : ''}`

  const LAYOUTS: [string, Partial<RouteRecord>][] = [
    ['that the server answers for', { hasServerMiddleware: true }],
    ['with a loader in the browser', { loader: () => Promise.resolve('layout') }],
    ['without any', {}],
  ]
  const kinds = LAYOUTS.flatMap(([layout, own]) => ['data', 'where to go', 'a refusal'].flatMap((says) => WHEN.map(([when, ms]) => ({ layout, own, says, when, ms }))))

  it.each(kinds)('a layout $layout stays, and the server says $says, $when the click has ended: it is asked once for the page that came, unless it had data', async ({ own, says, ms }) => {
    const { asked, open, router } = app(own, (nth) => (nth > 1 ? [says, ms] : ['data', 10]))
    await open('/app/a')
    const click = router.push('/app/b')
    await later(1)
    const refresh = router.revalidate()
    await later(ms + 12)
    // While it is asked, the page that came shows what it has.
    if (ms > 10) expect([shown(router), dataOf(router, 'page')]).toEqual(['/app/b', 1])
    await later(100)
    await refresh
    expect(await click).toBe('committed')
    expect(asked).toEqual(['/app/b', '/app/a', ...(says === 'data' ? [] : ['/app/b'])])
    expect(shown(router)).toBe(({ 'where to go': '/login', 'a refusal': '/app/b (refused)' } as Record<string, string>)[says] ?? '/app/b')
  })

  it.each(WHEN)('the page that came has nothing from the server: it is not asked, %s the click has ended, and no later click loads for it', async (_, ms) => {
    const { asked, open, router } = app({}, () => ['a refusal', ms])
    await open('/app/a')
    const click = router.push('/app/c')
    await later(1)
    const refresh = router.revalidate()
    await later(100)
    await refresh
    expect([await click, asked, shown(router)]).toEqual(['committed', ['/app/a'], '/app/c'])
    const before = router._loads
    await Promise.all([router.push('/app/q?n=1'), later(50)])
    expect([router._loads - before, asked.length]).toEqual([1, 1])
  })

  it.each(WHEN)('nothing of the page stays: the server is not asked again, %s the click has ended, and a request that still runs ends', async (_, ms) => {
    const { asked, open, router, signals } = app({ hasServerMiddleware: true }, (nth) => (nth === 1 ? ['data', 10] : ['a refusal', ms]))
    await open('/app/a')
    const click = router.push('/other')
    await later(1)
    const refresh = router.revalidate()
    await later(100)
    await refresh
    expect([await click, asked, shown(router), signals[2]!.aborted]).toEqual(['committed', ['/other', '/app/a'], '/other', ms > 10])
  })

  /** Ends the app of `router`. */
  const ENDS: Record<string, (router: RouterInstance) => unknown> = {
    'destroy()': (router) => router.destroy(),
    'resetScope()': () => resetScope('test'),
    'taking the view down': () => unmount?.(),
  }
  let unmount: (() => void) | undefined
  const ends = Object.keys(ENDS).flatMap((how) => ['without a click', 'after a click'].map((when) => ({ how, when })))

  it.each(ends)('$how $when, while the server is asked: the request ends, and so does `revalidate()`', async ({ how, when }) => {
    const { asked, open, router, signals } = app({ hasServerMiddleware: true }, (nth) => ['data', when === 'after a click' && nth === 1 ? 5 : 40])
    await open('/app/a')
    unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), document.createElement('div'))
    await later(10)
    const click = when === 'after a click' ? router.push('/app/b') : undefined
    await later(1)
    const refresh = router.revalidate()
    await later(10)
    const end = ENDS[how]!(router)
    await later(100)
    await Promise.all([refresh, end])
    expect([await click, asked.length, signals.at(-1)!.aborted]).toEqual(click ? ['committed', 2, true] : [undefined, 1, true])
  })

  it('the network fails for the page that has left: the server is asked once for the page that came', async () => {
    const { asked, open, router } = app({ hasServerMiddleware: true }, (nth) => (nth === 2 ? ['nothing', 20] : ['data', 10]))
    await open('/app/a')
    const click = router.push('/app/b')
    await later(1)
    const refresh = router.revalidate()
    await later(100)
    await refresh
    expect([await click, asked, dataOf(router, 'page')]).toEqual(['committed', ['/app/b', '/app/a', '/app/b'], 3])
  })

  it('a click for which the server is asked, and then one that is refused: what the server says of the page counts', async () => {
    const { asked, open, router } = app({ hasServerMiddleware: true }, (nth) => (nth === 1 ? ['a refusal', 40] : ['data', 10]))
    await open('/app/c')
    const refresh = router.revalidate()
    const click = router.push('/app/b')
    await later(3)
    const stay = router.push('/app/stay')
    await later(100)
    await refresh
    expect([await click, await stay, asked, shown(router)]).toEqual(['superseded', 'cancelled', ['/app/c', '/app/b'], '/app/c (refused)'])
  })

  it.each(WHEN.flatMap(([when, ms]) => ['/app/q?n=1', '/app/q?n=2'].map((to) => ({ when, ms, to }))))('a click to $to from /app/q?n=1, and the server refuses it $when the click has ended: that is for this page too', async ({ ms, to }) => {
    const { asked, open, router } = app({ hasServerMiddleware: true }, () => ['a refusal', ms])
    await open('/app/q?n=1')
    const click = router.push(to)
    await later(1)
    const refresh = router.revalidate()
    await later(100)
    await refresh
    expect([await click, shown(router)]).toEqual(['committed', '/app/q (refused)'])
    // The loader of another query runs again, and then the server is asked first.
    expect(asked).toEqual(['/app/q?n=1', ...(to === '/app/q?n=2' ? [to] : [])])
  })

  it('a refusal, and then a click for which the server has data: the page shows, also when the click before it was refused', async () => {
    const { asked, open, router } = app({ hasServerMiddleware: true }, (nth) => [nth === 1 ? 'a refusal' : 'data', 5])
    await open('/app/c')
    const refresh = router.revalidate()
    const stay = router.push('/app/stay')
    await later(8)
    expect(shown(router)).toBe('/app/c (refused)')
    const click = router.push('/app/c')
    await later(100)
    await refresh
    expect([await stay, await click, asked.at(-1), shown(router)]).toEqual(['superseded', 'committed', '/app/c', '/app/c'])
  })

  const overtaken = [...LAYOUTS, ['with a loader on the server', { hasServerLoader: true }] as const].flatMap(([layout, own]) =>
    ['/app/a', '/app/m'].flatMap((path) => [
      { layout, own, path, first: 'data', last: 'a refusal', at: `${path} (refused)` },
      { layout, own, path, first: 'a refusal', last: 'data', at: path },
    ]),
  )

  it.each(overtaken)('$path in a layout $layout, and a refresh that overtakes the one before it: $first comes later than $last, and does not take it away', async ({ own, path, first, last, at }) => {
    const { open, router } = app(own, (nth) => (nth === 1 ? [first, 40] : [last, 10]))
    await open(path)
    const slow = router.revalidate()
    await later(1)
    const quick = router.revalidate()
    await later(100)
    await Promise.all([slow, quick])
    expect(shown(router)).toBe(at)
    if (path === '/app/a' && last === 'data') expect(dataOf(router, 'page')).toBe(2)
  })

  it.each([
    ['had data', 'data', '/app/c'],
    ['failed', 'a failure', '/app/c (refused)'],
  ])('a slow refusal, and a later refresh that %s: it counts unless that one had data', async (_, says, at) => {
    const { open, router } = app({ hasServerMiddleware: true }, (nth) => (nth === 1 ? ['a refusal', 20] : [says, 5]))
    await open('/app/c')
    const slow = router.revalidate()
    const quick = router.revalidate().catch(() => {})
    await later(100)
    await Promise.all([slow, quick])
    expect(shown(router)).toBe(at)
  })

  it('a slow refusal, when the server has answered a later refresh, whose loader in the browser still runs: it is not followed', async () => {
    let nth = 0
    vi.stubGlobal('fetch', async () => {
      const [ms, isRefused] = ([[1, false], [20, true], [5, false]] as const)[nth++]!
      await wait(ms)

      return isRefused ? Response.json({ error: 'navigation denied' }, { status: 403 }) : Response.json({ data: { 0: 'team' } })
    })
    const onError = vi.fn()
    const loader = async () => (await wait(40), 'news')
    const router = make({
      onError,
      serverData: serverData(),
      routes: [{ path: '/team', component: Page, hasServerLoader: true, children: [{ path: 'news', component: Page, loader, gcTime: 0 }] }],
    })
    const open = router.push('/team/news')
    await later(50)
    expect(await open).toBe('committed')
    const slow = router.revalidate()
    await later(1)
    const quick = router.revalidate()
    await later(100)
    await Promise.all([slow, quick])
    expect([router._initialGate.peek(), onError.mock.calls.length]).toEqual([false, 0])
  })

  it('a layout and its page at another query: one request for both, whose failure is told once', async () => {
    const { asked, router, onError } = team((_, nth) => ({ ms: nth === 3 ? 30 : 10, isRefused: nth > 2 }))
    const open = router.push('/team/1?q=1')
    await later(50)
    await open
    const click = router.push('/team/1?q=2')
    await later(1)
    const refresh = router.revalidate().then(() => 'done', (error: Error) => error.message)
    await later(100)
    expect(await click).toBe('committed')
    expect(await refresh).toContain('HTTP 500')
    expect([asked, onError.mock.calls.length]).toEqual([['/team/1?q=1', '/team/1?q=2', '/team/1?q=1', '/team/1?q=2'], 1])
  })

  it('and it does not take the place of what a later refresh has said: the page of that one loads again', async () => {
    // The mark of `reloadOnce`; happy-dom reloads nothing.
    const reload = vi.fn()
    const store = new Map<string, string>()
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, text: string) => void (store.set(key, text), reload()) })
    window.history.replaceState(null, '', '/team/0')
    const answers: [path: string, ms: number, isRefused: boolean][] = [
      ['/team/0', 1, false],
      ['/team/1', 10, false],
      // The refresh of the page that leaves, and the later one of the page that came.
      ['/team/0', 30, true],
      ['/team/1', 10, true],
    ]
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      const path = new URL(url, 'http://x').searchParams.get('path')!
      const [expected, ms, isRefused] = answers[asked.push(path) - 1]!
      expect(path).toBe(expected)
      await wait(ms)

      return isRefused ? Response.json({ error: 'navigation denied' }, { status: 403 }) : Response.json({ data: { 0: 'team', 1: path } })
    })
    const router = createRouter({
      mode: 'history',
      onError: () => undefined,
      serverData: serverData(),
      routes: [
        { path: '/team', component: Page, hasServerLoader: true, loaderKey: () => 'team', children: [{ path: ':id', component: Page, hasServerLoader: true }] },
        { path: '/stay', component: Page, beforeEnter: async () => (await wait(50), false) },
      ],
    }) as RouterInstance
    made.push(router)
    await Promise.all([router.replace('/team/0'), later(10)])
    const click = router.push('/team/1')
    await later(1)
    const first = router.revalidate()
    await later(12)
    const second = router.revalidate()
    await later(1)
    const stay = router.push('/stay')
    await later(25)
    await Promise.all([first, second])
    expect([router._initialGate.peek(), reload.mock.calls.length]).toEqual([true, 0])
    await later(60)
    expect([await click, await stay]).toEqual(['committed', 'cancelled'])
    expect([asked.length, reload.mock.calls.length]).toEqual([4, 1])
  })

  it('a click that is refused runs when the answer for the page that has left comes: the server is asked again after it', async () => {
    const { asked, router } = team((_, nth) => ({ ms: nth === 3 ? 20 : 10, isRefused: nth === 3 }))
    const open = router.push('/team/0')
    await later(50)
    await open
    const click = router.push('/team/1')
    await later(1)
    const refresh = router.revalidate()
    await later(14)
    const stay = router.push('/stay')
    await later(10)
    await refresh
    expect(asked).toEqual(['/team/0', '/team/1', '/team/0'])
    await later(50)
    expect([await click, await stay]).toEqual(['committed', 'cancelled'])
    expect([asked.at(-1), asked.length, dataOf(router, 'layout')]).toEqual(['/team/1', 4, 'team 4'])
  })
})
