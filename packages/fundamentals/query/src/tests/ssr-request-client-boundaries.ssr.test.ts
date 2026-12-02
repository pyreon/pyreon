// @vitest-environment node
//
// The edges of request scoping (#4998): what must never carry one visitor's
// data to another even though it is not a method call inside a request.
//
// 1. The seed store (`prefetchForEveryRequest`) is shared on purpose, so it
//    must never be fed request data, nor data already cached anywhere.
// 2. `dehydrate` outside a request (after the render returned) must not
//    serialise what other code wrote to the shared client.
// 3. A cache captured at module scope (`getQueryCache()`) is request-scoped:
//    the default caches are Pyreon's, and a plain TanStack cache is adopted.
// 4. Objects created outside a request and used inside one: dev mode says so.
// 5. Seeds can be retracted, and a failed refresh is reported.
// 7. Defaults are shared configuration: request-local when set inside a
//    request; data in shared defaults is reported in dev.
import { h } from '@pyreon/core'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { MutationCache as CoreMutationCache, QueryCache as CoreQueryCache, QueryObserver } from '@tanstack/query-core'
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

// ─── 1. The seed store is never fed request data or cached data ──────────────

describe('prefetchForEveryRequest seeds only what its own queryFn returns, outside any request', () => {
  it('inside a request it throws a [Pyreon] error (production too) and seeds nothing', async () => {
    const client = new QueryClient()
    const call = inRequest(() =>
      client.prefetchForEveryRequest({ queryKey: ['me'], queryFn: async () => 'alice-secret' }),
    )
    await expect(call).rejects.toThrow(/\[Pyreon\] prefetchForEveryRequest\(\) was called inside a server request/)
    await expect(call).rejects.toThrow(/outside any request.*`prefetchQuery`/)
    const bob = await inRequest(() => ({ data: client.getQueryData(['me']), state: dehydrated(client) }))
    expect(bob).toEqual({ data: undefined, state: [] })
    expect(client.getQueryData(['me']), 'nor the shared instance').toBeUndefined()
  })

  it('fresh data the shared instance already holds under the key is never seeded: the queryFn runs', async () => {
    const client = new QueryClient()
    // An API route or preview handler wrote one visitor's version first.
    client.setQueryData(['site-config'], { theme: 'x', draftOf: 'alice-editor' })
    let runs = 0
    await client.prefetchForEveryRequest({
      queryKey: ['site-config'],
      queryFn: async () => {
        runs++

        return { theme: 'x' }
      },
      staleTime: 60_000,
    })
    expect(runs).toBe(1)
    expect(await inRequest(() => client.getQueryData(['site-config']))).toEqual({ theme: 'x' })
  })

  it('initialData from shared defaults is never seeded: the queryFn runs', async () => {
    const client = new QueryClient()
    client.setQueryDefaults(['cfg'], { initialData: 'alice-initial', staleTime: Infinity })
    await client.prefetchForEveryRequest({ queryKey: ['cfg'], queryFn: async () => 'public' })
    expect(await inRequest(() => client.getQueryData(['cfg']))).toBe('public')
  })

  it('bob never sees what alice’s request cached under the key it tried to seed', async () => {
    const client = new QueryClient()
    await inRequest(async () => {
      // Preview mode: alice's draft under the public key, then a seed attempt.
      client.setQueryData(['site-config'], { theme: 'x', draftOf: 'alice-editor' })
      const seeding = client.prefetchForEveryRequest({
        queryKey: ['site-config'],
        queryFn: async () => ({ theme: 'x' }),
        staleTime: 60_000,
      })
      await seeding.catch(() => {})
    })
    expect(await inRequest(() => client.getQueryData(['site-config']))).toBeUndefined()
  })
})

// ─── 2. dehydrate outside a request ──────────────────────────────────────────

