// @vitest-environment node
//
// The edges of request scoping (#4998): what must never carry one visitor's
// data to another even though it is not a method call inside a request.
//
// 1. `dehydrate` outside a request (after the render returned) must not
//    serialise what other code wrote to the shared client.
// 2. A cache captured at module scope (`getQueryCache()`) is request-scoped
//    when it is Pyreon's; a plain TanStack cache passed in is left untouched.
// 3. Clients sharing a cache: the cache's scoping follows its clients.
// 4. Callbacks a request passes in see only that request's own objects.
// 5. Objects created outside a request and used inside one: dev mode says so.
// 6. Public data for every request: a memoised queryFn, or a shared client.
// 7. Defaults are shared configuration: request-local when set inside a
//    request; data in shared defaults is reported in dev.
import { h } from '@pyreon/core'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import {
  MutationCache as CoreMutationCache,
  QueryCache as CoreQueryCache,
  QueryClient as CoreQueryClient,
  QueryObserver,
} from '@tanstack/query-core'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dehydrate, MutationCache, QueryCache, QueryClient, QueryClientProvider, useQuery } from '../index'

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => warn.mockRestore())

const warnings = (match: RegExp) => warn.mock.calls.map((c) => String(c[0])).filter((m) => match.test(m))

const inRequest = <T>(fn: () => T | Promise<T>) => runWithRequestContext(async () => fn())

const dehydrated = (client: QueryClient) => dehydrate(client).queries.map((q) => [q.queryHash, q.state.data])

// ─── 1. dehydrate outside a request ──────────────────────────────────────────

describe('dehydrate on a server outside a request', () => {
  it('returns an empty state, never what an API route wrote, and says how to dehydrate a page', async () => {
    const client = new QueryClient()
    await client.fetchQuery({ queryKey: ['me'], queryFn: async () => 'alice-secret' })
    const first = dehydrate(client)
    expect(first).toEqual({ mutations: [], queries: [] })
    first.queries.push({ queryHash: 'x' } as never)
    expect(dehydrate(client), 'a fresh object each call: nothing shared by reference').toEqual({
      mutations: [],
      queries: [],
    })
    const said = warnings(/dehydrate\(client\) ran on the server OUTSIDE a request/)
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/runWithRequestContext/)
  })

  it('the documented recipe: render and dehydrate inside ONE runWithRequestContext, per visitor', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
    const Page = () => {
      const me = useQuery(() => ({ queryKey: ['me'], queryFn: () => new Promise<string>(() => {}) }))

      return h('p', null, () => String(me.data()))
    }
    const handle = (user: string) =>
      runWithRequestContext(async () => {
        await client.prefetchQuery({ queryKey: ['me'], queryFn: async () => `secret-of-${user}` })
        const html = await renderToString(h(QueryClientProvider, { client }, h(Page, null)))

        return { html, state: dehydrated(client) }
      })
    // An API route on the same server, for alice.
    await client.fetchQuery({ queryKey: ['me'], queryFn: async () => 'secret-of-alice' })
    const bob = await handle('bob')
    expect(bob.html).toBe('<p>secret-of-bob</p>')
    expect(bob.state).toEqual([['["me"]', 'secret-of-bob']])
    expect(warnings(/dehydrate\(client\)/)).toEqual([])
  })

  it('a shareAcrossRequests client keeps TanStack’s behaviour', async () => {
    const client = new QueryClient({ shareAcrossRequests: true })
    client.setQueryData(['catalog'], 'public')
    expect(dehydrated(client)).toEqual([['["catalog"]', 'public']])
  })

  it('a plain @tanstack/query-core client keeps TanStack’s behaviour', async () => {
    const client = new CoreQueryClient()
    client.setQueryData(['catalog'], 'x')
    expect(dehydrate(client).queries.map((q) => q.state.data)).toEqual(['x'])
  })
})

// ─── 2. A cache captured at module scope ─────────────────────────────────────

const captured = [
  ['the default caches', () => new QueryClient()],
  ['Pyreon caches', () => new QueryClient({ queryCache: new QueryCache(), mutationCache: new MutationCache() })],
] as const

