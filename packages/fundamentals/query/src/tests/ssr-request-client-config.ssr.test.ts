// @vitest-environment node
//
// What a per-request client keeps from the module client it stands in for
// (#4998): the user's `QueryClient` subclass, the user's cache objects (their
// subclasses, config callbacks and subscribers), and data put into the client
// OUTSIDE any request (the custom-server prefetch recipe). And the dev warning
// for a client used on the server outside a request.
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { createHandler, useRequestLocals } from '@pyreon/server'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import type {
  DefaultedQueryObserverOptions,
  MutationCacheNotifyEvent,
  QueryCacheConfig,
  QueryCacheNotifyEvent,
  QueryObserverOptions,
} from '@tanstack/query-core'
import { MutationCache, QueryCache } from '@tanstack/query-core'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DefaultError, FetchQueryOptions, QueryKey } from '../index'
import { dehydrate, QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '../index'

const tick = () => new Promise((r) => setTimeout(r, 0))

const auth: Middleware = (ctx) => {
  ctx.locals.user = /(?:^|;\s*)user=([^;]+)/.exec(ctx.req.headers.get('cookie') ?? '')?.[1] ?? 'anonymous'
}

const layout = (client: QueryClient): ComponentFn => () =>
  h(QueryClientProvider, { client }, h(RouterView, null) as VNodeChild)

const get = (handler: (r: Request) => Promise<Response>, user?: string) =>
  handler(new Request('http://localhost/', { headers: user ? { cookie: `user=${user}` } : {} })).then((r) => r.text())

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => warn.mockRestore())

const queryWarnings = () =>
  warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('QueryClient'))

// ─── A QueryClient subclass keeps its overrides inside a request ─────────────

let constructed = 0

class AppClient extends QueryClient {
  readonly tenant: string
  fetchCalls: string[] = []

  constructor(tenant: string) {
    // A required argument and a side effect: neither may be re-run per request.
    if (typeof tenant !== 'string') throw new TypeError('AppClient needs a tenant')
    constructed++
    super({ defaultOptions: { queries: { staleTime: 30_000 } } })
    this.tenant = tenant
  }

  override defaultQueryOptions<
    TQueryFnData = unknown,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = never,
  >(
    options:
      | QueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey, TPageParam>
      | DefaultedQueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey>,
  ): DefaultedQueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey> {
    const defaulted = super.defaultQueryOptions(options)

    return { ...defaulted, meta: { ...defaulted.meta, tenant: this.tenant } }
  }

  override fetchQuery<
    TQueryFnData,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = never,
  >(options: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey, TPageParam>): Promise<TData> {
    this.fetchCalls.push(String(options.queryKey[0]))

    return super.fetchQuery(options)
  }
}

