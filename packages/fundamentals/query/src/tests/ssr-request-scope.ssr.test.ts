// @vitest-environment node
//
// A server render runs `useQuery` for real (`@pyreon/query` subscribes during
// setup and TanStack fetches on subscribe), loaders call the client directly,
// and `dehydrate(client)` serialises its whole cache. A client created at module
// scope is one object per PROCESS — before #4998 every request shared its
// cache, so what one visitor fetched was rendered, dehydrated and (behind ISR)
// cached for others.
//
// Every test drives the real server paths — `@pyreon/server`'s `createHandler`
// in string and stream mode, `@pyreon/zero`'s `createISRHandler` around it, and
// `prerender` (SSG) — with two signed-in users and one anonymous visitor, and
// asserts on the HTML, the dehydrated state and the ISR cache.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h, useContext } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { RouterView } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { createHandler, prerender, useRequestLocals } from '@pyreon/server'
import type { ISRCacheEntry } from '@pyreon/zero/edge'
import { createISRHandler, createMemoryStore } from '@pyreon/zero/edge'
import type { QueryCache } from '@tanstack/query-core'
import { QueryClient as CoreQueryClient } from '@tanstack/query-core'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  dehydrate,
  hydrate,
  QueryClient,
  QueryClientContext,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from '../index'
import { _hookClient } from '../request-client'

const tick = () => new Promise((r) => setTimeout(r, 0))

// ─── Harness ─────────────────────────────────────────────────────────────────

const ANON = 'anonymous'
const VISITORS = ['alice', 'bob', ANON] as const
type Visitor = (typeof VISITORS)[number]

/** Who is asking: the session cookie, else (SSG) the `/u/<name>` path, else anonymous. */
function userOf(req: Request | undefined): string {
  const cookie = /(?:^|;\s*)user=([^;]+)/.exec(req?.headers.get('cookie') ?? '')?.[1]
  if (cookie) return cookie
  const path = req ? /^\/u\/([^/]+)/.exec(new URL(req.url).pathname)?.[1] : undefined

  return path ?? ANON
}

const auth: Middleware = (ctx) => {
  ctx.locals.user = userOf(ctx.req)
}

const secret = (user: string) => ({ secret: `secret-of-${user}` })

/** The idiomatic "current user" query: the key does NOT name the user — the cookie does. */
const meQuery = (user: string) => ({ queryKey: ['me'], queryFn: async () => secret(user) })

/** Renders the `me` query and the dehydrated state of `stateOf()` into the HTML. */
function page(stateOf: () => CoreQueryClient): ComponentFn {
  return () => {
    const user = useRequestLocals().user as string
    const me = useQuery(() => meQuery(user))
    const state = dehydrate(stateOf())

    return h(
      'div',
      null,
      h('p', { id: 'me' }, () => me.data()?.secret ?? 'loading'),
      h('pre', { id: 'state' }, JSON.stringify(state.queries.map((q) => q.state.data))),
    )
  }
}

type Mode = 'string' | 'stream' | 'isr' | 'ssg'
const MODES: Mode[] = ['string', 'stream', 'isr', 'ssg']

interface Visit {
  html: Record<Visitor, string>
  /** ISR only: what the cache holds after the visits (served to every later visitor). */
  cached: string
}

/**
 * Alice, then Bob, then an anonymous visitor (twice under ISR: the second is a
 * cache hit), one after another with the event loop drained in between, so a
 * fetch started for one request has settled before the next.
 */
async function visit(mode: Mode, App: ComponentFn, routes: RouteRecord[]): Promise<Visit> {
  const html = {} as Record<Visitor, string>
  const allRoutes = [...routes, ...routes.map((r) => ({ ...r, path: `/u/:user${r.path === '/' ? '' : r.path}` }))]
  allRoutes.push({ path: '*', component: () => h('p', null, 'not found') })
  const handler = createHandler({ App, routes: allRoutes, middleware: [auth], mode: mode === 'stream' ? 'stream' : 'string' })
  if (mode === 'ssg') {
    const outDir = mkdtempSync(join(tmpdir(), 'pyreon-query-ssg-'))
    for (const user of VISITORS) {
      await prerender({
        handler,
        paths: [user === ANON ? '/' : `/u/${user}`],
        outDir,
        onPage: (_path, out) => {
          html[user] = out

          return false
        },
      })
      await tick()
    }

    return { html, cached: '' }
  }
  const store = createMemoryStore<ISRCacheEntry>()
  const serve = mode === 'isr' ? createISRHandler(handler, { revalidate: 60, store }) : handler
  for (const user of VISITORS) {
    const headers: Record<string, string> = user === ANON ? {} : { cookie: `user=${user}` }
    html[user] = await (await serve(new Request('http://localhost/', { headers }))).text()
    await tick()
  }
  let cached = ''
  if (mode === 'isr') {
    const hit = await (await serve(new Request('http://localhost/'))).text()
    cached = JSON.stringify(await store.get('/')) + hit
  }

  return { html, cached }
}