describe('a cache captured with getQueryCache() at module scope', () => {
  for (const [name, create] of captured) {
    it(`${name}: request A’s writes never reach request B, nor outside writes a request`, async () => {
      const client = create()
      const cache = client.getQueryCache()
      const mutations = client.getMutationCache()
      await client.fetchQuery({ queryKey: ['k'], queryFn: async () => 'outside' })
      await inRequest(async () => {
        cache.build(client, { queryKey: ['z'] }).setData('alice-via-captured-cache')
        await mutations.build(client, { mutationFn: async () => 'alice-mutation' }).execute(undefined)
      })
      const bob = await inRequest(() => ({
        z: cache.find({ queryKey: ['z'] })?.state.data,
        k: cache.find({ queryKey: ['k'] })?.state.data,
        all: cache.getAll().length,
        mutations: mutations.getAll().length,
      }))
      expect(bob).toEqual({ z: undefined, k: undefined, all: 0, mutations: 0 })
      expect(cache.find({ queryKey: ['k'] })?.state.data, 'outside a request it is the instance').toBe('outside')
      expect(cache).toBeInstanceOf(CoreQueryCache)
      expect(mutations).toBeInstanceOf(CoreMutationCache)
    })
  }
})

describe('a plain @tanstack/query-core cache passed in', () => {
  it('is left untouched, and a plain TanStack client sharing it keeps TanStack’s behaviour', async () => {
    const cache = new CoreQueryCache()
    const plain = new CoreQueryClient({ queryCache: cache })
    plain.setQueryData(['p'], 'plain-outside')
    const client = new QueryClient({ queryCache: cache })
    expect(Object.getPrototypeOf(cache), 'its prototype is not swapped').toBe(CoreQueryCache.prototype)
    expect(Object.getOwnPropertyNames(cache).sort(), 'no field added').toEqual(['config', 'listeners', 'subscribe'])
    // The plain client is TanStack's: one cache, inside a request too.
    expect(await inRequest(() => plain.getQueryData(['p']))).toBe('plain-outside')
    // The Pyreon client: each request gets its own cache built from it.
    expect(await inRequest(() => client.getQueryData(['p']))).toBeUndefined()
    await inRequest(() => client.setQueryData(['w'], 'alice'))
    expect(cache.find({ queryKey: ['w'] }), 'a request’s write stays in the request').toBeUndefined()
    expect(await inRequest(() => client.getQueryCache() === cache)).toBe(false)
  })

  it('keeps its config and its subscribers: they see the requests’ events', async () => {
    const onSuccess = vi.fn()
    const queryCache = new CoreQueryCache({ onSuccess })
    const events: string[] = []
    queryCache.subscribe((e) => events.push(e.type))
    const client = new QueryClient({ queryCache })
    await inRequest(() => client.fetchQuery({ queryKey: ['x'], queryFn: async () => 1 }))
    expect(events).toContain('added')
    expect(onSuccess).toHaveBeenCalledTimes(1)
    expect(queryCache.getAll(), 'the instance stays empty').toEqual([])
  })

  it('dev: warns once on a server that a reference to it is not request-scoped', () => {
    const queryCache = new CoreQueryCache()
    new QueryClient({ queryCache, mutationCache: new CoreMutationCache() })
    new QueryClient({ queryCache })
    const said = warnings(/from `@tanstack\/query-core` was passed to a QueryClient/)
    expect(said, 'once per cache').toHaveLength(2)
    expect(said[0]).toMatch(/Import `QueryCache` \/ `MutationCache` from `@pyreon\/query`/)
    new QueryClient({ queryCache: new CoreQueryCache(), shareAcrossRequests: true })
    expect(warnings(/was passed to a QueryClient/), 'a shared client uses it as is: nothing to say').toHaveLength(2)
  })
})

// ─── 3. Clients sharing a cache ──────────────────────────────────────────────

