// @vitest-environment node
//
// A server render runs `useQuery` for real: `@pyreon/query` subscribes its
// observer synchronously during setup, and TanStack's `onSubscribe` fetches on
// mount, so the `queryFn` runs ON THE SERVER and its result lands in whichever
// `QueryClient` the tree was given. When that client lives at module scope, one
// process-wide cache serves every request (#4998).
//
// These tests drive the real server path — `@pyreon/server`'s `createHandler`
// (what zero's SSR, ISR and SSG all render through), cookies read by a
// middleware into `ctx.locals`, `useRequestLocals()` in the component — and
// check what request B can observe of request A.
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { createHandler, useRequestLocals } from '@pyreon/server'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dehydrate, QueryClient, QueryClientProvider, useQuery, useQueryClient } from '../index'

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

const request = (path: string, user: string) =>
  new Request(`http://localhost${path}`, { headers: { cookie: `user=${user}` } })

const routes = [
  { path: '/', component: Profile },
  { path: '/other', component: Profile },
  { path: '*', component: () => h('p', null, 'not found') },
]

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => warn.mockRestore())

describe('a QueryClient at module scope (the old scaffold) leaks across requests', () => {
  for (const mode of ['string', 'stream'] as const) {
    it(`${mode} mode: request B renders request A's private data`, async () => {
      const shared = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })
      const App: ComponentFn = () =>
        h(QueryClientProvider, { client: shared }, h(RouterView, null) as VNodeChild)
      const handler = createHandler({ App, routes, middleware: [auth], mode })

      const a = await (await handler(request('/', 'alice'))).text()
      expect(a).toContain('loading') // the fetch settles after the HTML is out…
      await tick()
      // …into the shared cache, where the next visitor finds it.
      expect(shared.getQueryData(['me'])).toEqual({ secret: 'secret-of-alice' })

      const b = await (await handler(request('/', 'bob'))).text()
      expect(b).toContain('secret-of-alice')
      expect(b).not.toContain('secret-of-bob')
    })
  }

  it('the cache grows per request: every server render leaves its observer subscribed', async () => {
    const shared = new QueryClient()
    const App: ComponentFn = () =>
      h(QueryClientProvider, { client: shared }, h(RouterView, null) as VNodeChild)
    const handler = createHandler({ App, routes, middleware: [auth] })
    for (const user of ['a', 'b', 'c', 'd']) {
      await (await handler(request('/', user))).text()
      await tick()
    }
    const query = shared.getQueryCache().find({ queryKey: ['me'] })!
    // Each observer closes over its request's `user`; server queries default to
    // gcTime Infinity, so none of it is ever collected (leak class C).
    expect(query.getObserversCount()).toBe(4)
  })
})

describe('dev warning: one QueryClient reaching two server requests', () => {
  const sharedApp = () => {
    const shared = new QueryClient()
    const App: ComponentFn = () =>
      h(QueryClientProvider, { client: shared }, h(RouterView, null) as VNodeChild)

    return createHandler({ App, routes, middleware: [auth] })
  }
  const messages = () => warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('QueryClient'))

  it('fires on the second request, once per client, naming the fix', async () => {
    const handler = sharedApp()
    await (await handler(request('/', 'alice'))).text()
    expect(messages(), 'one request alone cannot tell').toEqual([])
    await (await handler(request('/', 'bob'))).text()
    await (await handler(request('/other', 'carol'))).text()
    expect(messages()).toHaveLength(1)
    expect(messages()[0]).toMatch(/^\[Pyreon\] One QueryClient was used by two different server requests/)
    expect(messages()[0]).toContain('inside the component that provides it')
  })

  it('stays silent when the same client is read many times inside ONE request', async () => {
    const Twice: ComponentFn = () => h('div', null, h(Profile, null), h(Profile, null))
    const shared = new QueryClient()
    const App: ComponentFn = () =>
      h(QueryClientProvider, { client: shared }, h(RouterView, null) as VNodeChild)
    const handler = createHandler({ App, routes: [{ path: '/', component: Twice }], middleware: [auth], mode: 'stream' })
    await (await handler(request('/', 'alice'))).text()
    expect(messages()).toEqual([])
  })

  it('is compiled out of production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      const handler = sharedApp()
      await (await handler(request('/', 'alice'))).text()
      await (await handler(request('/', 'bob'))).text()
    } finally {
      vi.unstubAllEnvs()
    }
    expect(messages()).toEqual([])
  })
})

// What the scaffold does now: the layout component creates the client, so the
// server gets one per request and a browser one per app (the layout runs once).
const PerRequestApp: ComponentFn = () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })
  return h(QueryClientProvider, { client }, h(RouterView, null) as VNodeChild)
}

describe('a QueryClient created in the layout (the fixed scaffold) is per request', () => {
  for (const mode of ['string', 'stream'] as const) {
    it(`${mode} mode: request B never sees request A's data`, async () => {
      const handler = createHandler({ App: PerRequestApp, routes, middleware: [auth], mode })

      await (await handler(request('/', 'alice'))).text()
      await tick()
      const b = await (await handler(request('/', 'bob'))).text()
      expect(b).not.toContain('secret-of-alice')
      expect(b).toContain('loading')
      expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('QueryClient'))
    })
  }

  it('a dehydrated cache carries only the current request’s queries', async () => {
    const states: unknown[] = []
    const Dump: ComponentFn = () => {
      const client = useQueryClient()
      return h('script', null, () => {
        states.push(dehydrate(client).queries.map((q) => q.state.data))
        return ''
      })
    }
    const Keyed: ComponentFn = () => {
      const user = useRequestLocals().user as string
      const client = useQueryClient()
      // Prefetch-then-render, keyed by user: the pattern that does not leak
      // through the HTML — but a shared cache would still hand B's dehydrated
      // payload every earlier user's entry.
      client.setQueryData(['profile', user], { secret: `secret-of-${user}` })

      return h(Dump, null)
    }
    const handler = createHandler({
      App: PerRequestApp,
      routes: [{ path: '/', component: Keyed }],
      middleware: [auth],
    })
    await (await handler(request('/', 'alice'))).text()
    await (await handler(request('/', 'bob'))).text()
    expect(states.at(-1)).toEqual([{ secret: 'secret-of-bob' }])
  })
})