/** No visitor's HTML holds another visitor's secret; the ISR cache holds no signed-in user's. */
function expectNoLeak({ html, cached }: Visit): void {
  for (const user of VISITORS) {
    for (const other of VISITORS) {
      if (other !== user) expect(html[user], `${user}'s page`).not.toContain(`secret-of-${other}`)
    }
  }
  expect(cached, 'the ISR cache').not.toContain('secret-of-alice')
  expect(cached, 'the ISR cache').not.toContain('secret-of-bob')
}

/** The module-level client every pre-#4998 app had. */
function moduleClient(config: ConstructorParameters<typeof QueryClient>[0] = {}) {
  return new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } }, ...config })
}

const layout = (client: CoreQueryClient): ComponentFn => () =>
  h(QueryClientProvider, { client }, h(RouterView, null) as VNodeChild)

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => warn.mockRestore())

const queryWarnings = () =>
  warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('QueryClient'))

// ─── (1) hooks only ──────────────────────────────────────────────────────────

describe('(1) hooks only, module-level client', () => {
  for (const mode of MODES) {
    it(`${mode}: no visitor renders or dehydrates another's data; the module client stays empty`, async () => {
      const shared = moduleClient()
      const result = await visit(mode, layout(shared), [{ path: '/', component: page(useQueryClient) }])
      expectNoLeak(result)
      expect(dehydrate(shared).queries, 'nothing was written to the module client').toEqual([])
    })
  }
})

// ─── (2) the documented old pattern: dehydrate(moduleClient) ─────────────────

describe('(2) dehydrate(moduleClient), the pattern the docs taught', () => {
  for (const mode of MODES) {
    it(`${mode}: dehydrating the module client during the render carries only this request's data`, async () => {
      const shared = moduleClient()
      const result = await visit(mode, layout(shared), [{ path: '/', component: page(() => shared) }])
      expectNoLeak(result)
    })
  }

  it('after the render (outside the request) the module client holds no visitor’s data', async () => {
    const shared = moduleClient()
    const handler = createHandler({ App: layout(shared), routes: [{ path: '/', component: page(useQueryClient) }], middleware: [auth] })
    for (const user of ['alice', 'bob']) {
      await (await handler(new Request('http://localhost/', { headers: { cookie: `user=${user}` } }))).text()
      await tick()
      expect(JSON.stringify(dehydrate(shared))).not.toContain('secret-of-')
    }
  })
})

// ─── (3) a loader calling the module client ──────────────────────────────────

describe('(3) a route loader calling the module client directly', () => {
  for (const mode of MODES) {
    it(`${mode}: keys NOT naming the user — each visitor's loader and page get their own data`, async () => {
      const shared = moduleClient()
      const loaded: string[] = []
      const result = await visit(mode, layout(shared), [
        {
          path: '/',
          component: page(useQueryClient),
          loader: async ({ request }) => {
            const data = await shared.ensureQueryData(meQuery(userOf(request)))
            loaded.push(`${userOf(request)}:${data.secret}`)

            return null
          },
        },
      ])
      expectNoLeak(result)
      for (const user of VISITORS) {
        expect(result.html[user], `${user}'s page`).toContain(`<p id="me">secret-of-${user}</p>`)
        expect(loaded, 'what each loader read').toContain(`${user}:secret-of-${user}`)
      }
      expect(dehydrate(shared).queries).toEqual([])
    })

    it(`${mode}: keys naming the user — each visitor renders their own data with ONE fetch`, async () => {
      const shared = moduleClient()
      const fetches: string[] = []
      const userQuery = (user: string) => ({
        queryKey: ['user', user],
        queryFn: async () => {
          fetches.push(user)

          return secret(user)
        },
      })
      const Page: ComponentFn = () => {
        const q = useQuery(() => userQuery(useRequestLocals().user as string))

        return h('p', { id: 'me' }, () => q.data()?.secret ?? 'loading')
      }
      const result = await visit(mode, layout(shared), [
        { path: '/', component: Page, loader: ({ request }) => shared.ensureQueryData(userQuery(userOf(request))) },
      ])
      expectNoLeak(result)
      for (const user of VISITORS) expect(result.html[user]).toContain(`<p id="me">secret-of-${user}</p>`)
      expect(fetches.filter((u) => u === 'alice')).toHaveLength(1)
      expect(fetches.filter((u) => u === 'bob')).toHaveLength(1)
    })
  }
})

// ─── (4) useContext(QueryClientContext) ──────────────────────────────────────

