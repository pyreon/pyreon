/**
 * A function may stand between the page cache and the handler that renders: it
 * can copy the request, queue it, or build a request of its own. The cache
 * keeps a page only when a handler answered for it, and said that the page is
 * the same for every visitor.
 */
import { h, Suspense } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { RouterView } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { createHandler, currentRequest, keepCacheFront } from '@pyreon/server'
import { compressionMiddleware } from '../compression'
import { createServer } from '../entry-server'
import { createISRHandler, type ISRCacheEntry, type ISRStore } from '../isr'

type Handler = (req: Request) => Promise<Response>

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const visitor = () => currentRequest()?.headers.get('x-visitor') ?? 'nobody'
const show = (text: () => string) => () => h('p', null, `[${text()}]`)

const later = (text: () => string) => () =>
  h(
    Suspense,
    { fallback: h('i', null, 'wait') },
    h((async () => {
      await sleep(1)

      return h('p', null, `[${text()}]`)
    }) as never, null),
  )

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: every address it asks for has a route
const routes = (): RouteRecord[] => [
  { path: '/mine/early/:id', component: show(visitor) },
  { path: '/mine/late/:id', component: later(visitor) },
  { path: '/all/early/:id', component: show(() => 'same') },
  { path: '/all/late/:id', component: later(() => 'same') },
]

const App = () => h('main', null, h(RouterView, null))
/** What the app says about its pages: nothing here keeps a page out of a cache but the page itself. */
const shared: Middleware = (ctx) => ctx.headers.set('Cache-Control', 'public, max-age=60')

const ENTRIES: Array<[string, (middleware?: Middleware[]) => Handler]> = [
  ['createHandler, string', (middleware = [shared]) => createHandler({ App, routes: routes(), mode: 'string', middleware })],
  ['createHandler, stream', (middleware = [shared]) => createHandler({ App, routes: routes(), mode: 'stream', middleware })],
  ['createServer, string', (middleware = [shared]) => createServer({ routes: routes(), middleware, config: { mode: 'ssr', ssr: { mode: 'string' } } })],
  ['createServer, stream', (middleware = [shared]) => createServer({ routes: routes(), middleware, config: { mode: 'ssr', ssr: { mode: 'stream' } } })],
]

/** At most `max` at once; the one that ends starts the next, in its own async context. */
function limiter(max: number) {
  const queue: Array<() => Promise<void>> = []
  let running = 0
  const next = (): void => {
    const task = running < max ? queue.shift() : undefined
    if (!task) return
    running++
    void task().finally(() => {
      running--
      next()
    })
  }

  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise((resolve, reject) => {
      queue.push(() => task().then(resolve, reject))
      next()
    })
}

const copy = (req: Request) => new Request(req)

const limited = (handler: Handler, change = (req: Request) => req): Handler => {
  const limit = limiter(3)

  return (req) => limit(() => handler(change(req)))
}

/** The work of a loop that no request started. */
const elsewhere = (handler: Handler): Handler => {
  const waiting: Array<() => void> = []
  const loop = setInterval(() => waiting.splice(0).forEach((start) => start()), 1)
  loop.unref?.()

  return (req) => new Promise((resolve, reject) => waiting.push(() => void handler(copy(req)).then(resolve, reject)))
}

/** The function around the handler, and whether a page that is the same for everyone is stored. */
const FUNCTIONS: Array<[string, (handler: Handler) => Handler, boolean]> = [
  ['none', (handler) => handler, true],
  ['the same request', (handler) => (req) => handler(req), true],
  ['a copy', (handler) => (req) => handler(copy(req)), true],
  [
    'a copy of a copy, later',
    (handler) => async (req) => {
      await sleep(1)
      const first = copy(req)
      await sleep(1)

      return handler(copy(first))
    },
    true,
  ],
  ['a limiter', (handler) => limited(handler), true],
  ['a limiter, copies', (handler) => limited(handler, copy), true],
  ['a loop, copies', elsewhere, true],
  ['a request of its own', (handler) => (req) => handler(new Request(req.url, { headers: { 'x-visitor': req.headers.get('x-visitor') ?? '' } })), false],
  ['keepCacheFront, the same request', (handler) => keepCacheFront((req) => handler(req), handler), true],
  ['keepCacheFront, a limiter', (handler) => keepCacheFront(limited(handler), handler), true],
  ['keepCacheFront, copies', (handler) => keepCacheFront((req) => handler(copy(req)), handler), false],
  ['keepCacheFront, a limiter, copies', (handler) => keepCacheFront(limited(handler, copy), handler), false],
]

