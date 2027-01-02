/** When two refreshes of a page overlap, the newer answer counts. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { notFound } from '../not-found'
import { redirect } from '../redirect'
import { createRouter, setActiveRouter } from '../router'
import { serverData } from '../server-data'
import type { RouteRecord, RouterInstance } from '../types'

const Page = () => null
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const later = (ms: number) => vi.advanceTimersByTimeAsync(ms)
let router: RouterInstance

beforeEach(() => {
  vi.useFakeTimers()
  for (const kind of ['warn', 'error'] as const) vi.spyOn(console, kind).mockImplementation(() => {})
})

afterEach(() => {
  router.destroy()
  setActiveRouter(null)
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** What the loader in the browser, or the server, answers to the load number `nth`. */
const LOADER: Record<string, (nth: number) => unknown> = {
  data: (nth) => `data ${nth}`,
  'not found': () => notFound(),
  'another page': () => redirect('/other'),
  'a failure': () => {
    throw new Error('down')
  },
}

const SERVER: Record<string, (nth: number) => Response> = {
  data: (nth) => Response.json({ data: { 0: `data ${nth}` } }),
  'not found': () => Response.json({ notFound: true }),
  'another page': () => Response.json({ redirect: { to: '/other' } }),
  'a failure': () => Response.json({ failed: 'loader' }, { status: 500 }),
  'no connection': () => {
    throw new TypeError('Failed to fetch')
  },
  'data in a slow body': (nth) => Object.assign(Response.json({}), { json: async () => (await wait(20), { data: { 0: `data ${nth}` } }) }),
  'a document': () => new Response('<p></p>', { headers: { 'content-type': 'text/html' } }),
}

const WHERE: Record<string, { answers: Record<string, (nth: number) => unknown>; open: (answer: () => Promise<unknown>) => Partial<RouteRecord> }> = {
  'a loader in the browser': { answers: LOADER, open: (answer) => ({ loader: answer }) },
  'a loader on the server': {
    answers: SERVER,
    open: (answer) => {
      vi.stubGlobal('fetch', answer)

      return { hasServerLoader: true }
    },
  },
  'middleware on the server': {
    answers: SERVER,
    open: (answer) => {
      vi.stubGlobal('fetch', answer)

      return { hasServerMiddleware: true }
    },
  },
}

/** Opens `/page` and refreshes it twice. The first refresh gets its answer after `ms`, the one that starts later after 5 ms. */
async function refreshTwice(where: string, first: string, last: string, ms = 20) {
  const { answers, open } = WHERE[where]!
  const says = ['data', first, last]
  let nth = 0
  const record: RouteRecord = {
    path: '/page',
    component: Page,
    ...open(async () => {
      const mine = nth++
      await wait([1, ms, 5][mine] ?? 1)

      return answers[says[mine] ?? 'data']!(mine)
    }),
  }
  const onError = vi.fn()
  router = createRouter({ mode: 'memory', url: '/', onError, serverData: serverData(), routes: [{ path: '/', component: Page }, record, { path: '/other', component: Page }] }) as RouterInstance
  await Promise.all([router.push('/page'), later(5)])
  const refresh = () => router.revalidate().then(() => 'done', () => 'failed')
  const both = [refresh(), refresh()]
  await later(50)
  const { path, isNotFound = false } = router.currentRoute()

  return { ends: await Promise.all(both), path, isNotFound, isShown: !router._initialGate.peek(), data: router._loaderData.get(record), errors: onError.mock.calls.length }
}

describe.each(Object.keys(WHERE))('%s', (where) => {
  const hasLoader = where !== 'middleware on the server'
  const firsts = Object.keys(WHERE[where]!.answers)

  it.each(firsts)('has data for the later refresh, and then %s for the first one: the page shows the data', async (first) => {
    expect(await refreshTwice(where, first, 'data')).toEqual({ ends: ['done', 'done'], path: '/page', isNotFound: false, isShown: true, data: hasLoader ? 'data 2' : undefined, errors: 0 })
  })

  it.each(firsts)('says "not found" to the later refresh, and then %s to the first one: the page is not found', async (first) => {
    expect(await refreshTwice(where, first, 'not found')).toMatchObject({ ends: ['done', 'done'], path: '/page', isNotFound: true, errors: 0 })
  })

  it('fails for the later refresh, and then has data for the first one: the page shows that', async () => {
    expect(await refreshTwice(where, 'data', 'a failure')).toEqual({ ends: ['done', 'failed'], path: '/page', isNotFound: false, isShown: true, data: hasLoader ? 'data 1' : undefined, errors: 1 })
  })
})

it.each(['a loader on the server', 'middleware on the server'])('%s: the later answer comes while the body of the first one is on its way, and counts', async (where) => {
  expect(await refreshTwice(where, 'data in a slow body', 'not found', 2)).toMatchObject({ ends: ['done', 'done'], isNotFound: true, errors: 0 })
  router.destroy()
  expect(await refreshTwice(where, 'data in a slow body', 'a document', 2)).toMatchObject({ ends: ['done', 'done'], isShown: false, errors: 1 })
})

it.each(['a loader on the server', 'middleware on the server'])('%s: a document for the later refresh, and then data for the first one: the later one counts', async (where) => {
  expect(await refreshTwice(where, 'data', 'a document')).toMatchObject({ ends: ['done', 'done'], isShown: false, errors: 1 })
})

it.each([
  ['data', 'data 2', 0],
  ['a failure', 'data 2', 0],
])('the refresh of a `staleWhileRevalidate` page gets %s after a later `revalidate()` has its data', async (first, data, errors) => {
  const says = ['data', first, 'data']
  let nth = 0
  const record: RouteRecord = {
    path: '/page',
    component: Page,
    staleWhileRevalidate: true,
    loader: async () => {
      const mine = nth++
      await wait([1, 20, 5][mine]!)

      return LOADER[says[mine]!]!(mine)
    },
  }
  const onError = vi.fn()
  router = createRouter({ mode: 'memory', url: '/', onError, routes: [{ path: '/', component: Page }, record] }) as RouterInstance
  await Promise.all([router.push('/page'), later(5)])
  await router.push('/')
  await router.push('/page')
  const refresh = router.revalidate()
  await later(50)
  await refresh
  expect([nth, router._loaderData.get(record), onError.mock.calls.length]).toEqual([3, data, errors])
})

it('a `staleWhileRevalidate` layout is refreshed after a `revalidate()` that started during the same navigation: the newer data stays', async () => {
  let nth = 0
  const layout: RouteRecord = {
    path: '/list',
    component: Page,
    staleWhileRevalidate: true,
    loaderKey: () => 'list',
    loader: async () => {
      const mine = nth++
      await wait([1, 40, 5][mine]!)

      return `data ${mine}`
    },
    children: [
      { path: 'a', component: Page },
      { path: 'b', component: Page, loader: () => wait(10) },
    ],
  }
  router = createRouter({ mode: 'memory', url: '/', routes: [{ path: '/', component: Page }, layout] }) as RouterInstance
  await Promise.all([router.push('/list/a'), later(5)])
  const both = [router.push('/list/b'), later(2).then(() => router.revalidate())]
  await later(20)
  expect([nth, router._loaderData.get(layout)]).toEqual([3, 'data 2'])
  await later(50)
  await Promise.all(both)
  expect([nth, router.currentRoute().path, router._loaderData.get(layout)]).toEqual([3, '/list/b', 'data 2'])
})
