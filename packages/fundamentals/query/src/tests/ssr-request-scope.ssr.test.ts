// @vitest-environment node
//
// A server render runs `useQuery` for real: `@pyreon/query` subscribes its
// observer synchronously during setup, and TanStack's `onSubscribe` fetches on
// mount, so the `queryFn` runs ON THE SERVER and its result lands in whichever
// `QueryClient` the tree was given. A client created at module scope is one
// object per PROCESS — before #4998 every request rendered into its cache, so
// what one request fetched was rendered for the next (and, behind ISR, cached
// for everyone).
//
// These tests drive the real server paths — `@pyreon/server`'s `createHandler`
// (string and stream), `@pyreon/zero`'s `createISRHandler` around it, and
// `prerender` (SSG) — with cookies read by a middleware into `ctx.locals` and
// `useRequestLocals()` in the component, and check what request B can observe
// of request A.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { RouterView } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { createHandler, prerender, useRequestLocals } from '@pyreon/server'
import { createISRHandler } from '@pyreon/zero/edge'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  defineQueryClient,
  dehydrate,
  hydrate,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from '../index'

const tick = () => new Promise((r) => setTimeout(r, 0))

// The cookie names the user; the "API" answers with that user's private data.
const auth: Middleware = (ctx) => {
  const m = /(?:^|;\s*)user=([^;]+)/.exec(ctx.req.headers.get('cookie') ?? '')
  ctx.locals.user = m ? m[1] : 'anonymous'
}

// The idiomatic "current user" query: the key does not name the user, because
// the session cookie does (`fetch('/api/me', { credentials: 'include' })`).
const Profile: ComponentFn = () => {
  const user = useRequestLocals().user as string
  const me = useQuery(() => ({
    queryKey: ['me'],
    queryFn: async () => ({ secret: `secret-of-${user}` }),
  }))

  return h('p', { id: 'me' }, () => me.data()?.secret ?? 'loading')
}

const request = (path: string, user?: string) =>
  new Request(`http://localhost${path}`, user ? { headers: { cookie: `user=${user}` } } : {})

const routes: RouteRecord[] = [
  { path: '/', component: Profile },
  { path: '/other', component: Profile },
  { path: '/p/:n', component: Profile },
  { path: '*', component: () => h('p', null, 'not found') },
]

/** The pre-#4998 scaffold: one client at module scope, provided by the layout. */
function moduleLevelApp(provider: { shareAcrossRequests?: boolean } = {}) {
  const shared = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })
  const App: ComponentFn = () =>
    h(QueryClientProvider, { client: shared, ...provider }, h(RouterView, null) as VNodeChild)

  return { shared, App }
}

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => warn.mockRestore())

const queryWarnings = () =>
  warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('QueryClient'))

