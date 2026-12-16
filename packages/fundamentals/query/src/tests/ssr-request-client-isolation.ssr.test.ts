// @vitest-environment node
//
// Deny by default (#4998): what is written to a module-level `QueryClient`
// OUTSIDE a server request (startup code, a background job, a custom server
// that opens no request scope) is never rendered or dehydrated by a request.
// Middleware, API routes and server actions under `createHandler` / Zero run
// in the request's own handler scope instead (`server-handler-scope.ssr.test.ts`). Public data every visitor
// may see is read through a memoised `queryFn` or a second client created with
// `shareAcrossRequests: true`. And the dev warnings that point to those fixes.
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { createHandler, useRequestLocals } from '@pyreon/server'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dehydrate, QueryClient, QueryClientProvider, useQuery, useQueryClient } from '../index'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const userOf = (req: Request) => /(?:^|;\s*)user=([^;]+)/.exec(req.headers.get('cookie') ?? '')?.[1] ?? 'anonymous'

const auth: Middleware = (ctx) => {
  ctx.locals.user = userOf(ctx.req)
}

const db = async (user: string) => {
  await sleep(2)

  return user === 'anonymous' ? null : `secret-of-${user}`
}

const request = (path: string, user?: string, method = 'GET') =>
  new Request(`http://localhost${path}`, { method, headers: user ? { cookie: `user=${user}` } : {} })

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => warn.mockRestore())

const queryWarnings = () => warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('QueryClient'))

// ─── 1. Writes outside a request are never rendered by one ───────────────────

/** A page that renders `['me']` and the state it would dehydrate, both from inside the request. */
function app(shared: QueryClient, middleware: Middleware[]) {
  const Page: ComponentFn = () => {
    const user = useRequestLocals().user as string
    const q = useQuery(() => ({ queryKey: ['me'], queryFn: () => db(user) }))
    const client = useQueryClient()

    return h(
      'div',
      null,
      h('b', null, () => String(q.data())),
      h('pre', null, () => JSON.stringify(dehydrate(client).queries.map((x) => x.state.data))),
    )
  }

  return createHandler({
    App: () => h(QueryClientProvider, { client: shared }, h(RouterView, null) as VNodeChild),
    middleware: [auth, ...middleware],
    // The loader fills the request's cache for its visitor (an SSR render does
    // not wait for `useQuery`), so the page renders the data the request holds.
    routes: [
      {
        path: '/',
        component: Page,
        loader: ({ request }) => shared.ensureQueryData({ queryKey: ['me'], queryFn: () => db(userOf(request!)) }),
      },
    ],
  })
}

const html = async (res: Promise<Response>) => (await (await res).text()).replaceAll('&quot;', '"')

// Under `createHandler` these run in the request's handler scope: what they write
// stays in that request and never reaches a page (the page render is a scope of its own).
describe('data an API route, action or middleware writes never reaches a page', () => {
  it('an API route’s fetchQuery for alice: bob’s and an anonymous page render their own data', async () => {
    const shared = new QueryClient()
    const handler = app(shared, [
      async (ctx) => {
        if (ctx.url.pathname !== '/api/me') return
        const data = await shared.fetchQuery({ queryKey: ['me'], queryFn: () => db(ctx.locals.user as string) })

        return Response.json(data)
      },
    ])
    expect(await html(handler(request('/api/me', 'alice')))).toBe('"secret-of-alice"')
    const bob = await html(handler(request('/', 'bob')))
    const anon = await html(handler(request('/', 'anonymous')))
    expect(bob).toContain('<b>secret-of-bob</b>')
    expect(anon).toContain('<b>null</b>')
    for (const page of [bob, anon]) expect(page).not.toContain('alice')
  })

  it('a server action’s setQueryData for alice: bob’s and an anonymous page never see it', async () => {
    const shared = new QueryClient()
    const handler = app(shared, [
      (ctx) => {
        if (ctx.url.pathname !== '/_action/profile' || ctx.req.method !== 'POST') return
        shared.setQueryData(['me'], `secret-of-${ctx.locals.user as string}`)

        return new Response('ok')
      },
    ])
    await html(handler(request('/_action/profile', 'alice', 'POST')))
    const bob = await html(handler(request('/', 'bob')))
    const anon = await html(handler(request('/', 'anonymous')))
    expect(bob).toContain('<b>secret-of-bob</b>')
    expect(anon).toContain('<b>null</b>')
    for (const page of [bob, anon]) expect(page).not.toContain('alice')
  })

  it('middleware prefetching per visitor, 20 concurrent requests: every page renders only its own visitor', async () => {
    const shared = new QueryClient()
    const handler = app(shared, [
      async (ctx) => {
        await shared.prefetchQuery({ queryKey: ['me'], queryFn: () => db(ctx.locals.user as string) })
      },
    ])
    const users = Array.from({ length: 20 }, (_, i) => ['alice', 'bob', 'carol', 'anonymous'][i % 4]!)
    const pages = await Promise.all(users.map((u) => html(handler(request('/', u)))))
    const wrong = pages.filter((page, i) => {
      const own = users[i] === 'anonymous' ? 'null' : `secret-of-${users[i]}`
      const others = ['alice', 'bob', 'carol'].filter((u) => u !== users[i])

      return !page.includes(`<b>${own}</b>`) || others.some((u) => page.includes(`secret-of-${u}`))
    })
    expect(wrong).toEqual([])
  })
})

