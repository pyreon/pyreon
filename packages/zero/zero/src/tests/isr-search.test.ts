/**
 * The page cache and the query of an address: a stored page is rendered from
 * exactly what its key says, equal searches are one page, and parameters the
 * `search` does not know make no page of their own.
 */
import { h } from '@pyreon/core'
import { defineSearch, lazySearch, type RouteRecord, RouterView, useLoaderData, useRoute, useSearch } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { createISRHandler, createMemoryStore, type ISRCacheEntry, type ISRStore } from '../isr'
import type { ISRConfig } from '../types'

const listSearch = (raw: Record<string, string>) => ({
  page: /^0*[1-9]\d*$/.test(raw.page ?? '') ? Number(raw.page) : 1,
  q: (raw.q ?? '').trim(),
})

const tokenSearch = {
  '~standard': {
    version: 1 as const,
    vendor: 'test',
    validate: (raw: unknown) => {
      const { token } = raw as Record<string, string>

      return token ? { value: { token } } : { issues: [{ message: 'required', path: ['token'] }] }
    },
  },
}

const loader = vi.fn(({ search }: { search: { page: number; q: string } }) => `rows ${search.page} ${search.q}`)

/** Shows all it can read of the address: checked, raw, and what its loader made of it. */
function List() {
  const search = useSearch()
  const route = useRoute()
  const rows = useLoaderData<string>()

  return h('p', null, () => `[${JSON.stringify(search())}|${JSON.stringify(route().query)}|${rows()}]`)
}

const Layout = () => h('main', null, h(RouterView, null))

const routes = (): RouteRecord[] => [
  {
    path: '/',
    component: Layout,
    notFoundComponent: () => h('p', null, 'NOT FOUND'),
    children: [
      { path: 'list', component: List, search: defineSearch(listSearch), loader: loader as never },
      { path: 'lazy', component: List, search: lazySearch(() => Promise.resolve(listSearch)), loader: loader as never },
      { path: 'plain', component: List },
      { path: 'reset', component: List, search: defineSearch(tokenSearch) },
      { path: 'team', component: List, search: defineSearch(tokenSearch), beforeEnter: () => true },
    ],
  },
]

type Handler = (req: Request) => Promise<Response>
type Isr = Omit<ISRConfig, 'revalidate'> & { revalidate?: number }

const TOPOLOGIES: Array<[string, (isr?: Isr) => Handler]> = [
  ["mode: 'isr'", (isr) => createServer({ routes: routes(), config: { mode: 'isr', isr: { revalidate: 60, ...isr } } })],
  [
    "one route's renderMode",
    (isr) => createServer({ routes: routes(), config: { mode: 'ssr', isr: { revalidate: 60, ...isr }, routeRules: { '/**': { renderMode: 'isr' } } } }),
  ],
  [
    'under a base',
    (isr) => {
      const server = createServer({ routes: routes(), config: { mode: 'isr', base: '/app/', isr: { revalidate: 60, ...isr } } })

      return (req) => server(new Request(req.url.replace('http://x/', 'http://x/app/'), { headers: req.headers }))
    },
  ],
  ['createISRHandler(createHandler())', (isr) => createISRHandler(createHandler({ App: Layout, routes: routes() }), { revalidate: 60, ...isr })],
  [
    'createISRHandler(createHandler()), streamed',
    (isr) => createISRHandler(createHandler({ App: Layout, routes: routes(), mode: 'stream' }), { revalidate: 60, ...isr }),
  ],
]

async function get(handler: Handler, url: string, headers?: Record<string, string>) {
  const res = await handler(new Request(`http://x${url}`, headers ? { headers } : {}))
  const html = await res.text()
  const text = html.replaceAll('&quot;', '"').replaceAll('&amp;', '&')

  return {
    status: res.status,
    cache: res.headers.get('x-isr-cache'),
    shown: /\[(.*)\]/.exec(text)?.[1]?.replace(/<!--.*?-->/g, ''),
    states: /<meta name="pyreon-query" content="([^"]*)">/.exec(html)?.[1],
  }
}