function memory() {
  const held = new Map<string, ISRCacheEntry>()
  const store: ISRStore = { get: (key) => held.get(key), set: (key, entry) => void held.set(key, entry), delete: (key) => void held.delete(key) }

  return { held, store }
}

async function visit(server: Handler, path: string, name: string, headers: Record<string, string> = {}) {
  const res = await server(new Request(`http://x${path}`, { headers: { 'x-visitor': name, ...headers } }))
  const text = (await res.text()).replace(/<!--.*?-->/g, '')

  return { shown: /\[(.*?)\]/.exec(text)?.[1], cache: res.headers.get('x-isr-cache'), policy: res.headers.get('cache-control') ?? '' }
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

describe.each(ENTRIES)('a cache around %s', (_entry, make) => {
  describe.each(FUNCTIONS)('through a function that hands on: %s', (_function, wrap, stores) => {
    it.each(['early', 'late'])('every visitor gets their own page, one after the other (read %s)', async (when) => {
      const { held, store } = memory()
      const server = createISRHandler(wrap(make()), { revalidate: 60, store })

      for (const name of ['ann', 'ben', 'ann']) {
        const page = await visit(server, `/mine/${when}/1`, name)
        expect([page.shown, page.cache]).toEqual([name, 'BYPASS'])
        if (stores) expect(page.policy).not.toContain('public')
      }
      expect(held.size).toBe(0)

      for (const cache of ['MISS', 'HIT']) {
        expect(await visit(server, `/all/${when}/1`, 'ann')).toMatchObject({ shown: 'same', cache: stores ? cache : 'BYPASS' })
      }
    })

    it('200 visitors at once', async () => {
      const { held, store } = memory()
      const server = createISRHandler(wrap(make()), { revalidate: 60, store })
      const when = (i: number) => (i % 4 < 2 ? 'early' : 'late')
      const visits = Array.from({ length: 200 }, (_, i) =>
        i % 2 === 0 ? { path: `/mine/${when(i)}/${i % 20}`, shown: `v${i}` } : { path: `/all/${when(i)}/${i % 20}`, shown: 'same' },
      )
      for (let round = 0; round < 2; round++) {
        const pages = await Promise.all(visits.map(({ path }, i) => visit(server, path, `v${i}`)))
        expect(pages.map(({ shown }) => shown)).toEqual(visits.map(({ shown }) => shown))
      }

      expect([...held.keys()].filter((key) => key.startsWith('/mine'))).toEqual([])
      expect(held.size).toBe(stores ? 10 : 0)
    })
  })
})

describe('what a cache makes of an answer it cannot place', () => {
  const [, make] = ENTRIES[1]!

  it('stores what a function without a handler answers, as it says', async () => {
    const { held, store } = memory()
    const feed = createISRHandler(async () => new Response('[feed]', { headers: { 'content-type': 'text/html' } }), { revalidate: 60, store })

    expect((await visit(feed, '/feed', 'ann')).cache).toBe('MISS')
    expect((await visit(feed, '/feed', 'ben')).cache).toBe('HIT')
    expect(held.size).toBe(1)
    expect(warn.mock.calls.flat().join()).not.toContain('not stored')
  })

  it('stores no page that another request got, nor one next to which a handler answered something else', async () => {
    const { held, store } = memory()
    const handler = make()
    let answer: Promise<Response> | undefined
    // One answer for all that ask at the same time.
    const together: Handler = async (req) => (await (answer ??= handler(copy(req)).finally(() => (answer = undefined)))).clone()
    const both = createISRHandler(together, { revalidate: 60, store, cacheKey: (req) => req.headers.get('x-visitor')! })
    await Promise.all(['ann', 'ben'].map((name) => visit(both, '/mine/late/1', name)))
    expect(held.size).toBe(0)

    // The handler answers for the first request; the page is that of the second.
    const signedIn = createISRHandler(async (req) => {
      await handler(new Request('http://x/all/early/1', req))

      return handler(new Request(req.url, { headers: { 'x-visitor': req.headers.get('x-visitor')! } }))
    }, { revalidate: 60, store })
    for (const name of ['ann', 'ben']) expect((await visit(signedIn, '/mine/late/1', name)).shown).toBe(name)
    expect(held.size).toBe(0)
  })

  it('says once, in development, that the pages are not stored', async () => {
    const handler = make()
    const server = createISRHandler(keepCacheFront((req) => handler(copy(req)), handler), { revalidate: 60 })
    for (let i = 0; i < 3; i++) await visit(server, '/all/early/1', 'ann')

    expect(warn.mock.calls.filter(([text]) => String(text).includes('without giving its Request to the handler'))).toHaveLength(1)
  })

  it('finds the handler also when the headers of the request cannot be set', async () => {
    const { held, store } = memory()
    const server = createISRHandler(limited(make(), copy), { revalidate: 60, store })
    const fixed = (path: string, name: string) => {
      const req = new Request(`http://x${path}`, { headers: { 'x-visitor': name } })
      Object.defineProperty(req.headers, 'set', {
        value: () => {
          throw new TypeError('immutable')
        },
      })

      return req
    }
    const texts = await Promise.all(['ann', 'ben', 'cat', 'dan', 'eve'].map(async (name) => (await server(fixed('/mine/late/1', name))).text()))
    texts.forEach((text, i) => expect(text).toContain(['ann', 'ben', 'cat', 'dan', 'eve'][i]))
    expect(held.size).toBe(0)

    expect((await server(fixed('/all/late/1', 'ann'))).headers.get('x-isr-cache')).toBe('MISS')
    expect((await server(fixed('/all/late/1', 'ben'))).headers.get('x-isr-cache')).toBe('HIT')
  })

  it('leaves the request as it was, and trusts no header from outside', async () => {
    const seen: Array<string | null> = []
    const handler = make()
    const wrapped: Handler = (req) => {
      seen.push(req.headers.get('x-pyreon-render'))

      return handler(copy(req))
    }
    const server = createISRHandler(wrapped, { revalidate: 60 })
    const req = new Request('http://x/all/late/1', { headers: { 'x-pyreon-render': 'mine' } })
    const res = await server(req)
    await res.text()

    expect(seen).toEqual([expect.stringMatching(/^[\da-f-]{36}$/)])
    expect(req.headers.get('x-pyreon-render')).toBe('mine')
    expect([...res.headers.keys()]).not.toContain('x-pyreon-render')
  })

  it('hands on an answer that has no body', async () => {
    const handler = make()
    const server = createISRHandler(async (req) => (req.url.endsWith('/ping') ? new Response(null, { status: 204 }) : handler(req)), { revalidate: 60 })
    for (let i = 0; i < 2; i++) {
      const res = await server(new Request('http://x/ping'))
      expect([res.status, res.body, res.headers.get('x-isr-cache')]).toEqual([204, null, 'BYPASS'])
      await visit(server, '/all/early/1', 'ann')
    }
  })

  it('two caches around one handler both keep out what one visitor got', async () => {
    const [outer, inner] = [memory(), memory()]
    const handler = make()
    const server = createISRHandler(createISRHandler(limited(handler, copy), { revalidate: 60, store: inner.store }), { revalidate: 60, store: outer.store })
    const names = Array.from({ length: 20 }, (_, i) => `v${i}`)
    const pages = await Promise.all(names.map((name) => visit(server, '/mine/late/1', name)))
    expect(pages.map(({ shown }) => shown)).toEqual(names)
    expect([outer.held.size, inner.held.size]).toEqual([0, 0])

    await visit(server, '/all/late/1', 'ann')
    expect([outer.held.size, inner.held.size]).toEqual([1, 1])

    // What the inner one cannot place, the outer one cannot either.
    const own: Handler = (req) => handler(new Request(req.url, { headers: { 'x-visitor': req.headers.get('x-visitor')! } }))
    const unplaced = createISRHandler(createISRHandler(own, { revalidate: 60, store: inner.store }), { revalidate: 60, store: outer.store })
    for (const name of ['ann', 'ben']) expect((await visit(unplaced, '/mine/late/2', name)).shown).toBe(name)
    expect([outer.held.size, inner.held.size]).toEqual([1, 1])
  })

  it('hears every handler that a function asks for one page, also with a copy it makes later', async () => {
    let busy = false
    // Answers before anything renders, so it says nothing of the visitor.
    const handler = make([
      shared,
      async () => {
        if (!busy) return undefined
        busy = false
        await sleep(10)

        return new Response('busy', { status: 503 })
      },
    ])
    const queue = elsewhere(handler)
    const again: Handler = async (req) => {
      const res = await handler(req)

      return res.ok ? res : queue(req)
    }
    const both: Handler = async (req) => {
      const slow = handler(req)
      await sleep(5)

      return Promise.any([slow, queue(req)].map(async (asked) => ((await asked).ok ? asked : Promise.reject(asked))))
    }
    for (const fn of [again, both]) {
      const { held, store } = memory()
      const server = createISRHandler(fn, { revalidate: 60, store })
      for (const name of ['ann', 'ben']) {
        busy = true
        expect(await visit(server, '/mine/late/1', name)).toMatchObject({ shown: name, cache: 'BYPASS' })
      }
      expect(held.size).toBe(0)
      busy = true
      expect((await visit(server, '/all/late/1', 'ann')).cache).toBe('MISS')
    }
  })

  it('hears a function that renders by itself for the request, in any context', async () => {
    const { held, store } = memory()
    const render: Handler = async (req) => {
      const Page = show(req.url.includes('/mine/') ? visitor : () => 'same')

      return new Response(await runWithRequestContext(async () => renderToString(h(Page, null)), { request: req }), { headers: { 'content-type': 'text/html' } })
    }
    const server = createISRHandler(elsewhere(render), { revalidate: 60, store })
    for (const name of ['ann', 'ben']) expect(await visit(server, '/mine/1', name)).toMatchObject({ shown: name, cache: 'BYPASS' })
    expect(held.size).toBe(0)
    expect((await visit(server, '/all/1', 'ann')).cache).toBe('MISS')
    expect((await visit(server, '/all/1', 'ben')).cache).toBe('HIT')
  })

  it('keeps the page it has when a background render is refused, and drops it when no render can replace it', async () => {
    const answers: Array<[string, Response, 'kept' | 'dropped']> = [
      ['busy', new Response('busy', { status: 503 }), 'kept'],
      ['too many', new Response('slow down', { status: 429 }), 'kept'],
      ['redirect', new Response(null, { status: 302, headers: { location: '/busy' } }), 'kept'],
      ['its own page', new Response('<p>[own]</p>', { headers: { 'content-type': 'text/html' } }), 'dropped'],
    ]
    for (const [name, answer, then] of answers) {
      let now = 1000
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
      const { held, store } = memory()
      const handler = make()
      let asked = 0
      const server = createISRHandler(async (req) => (asked++ === 1 ? answer : handler(req)), { revalidate: 1, store })
      await visit(server, '/all/late/1', 'ann')
      now += 5000
      expect((await visit(server, '/all/late/1', 'ben')).cache, name).toBe('STALE')
      await sleep(20)
      expect([asked, held.size], name).toEqual([2, then === 'kept' ? 1 : 0])
      clock.mockRestore()
    }
  })

  it('a render in the background goes the same way', async () => {
    let now = 1000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const { held, store } = memory()
    const server = createISRHandler(limited(make(), copy), { revalidate: 1, store })
    await visit(server, '/all/late/1', 'ann')
    now += 5000
    expect((await visit(server, '/all/late/1', 'ben')).cache).toBe('STALE')

    await vi.waitFor(() => expect(held.get('/all/late/1')?.timestamp).toBe(now))
  })
})

describe('a compressed page', () => {
  const gunzip = (bytes: ArrayBuffer) => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()

  it.each(
    ENTRIES.flatMap(([entry, make]) =>
      [
        ['the same request', (handler: Handler): Handler => (req) => handler(req)] as const,
        ['a copy', (handler: Handler): Handler => (req) => handler(copy(req))] as const,
      ].map(([name, wrap]) => [`${entry}, ${name}`, make, wrap] as const),
    ),
  )('is handed on as it is, and not stored: %s', async (_name, make, wrap) => {
    const { held, store } = memory()
    const server = createISRHandler(wrap(make([shared, compressionMiddleware({ threshold: 0 })])), { revalidate: 60, store })

    for (let i = 0; i < 2; i++) {
      const res = await server(new Request('http://x/all/early/1', { headers: { 'accept-encoding': 'gzip' } }))
      expect([res.headers.get('x-isr-cache'), res.headers.get('content-encoding')]).toEqual(['BYPASS', 'gzip'])
      expect((await gunzip(await res.arrayBuffer())).replace(/<!--.*?-->/g, '')).toContain('[same]')
    }
    expect(held.size).toBe(0)
    expect(warn.mock.calls.filter(([text]) => String(text).includes('returns compressed pages'))).toHaveLength(1)

    // One that is not compressed is a page like any other.
    expect(await visit(server, '/all/early/1', 'ann')).toMatchObject({ shown: 'same', cache: 'MISS' })
  })
})