describe('a module-level QueryClient is isolated per server request', () => {
  for (const mode of ['string', 'stream'] as const) {
    it(`${mode} mode: request B never renders request A's data`, async () => {
      const { App } = moduleLevelApp()
      const handler = createHandler({ App, routes, middleware: [auth], mode })

      const a = await (await handler(request('/', 'alice'))).text()
      expect(a).toContain('loading') // the fetch settles after the HTML is out…
      await tick()
      const b = await (await handler(request('/', 'bob'))).text()
      expect(b).not.toContain('secret-of-alice')
      expect(b).toContain('loading')
    })
  }

  it('ISR: a credentialed request cannot seed a public page that is cached for everyone', async () => {
    const { App } = moduleLevelApp()
    const isr = createISRHandler(createHandler({ App, routes, middleware: [auth] }), { revalidate: 60 })

    // Alice is signed in: ISR refuses to cache her render — but her query ran.
    await (await isr(request('/', 'alice'))).text()
    await tick()
    // An anonymous visitor: no cookie, so ISR caches this render for everyone.
    const anon = await (await isr(request('/'))).text()
    const later = await (await isr(request('/'))).text()
    expect(anon).not.toContain('secret-of-alice')
    expect(later, 'the cached copy every later visitor gets').not.toContain('secret-of-alice')
  })

  it('SSG: a page past the first batch does not carry data fetched for an earlier page', async () => {
    const pageUser: ComponentFn = () => h(Profile, null)
    const { App } = moduleLevelApp()
    const handler = createHandler({
      App,
      routes: [{ path: '/p/:n', component: pageUser }],
      middleware: [(ctx) => void (ctx.locals.user = ctx.url.pathname)],
    })
    const pages = new Map<string, string>()
    // prerender renders 10 pages at a time: page 11 and 12 start after 1–10 settled.
    await prerender({
      handler,
      paths: Array.from({ length: 12 }, (_, i) => `/p/${i + 1}`),
      outDir: mkdtempSync(join(tmpdir(), 'pyreon-query-ssg-')),
      onPage: (path, html) => {
        pages.set(path, html)

        return false
      },
    })
    expect(pages.size).toBe(12)
    for (const [path, html] of pages) {
      // String rendering does not wait for a query, so every page shows the
      // pending state; a page that shows ANY secret read another page's fetch.
      expect(html, path).not.toContain('secret-of-')
      expect(html, path).toContain('loading')
    }
  })

  it('the data stays per request: a request’s own reads see its own writes', async () => {
    const Seed: ComponentFn = () => {
      const user = useRequestLocals().user as string
      useQueryClient().setQueryData(['me'], { secret: `secret-of-${user}` })

      return h(Profile, null)
    }
    const { App } = moduleLevelApp()
    const handler = createHandler({ App, routes: [{ path: '/', component: Seed }], middleware: [auth] })
    for (const user of ['alice', 'bob', 'carol']) {
      const html = await (await handler(request('/', user))).text()
      expect(html).toContain(`secret-of-${user}`)
    }
  })

  it('setQueryDefaults / cache callbacks carry over to the per-request client', async () => {
    const onError = vi.fn()
    const { QueryCache } = await import('@tanstack/query-core')
    const shared = new QueryClient({ queryCache: new QueryCache({ onError }) })
    shared.setQueryDefaults(['me'], { staleTime: 12_345 })
    const seen: unknown[] = []
    const Probe: ComponentFn = () => {
      const client = useQueryClient()
      seen.push([client === shared, client.getQueryDefaults(['me']).staleTime, client.getQueryCache().config.onError])

      return null
    }
    const App: ComponentFn = () =>
      h(QueryClientProvider, { client: shared }, h(RouterView, null) as VNodeChild)
    const handler = createHandler({ App, routes: [{ path: '/', component: Probe }] })
    await (await handler(request('/'))).text()
    await (await handler(request('/'))).text()
    expect(seen).toEqual([
      [true, 12_345, onError],
      [false, 12_345, onError],
    ])
  })

  it('every request after the first leaves nothing behind: per-request clients are cleared', async () => {
    const { shared, App } = moduleLevelApp()
    const derived: QueryClient[] = []
    const Probe: ComponentFn = () => {
      derived.push(useQueryClient())

      return h(Profile, null)
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Probe }], middleware: [auth] })
    for (const user of ['a', 'b', 'c', 'd']) {
      await (await handler(request('/', user))).text()
      await tick()
    }
    expect(derived[0]).toBe(shared)
    expect(new Set(derived.slice(1)).size).toBe(3)
    for (const client of derived.slice(1)) expect(client.getQueryCache().getAll()).toEqual([])
    // The shared client holds only the first request's single observer.
    expect(shared.getQueryCache().find({ queryKey: ['me'] })!.getObserversCount()).toBe(1)
  })

  it('isolation is not a dev feature: production isolates too, without the warning', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      const { App } = moduleLevelApp()
      const handler = createHandler({ App, routes, middleware: [auth] })
      await (await handler(request('/', 'alice'))).text()
      await tick()
      const b = await (await handler(request('/', 'bob'))).text()
      expect(b).not.toContain('secret-of-alice')
    } finally {
      vi.unstubAllEnvs()
    }
    expect(queryWarnings()).toEqual([])
  })
})

describe('shareAcrossRequests: the explicit opt-out for public data', () => {
  it('shares one cache between requests, and does not warn', async () => {
    const { shared, App } = moduleLevelApp({ shareAcrossRequests: true })
    const Public: ComponentFn = () => {
      const posts = useQuery(() => ({ queryKey: ['posts'], queryFn: async () => 'public-posts' }))

      return h('p', null, () => posts.data() ?? 'loading')
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Public }] })
    expect(await (await handler(request('/'))).text()).toContain('loading')
    await tick()
    expect(await (await handler(request('/'))).text()).toContain('public-posts')
    expect(shared.getQueryData(['posts'])).toBe('public-posts')
    expect(queryWarnings()).toEqual([])
  })
})