describe('dehydrate on a server outside a request', () => {
  it('returns only seeded data, never what an API route wrote, and says how to dehydrate a page', async () => {
    const client = new QueryClient()
    await client.prefetchForEveryRequest({ queryKey: ['posts'], queryFn: async () => ['public-post'] })
    await client.fetchQuery({ queryKey: ['me'], queryFn: async () => 'alice-secret' })
    expect(dehydrated(client)).toEqual([['["posts"]', ['public-post']]])
    expect(dehydrated(client), 'twice: the same').toEqual([['["posts"]', ['public-post']]])
    const said = warnings(/dehydrate\(client\) ran on the server OUTSIDE a request/)
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/runWithRequestContext/)
  })

  it('applies serializeData (options, then the client’s dehydrate defaults) to the seeded data', async () => {
    const client = new QueryClient({ defaultOptions: { dehydrate: { serializeData: (d: unknown) => `default:${String(d)}` } } })
    await client.prefetchForEveryRequest({ queryKey: ['p'], queryFn: async () => 'public' })
    expect(dehydrated(client)).toEqual([['["p"]', 'default:public']])
    const own = dehydrate(client, { serializeData: (d: unknown) => `own:${String(d)}` })
    expect(own.queries.map((q) => q.state.data)).toEqual(['own:public'])
  })

  it('hands out a copy: changing the dehydrated state never changes the seed', async () => {
    const client = new QueryClient()
    await client.prefetchForEveryRequest({ queryKey: ['cfg'], queryFn: async () => ({ banners: [] as string[] }) })
    ;(dehydrate(client).queries[0]!.state.data as { banners: string[] }).banners.push('alice')
    expect(await inRequest(() => client.getQueryData(['cfg']))).toEqual({ banners: [] })
  })

  it('the documented recipe: render and dehydrate inside ONE runWithRequestContext, per visitor', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
    await client.prefetchForEveryRequest({ queryKey: ['posts'], queryFn: async () => 'public-post' })
    const Page = () => {
      const posts = useQuery(() => ({ queryKey: ['posts'], queryFn: async () => 'refetched' }))
      const me = useQuery(() => ({ queryKey: ['me'], queryFn: () => new Promise<string>(() => {}) }))

      return h('p', null, () => `${String(posts.data())}|${String(me.data())}`)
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
    expect(bob.html).toBe('<p>public-post|secret-of-bob</p>')
    expect(bob.state).toEqual([
      ['["me"]', 'secret-of-bob'],
      ['["posts"]', 'public-post'],
    ])
    expect(warnings(/dehydrate\(client\)/)).toEqual([])
  })

  it('a shareAcrossRequests client keeps TanStack’s behaviour', async () => {
    const client = new QueryClient({ shareAcrossRequests: true })
    client.setQueryData(['catalog'], 'public')
    expect(dehydrated(client)).toEqual([['["catalog"]', 'public']])
  })
})

// ─── 3. A cache captured at module scope is request-scoped ───────────────────

const captured = [
  ['the default caches', () => new QueryClient()],
  ['Pyreon caches', () => new QueryClient({ queryCache: new QueryCache(), mutationCache: new MutationCache() })],
  [
    'plain @tanstack/query-core caches (adopted)',
    () => new QueryClient({ queryCache: new CoreQueryCache(), mutationCache: new CoreMutationCache() }),
  ],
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

  it('an adopted TanStack cache keeps its subscribers: they see the requests’ events', async () => {
    const queryCache = new CoreQueryCache()
    const events: string[] = []
    queryCache.subscribe((e) => events.push(e.type))
    const client = new QueryClient({ queryCache })
    await inRequest(() => client.setQueryData(['x'], 1))
    expect(events).toContain('added')
    expect(queryCache.getAll(), 'the instance stays empty').toEqual([])
  })
})

// ─── 4. Objects created outside a request, used inside one ───────────────────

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

// ─── 5. Retracting a seed; a failed refresh ──────────────────────────────────