describe('a QueryClient subclass inside a request', () => {
  it('its overrides run, against the request’s cache, once per call; the constructor is not re-run', async () => {
    constructed = 0
    const shared = new AppClient('acme')
    const seen: string[] = []
    const Page: ComponentFn = () => {
      const user = useRequestLocals().user as string
      // Filled by the loader (through the `fetchQuery` override), read by the hook.
      const q = useQuery(() => ({ queryKey: ['loaded', user], queryFn: async () => 'refetched' }))
      const client = useQueryClient()

      return h('p', null, () => {
        const meta = client.getQueryCache().find({ queryKey: ['loaded', user] })?.meta
        seen.push(`${user}:${String(meta?.tenant)}`)

        return `${q.data() ?? 'loading'}|${String(meta?.tenant)}`
      })
    }
    const handler = createHandler({
      App: layout(shared),
      middleware: [auth],
      routes: [
        {
          path: '/',
          component: Page,
          loader: ({ request }) => {
            const user = /user=([^;]+)/.exec(request?.headers.get('cookie') ?? '')?.[1] ?? 'anonymous'

            return shared.fetchQuery({ queryKey: ['loaded', user], queryFn: async () => `loaded-${user}` })
          },
        },
      ],
    })
    // Two concurrent requests.
    const [a, b] = await Promise.all([get(handler, 'alice'), get(handler, 'bob')])
    expect(a).toContain('<p>loaded-alice|acme</p>')
    expect(b).toContain('<p>loaded-bob|acme</p>')
    expect(a).not.toContain('bob')
    expect(b).not.toContain('alice')
    expect(seen).toContain('alice:acme')
    expect(seen).toContain('bob:acme')
    // `fetchQuery` override ran once per loader call (not twice through the wrappers).
    expect(shared.fetchCalls).toEqual(['loaded', 'loaded'])
    expect(constructed, 'the subclass constructor ran once, for the module client').toBe(1)
    expect(shared.getQueryCache().getAll(), 'the module client stayed empty').toEqual([])
  })

  it('a fetchQuery override sees the request’s cache and the request’s data', async () => {
    const reads: string[] = []
    class Reading extends QueryClient {
      override fetchQuery<
        TQueryFnData,
        TError = DefaultError,
        TData = TQueryFnData,
        TQueryKey extends QueryKey = QueryKey,
        TPageParam = never,
      >(options: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey, TPageParam>): Promise<TData> {
        reads.push(JSON.stringify(this.getQueryCache().getAll().map((q) => q.state.data)))

        return super.fetchQuery(options)
      }
    }
    const shared = new Reading()
    const handler = createHandler({
      App: layout(shared),
      middleware: [auth],
      routes: [
        {
          path: '/',
          component: () => null,
          loader: async ({ request }) => {
            const user = /user=([^;]+)/.exec(request?.headers.get('cookie') ?? '')?.[1]
            shared.setQueryData(['own'], `own-${user}`)
            await tick()

            return shared.fetchQuery({ queryKey: ['x'], queryFn: async () => 1 })
          },
        },
      ],
    })
    await Promise.all([get(handler, 'alice'), get(handler, 'bob')])
    expect(reads.sort()).toEqual(['["own-alice"]', '["own-bob"]'])
  })
})

// ─── The user's cache objects ────────────────────────────────────────────────

describe('a cache passed to the constructor', () => {
  it('a QueryCache subclass whose constructor takes other arguments keeps working (config callbacks fire)', async () => {
    const logged: string[] = []
    class LoggingCache extends QueryCache {
      constructor(readonly log: (m: string) => void) {
        super({ onError: (e) => log(`error:${(e as Error).message}`) } satisfies QueryCacheConfig)
      }
    }
    const shared = new QueryClient({ queryCache: new LoggingCache((m) => logged.push(m)) })
    const handler = createHandler({
      App: layout(shared),
      routes: [
        {
          path: '/',
          component: () => null,
          loader: async () => {
            await shared
              .fetchQuery({ queryKey: ['boom'], retry: false, queryFn: async () => Promise.reject(new Error('real')) })
              .catch((e: Error) => logged.push(`rejected:${e.message}`))

            return null
          },
        },
      ],
    })
    await get(handler)
    expect(logged).toEqual(['error:real', 'rejected:real'])
  })

  it('a MutationCache subclass whose constructor takes other arguments keeps working', async () => {
    const logged: string[] = []
    class LoggingMutations extends MutationCache {
      constructor(log: (m: string) => void) {
        super({ onSuccess: (data) => log(`ok:${String(data)}`) })
      }
    }
    const shared = new QueryClient({ mutationCache: new LoggingMutations((m) => logged.push(m)) })
    const Page: ComponentFn = () => {
      const m = useMutation({ mutationFn: async (v: number) => v * 2 })
      void m.mutateAsync(21)

      return null
    }
    const handler = createHandler({ App: layout(shared), routes: [{ path: '/', component: Page }] })
    await get(handler)
    await tick()
    expect(logged).toEqual(['ok:42'])
  })

  it('listeners subscribed to the module client’s caches receive every request’s events', async () => {
    const shared = new QueryClient()
    const queryEvents: QueryCacheNotifyEvent['type'][] = []
    const mutationEvents: MutationCacheNotifyEvent['type'][] = []
    shared.getQueryCache().subscribe((e) => queryEvents.push(e.type))
    shared.getMutationCache().subscribe((e) => mutationEvents.push(e.type))
    const Page: ComponentFn = () => {
      const q = useQuery(() => ({ queryKey: ['k'], queryFn: async () => 1 }))
      const m = useMutation({ mutationFn: async () => 1 })
      void m.mutateAsync(undefined)

      return h('p', null, () => String(q.data()))
    }
    const handler = createHandler({ App: layout(shared), routes: [{ path: '/', component: Page }] })
    await get(handler)
    await tick()
    expect(queryEvents).toContain('added')
    expect(queryEvents).toContain('updated')
    expect(mutationEvents).toContain('added')
    expect(mutationEvents).toContain('updated')
    // ...but the module client's caches hold nothing.
    expect(shared.getQueryCache().getAll()).toEqual([])
    expect(shared.getMutationCache().getAll()).toEqual([])
  })
})

