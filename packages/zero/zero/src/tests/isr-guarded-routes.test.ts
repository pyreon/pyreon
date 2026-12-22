/**
 * A page behind a route guard is rendered for every request and never stored
 * or shared, in every way an ISR cache can sit in front of it: the app mode,
 * one route's `renderMode`, `createISRHandler` around `createServer` and
 * around a bare `createHandler`.
 */
import { h, lazy, Suspense } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { RouterView } from '@pyreon/router'
import { createHandler, currentRequest } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGuard } from '../../../../fundamentals/auth/src/guard'
import { createServer } from '../entry-server'
import { createISRHandler, createMemoryStore } from '../isr'
import type { ZeroConfig } from '../types'

/** What the guards answer now, and how often they were asked. */
let allowed = true
let asked = 0

const ask = (): boolean => {
  asked++

  return allowed
}

const Page = () => h('h1', null, 'TEAM PAGE')
const Layout = () => h('section', null, h(RouterView, null))
const page = (extra: Partial<RouteRecord> = {}): RouteRecord => ({ path: '/team', component: Page, ...extra }) as RouteRecord
const layout = (extra: Partial<RouteRecord>, children: RouteRecord[]): RouteRecord => ({ path: '/', component: Layout, children, ...extra }) as RouteRecord
const login: RouteRecord = { path: '/login', component: () => h('h1', null, 'LOGIN') }

const guard = createGuard({ session: () => (ask() ? {} : null), loginPath: '/login' })

type Handler = (req: Request) => Promise<Response>
type Make = (routes: RouteRecord[], config?: Partial<ZeroConfig>) => Handler

const isr = { revalidate: 60 }

const TOPOLOGIES: Array<[string, Make]> = [
  ["mode: 'isr'", (routes, config) => createServer({ routes, config: { mode: 'isr', isr, ...config } })],
  [
    "one route's renderMode",
    (routes, config) => createServer({ routes, config: { mode: 'ssr', isr, routeRules: { '/**': { renderMode: 'isr' } }, ...config } }),
  ],
  ['createISRHandler(createServer())', (routes, config) => createISRHandler(createServer({ routes, config: { mode: 'ssr', ...config } }), isr)],
  [
    'createISRHandler(createServer()), streamed',
    (routes, config) => createISRHandler(createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'stream' }, ...config } }), isr),
  ],
]

const BARE: Array<[string, Make]> = (['string', 'stream'] as const).map((mode) => [
  `createISRHandler(createHandler()), ${mode}`,
  (routes) => createISRHandler(createHandler({ App: Layout, routes, mode }), isr),
])

const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5))

/** One request: what the cache said, what the page was, how it may be stored. */
async function get(handler: Handler, url: string) {
  const res = await handler(new Request(`http://localhost${url}`))
  const html = await res.text()

  return { status: res.status, cache: res.headers.get('x-isr-cache'), control: res.headers.get('cache-control'), shown: html.includes('TEAM PAGE') }
}