// ─── 2. Public data for every request: the two documented ways ──────────────

const posts = 'public posts'

describe('public data every request may read', () => {
  it('the custom-server recipe with a memoised queryFn: one network call, each page renders and dehydrates it', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
    let network = 0
    let memo: Promise<string> | undefined
    const loadPosts = () => (memo ??= sleep(1).then(() => (network++, posts)))
    const Page: ComponentFn = () => {
      const q = useQuery(() => ({ queryKey: ['posts'], queryFn: loadPosts }))

      return h('p', null, () => q.data() ?? 'loading')
    }
    // Code on the same server outside any request (a custom server's route that opens no scope), for alice.
    await client.fetchQuery({ queryKey: ['me'], queryFn: async () => 'secret-of-alice' })
    warn.mockClear()
    for (let i = 0; i < 3; i++) {
      const { html, state } = await runWithRequestContext(async () => {
        await client.prefetchQuery({ queryKey: ['posts'], queryFn: loadPosts })
        const out = await renderToString(h(QueryClientProvider, { client }, h(Page, null)))

        return { html: out, state: dehydrate(client).queries.map((q) => q.state.data) }
      })
      expect(html).toBe('<p>public posts</p>')
      expect(state).toEqual(['public posts'])
    }
    expect(network).toBe(1)
    expect(queryWarnings(), 'the recipe is not a misuse').toEqual([])
  })

  it('a second client with shareAcrossRequests: every request reads it, the scoped client stays per request', async () => {
    const publicClient = new QueryClient({ shareAcrossRequests: true })
    const client = new QueryClient()
    await publicClient.prefetchQuery({ queryKey: ['p'], queryFn: async () => 'shared' })
    await runWithRequestContext(async () => client.setQueryData(['me'], 'alice'))
    const bob = await runWithRequestContext(async () => [publicClient.getQueryData(['p']), client.getQueryData(['me'])])
    expect(bob).toEqual(['shared', undefined])
    expect(queryWarnings(), 'a shared client used outside a request is not reported').toEqual([])
  })
})

// ─── 3. Dev warnings that name the fixes ─────────────────────────────────────

describe('dev warnings', () => {
  it('the bare recipe (prefetchQuery outside, render inside) renders loading and says how to fix it', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
    await client.prefetchQuery({ queryKey: ['posts'], queryFn: async () => 'prefetched' })
    warn.mockClear()
    const Page: ComponentFn = () => {
      const q = useQuery(() => ({ queryKey: ['posts'], queryFn: () => new Promise<string>(() => {}) }))

      return h('p', null, () => q.data() ?? 'loading')
    }
    expect(await renderToString(h(QueryClientProvider, { client }, h(Page, null)))).toBe('<p>loading</p>')
    expect(queryWarnings()).toHaveLength(1)
    expect(queryWarnings()[0]).toMatch(/memoise the `queryFn`/)
    expect(queryWarnings()[0]).toMatch(/shareAcrossRequests: true/)
    expect(queryWarnings()[0]).toMatch(/runWithRequestContext.*@pyreon\/runtime-server/)
  })

  it('a call outside a request warns once per method, naming the fixes', async () => {
    const client = new QueryClient()
    // Startup code or a custom server's route, later: one call, one warning (not one per method TanStack calls inside it).
    await client.prefetchQuery({ queryKey: ['me'], queryFn: async () => 'alice' })
    expect(queryWarnings()).toHaveLength(1)
    expect(queryWarnings()[0]).toMatch(/prefetchQuery/)
    expect(queryWarnings()[0]).toMatch(/one visitor's data can be returned to another/)
    expect(queryWarnings()[0]).toMatch(/memoise the `queryFn`/)
    expect(queryWarnings()[0]).toMatch(/runWithRequestContext/)
    // The same method again: not repeated. Another method: reported.
    await client.prefetchQuery({ queryKey: ['me'], queryFn: async () => 'bob' })
    client.setQueryData(['me'], 'carol')
    expect(queryWarnings()).toHaveLength(2)
    expect(queryWarnings()[1]).toMatch(/setQueryData/)
    // Configuration calls at startup are not data and never warn.
    client.setQueryDefaults(['x'], { staleTime: 1 })
    client.getDefaultOptions()
    expect(queryWarnings()).toHaveLength(2)
  })
})