// ─── Data put into the client outside any request (custom-server recipe) ─────

describe('data put into the client outside a request', () => {
  it('prefetch outside, renderToString, dehydrate outside: HTML and state agree, no fetch in the render', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
    await client.prefetchQuery({ queryKey: ['posts'], queryFn: async () => 'prefetched-posts' })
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
    const html = await renderToString(h(QueryClientProvider, { client }, h(Page, null)))
    const state = dehydrate(client)
    expect(html).toContain('prefetched-posts')
    expect(fetched).toBe(0)
    expect(state.queries.map((q) => q.state.data)).toEqual(['prefetched-posts'])
  })

  it('with the default staleTime 0 the render shows the prefetched data and refetches in the background, as before', async () => {
    const client = new QueryClient()
    await client.prefetchQuery({ queryKey: ['posts'], queryFn: async () => 'prefetched-posts' })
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
    const html = await renderToString(h(QueryClientProvider, { client }, h(Page, null)))
    await tick()
    expect(html).toBe('<p>prefetched-posts</p>')
    expect(fetched, 'stale data refetches on mount, as with one shared client').toBe(1)
    // The background refetch belonged to the request: the client keeps what was put in it outside.
    expect(dehydrate(client).queries.map((q) => q.state.data)).toEqual(['prefetched-posts'])
  })

  it('two requests after a base prefetch read it, and stay isolated from each other’s writes', async () => {
    const shared = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
    await shared.prefetchQuery({ queryKey: ['posts'], queryFn: async () => ['public'] })
    const Page: ComponentFn = () => {
      const user = useRequestLocals().user as string
      const client = useQueryClient()
      const before = JSON.stringify(client.getQueryData(['posts']))
      client.setQueryData(['posts'], (old: string[] | undefined) => [...(old ?? []), `by-${user}`])
      const q = useQuery(() => ({ queryKey: ['posts'], queryFn: async () => ['refetched'] }))

      return h('p', null, () => `${before}|${JSON.stringify(q.data())}`)
    }
    const handler = createHandler({ App: layout(shared), middleware: [auth], routes: [{ path: '/', component: Page }] })
    const unescape = (html: string) => html.replaceAll('&quot;', '"')
    const a = unescape(await get(handler, 'alice'))
    const b = unescape(await get(handler, 'bob'))
    expect(a).toContain('["public"]|["public","by-alice"]')
    expect(b).toContain('["public"]|["public","by-bob"]')
    expect(shared.getQueryData(['posts']), 'writes inside a request never reach the module client').toEqual([
      'public',
    ])
  })

  it('an entry still being fetched outside a request is not read through half-done', async () => {
    const shared = new QueryClient()
    let release!: (v: string) => void
    void shared.prefetchQuery({ queryKey: ['slow'], queryFn: () => new Promise<string>((r) => (release = r)) })
    const own = await runWithRequestContext(() =>
      shared.fetchQuery({ queryKey: ['slow'], queryFn: async () => 'own' }),
    )
    release('base')
    expect(own).toBe('own')
  })
})

// ─── The dev warning for a client used outside a request on a server ─────────

describe('dev: a client used on the server outside a request', () => {
  it('warns on first use outside a request, before any request touched it (API-first order), once', async () => {
    const shared = new QueryClient()
    // An API route / server action: runs outside any request scope.
    await shared.fetchQuery({ queryKey: ['me'], queryFn: async () => 'alice' })
    shared.getQueryData(['me'])
    expect(queryWarnings()).toHaveLength(1)
    expect(queryWarnings()[0]).toMatch(/one visitor's data can be returned to another/)
  })

  it('does not warn for a client created with shareAcrossRequests, nor in production', async () => {
    new QueryClient({ shareAcrossRequests: true }).getQueryData(['x'])
    vi.stubEnv('NODE_ENV', 'production')
    try {
      new QueryClient().getQueryData(['x'])
    } finally {
      vi.unstubAllEnvs()
    }
    expect(queryWarnings()).toEqual([])
  })
})