describe('defineQueryClient: one client per request, shared by its loaders and its render', () => {
  it('a loader prefetches into the same client the render reads, per request', async () => {
    const getQueryClient = defineQueryClient(() => new QueryClient())
    const meQuery = (user: string) => ({ queryKey: ['me'], queryFn: async () => ({ secret: `secret-of-${user}` }) })
    const App: ComponentFn = () =>
      h(QueryClientProvider, { client: getQueryClient() }, h(RouterView, null) as VNodeChild)
    const handler = createHandler({
      App,
      routes: [
        {
          path: '/',
          component: Profile,
          loader: async ({ request: req }) => {
            const user = /user=([^;]+)/.exec(req?.headers.get('cookie') ?? '')?.[1] ?? 'anonymous'

            await getQueryClient().ensureQueryData(meQuery(user))

            return null // the data reaches the page through the query cache, not the loader-data script
          },
        },
      ],
      middleware: [auth],
    })
    expect(await (await handler(request('/', 'alice'))).text()).toContain('<p id="me">secret-of-alice</p>')
    const bob = await (await handler(request('/', 'bob'))).text()
    expect(bob).toContain('<p id="me">secret-of-bob</p>')
    expect(bob).not.toContain('secret-of-alice')
    expect(queryWarnings()).toEqual([])
  })

  it('outside a request on a server every call is a fresh client', () => {
    const getQueryClient = defineQueryClient(() => new QueryClient())
    expect(getQueryClient()).not.toBe(getQueryClient())
  })

  it('clears the request’s client when the request ends (no gc timers left behind)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const made: QueryClient[] = []
      const getQueryClient = defineQueryClient(() => {
        const c = new QueryClient({ defaultOptions: { queries: { gcTime: 5 * 60_000 } } })
        made.push(c)

        return c
      })
      const App: ComponentFn = () =>
        h(QueryClientProvider, { client: getQueryClient() }, h(RouterView, null) as VNodeChild)
      const handler = createHandler({
        App,
        routes: [{ path: '/', component: Profile, loader: () => getQueryClient().prefetchQuery({ queryKey: ['x'], queryFn: async () => 1 }) }],
        middleware: [auth],
      })
      const before = vi.getTimerCount()
      for (let i = 0; i < 5; i++) await (await handler(request('/', `u${i}`))).text()
      await vi.advanceTimersByTimeAsync(10)
      expect(made).toHaveLength(5)
      for (const c of made) expect(c.getQueryCache().getAll()).toEqual([])
      expect(vi.getTimerCount() - before, 'a 5-minute gc timer per request would retain every client').toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('isolated per-request clients are cleared too (explicit gcTime)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const shared = new QueryClient({ defaultOptions: { queries: { gcTime: 5 * 60_000 } } })
      const Prefetch: ComponentFn = () => {
        void useQueryClient().prefetchQuery({ queryKey: ['x'], queryFn: async () => 1 })

        return null
      }
      const App: ComponentFn = () =>
        h(QueryClientProvider, { client: shared }, h(RouterView, null) as VNodeChild)
      const handler = createHandler({ App, routes: [{ path: '/', component: Prefetch }] })
      await (await handler(request('/'))).text() // first request: uses `shared` itself
      await vi.advanceTimersByTimeAsync(10)
      const before = vi.getTimerCount()
      for (let i = 0; i < 5; i++) await (await handler(request('/'))).text()
      await vi.advanceTimersByTimeAsync(10)
      expect(vi.getTimerCount() - before).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('hydration round-trip with the request’s client', () => {
  it('dehydrating useQueryClient() in the render carries only this request’s queries', async () => {
    const states: unknown[] = []
    const Page: ComponentFn = () => {
      const user = useRequestLocals().user as string
      const client = useQueryClient()
      client.setQueryData(['profile', user], { secret: `secret-of-${user}` })
      states.push(dehydrate(client))

      return null
    }
    const { App } = moduleLevelApp()
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], middleware: [auth] })
    await (await handler(request('/', 'alice'))).text()
    await (await handler(request('/', 'bob'))).text()

    const browser = new QueryClient()
    hydrate(browser, JSON.parse(JSON.stringify(states.at(-1))))
    expect(browser.getQueryCache().getAll().map((q) => q.state.data)).toEqual([{ secret: 'secret-of-bob' }])
  })
})

describe('dev warnings', () => {
  it('fires on the second request that reads a module-level client, once, naming the fix', async () => {
    const { App } = moduleLevelApp()
    const handler = createHandler({ App, routes, middleware: [auth] })
    await (await handler(request('/', 'alice'))).text()
    expect(queryWarnings(), 'one request alone cannot tell').toEqual([])
    await (await handler(request('/', 'bob'))).text()
    await (await handler(request('/other', 'carol'))).text()
    expect(queryWarnings()).toHaveLength(1)
    expect(queryWarnings()[0]).toMatch(/^\[Pyreon\] One QueryClient was used by two different server requests/)
    expect(queryWarnings()[0]).toContain('defineQueryClient')
  })

  it('stays silent when one client is read many times inside ONE request', async () => {
    const Twice: ComponentFn = () => h('div', null, h(Profile, null), h(Profile, null))
    const { App } = moduleLevelApp()
    const handler = createHandler({ App, routes: [{ path: '/', component: Twice }], middleware: [auth], mode: 'stream' })
    await (await handler(request('/', 'alice'))).text()
    expect(queryWarnings()).toEqual([])
  })

  it('warns when a loader writes the module-level client during another request', async () => {
    const shared = new QueryClient()
    const App: ComponentFn = () =>
      h(QueryClientProvider, { client: shared }, h(RouterView, null) as VNodeChild)
    const handler = createHandler({
      App,
      routes: [{ path: '/', component: Profile, loader: () => shared.prefetchQuery({ queryKey: ['l'], queryFn: async () => 1 }) }],
      middleware: [auth],
    })
    await (await handler(request('/', 'alice'))).text()
    await (await handler(request('/', 'bob'))).text()
    expect(queryWarnings().some((m) => m.includes('written during a server request outside a component'))).toBe(true)
  })
})