beforeEach(() => {
  loader.mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe.each(TOPOLOGIES)('a route with a search, %s', (_, make) => {
  it('never answers one search with the page of another', async () => {
    const server = make()

    expect((await get(server, '/list')).shown).toBe('{"page":1,"q":""}|{}|rows 1 ')
    expect((await get(server, '/list?page=2')).shown).toBe('{"page":2,"q":""}|{"page":"2"}|rows 2 ')
    expect((await get(server, '/list?page=2&q=tea')).shown).toBe('{"page":2,"q":"tea"}|{"page":"2","q":"tea"}|rows 2 tea')
    expect((await get(server, '/list')).shown).toBe('{"page":1,"q":""}|{}|rows 1 ')
  })

  it.each([
    ['/list', ['/list?utm_source=x', '/list?page=1', '/list?page=<b>', '/list?q=&page=0', '/list?__proto__=1'], ''],
    ['/list?page=3', ['/list?page=003', '/list?fbclid=1&page=3', '/list?page=3&page=9&q=%20'], '?page=3'],
    ['/lazy?page=3&q=a', ['/lazy?q=a&page=3', '/lazy?q=%20a&page=03'], '?page=3&amp;q=a'],
  ])('answers equal searches with one page: %s', async (first, same, states) => {
    // Whichever address comes first: the stored page is the same one.
    for (const order of [[first, ...same], [...same, first]]) {
      const server = make()
      loader.mockClear()
      const pages = []
      for (const url of order) pages.push(await get(server, url))

      expect(pages.map((page) => page.cache)).toEqual(['MISS', ...same.map(() => 'HIT')])
      expect(new Set(pages.map((page) => page.shown)).size).toBe(1)
      expect(new Set(pages.map((page) => page.states))).toEqual(new Set([states]))
      expect(loader).toHaveBeenCalledTimes(1)
    }
  })

  it('stores nothing for an address its search refuses, and nothing that is too long', async () => {
    const server = make()
    for (const url of ['/reset', '/reset?x=1']) {
      expect(await get(server, url)).toMatchObject({ status: 404, cache: 'BYPASS' })
      expect((await get(server, url)).cache).toBe('BYPASS')
    }
    const long = `/list?q=${'x'.repeat(600)}`
    const many = `/list?${Array.from({ length: 33 }, (_v, i) => `a${i}=1`).join('&')}`
    for (const url of [long, many]) {
      expect((await get(server, url)).cache).toBe('BYPASS')
      expect(await get(server, url)).toMatchObject({ status: 200, cache: 'BYPASS', states: undefined })
    }

    expect((await get(server, '/reset?token=t')).cache).toBe('MISS')
    expect((await get(server, '/reset?token=t&x=1')).cache).toBe('HIT')
  })

  it('renders a guarded page for every request, also when its search refuses the bare path', async () => {
    const server = make()

    for (let i = 0; i < 2; i++) {
      expect(await get(server, '/team?token=t')).toMatchObject({ status: 200, cache: 'BYPASS', shown: '{"token":"t"}|{"token":"t"}|undefined' })
    }
  })

  it('renders the page again at the query of its key', async () => {
    vi.useFakeTimers()
    try {
      const server = make({ revalidate: 1 })
      await get(server, '/list?page=2')
      vi.advanceTimersByTime(2000)
      // A stale page is served, and this visitor's address starts its new render.
      expect((await get(server, '/list?page=02&q=%20&ref=x')).cache).toBe('STALE')
      vi.useRealTimers()
      await vi.waitFor(async () => expect((await get(server, '/list?page=2')).cache).toBe('HIT'))

      expect(loader).toHaveBeenCalledTimes(2)
      expect(await get(server, '/list?page=2')).toMatchObject({ shown: '{"page":2,"q":""}|{"page":"2"}|rows 2 ', states: '?page=2' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps apart what an own key keeps apart, and shows no other parameter', async () => {
    const server = make({ cacheKey: (req) => `${new URL(req.url).pathname} ${req.headers.get('x-shop')}` })
    const at = (url: string, shop: string) => get(server, url, { 'x-shop': shop })

    expect((await at('/list?page=2', 'a')).cache).toBe('MISS')
    expect((await at('/list?page=2&utm=1', 'a')).cache).toBe('HIT')
    expect((await at('/list?page=2', 'b')).cache).toBe('MISS')
    expect((await at('/list?page=3', 'a')).cache).toBe('MISS')
    // A route without a `search`: what the key ignores is not rendered.
    expect(await at('/plain?page=2', 'a')).toMatchObject({ cache: 'MISS', shown: '{}|{}|undefined', states: '' })
    expect((await at('/plain?page=9', 'a')).cache).toBe('HIT')
  })

  it("shows nothing of the query under 'path-only', but what a search reads", async () => {
    const server = make({ cacheKey: 'path-only' })

    expect(await get(server, '/plain?page=2')).toMatchObject({ cache: 'MISS', shown: '{}|{}|undefined', states: '' })
    expect((await get(server, '/plain')).cache).toBe('HIT')
    expect((await get(server, '/list?page=2&utm=1')).shown).toContain('rows 2')
    expect((await get(server, '/list?page=3')).shown).toContain('rows 3')
  })
})

/** A store that says what it holds. */
function store(extra: Partial<ISRStore> = {}) {
  const held = new Map<string, ISRCacheEntry>()
  const cache: ISRStore = {
    get: (key) => held.get(key),
    set: (key, entry) => void held.set(key, entry),
    delete: (key) => void held.delete(key),
    ...extra,
  }

  return { held, cache }
}

describe('how many pages of an address with a query are stored', () => {
  it.each(['/list?page=', '/plain?x='])('at most a fifth of maxEntries, the least used out first: %s', async (url) => {
    const { held, cache } = store()
    const server = createServer({ routes: routes(), config: { mode: 'isr', isr: { revalidate: 60, maxEntries: 25, store: cache } } })
    await get(server, '/list')
    await get(server, '/plain')
    for (let i = 2; i <= 6; i++) await get(server, `${url}${i}`)
    // Used again, so it stays when the invented ones come.
    expect((await get(server, `${url}2`)).cache).toBe('HIT')
    for (let i = 7; i <= 40; i++) {
      await get(server, `${url}${i}`)
      expect((await get(server, `${url}2`)).cache).toBe('HIT')
    }

    expect(held.size).toBe(2 + 5)
    expect([...held.keys()]).toEqual(expect.arrayContaining(['/list', '/plain', `${url}2`, `${url}40`]))
  })

  it('also when a page is pushed out while it renders again', async () => {
    let now = 1000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const { held, cache } = store()
    const server = createServer({ routes: routes(), config: { mode: 'isr', isr: { revalidate: 1, maxEntries: 10, store: cache } } })
    for (let i = 2; i <= 12; i++) {
      await get(server, `/list?page=${i}`)
      now += 5000
      loader.mockClear()
      let finish = () => {}
      loader.mockImplementationOnce((() => new Promise((resolve) => (finish = () => resolve('again')))) as never)
      expect((await get(server, `/list?page=${i}`)).cache).toBe('STALE')
      await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(1))
      // Two others take the places of a store for two while it renders.
      await get(server, `/list?q=a${i}`)
      await get(server, `/list?q=b${i}`)
      finish()

      await vi.waitFor(() => expect(held.get(`/list?page=${i}`)?.html).toContain('again'))
      await vi.waitFor(() => expect(held.size).toBe(2))
    }
  })

  it('also when the store is slow and many pages are written at once', async () => {
    const { held, cache } = store()
    const set = cache.set
    // The first write lands last.
    let wait = 40
    cache.set = async (key, entry) => {
      await new Promise((resolve) => setTimeout(resolve, (wait -= 5)))
      await set(key, entry)
    }
    const server = createServer({ routes: routes(), config: { mode: 'isr', isr: { revalidate: 60, maxEntries: 10, store: cache } } })
    await Promise.all([2, 3, 4, 5, 6, 7].map((i) => get(server, `/list?page=${i}`)))

    await vi.waitFor(() => expect(held.size).toBe(2))
  })

  it('leaves the pages without a query in the memory store', async () => {
    const memory = createMemoryStore({ maxEntries: 10 })
    const server = createServer({ routes: routes(), config: { mode: 'isr', isr: { revalidate: 60, maxEntries: 10, store: memory } } })
    await get(server, '/list')
    for (let i = 1; i <= 50; i++) await get(server, `/list?q=${i}`)

    expect((await get(server, '/list')).cache).toBe('HIT')
  })

  it('stores no more of them in a store that cannot delete', async () => {
    const { held, cache } = store()
    delete cache.delete
    const server = createServer({ routes: routes(), config: { mode: 'isr', isr: { revalidate: 60, maxEntries: 10, store: cache } } })
    // Together: each finds room when it starts to render.
    const pages = await Promise.all([2, 3, 4, 5, 6, 7, 8, 9].map((i) => get(server, `/list?page=${i}`)))
    pages.forEach(({ shown }, i) => expect(shown).toContain(`rows ${i + 2}`))

    expect([...held.keys()]).toEqual(['/list?page=2', '/list?page=3'])
    expect((await get(server, '/list?page=2')).cache).toBe('HIT')
    expect((await get(server, '/list?page=9')).cache).toBe('BYPASS')
  })
})

describe('a purge finds a page the way it was stored', () => {
  const PURGED = { dropped: true }
  const isr = (options: Isr = {}) => createISRHandler(createHandler({ App: Layout, routes: routes() }), { revalidate: 60, ...options })
  /** The app's own key: one per path, with or without a query. */
  const byPath = (req: Request) => `shop:${new URL(req.url).pathname}`
  /** Pages stored in one millisecond with a purge count as older than it. */
  const nextMillisecond = () => new Promise((resolve) => setTimeout(resolve, 2))

  it.each([
    ['/list', '/list'],
    ['/list?page=2', '/list?page=2'],
    ['/list?page=1', '/list?page=1'],
    ['/list', '/list?page=1&utm_source=x'],
    ['/list?page=2&utm_source=x', '/list?page=2&utm_source=y'],
    ['/lazy?page=2', '/lazy?page=02'],
    ['/list?page=2', 'https://shop.example/list?page=2#rows'],
    ['/list?q=caf%C3%A9', '/list?q=café'],
    ['/plain?page=1', '/plain?page=1'],
  ])('visited at %s, purged at %s', async (visited, purged) => {
    const server = isr()
    await get(server, visited)
    expect((await get(server, visited)).cache).toBe('HIT')

    expect(await server.revalidateNow(purged)).toEqual(PURGED)
    expect((await get(server, visited)).cache).toBe('MISS')
  })

  it.each([
    ['/list', '//list'],
    ['/list', '/%6cist'],
    ['/list', '/list/'],
    ['/list/', '/list'],
    ['/list/?page=2', '/list?page=2&utm_source=x'],
    ['/posts/caf%C3%A9', '/posts/caf%c3%a9'],
    ['/posts/a@b', '/posts/a%40b'],
    ['/posts/a%40b', '/posts/a@b'],
    ['/posts/[a|b]', '/posts/%5Ba%7Cb%5D'],
    ['/posts/%5Ba%7Cb%5D', '/posts/[a|b]'],
    ["/posts/(it's)", '/posts/%28it%27s%29'],
    ['/posts/%28it%27s%29', "/posts/(it's)"],
    ['/', '/'],
  ])('visited at %s, purged at another spelling of the path: %s', async (visited, purged) => {
    const page = (path: string): RouteRecord => ({ path, component: List })
    const server = createServer({ routes: [page('/'), ...routes()[0]!.children!.map((r) => ({ ...r, path: `/${r.path}` })), page('/posts/:id')], config: { mode: 'isr' } })
    await get(server, visited)
    expect((await get(server, visited)).cache).toBe('HIT')

    expect(await server.revalidateNow(purged)).toEqual(PURGED)
    expect((await get(server, visited)).cache).toBe('MISS')
  })

  it('drops that one page, not the others of the path', async () => {
    const server = isr()
    for (const url of ['/list', '/list?page=2', '/plain', '/plain?page=2']) await get(server, url)

    expect(await server.revalidateNow('/list')).toEqual(PURGED)
    expect(await server.revalidateNow('/plain')).toEqual(PURGED)
    expect((await get(server, '/list?page=2')).cache).toBe('HIT')
    expect((await get(server, '/plain?page=2')).cache).toBe('HIT')
  })

  it('takes the address with the base of the app', async () => {
    const server = createServer({ routes: routes(), config: { mode: 'isr', base: '/app/', isr: { revalidate: 60 } } })
    await get(server, '/app/list?page=2')

    expect(await server.revalidateNow('/list?page=2')).toEqual({ dropped: false })
    expect(await server.revalidateNow('/app/list?page=2&ref=x')).toEqual(PURGED)
    expect((await get(server, '/app/list?page=2')).cache).toBe('MISS')
  })

  it('finds nothing for an address its search refuses, and says what is no address', async () => {
    const server = isr()

    expect(await server.revalidateNow('/reset')).toEqual({ dropped: false })
    expect(await server.revalidateNow('list')).toEqual({ dropped: false, problem: expect.stringContaining('It got "list"') })
  })

  it('drops every page under a key of the app, also those another server stored', async () => {
    const { held, cache } = store()
    const [one, other] = [isr({ store: cache, cacheKey: byPath }), isr({ store: cache, cacheKey: byPath })]
    for (const url of ['/list', '/list?page=2', '/list?page=3', '/lazy?page=2']) await get(one, url)
    await nextMillisecond()

    expect(await other.revalidateNow('shop:/list')).toEqual(PURGED)
    expect((await get(one, '/list')).cache).toBe('MISS')
    expect((await get(one, '/list?page=2')).cache).toBe('MISS')
    expect((await get(other, '/list?page=3')).cache).toBe('MISS')
    expect((await get(other, '/lazy?page=2')).cache).toBe('HIT')

    await nextMillisecond()
    await get(one, '/list?page=4')
    expect((await get(one, '/list?page=4')).cache).toBe('HIT')
    // What a server knows leaves the store as well.
    expect(await one.revalidateNow('shop:/list')).toEqual(PURGED)
    expect([...held.keys()].filter((key) => key.includes('page='))).toEqual(['shop:/lazy\n?page=2'])
  })

  it('covers a render that another server began before the purge', async () => {
    const { cache } = store()
    const [one, other] = [isr({ store: cache, cacheKey: byPath }), isr({ store: cache, cacheKey: byPath })]
    let finish = () => {}
    loader.mockImplementationOnce((() => new Promise((resolve) => (finish = () => resolve('old rows')))) as never)
    const visit = get(one, '/list?page=2')
    await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(1))
    await other.revalidateNow('shop:/list')
    await nextMillisecond()
    finish()

    expect((await visit).shown).toContain('old rows')
    for (const server of [other, one]) expect((await get(server, '/list?page=2')).shown).toContain('rows 2')
  })

  it('says what to give for a page under a key of the app, when it got the address', async () => {
    const server = isr({ cacheKey: byPath })
    await get(server, '/plain')

    expect(await server.revalidateNow('/plain')).toEqual({ dropped: false, problem: expect.stringMatching(/"shop:\/plain".*revalidateTag/s) })
    expect(await server.revalidateNow('shop:/plain')).toEqual(PURGED)
    // Nothing stored under a key is no mistake, also when the key is a path or looks like one.
    expect(await server.revalidateNow('shop:/plain')).toEqual({ dropped: false })
    expect(await server.revalidateNow('/plain')).toEqual({ dropped: false })
    // The key the docs show for a value of the visitor.
    const perCountry = isr({ cacheKey: (req) => `${new URL(req.url).pathname} ${req.headers.get('x-country') ?? ''}` })
    await get(perCountry, '/plain', { 'x-country': 'CZ' })
    expect(await perCountry.revalidateNow('/plain DE')).toEqual({ dropped: false })
    expect(await perCountry.revalidateNow('/plain CZ')).toEqual(PURGED)
    // A key that cannot be had without the visitor says nothing.
    for (const cacheKey of [() => Promise.reject(new Error('no country')), () => { throw new Error('no country') }]) {
      expect(await isr({ cacheKey: cacheKey as never }).revalidateNow('/plain')).toEqual({ dropped: false })
    }
    expect(await isr({ cacheKey: (req) => new URL(req.url).pathname }).revalidateNow('/plain')).toEqual({ dropped: false })
  })

  it('covers a render in progress of a page under a key of the app', async () => {
    let finish = () => {}
    loader.mockImplementationOnce((() => new Promise((resolve) => (finish = () => resolve('old rows')))) as never)
    const server = isr({ cacheKey: byPath })
    const visit = get(server, '/list?page=2')
    await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(1))
    const purging = server.revalidateNow('shop:/list')
    await nextMillisecond()
    finish()

    expect((await visit).shown).toContain('old rows')
    await purging
    expect(await get(server, '/list?page=2')).toMatchObject({ cache: 'MISS', shown: '{"page":2,"q":""}|{"page":"2"}|rows 2 ' })
  })

  it('rejects when the store does not take the time of the purge', async () => {
    const { held, cache } = store()
    cache.set = (key, entry) => {
      if (key.endsWith('\n')) throw new Error('store is down')
      held.set(key, entry)
    }
    const server = isr({ store: cache, cacheKey: byPath })
    await get(server, '/list')

    await expect(server.revalidateNow('shop:/list')).rejects.toThrow('store is down')
    expect(held.size).toBe(0)
  })

  it('ends the pages with a query under a key of the app in a store without `delete`', async () => {
    const { cache } = store()
    delete cache.delete
    const server = isr({ store: cache, cacheKey: byPath })
    await get(server, '/list?page=2')
    await nextMillisecond()

    expect(await server.revalidateNow('shop:/list')).toEqual(PURGED)
    expect((await get(server, '/list?page=2')).cache).toBe('MISS')
  })

  it.each(['/list?page=2', '/plain'])('stores nothing under a key with a line break, which parts key and query: %s', async (url) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { held, cache } = store()
    const server = isr({ store: cache, cacheKey: () => 'shop\n?page=2' })

    for (let i = 0; i < 2; i++) expect((await get(server, url)).cache).toBe('BYPASS')
    expect(held.size).toBe(0)
    expect(error.mock.calls).toEqual([[expect.stringContaining('A key from `cacheKey` has a line break')]])
    expect(await server.revalidateNow('shop\n?page=2')).toEqual({ dropped: false, problem: expect.stringContaining('has a line break') })
  })

  it.each([
    ['undefined', () => undefined],
    ['a promise', () => Promise.reject(new Error('of nobody'))],
  ])('stores nothing under a key that is %s, and says so once', async (got, cacheKey) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { held, cache } = store()
    const server = isr({ store: cache, cacheKey: cacheKey as never })

    for (let i = 0; i < 2; i++) expect(await get(server, '/list?page=2')).toMatchObject({ status: 200, cache: 'BYPASS' })
    expect(held.size).toBe(0)
    expect(error.mock.calls).toEqual([[expect.stringContaining(`returned ${got}`)]])
  })
})