beforeEach(() => {
  allowed = true
  asked = 0
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** `[name, routes, url, config]`: every place a guard can stand. */
const GUARDED: Array<[string, () => RouteRecord[], string?, Partial<ZeroConfig>?]> = [
  ['a page guard', () => [layout({}, [page({ beforeEnter: ask })]), login]],
  ['a layout guard', () => [layout({ beforeEnter: ask }, [page()]), login]],
  ['a list of guards', () => [layout({}, [page({ beforeEnter: [() => true, ask] })]), login]],
  [
    'createGuard of @pyreon/auth',
    () => [
      layout({}, [
        page({
          beforeEnter: (to) => {
            const answer = guard(to.path)

            return answer === true ? true : answer.redirect
          },
        }),
      ]),
      login,
    ],
  ],
  ['route middleware that returns false', () => [layout({}, [page({ middleware: () => (ask() ? undefined : false) })]), login]],
  ['route middleware that returns a path', () => [layout({ middleware: [() => (ask() ? undefined : '/login')] }, [page()]), login]],
]

const GUARDED_IN_ZERO: typeof GUARDED = [
  ...GUARDED,
  ['a guard under a base', () => [layout({ beforeEnter: ask }, [page()]), login], '/app/team', { base: '/app' }],
  ['a route that declares revalidate', () => [layout({ beforeEnter: ask }, [page({ meta: { revalidate: 30 } })]), login]],
  ['the not-found page of a guarded layout', () => [layout({ beforeEnter: ask, notFoundComponent: Page }, [page()]), login], '/nope'],
]

async function expectPerRequest(handler: Handler, url: string) {
  // `createServer` starts the app's router at `/`, which asks that route's guard once.
  await later()
  const seen = []
  for (const now of [true, false, true]) {
    allowed = now
    const before = asked
    const res = await get(handler, url)
    expect(asked).toBe(before + 1)
    expect(res.cache).toBe('BYPASS')
    expect(res.control ?? 'private').toMatch(/^private/)
    seen.push(res.shown)
  }
  expect(seen).toEqual([true, false, true])
}

describe.each(TOPOLOGIES)('%s', (_name, make) => {
  it.each(GUARDED_IN_ZERO)('%s is asked on every request', async (_shape, routes, url = '/team', config = {}) => {
    await expectPerRequest(make(routes(), config), url)
  })

  it('pages without a guard keep their cache: a sibling, and an empty list', async () => {
    for (const plain of [page(), page({ beforeEnter: [], middleware: [] })]) {
      const handler = make([layout({ beforeEnter: [] }, [plain, { path: '/other', component: Page, beforeEnter: ask }]), login])
      expect((await get(handler, '/team')).cache).toBe('MISS')
      expect(await get(handler, '/team')).toMatchObject({ cache: 'HIT', shown: true })
    }
    expect(asked).toBe(0)
  })
})

describe.each(BARE)('%s', (_name, make) => {
  it.each(GUARDED)('%s is asked on every request', async (_shape, routes) => {
    await expectPerRequest(make(routes()), '/team')
  })

  it('a page without a guard keeps its cache', async () => {
    const handler = make([layout({ beforeEnter: [] }, [page(), { path: '/other', component: Page, beforeEnter: ask }])])
    expect((await get(handler, '/team')).cache).toBe('MISS')
    expect((await get(handler, '/team')).cache).toBe('HIT')
  })
})

describe('a stored page that is per-visitor when it is rendered again', () => {
  const stored = async () => {
    const store = createMemoryStore({ maxEntries: 10 })
    await store.set('/team', { html: '<h1>TEAM PAGE</h1>', headers: { 'content-type': 'text/html' }, timestamp: Date.now() - 3_600_000 })

    return store
  }
  const twice = async (routes: RouteRecord[], mode: 'string' | 'stream') => {
    const store = await stored()
    const handler = createISRHandler(createHandler({ App: Layout, routes, mode }), { ...isr, store })
    const first = await get(handler, '/team')
    await later()

    return { first, kept: await store.get('/team'), second: await get(handler, '/team') }
  }

  it.each(['string', 'stream'] as const)('is dropped behind createHandler (%s) once it has a guard', async (mode) => {
    allowed = false
    for (const beforeEnter of [ask, () => (ask() ? true : '/login')]) {
      const { first, kept, second } = await twice([layout({ beforeEnter }, [page()]), login], mode)
      expect(first.cache).toBe('STALE')
      expect(kept).toBeUndefined()
      expect(second).toMatchObject({ cache: 'BYPASS', shown: false })
    }
  })

  it.each(['string', 'stream'] as const)('is dropped once a component reads the request (%s)', async (mode) => {
    const reads = () => {
      currentRequest()

      return h('h1', null, 'TEAM PAGE')
    }
    const { kept, second } = await twice([layout({}, [page({ component: reads })])], mode)
    expect(kept).toBeUndefined()
    expect(second.cache).toBe('BYPASS')
  })

  /** Wait for the background render, at most half a second. */
  const eventually = async (done: () => Promise<boolean>) => {
    for (let i = 0; i < 100 && !(await done()); i++) await later()
  }

  /** A gate the test opens: what waits for it, and how to let it through. */
  const held = () => {
    const { promise, resolve } = Promise.withResolvers<void>()

    return { until: promise, open: resolve }
  }

  it('is dropped when a component reads the request only while the page streams', async () => {
    const shell = held()
    const Late = lazy(async () => {
      await shell.until

      return {
        default: () => {
          currentRequest()

          return h('b', null, 'LATE')
        },
      }
    })
    const store = await stored()
    const routes = [layout({}, [page({ component: () => h(Suspense, { fallback: 'wait' }, h(Late, null)) })])]
    const handler = createISRHandler(createHandler({ App: Layout, routes, mode: 'stream' }), { ...isr, store })
    expect((await get(handler, '/team')).cache).toBe('STALE')
    // The headers and the shell are out, nothing has read the request yet.
    await later()
    expect(await store.get('/team')).toBeDefined()
    shell.open()
    await eventually(async () => (await store.get('/team')) === undefined)
    expect(await store.get('/team')).toBeUndefined()
  })

  it('leaves a page alone that was stored after the key was purged', async () => {
    const guarding = held()
    const store = await stored()
    const routes = [layout({}, [page({ beforeEnter: () => guarding.until.then(ask) })])]
    const handler = createISRHandler(createHandler({ App: Layout, routes }), { ...isr, store })
    expect((await get(handler, '/team')).cache).toBe('STALE')
    await handler.revalidateNow('/team')
    const newer = { html: '<h1>NEWER</h1>', headers: { 'content-type': 'text/html' }, timestamp: Date.now() }
    await store.set('/team', newer)
    guarding.open()
    await eventually(async () => asked === 1)
    // The render is over, and what it does to the store too.
    await later()
    expect(await store.get('/team')).toEqual(newer)
  })

  it('is dropped by the next purge, of any page, when the store failed to delete it', async () => {
    const failed = vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = await stored()
    const drop = store.delete!.bind(store)
    let failures = 1
    store.delete = (key) => {
      if (failures-- > 0) throw new Error('store is down')

      return drop(key)
    }
    const handler = createISRHandler(createHandler({ App: Layout, routes: [layout({}, [page({ beforeEnter: ask })])] }), { ...isr, store })
    expect((await get(handler, '/team')).cache).toBe('STALE')
    await eventually(async () => failed.mock.calls.length > 0)
    expect(await store.get('/team')).toBeDefined()
    await handler.revalidateNow('/other')
    expect(await store.get('/team')).toBeUndefined()
  })

  it('is replaced when it is still the same for everyone', async () => {
    const { first, kept, second } = await twice([layout({}, [page()])], 'string')
    expect([first.cache, second.cache]).toEqual(['STALE', 'HIT'])
    expect(kept!.html).toContain('<section>')
  })
})

describe('what a refused request gets', () => {
  it('false answers the page without its content, a path answers a redirect; neither is stored', async () => {
    allowed = false
    const cancels = createServer({ routes: [layout({}, [page({ beforeEnter: ask })])], config: { mode: 'isr', isr } })
    expect(await get(cancels, '/team')).toMatchObject({ status: 200, cache: 'BYPASS', shown: false })
    const redirects = createServer({ routes: [layout({}, [page({ beforeEnter: () => (ask() ? true : '/login') })]), login], config: { mode: 'isr', isr } })
    const res = await redirects(new Request('http://localhost/team'))
    expect([res.status, res.headers.get('location'), res.headers.get('x-isr-cache')]).toEqual([307, '/login', 'BYPASS'])
    allowed = true
    expect(await get(cancels, '/team')).toMatchObject({ cache: 'BYPASS', shown: true })
    expect(await get(redirects, '/team')).toMatchObject({ status: 200, cache: 'BYPASS', shown: true })
  })
})

it.each([['fresh', 1000], ['stale', 3_600_000]])('a %s page a store already holds is not served', async (_name, age) => {
  const store = createMemoryStore({ maxEntries: 10 })
  await store.set('/team', { html: '<h1>TEAM PAGE</h1>', headers: { 'content-type': 'text/html' }, timestamp: Date.now() - age })
  allowed = false
  for (const handler of [
    createServer({ routes: [layout({ beforeEnter: ask }, [page()])], config: { mode: 'isr', isr: { ...isr, store } } }),
    createISRHandler(createServer({ routes: [layout({ beforeEnter: ask }, [page()])], config: { mode: 'ssr' } }), { ...isr, store }),
  ]) {
    expect(await get(handler, '/team')).toMatchObject({ cache: 'BYPASS', shown: false })
  }
})

describe('sharedCache', () => {
  const shared = { revalidate: 60, sharedCache: {} }
  const make = (routes: RouteRecord[]) => createServer({ routes, config: { mode: 'isr', isr: shared } })

  it('gives a guarded page no shared permission; its sibling keeps it', async () => {
    const handler = make([layout({}, [page({ beforeEnter: ask }), { path: '/other', component: Page }])])
    expect((await get(handler, '/team')).control).toBe('private, no-cache')
    expect((await get(handler, '/other')).control).toBe('public, max-age=0, s-maxage=60')
  })
})