describe('(4) the client read straight from QueryClientContext', () => {
  for (const mode of MODES) {
    it(`${mode}: reads and writes stay in the request`, async () => {
      const shared = moduleClient()
      const Page: ComponentFn = () => {
        const user = useRequestLocals().user as string
        const client = useContext(QueryClientContext)!
        const before = client.getQueryData<{ secret: string }>(['me'])
        client.setQueryData(['me'], secret(user))

        return h('p', { id: 'me' }, `${before?.secret ?? 'empty'}|${client.getQueryData<{ secret: string }>(['me'])!.secret}`)
      }
      const result = await visit(mode, layout(shared), [{ path: '/', component: Page }])
      expectNoLeak(result)
      for (const user of VISITORS) expect(result.html[user]).toContain(`<p id="me">empty|secret-of-${user}</p>`)
    })
  }
})

// ─── (5) concurrent, interleaved streaming requests ──────────────────────────

describe('(5) concurrent streaming requests', () => {
  it('a request that starts while another’s fetch is in flight never gets that fetch', async () => {
    const shared = moduleClient()
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    const slowMe = (user: string) => ({
      queryKey: ['me'],
      queryFn: async () => {
        if (user === 'alice') await gate

        return secret(user)
      },
    })
    const handler = createHandler({
      App: layout(shared),
      routes: [{ path: '/', component: page(useQueryClient), loader: ({ request }) => shared.ensureQueryData(slowMe(userOf(request))) }],
      middleware: [auth],
      mode: 'stream',
    })
    const go = (user: string) =>
      handler(new Request('http://localhost/', { headers: { cookie: `user=${user}` } })).then((r) => r.text())
    const alice = go('alice')
    await tick()
    const bob = go('bob')
    await tick()
    release()
    const [a, b] = await Promise.all([alice, bob])
    expect(a).toContain('<p id="me">secret-of-alice</p>')
    expect(b).toContain('<p id="me">secret-of-bob</p>')
    expect(b).not.toContain('secret-of-alice')
    expect(a).not.toContain('secret-of-bob')
  })
})

// ─── (6) the opt-out ─────────────────────────────────────────────────────────

describe('(6) shareAcrossRequests: true — one cache on purpose, for public data', () => {
  it('shares between requests, in hooks and in loaders', async () => {
    const shared = new QueryClient({ shareAcrossRequests: true, defaultOptions: { queries: { staleTime: 30_000 } } })
    let fetched = 0
    const posts = { queryKey: ['posts'], queryFn: async () => `public-posts-${++fetched}` }
    const Public: ComponentFn = () => {
      const q = useQuery(() => posts)

      return h('p', null, () => q.data() ?? 'loading')
    }
    const handler = createHandler({ App: layout(shared), routes: [{ path: '/', component: Public, loader: () => shared.ensureQueryData(posts) }] })
    expect(await (await handler(new Request('http://localhost/'))).text()).toContain('public-posts-1')
    expect(await (await handler(new Request('http://localhost/'))).text()).toContain('public-posts-1')
    expect(fetched).toBe(1)
    expect(shared.getQueryData(['posts'])).toBe('public-posts-1')
    expect(queryWarnings()).toEqual([])
  })
})

// ─── (7) aborted and throwing requests leave nothing behind ──────────────────