describe('the seed store: retraction and failed refreshes', () => {
  const seeded = async () => {
    const client = new QueryClient()
    for (const k of ['a', 'b', 'c']) {
      await client.prefetchForEveryRequest({ queryKey: [k], queryFn: async () => k.toUpperCase() })
    }

    return client
  }
  const read = (client: QueryClient) => inRequest(() => ['a', 'b', 'c'].map((k) => client.getQueryData([k])))

  it('removeQueries outside a request drops the matching seed', async () => {
    const client = await seeded()
    client.removeQueries({ queryKey: ['a'] })
    expect(await read(client)).toEqual([undefined, 'B', 'C'])
  })

  it('resetQueries outside a request drops the matching seed', async () => {
    const client = await seeded()
    await client.resetQueries({ queryKey: ['b'] })
    expect(await read(client)).toEqual(['A', undefined, 'C'])
  })

  it('clear outside a request drops every seed', async () => {
    const client = await seeded()
    client.clear()
    expect(await read(client)).toEqual([undefined, undefined, undefined])
  })

  it('removal is quiet: it hands no data out, so it is not reported as outside-a-request use', async () => {
    const client = await seeded()
    client.removeQueries({ queryKey: ['a'] })
    await client.resetQueries({ queryKey: ['b'] })
    client.clear()
    expect(warnings(/OUTSIDE a request/)).toEqual([])
  })

  it('a failed refresh rejects, keeps the previous seed, and dev mode says since when and how to drop it', async () => {
    const client = await seeded()
    const refresh = client.prefetchForEveryRequest({
      queryKey: ['a'],
      queryFn: async () => {
        throw new Error('upstream down')
      },
    })
    await expect(refresh).rejects.toThrow('upstream down')
    expect(await read(client)).toEqual(['A', 'B', 'C'])
    const said = warnings(/prefetchForEveryRequest\(\["a"\]\) failed/)
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/removeQueries/)
  })

  it('a first seed that fails rejects and seeds nothing', async () => {
    const client = new QueryClient()
    const first = client.prefetchForEveryRequest({
      queryKey: ['x'],
      queryFn: async () => {
        throw new Error('upstream down')
      },
    })
    await expect(first).rejects.toThrow('upstream down')
    expect(await inRequest(() => client.getQueryData(['x']))).toBeUndefined()
    expect(warnings(/failed; every request keeps/), 'nothing kept, nothing to report').toEqual([])
  })

  it('resetQueries inside a request applies to that request only: the next one starts from the seed', async () => {
    const client = await seeded()
    await inRequest(() => client.resetQueries({ queryKey: ['a'] }))
    expect(await read(client)).toEqual(['A', 'B', 'C'])
  })

  it('removal on a client with no seed is an ordinary removal', async () => {
    const client = new QueryClient()
    client.setQueryData(['a'], 1)
    client.removeQueries({ queryKey: ['a'] })
    expect(client.getQueryData(['a'])).toBeUndefined()
  })

  it('mount() on a server (a request reader exists) keeps the seed', async () => {
    const client = await seeded()
    client.mount()
    try {
      expect(await read(client)).toEqual(['A', 'B', 'C'])
    } finally {
      client.unmount()
    }
  })

  it('two clients sharing one cache: each request still gets one cache, and the seed of the first client used', async () => {
    const queryCache = new QueryCache()
    const a = new QueryClient({ queryCache })
    const b = new QueryClient({ queryCache })
    await a.prefetchForEveryRequest({ queryKey: ['s'], queryFn: async () => 'from-a' })
    const seen = await inRequest(() => {
      const seededForA = a.getQueryData(['s'])
      b.setQueryData(['w'], 'written-through-b')

      return [a.getQueryData(['w']), seededForA, b.getQueryData(['s'])]
    })
    expect(seen).toEqual(['written-through-b', 'from-a', 'from-a'])
    expect(await inRequest(() => b.getQueryData(['w'])), 'the next request starts empty').toBeUndefined()
  })

  it('a refresh always runs the queryFn, even while the seed is fresh', async () => {
    const client = new QueryClient()
    let n = 0
    const options = { queryKey: ['n'], queryFn: async () => ++n, staleTime: Infinity }
    await client.prefetchForEveryRequest(options)
    await client.prefetchForEveryRequest(options)
    expect(await inRequest(() => client.getQueryData(['n']))).toBe(2)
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