describe('clients sharing one cache', () => {
  it('two request-scoped clients: each request gets one cache, the next request starts empty', async () => {
    const queryCache = new QueryCache()
    const a = new QueryClient({ queryCache })
    const b = new QueryClient({ queryCache })
    const seen = await inRequest(() => {
      b.setQueryData(['w'], 'written-through-b')

      return a.getQueryData(['w'])
    })
    expect(seen).toBe('written-through-b')
    expect(await inRequest(() => b.getQueryData(['w'])), 'the next request starts empty').toBeUndefined()
  })

  it('two shareAcrossRequests clients: one shared cache', async () => {
    const queryCache = new QueryCache()
    const a = new QueryClient({ queryCache, shareAcrossRequests: true })
    const b = new QueryClient({ queryCache, shareAcrossRequests: true })
    await inRequest(() => a.setQueryData(['s'], 'public'))
    expect(await inRequest(() => b.getQueryData(['s']))).toBe('public')
  })

  for (const order of ['scoped first', 'shared first'] as const) {
    it(`a Pyreon cache given to a scoped and a shareAcrossRequests client (${order}) throws`, () => {
      const queryCache = new QueryCache()
      new QueryClient({ queryCache, shareAcrossRequests: order === 'shared first' })
      expect(() => new QueryClient({ queryCache, shareAcrossRequests: order !== 'shared first' })).toThrow(
        /\[Pyreon\] This QueryCache\/MutationCache is already used by a QueryClient with a different `shareAcrossRequests`/,
      )
    })
  }

  it('the shared client stays shared after a scoped client used the same plain cache in a request', async () => {
    const queryCache = new CoreQueryCache()
    const scoped = new QueryClient({ queryCache })
    const shared = new QueryClient({ queryCache, shareAcrossRequests: true })
    await inRequest(() => shared.setQueryData(['s'], 'req1'))
    await inRequest(() => scoped.setQueryData(['x'], 'alice'))
    await inRequest(() => shared.setQueryData(['s2'], 'req3'))
    expect(await inRequest(() => [shared.getQueryData(['s']), shared.getQueryData(['s2'])])).toEqual(['req1', 'req3'])
    expect(await inRequest(() => scoped.getQueryData(['s'])), 'the scoped client never reads it').toBeUndefined()
  })

  it('a shared client’s Pyreon cache stays shared after a plain TanStack client provided in a request used it', async () => {
    const queryCache = new QueryCache()
    const shared = new QueryClient({ queryCache, shareAcrossRequests: true })
    const Page = () => {
      useQuery(() => ({ queryKey: ['me'], queryFn: () => new Promise<string>(() => {}) }))

      return h('i', null)
    }
    // Hooks of a plain client get a per-request copy built from the same cache.
    await renderToString(h(QueryClientProvider, { client: new CoreQueryClient({ queryCache }) }, h(Page, null)))
    await inRequest(() => shared.setQueryData(['s'], 'public'))
    expect(await inRequest(() => shared.getQueryData(['s']))).toBe('public')
    expect(queryCache.find({ queryKey: ['s'] })?.state.data).toBe('public')
  })
})

// ─── 4. Callbacks see only the request's own objects ─────────────────────────

describe('callbacks a request passes in', () => {
  const populated = () => {
    const client = new QueryClient()
    client.setQueryData(['nav'], { items: ['home'] })

    return client
  }

  it('a removeQueries predicate never receives a query of another request or of the instance', async () => {
    const client = populated()
    const seen: unknown[] = []
    await inRequest(() => {
      client.setQueryData(['own'], 'alice')
      client.removeQueries({
        predicate: (q) => {
          seen.push(q.queryKey)
          // A request trying to plant data in what another request reads.
          ;(q.state.data as { items?: string[] } | undefined)?.items?.push('alice-private-link')

          return false
        },
      })
    })
    expect(seen).toEqual([['own']])
    expect(await inRequest(() => client.getQueryData(['nav'])), 'bob').toBeUndefined()
    expect(client.getQueryData(['nav']), 'the instance is untouched').toEqual({ items: ['home'] })
  })

  it('findAll, setQueriesData updaters and shouldDehydrateQuery see only the request’s queries', async () => {
    const client = populated()
    const seen = await inRequest(() => {
      client.setQueryData(['nav', 'own'], 'alice')
      const found = client.getQueryCache().findAll({ predicate: () => true }).map((q) => q.queryKey)
      const updated: unknown[] = []
      client.setQueriesData({ queryKey: ['nav'] }, (old: unknown) => (updated.push(old), old))
      const dehydratedKeys: unknown[] = []
      dehydrate(client, { shouldDehydrateQuery: (q) => (dehydratedKeys.push(q.queryKey), true) })

      return { found, updated, dehydratedKeys }
    })
    expect(seen).toEqual({ found: [['nav', 'own']], updated: ['alice'], dehydratedKeys: [['nav', 'own']] })
    expect(client.getQueryData(['nav'])).toEqual({ items: ['home'] })
  })
})

