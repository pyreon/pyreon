/**
 * The page cache keeps a page only when it was rendered to its end, and renders
 * it for everyone who asks: a visitor who leaves ends no render that others
 * wait for, or come for later.
 */
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { h, Suspense } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { renderToStream } from '@pyreon/runtime-server'
import type { Middleware } from '@pyreon/server'
import { createHandler } from '@pyreon/server'
import { createServer } from '../entry-server'
import { _isrRendersInProgress, createISRHandler, type ISRCacheEntry, type ISRHandler, type ISRStore } from '../isr'
import type { ISRConfig } from '../types'

type Handler = (req: Request) => Promise<Response>

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

let partTakes = 0
let renders = 0
let hangs = false

const Late = () => {
  renders++

  return h(
    Suspense,
    { fallback: h('i', null, 'wait') },
    h((async () => {
      await (hangs ? new Promise(() => {}) : sleep(partTakes))

      return h('p', null, '«whole»')
    }) as never, null),
  )
}

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: every address it asks for has a route
const routes = () => [{ path: '/late', component: Late }]
const App = () => h('main', null, h(RouterView, null))
const shared: Middleware = (ctx) => ctx.headers.set('Cache-Control', 'public, max-age=60')

const handler = (mode: 'string' | 'stream', suspenseTimeoutMs = 1000) =>
  createHandler({ App, routes: routes(), mode, middleware: [shared], suspenseTimeoutMs })

/** A function that hands on copies to a handler. Without middleware: a page behind hidden middleware is not stored at all. */
const copies = (mode: 'string' | 'stream', suspenseTimeoutMs = 1000): Handler => {
  const inner = createHandler({ App, routes: routes(), mode, suspenseTimeoutMs })

  return (req) => inner(new Request(req))
}

function memory() {
  const held = new Map<string, ISRCacheEntry>()
  const store: ISRStore = { get: (key) => held.get(key), set: (key, entry) => void held.set(key, entry), delete: (key) => void held.delete(key) }

  return { held, store }
}

/** `leaves`: after so many milliseconds the visitor is gone, or with this controller. */
async function visit(server: Handler, path: string, leaves?: number | AbortController, headers: Record<string, string> = {}) {
  const leaving = leaves instanceof AbortController ? leaves : new AbortController()
  if (typeof leaves === 'number') setTimeout(() => leaving.abort(), leaves)
  const res = await server(new Request(`http://x${path}`, { signal: leaving.signal, headers }))
  const text = (await res.text()).replace(/<!--.*?-->/g, '')

  return { shown: /«(.*?)»/.exec(text)?.[1], cache: res.headers.get('x-isr-cache'), policy: res.headers.get('cache-control') }
}

const times = <T>(count: number, ask: (i: number) => Promise<T>): Promise<T[]> => Promise.all(Array.from({ length: count }, (_, i) => ask(i)))