describe('a visitor with credentials, under a key of the URL', () => {
  const visitor = { cookie: 'a=1' }

  it('gets the page of their own query, which is not stored', async () => {
    const { held, cache } = store()
    const server = createServer({ routes: routes(), config: { mode: 'isr', isr: { cacheKey: 'path-only', store: cache } } })

    expect(await get(server, '/plain?page=3', visitor)).toMatchObject({ cache: 'BYPASS', shown: expect.stringContaining('{"page":"3"}'), states: undefined })
    expect(held.size).toBe(0)
    await get(server, '/plain')
    expect((await get(server, '/plain?page=3', visitor)).cache).toBe('HIT')
  })

  it('lets the store render a page of its own that says it is the same for everyone', async () => {
    const { held, cache } = store()
    const pages = createHandler({ App: Layout, routes: routes() })
    const everyone = async (req: Request) => {
      const page = await pages(req)
      page.headers.set('cache-control', 'public')

      return page
    }
    const server = createISRHandler(everyone, { cacheKey: 'path-only', store: cache, revalidate: 60 })

    expect((await get(server, '/plain?page=3', visitor)).shown).toContain('{"page":"3"}')
    await vi.waitFor(() => expect([...held.keys()]).toEqual(['/plain']))
    expect(await get(server, '/plain?page=4', visitor)).toMatchObject({ cache: 'HIT', shown: '{}|{}|undefined', states: '' })
  })
})
