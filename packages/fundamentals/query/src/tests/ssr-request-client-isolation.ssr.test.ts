// @vitest-environment node
//
// Deny by default (#4998): what is written to a module-level `QueryClient`
// OUTSIDE a server request (an API route, a server action, middleware, startup
// code) is never rendered or dehydrated by a request. Public data every visitor may see goes in through
// the one explicit opt-in, `prefetchForEveryRequest`, which seeds a store kept
// apart from the cache ordinary calls write. And the dev warnings that point to
// both fixes.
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

describe('data written to the client outside a request is never rendered or dehydrated by a request', () => {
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

// ─── 2. Public data for every request: prefetchForEveryRequest ───────────────

const posts = { banners: [] as string[], title: 'public posts' }

describe('prefetchForEveryRequest: public data every request starts from', () => {
  it('the custom-server recipe (render + dehydrate in one runWithRequestContext): no fetch, the state agrees', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
    await client.prefetchForEveryRequest({ queryKey: ['posts'], queryFn: async () => posts.title })
    let fetched = 0
    const Page: ComponentFn = () => {
      const q = useQuery(() => ({
        queryKey: ['posts'],
        queryFn: async () => {
          fetched++

          return 'fetched-in-render'
        },
      }))

      return h('p', null, () => q.data() ?? 'loading')
    }
    // An API route on the same server, outside any request, for alice.
    await client.fetchQuery({ queryKey: ['me'], queryFn: async () => 'secret-of-alice' })
    warn.mockClear()
    for (let i = 0; i < 2; i++) {
      const { html, state } = await runWithRequestContext(async () => {
        const out = await renderToString(h(QueryClientProvider, { client }, h(Page, null)))

        return { html: out, state: dehydrate(client).queries.map((q) => q.state.data) }
      })
      expect(html).toBe('<p>public posts</p>')
      expect(state).toEqual(['public posts'])
    }
    expect(fetched).toBe(0)
    expect(queryWarnings(), 'the explicit opt-in is not a misuse').toEqual([])
  })

  it('each request gets its own deep copy: mutating it in one request never reaches another', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
    await client.prefetchForEveryRequest({ queryKey: ['config'], queryFn: async () => posts })
    await runWithRequestContext(async () => {
      ;(client.getQueryData(['config']) as typeof posts).banners.push('alice-private-banner')
    })
    const bob = await runWithRequestContext(async () => client.getQueryData(['config']))
    expect(bob).toEqual({ banners: [], title: 'public posts' })
    expect(posts.banners, 'nor the object the queryFn returned').toEqual([])
  })

  it('a request never runs the seeder’s queryFn: refetching uses only the request’s own options', async () => {
    let seederRuns = 0
    const client = new QueryClient()
    await client.prefetchForEveryRequest({
      queryKey: ['me'],
      queryFn: async () => {
        seederRuns++

        return 'public'
      },
    })
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const bare = await runWithRequestContext(async () => {
        client.getQueryData(['me'])
        await client.refetchQueries({ queryKey: ['me'] })

        return client.getQueryData(['me'])
      })
      expect(bare, 'no queryFn of its own: the refetch fails and the seed copy stays').toBe('public')
      const own = await runWithRequestContext(() => client.fetchQuery({ queryKey: ['me'], queryFn: async () => 'own' }))
      expect(own, 'stale (staleTime 0): fetched with the request’s queryFn').toBe('own')
    } finally {
      error.mockRestore()
    }
    expect(seederRuns).toBe(1)
  })

  it('removeQueries and clear inside a request stay removed for that request', async () => {
    const client = new QueryClient()
    await client.prefetchForEveryRequest({ queryKey: ['a'], queryFn: async () => 'A', staleTime: Infinity })
    await client.prefetchForEveryRequest({ queryKey: ['b'], queryFn: async () => 'B', staleTime: Infinity })
    await client.prefetchForEveryRequest({ queryKey: ['c'], queryFn: async () => 'C', staleTime: Infinity })
    const seen = await runWithRequestContext(async () => {
      const read = client.getQueryData(['a'])
      client.removeQueries({ queryKey: ['a'] })
      const afterRemove = client.getQueryData(['a'])
      // Never read in this request, removed anyway.
      client.removeQueries({ queryKey: ['b'] })
      const untouched = client.getQueryData(['b'])
      client.clear()
      const afterClear = client.getQueryData(['c'])

      return { read, afterRemove, untouched, afterClear }
    })
    expect(seen).toEqual({ read: 'A', afterRemove: undefined, untouched: undefined, afterClear: undefined })
    const next = await runWithRequestContext(async () => ['a', 'b', 'c'].map((k) => client.getQueryData([k])))
    expect(next, 'the next request starts from the seed again').toEqual(['A', 'B', 'C'])
  })

  it('data that cannot be copied per request is refused when seeded, with a fix', async () => {
    const client = new QueryClient()
    await expect(
      client.prefetchForEveryRequest({ queryKey: ['fn'], queryFn: async () => ({ format: () => 'x' }) }),
    ).rejects.toThrow(/\[Pyreon\] prefetchForEveryRequest.*structuredClone/)
    expect(await runWithRequestContext(async () => client.getQueryData(['fn']))).toBeUndefined()
  })

  it('a client created with shareAcrossRequests: it is an ordinary prefetch, every request reads it', async () => {
    const client = new QueryClient({ shareAcrossRequests: true })
    await client.prefetchForEveryRequest({ queryKey: ['p'], queryFn: async () => 'shared' })
    expect(await runWithRequestContext(async () => client.getQueryData(['p']))).toBe('shared')
  })
})

// ─── 2b/4. Dev warnings that name both fixes ─────────────────────────────────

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
    expect(queryWarnings()[0]).toMatch(/prefetchForEveryRequest/)
    expect(queryWarnings()[0]).toMatch(/runWithRequestContext.*@pyreon\/runtime-server/)
  })

  it('a startup prefetchForEveryRequest does not use up the warning: a later API-route call still warns', async () => {
    const client = new QueryClient()
    await client.prefetchForEveryRequest({ queryKey: ['public'], queryFn: async () => 'p' })
    expect(queryWarnings()).toEqual([])
    // An API route, later: one call, one warning (not one per method TanStack calls inside it).
    await client.prefetchQuery({ queryKey: ['me'], queryFn: async () => 'alice' })
    expect(queryWarnings()).toHaveLength(1)
    expect(queryWarnings()[0]).toMatch(/prefetchQuery/)
    expect(queryWarnings()[0]).toMatch(/one visitor's data can be returned to another/)
    expect(queryWarnings()[0]).toMatch(/prefetchForEveryRequest/)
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