beforeEach(() => {
  partTakes = 0
  renders = 0
  hangs = false
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

/** `createServer` keeps its pages itself. */
const serverWithCache = (mode: 'string' | 'stream', isr: ISRConfig) =>
  createServer({ routes: routes(), middleware: [shared], config: { mode: 'isr', ssr: { mode }, isr } })

const SERVERS: Array<[string, (isr: ISRConfig) => ISRHandler]> = [
  ['createHandler, string', (isr) => createISRHandler(handler('string'), isr)],
  ['createHandler, stream', (isr) => createISRHandler(handler('stream'), isr)],
  ['a function with copies, string', (isr) => createISRHandler(copies('string'), isr)],
  ['a function with copies, stream', (isr) => createISRHandler(copies('stream'), isr)],
  ['createServer, string', (isr) => serverWithCache('string', isr)],
  ['createServer, stream', (isr) => serverWithCache('stream', isr)],
]

describe.each(SERVERS)('visitors leave while the page renders: %s', (_name, make) => {
  it('it is rendered once, for those who wait and for those who come later', async () => {
    const { held, store } = memory()
    const server = make({ revalidate: 60, store })
    partTakes = 60
    const gone = times(5, (i) => visit(server, '/late', 5 + i * 5))
    const waiting = times(3, () => visit(server, '/late'))

    for (const page of await waiting) expect(page).toMatchObject({ shown: 'whole', cache: 'MISS' })
    await gone
    expect(renders).toBe(1)
    expect(held.get('/late')?.html).toContain('whole')
    expect(await visit(server, '/late')).toMatchObject({ shown: 'whole', cache: 'HIT' })
  })

  it('it is rendered once also when everyone leaves', async () => {
    const server = make({ revalidate: 60 })
    partTakes = 40
    await times(50, () => visit(server, '/late', 10))
    expect(await visit(server, '/late')).toMatchObject({ shown: 'whole', cache: 'HIT' })
    expect(renders).toBe(1)
  })

  it('past the limit nobody renders for a visitor who left, and the next one gets a page', async () => {
    const { held, store } = memory()
    const server = make({ revalidate: 60, store, revalidateTimeoutMs: 40 })
    hangs = true
    const gone = times(20, () => visit(server, '/late', 10))
    await sleep(80)
    expect([renders, _isrRendersInProgress(server)]).toEqual([1, 0])

    hangs = false
    expect(await visit(server, '/late')).toMatchObject({ shown: 'whole', cache: 'MISS' })
    expect([renders, held.size]).toEqual([2, 1])
    void gone
  })

  it('past the limit a page that hangs is let go for every visitor who left, also one with a page of their own', async () => {
    const { held, store } = memory()
    const server = make({ revalidate: 60, store, revalidateTimeoutMs: 40 })
    hangs = true
    const left = AbortSignal.abort()
    const asked = [
      ...Array.from({ length: 5 }, () => new Request('http://x/late', { headers: { cookie: 'a=1' }, signal: AbortSignal.timeout(10) })),
      ...Array.from({ length: 5 }, () => new Request('http://x/late?own', { headers: { cookie: 'a=1', 'accept-encoding': 'gzip' }, signal: AbortSignal.timeout(10) })),
      new Request('http://x/late', { headers: { cookie: 'a=1' }, signal: left }),
    ]
    const staying = new Request('http://x/late', { headers: { cookie: 'a=1' } })
    for (const req of [...asked, staying]) void server(req).then((res) => res.text()).catch(() => {})
    await sleep(85)
    // Visitors with a cookie do not share a render. How soon one ends after its
    // visitor left is up to the renderer; past the limit all of them have.
    expect(renders).toBeGreaterThan(1)
    // The one who still waits keeps theirs.
    expect(_isrRendersInProgress(server)).toBe(1)
    expect(held.size).toBe(0)
  })

  it('past the limit a page still belongs to the visitor who waits for it, until they leave', async () => {
    const { held, store } = memory()
    const server = make({ revalidate: 60, store, revalidateTimeoutMs: 20 })
    partTakes = 60
    expect(await visit(server, '/late')).toMatchObject({ shown: 'whole', cache: 'MISS' })
    expect([renders, held.size]).toEqual([1, 1])

    held.clear()
    void visit(server, '/late', 40)
    await sleep(30)
    expect(_isrRendersInProgress(server)).toBe(1)
    await sleep(20)
    expect(_isrRendersInProgress(server)).toBe(0)
    await sleep(40)
    expect(held.size).toBe(0)
  })
})

describe('a visitor leaves', () => {
  /** Functions that end their own render with the request of the visitor. */
  const OWN: Array<[string, Handler]> = [
    [
      'cuts the page',
      async (req) => {
        const page = renderToStream(h(Late, null), { signal: req.signal })

        return new Response(page, { headers: { 'content-type': 'text/html' } })
      },
    ],
    [
      'fails',
      async (req) => {
        renders++
        await sleep(partTakes)
        req.signal.throwIfAborted()

        return new Response('«whole»', { headers: { 'content-type': 'text/html' } })
      },
    ],
  ]

  it.each(OWN)('a function whose own render ends with them (%s): one of those who still wait renders for the others', async (_how, own) => {
    const { held, store } = memory()
    const server = createISRHandler(own, { revalidate: 60, store })
    partTakes = 40
    const leaving = new AbortController()
    const gone = times(10, () => visit(server, '/late', leaving).catch(() => undefined))
    const waiting = times(10, () => visit(server, '/late'))
    await sleep(10)
    leaving.abort()

    for (const page of await waiting) expect(page).toMatchObject({ shown: 'whole', cache: 'MISS' })
    for (const page of await gone) expect(page?.shown).toBeUndefined()
    expect([renders, held.size]).toEqual([2, 1])
  })

  it('while their page is being stored, past the limit: it stays stored, and a purge still waits for it', async () => {
    const { held, store } = memory()
    const slow: ISRStore = {
      ...store,
      set: async (key, entry) => {
        await sleep(60)
        held.set(key, entry)
      },
    }
    const server = createISRHandler(handler('string'), { revalidate: 60, store: slow, revalidateTimeoutMs: 20 })
    void visit(server, '/late', 10)
    await sleep(40)
    expect([_isrRendersInProgress(server), held.size]).toEqual([1, 0])
    await sleep(60)
    expect([_isrRendersInProgress(server), held.size]).toEqual([0, 1])
  })

  it('a page with credentials, which nobody else gets, ends with its visitor', async () => {
    const server = createISRHandler(handler('stream', 1000), { revalidate: 60 })
    partTakes = 200
    const start = Date.now()
    expect(await visit(server, '/late', 10, { cookie: 'a=1' })).toMatchObject({ shown: undefined, cache: 'BYPASS', policy: 'no-store' })
    expect(Date.now() - start).toBeLessThan(150)
  })

  it.each([['a page for everyone', {}], ['a page of their own', { cookie: 'a=1' }]])('leaves no listener on the signal of a request that ended: %s', async (_name, headers) => {
    const { signal } = new AbortController()
    const [add, remove] = [vi.spyOn(signal, 'addEventListener'), vi.spyOn(signal, 'removeEventListener')]
    const server = createISRHandler(async () => new Response('«whole»', { headers: { 'content-type': 'text/html' } }), { revalidate: 60 })
    const req = new Request('http://x/late', { headers })
    Object.defineProperty(req, 'signal', { value: signal })
    await server(req)

    expect([add.mock.calls.length, remove.mock.calls.length]).toEqual([1, 1])
    expect(remove.mock.calls[0]![1]).toBe(add.mock.calls[0]![1])
  })
})

describe('a part of the page misses its timeout', () => {
  it.each([
    ['the handler', handler],
    ['a function with copies', copies],
  ])('the visitor gets the page, no cache keeps it (%s)', async (_name, make) => {
    const { held, store } = memory()
    const server = createISRHandler(make('stream', 10), { revalidate: 60, store })
    partTakes = 60
    expect(await visit(server, '/late')).toEqual({ shown: undefined, cache: 'BYPASS', policy: 'no-store' })
    expect(held.size).toBe(0)

    partTakes = 0
    expect(await visit(server, '/late')).toMatchObject({ shown: 'whole', cache: 'MISS' })
    expect(await visit(server, '/late')).toMatchObject({ shown: 'whole', cache: 'HIT' })
  })

  it('a render in the background keeps the page that is there', async () => {
    let now = 1000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const { held, store } = memory()
    const server = createISRHandler(handler('stream', 10), { revalidate: 1, store })
    await visit(server, '/late')
    const good = held.get('/late')
    now += 5000
    partTakes = 60
    expect(await visit(server, '/late')).toMatchObject({ shown: 'whole', cache: 'STALE' })
    await vi.waitFor(() => expect(renders).toBe(2))
    await sleep(40)
    expect(held.get('/late')).toBe(good)

    partTakes = 0
    expect(await visit(server, '/late')).toMatchObject({ shown: 'whole', cache: 'STALE' })
    await vi.waitFor(() => expect(held.get('/late')?.timestamp).toBe(now))
  })
})

it('over real connections (Bun): a visitor who closes the connection takes the page from nobody', () => {
  const out = execFileSync('bun', [join(__dirname, 'fixtures', 'bun-visitor-leaves.ts')], {
    cwd: join(__dirname, '..', '..'),
    encoding: 'utf-8',
    timeout: 60_000,
  })

  expect(JSON.parse(out.trim().split('\n').pop() ?? '{}')).toEqual({
    string: { left: 1, waiting: 'MISS whole', next: 'HIT whole' },
    stream: { left: 1, waiting: 'MISS whole', next: 'HIT whole' },
  })
}, 90_000)