describe('(7) per-request clients are released however the request ends', () => {
  it('rendered, thrown and aborted requests: every request cache is emptied, the module client untouched', async () => {
    const shared = moduleClient()
    const caches: QueryCache[] = []
    const Track: ComponentFn = () => {
      const user = useRequestLocals().user as string
      const client = useQueryClient()
      client.setQueryData(['me'], secret(user))
      // The request's own cache (`getQueryCache()` returns the routing instance's).
      caches.push(_hookClient(client).getQueryCache())
      if (user === 'thrower') throw new Error('render failed')

      return h(page(useQueryClient), null)
    }
    for (const mode of ['string', 'stream'] as const) {
      const handler = createHandler({ App: layout(shared), routes: [{ path: '/', component: Track }], middleware: [auth], mode })
      const req = (user: string, signal?: AbortSignal) =>
        new Request('http://localhost/', { headers: { cookie: `user=${user}` }, ...(signal ? { signal } : {}) })
      await (await handler(req('alice'))).text()
      // String mode answers 500; a stream has sent its 200 before the throw.
      const thrown = await handler(req('thrower'))
      await thrown.text().catch(() => '')
      if (mode === 'string') expect(thrown.status).toBe(500)
      const abort = new AbortController()
      const res = await handler(req('bob', abort.signal))
      const reader = res.body!.getReader()
      await reader.read()
      abort.abort()
      await reader.cancel()
      await tick()
    }
    expect(caches.length).toBeGreaterThanOrEqual(6)
    expect(new Set(caches).size, 'one cache per request').toBe(caches.length)
    for (const cache of caches) expect(cache.getAll()).toEqual([])
    expect(shared.getQueryCache().getAll()).toEqual([])
  })

  it('no gc timers outlive a request (explicit gcTime)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const shared = new QueryClient({ defaultOptions: { queries: { gcTime: 5 * 60_000 } } })
      const Prefetch: ComponentFn = () => {
        void useQueryClient().prefetchQuery({ queryKey: ['x'], queryFn: async () => 1 })

        return null
      }
      const handler = createHandler({
        App: layout(shared),
        routes: [{ path: '/', component: Prefetch, loader: () => shared.prefetchQuery({ queryKey: ['y'], queryFn: async () => 2 }) }],
      })
      const before = vi.getTimerCount()
      for (let i = 0; i < 5; i++) await (await handler(new Request('http://localhost/'))).text()
      await vi.advanceTimersByTimeAsync(10)
      expect(vi.getTimerCount() - before, 'a 5-minute gc timer per request would retain every request client').toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

// ─── Configuration carries over; production; plain TanStack clients ──────────

describe('the per-request client is configured like the module client', () => {
  it('default options, setQueryDefaults and cache callbacks carry over; the instance stays the identity', async () => {
    const onError = vi.fn()
    const { QueryCache: Cache } = await import('@tanstack/query-core')
    const shared = new QueryClient({ queryCache: new Cache({ onError }), defaultOptions: { queries: { retry: 7 } } })
    shared.setQueryDefaults(['me'], { staleTime: 12_345 })
    const seen: unknown[] = []
    const Probe: ComponentFn = () => {
      const client = useQueryClient()
      seen.push([
        client === shared,
        client.getQueryDefaults(['me']).staleTime,
        client.getQueryCache().config.onError,
        client.getDefaultOptions().queries?.retry,
        client.getQueryCache() === shared.getQueryCache(),
      ])

      return null
    }
    const handler = createHandler({ App: layout(shared), routes: [{ path: '/', component: Probe }] })
    await (await handler(new Request('http://localhost/'))).text()
    await (await handler(new Request('http://localhost/'))).text()
    expect(seen).toEqual([
      [true, 12_345, onError, 7, true],
      [true, 12_345, onError, 7, true],
    ])
    // Outside a request: the instance's own cache, separate from each request's.
    expect(shared.getQueryDefaults(['me']).staleTime).toBe(12_345)
    expect(shared instanceof CoreQueryClient).toBe(true)
  })

  it('isolation is not a dev feature: production isolates too, without warnings', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      const shared = moduleClient()
      expectNoLeak(await visit('string', layout(shared), [{ path: '/', component: page(() => shared) }]))
    } finally {
      vi.unstubAllEnvs()
    }
    expect(queryWarnings()).toEqual([])
  })

  it('a plain @tanstack/query-core client: hooks are isolated per request, and dev mode says to switch', async () => {
    const shared = new CoreQueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })
    expectNoLeak(await visit('string', layout(shared), [{ path: '/', component: page(useQueryClient) }]))
    expect(shared.getQueryCache().getAll()).toEqual([])
    expect(queryWarnings().some((m) => m.includes('from `@tanstack/query-core`'))).toBe(true)
  })

  it('dev: warns once when a client that served requests is used on the server outside one', async () => {
    const shared = moduleClient()
    await visit('string', layout(shared), [{ path: '/', component: page(useQueryClient) }])
    expect(queryWarnings()).toEqual([])
    shared.getQueryData(['me'])
    shared.getQueryData(['me'])
    expect(queryWarnings()).toHaveLength(1)
    expect(queryWarnings()[0]).toMatch(/OUTSIDE a request/)
  })
})

// ─── Hydration round trip ────────────────────────────────────────────────────

describe('hydration round trip', () => {
  it('the state a request dehydrates hydrates into a browser client with only that visitor’s data', async () => {
    const states: string[] = []
    const shared = moduleClient()
    const Page: ComponentFn = () => {
      const user = useRequestLocals().user as string
      shared.setQueryData(['profile', user], secret(user))
      states.push(JSON.stringify(dehydrate(shared)))

      return null
    }
    const handler = createHandler({ App: layout(shared), routes: [{ path: '/', component: Page }], middleware: [auth] })
    await (await handler(new Request('http://localhost/', { headers: { cookie: 'user=alice' } }))).text()
    await (await handler(new Request('http://localhost/', { headers: { cookie: 'user=bob' } }))).text()

    const browser = new QueryClient()
    hydrate(browser, JSON.parse(states.at(-1)!))
    expect(browser.getQueryCache().getAll().map((q) => q.state.data)).toEqual([secret('bob')])
  })
})