// ─── 5. Objects created outside a request, used inside one ───────────────────

describe('a QueryObserver created at module scope', () => {
  it('used inside a request: dev mode warns that observers are request objects', async () => {
    const client = new QueryClient()
    const observer = new QueryObserver(client, { queryKey: ['k'], queryFn: async () => 'x' })
    await inRequest(async () => {
      const off = observer.subscribe(() => {})
      off()
    })
    const said = warnings(/created OUTSIDE any server request/)
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/never at module scope/)
  })

  it('a hook’s observer is the request’s own: nothing outside the request reaches it', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
    client.setQueryData(['k'], 'outside')
    const Page = () => {
      const q = useQuery(() => ({ queryKey: ['k'], queryFn: () => new Promise<string>(() => {}) }))

      return h('p', null, () => String(q.data() ?? 'loading'))
    }
    expect(await renderToString(h(QueryClientProvider, { client }, h(Page, null)))).toBe('<p>loading</p>')
    expect(warnings(/created OUTSIDE any server request/)).toEqual([])
  })
})

// ─── 6. Public data for every request ────────────────────────────────────────

describe('public data every request may start from', () => {
  it('a memoised queryFn: each request resolves it from memory, with no network call', async () => {
    let fetches = 0
    let memo: Promise<string> | undefined
    const loadNav = () => (memo ??= Promise.resolve().then(() => (fetches++, 'public-nav')))
    const client = new QueryClient()
    const results = await Promise.all(
      ['alice', 'bob', 'carol'].map(() => inRequest(() => client.fetchQuery({ queryKey: ['nav'], queryFn: loadNav }))),
    )
    expect(results).toEqual(['public-nav', 'public-nav', 'public-nav'])
    expect(fetches).toBe(1)
  })

  it('a second client with shareAcrossRequests, for public data only', async () => {
    const publicClient = new QueryClient({ shareAcrossRequests: true })
    const client = new QueryClient()
    await publicClient.prefetchQuery({ queryKey: ['nav'], queryFn: async () => 'public-nav' })
    const bob = await inRequest(() => ({ pub: publicClient.getQueryData(['nav']), own: client.getQueryData(['nav']) }))
    expect(bob).toEqual({ pub: 'public-nav', own: undefined })
  })

  it('removal outside a request is quiet: it hands no data out', async () => {
    const client = new QueryClient()
    client.removeQueries({ queryKey: ['a'] })
    await client.resetQueries({ queryKey: ['b'] })
    client.clear()
    expect(warnings(/OUTSIDE a request/)).toEqual([])
  })
})

// ─── 7. Defaults ─────────────────────────────────────────────────────────────

describe('query defaults', () => {
  it('set inside a request stay in that request', async () => {
    const client = new QueryClient()
    await inRequest(() => {
      client.setQueryDefaults(['me'], { initialData: 'alice', staleTime: Infinity })
      client.setDefaultOptions({ queries: { initialData: 'alice-default' } })
    })
    expect(await inRequest(() => [client.getQueryDefaults(['me']), client.getDefaultOptions()])).toEqual([{}, {}])
    expect(warnings(/carry data/), 'request-local: nothing shared to report').toEqual([])
  })

  it('data in defaults set outside a request: every request gets it, and dev mode says so once', async () => {
    const client = new QueryClient()
    client.setQueryDefaults(['me'], { initialData: 'shared-initial', staleTime: Infinity })
    for (let i = 0; i < 2; i++) {
      expect(await inRequest(() => client.ensureQueryData({ queryKey: ['me'], queryFn: async () => 'x' }))).toBe(
        'shared-initial',
      )
    }
    const said = warnings(/query defaults that carry data/)
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/shared configuration/)
  })

  it('placeholderData in defaultOptions is reported too', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { placeholderData: 'p' } } })
    await inRequest(() => client.getQueryData(['x']))
    expect(warnings(/query defaults that carry data/)).toHaveLength(1)
  })
})
