/**
 * #5179: the headers a header middleware sets (`corsMiddleware`,
 * `varyEncoding`, `rateLimitMiddleware`) reach EVERY answer
 * of the request, not only a rendered page and zero's own JSON answers. An
 * API route answers with a Response it built itself, which `ctx.headers`
 * never reached: a cross-origin caller of an API route got no CORS headers and
 * the browser blocked it. A real `createServer` app, string and ISR mode.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withAnswerHeaders } from '../answer-headers'
import { varyEncoding } from '../cache'
import { corsMiddleware } from '../cors'
import type { CorsConfig } from '../cors'
import { createServer } from '../entry-server'
import { rateLimitMiddleware } from '../rate-limit'
import type { ZeroConfig } from '../types'

const ORIGIN = 'https://app.example'
const NO_CONTENT = new Response(null, { status: 204 })

const apiRoutes = [
  { pattern: '/api/ok', module: { GET: () => Response.json({ ok: true }), POST: () => Response.json({ posted: true }) } },
  { pattern: '/api/bad', module: { GET: () => Response.json({ error: 'bad input' }, { status: 400 }) } },
  // `Response.redirect()` has immutable headers.
  { pattern: '/api/moved', module: { GET: () => Response.redirect('https://elsewhere.example/target', 302) } },
  {
    pattern: '/api/boom',
    module: {
      GET: (): Response => {
        throw new Error('handler failed')
      },
    },
  },
  {
    pattern: '/api/stream',
    module: {
      GET: () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(new TextEncoder().encode('data: 1\n\n'))
              c.close()
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
    },
  },
  // A proxied `fetch()` answer: immutable headers too.
  { pattern: '/api/proxy', module: { GET: () => fetch('data:text/plain,proxied') } },
  {
    pattern: '/api/own-cors',
    module: {
      GET: () =>
        new Response('own', {
          headers: { 'Access-Control-Allow-Origin': 'https://own.example', 'X-Frame-Options': 'SAMEORIGIN' },
        }),
    },
  },
  { pattern: '/api/vary', module: { GET: () => new Response('v', { headers: { Vary: 'Accept-Language' } }) } },
  // One module-level Response answered to every visitor.
  { pattern: '/api/shared', module: { GET: () => NO_CONTENT } },
  // A public feed: a CDN stores it, so no visitor's rate-limit count goes on it.
  { pattern: '/api/feed', module: { GET: () => new Response('feed', { headers: { 'Cache-Control': 'public, s-maxage=60' } }) } },
  { pattern: '/api/network-error', module: { GET: () => Response.error() } },
]

const Page: ComponentFn = () => h('p', null, 'page')
// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
const routes: RouteRecord[] = [{ path: '/', component: Page }]

function app(cors: CorsConfig = { origin: ORIGIN }, config: ZeroConfig = { mode: 'ssr', ssr: { mode: 'string' } }) {
  return createServer({
    routes,
    apiRoutes,
    config,
    middleware: [corsMiddleware(cors), varyEncoding(), rateLimitMiddleware({ max: 1000 })],
  })
}

const get = (path: string, headers: Record<string, string> = { Origin: ORIGIN }, method = 'GET') =>
  new Request(`http://localhost${path}`, { method, headers })

afterEach(() => vi.restoreAllMocks())

describe('header middleware reaches every answer (#5179)', () => {
  const CASES: Array<[string, number]> = [
    ['/api/ok', 200],
    ['/api/bad', 400],
    ['/api/moved', 302],
    ['/api/boom', 500],
    ['/api/stream', 200],
    ['/api/proxy', 200],
  ]

  it.each(CASES)('%s (%i) carries the CORS, security, Vary and rate-limit headers', async (path, status) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await app()(get(path))
    expect(res.status).toBe(status)
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(res.headers.get('vary')?.split(', ').sort()).toEqual(['Accept-Encoding', 'Origin'])
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('x-ratelimit-limit')).toBe('1000')
    await res.text()
  })

  it('keeps the answer body and its own headers: a stream still streams, a redirect keeps its target', async () => {
    const stream = await app()(get('/api/stream'))
    expect(stream.headers.get('content-type')).toBe('text/event-stream')
    expect(await stream.text()).toBe('data: 1\n\n')
    const moved = await app()(get('/api/moved'))
    expect(moved.headers.get('location')).toBe('https://elsewhere.example/target')
    expect(await (await app()(get('/api/proxy'))).text()).toBe('proxied')
  })

  it('a POST answer carries them too, and the preflight answers as before', async () => {
    const posted = await app()(get('/api/ok', { Origin: ORIGIN }, 'POST'))
    expect(posted.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    const preflight = await app()(get('/api/ok', { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' }, 'OPTIONS'))
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(preflight.headers.get('access-control-allow-methods')).toContain('POST')
    // Answered before the later middleware ran: only its own Vary.
    expect(preflight.headers.get('vary')).toBe('Origin')
  })

  it("an answer's own headers win: its own CORS headers are left alone, its Vary is merged", async () => {
    const own = await app()(get('/api/own-cors'))
    expect(own.headers.get('access-control-allow-origin')).toBe('https://own.example')
    expect(own.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(own.headers.get('x-content-type-options')).toBe('nosniff')
    const vary = await app()(get('/api/vary'))
    expect(vary.headers.get('vary')?.split(', ').sort()).toEqual(['Accept-Encoding', 'Accept-Language', 'Origin'])
  })

  it('a caller whose origin is not allowed gets no CORS headers, but the answer still varies by Origin', async () => {
    const res = await app()(get('/api/ok', { Origin: 'https://evil.example' }))
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
    expect(res.headers.get('vary')?.split(', ').sort()).toEqual(['Accept-Encoding', 'Origin'])
  })

  it('credentials with an allow-list: an API answer, a page and the preflight name the allowed origin only', async () => {
    const credentialed = app({ origin: [ORIGIN], credentials: true })
    const api = await credentialed(get('/api/ok'))
    const page = await credentialed(get('/', { Origin: ORIGIN, accept: 'text/html' }))
    const preflight = await credentialed(get('/api/ok', { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' }, 'OPTIONS'))
    for (const res of [api, page, preflight]) {
      expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN)
      expect(res.headers.get('access-control-allow-credentials')).toBe('true')
      expect(res.headers.get('vary')).toContain('Origin')
    }
    const evil = { Origin: 'https://evil.example' }
    const answers = [
      await credentialed(get('/api/ok', evil)),
      await credentialed(get('/', { ...evil, accept: 'text/html' })),
      await credentialed(get('/api/ok', { ...evil, 'Access-Control-Request-Method': 'POST' }, 'OPTIONS')),
    ]
    for (const res of answers) {
      expect(res.headers.get('access-control-allow-origin')).toBeNull()
      expect(res.headers.get('access-control-allow-credentials')).toBeNull()
    }
  })

  it('credentials with "*" is refused when the app is built; "*" alone answers the literal "*"', async () => {
    expect(() => app({ origin: '*', credentials: true })).toThrow(/\[Pyreon\] corsMiddleware\(\{ credentials: true \}\)/)
    expect(() => app({ credentials: true })).toThrow(/allow-list/)
    const any = await app({ origin: '*' })(get('/api/ok', { Origin: 'https://evil.example' }))
    expect(any.headers.get('access-control-allow-origin')).toBe('*')
    expect(any.headers.get('access-control-allow-credentials')).toBeNull()
    expect(any.headers.get('vary')).toBe('Accept-Encoding')
  })

  it("a module-level Response is never edited: each visitor gets its own origin and count", async () => {
    const server = app({ origin: [ORIGIN, 'https://b.example'], credentials: true })
    const first = await server(get('/api/shared'))
    expect([first.status, first.headers.get('access-control-allow-origin')]).toEqual([204, ORIGIN])
    expect(first.headers.get('x-ratelimit-remaining')).toBe('999')
    expect(NO_CONTENT.headers.get('access-control-allow-origin')).toBeNull()
    const second = await server(get('/api/shared', { Origin: 'https://b.example' }))
    expect(second.headers.get('access-control-allow-origin')).toBe('https://b.example')
    expect(second.headers.get('x-ratelimit-remaining')).toBe('998')
    const evil = await server(get('/api/shared', { Origin: 'https://evil.example' }))
    expect(evil.headers.get('access-control-allow-origin')).toBeNull()
    expect(evil.headers.get('access-control-allow-credentials')).toBeNull()
  })

  it('an answer that grants shared caching gets no rate-limit headers (CORS and security still)', async () => {
    const res = await app()(get('/api/feed'))
    expect(res.headers.get('x-ratelimit-limit')).toBeNull()
    expect(res.headers.get('x-ratelimit-remaining')).toBeNull()
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('Response.error() passes through untouched, with no failed response hook', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await app()(get('/api/network-error'))
    expect([res.type, res.status]).toEqual(['error', 0])
    expect(errors.mock.calls.flat().join(' ')).not.toContain('response hook failed')
  })

  it('a rendered page, the data endpoint and an ISR page (MISS and HIT) carry them as before', async () => {
    const page = await app()(get('/', { Origin: ORIGIN, accept: 'text/html' }))
    expect(page.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(page.headers.get('x-content-type-options')).toBe('nosniff')
    const data = await app()(get('/_pyreon/data?path=/'))
    expect(data.headers.get('access-control-allow-origin')).toBe(ORIGIN)

    const isr = app({ origin: ORIGIN }, { mode: 'isr', isr: { revalidate: 60 } })
    for (let i = 0; i < 2; i++) {
      const res = await isr(get('/', { Origin: ORIGIN, accept: 'text/html' }))
      expect(res.status).toBe(200)
      expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN)
      expect(res.headers.get('x-ratelimit-limit')).toBe('1000')
      await res.text()
    }
    const api = await isr(get('/api/ok'))
    expect(api.headers.get('access-control-allow-origin')).toBe(ORIGIN)
  })
})

describe('withAnswerHeaders', () => {
  it('returns the same response when nothing changes, and otherwise a copy: never edits the one it was given', async () => {
    const res = new Response('x', { headers: { 'X-A': '1' } })
    expect(withAnswerHeaders(res, new Headers({ 'X-A': '2' }))).toBe(res)
    const out = withAnswerHeaders(res, new Headers({ 'X-B': '2' }))
    expect(out).not.toBe(res)
    expect([out.headers.get('x-a'), out.headers.get('x-b')]).toEqual(['1', '2'])
    expect(res.headers.get('x-b')).toBeNull()
    expect(await out.text()).toBe('x')
  })

  it('passes a protocol switch, a webSocket answer and a network error through untouched', () => {
    const add = new Headers({ 'X-B': '2' })
    // `new Response()` refuses status 101, as a runtime's upgrade answer is built natively.
    const upgrade = Object.defineProperty(new Response(null, { status: 204 }), 'status', { value: 101 })
    const socket = Object.defineProperty(new Response(null, { status: 200 }), 'webSocket', { value: {} })
    const failed = Response.error()
    for (const res of [upgrade, socket, failed]) expect(withAnswerHeaders(res, add)).toBe(res)
  })

  it('copies a response whose headers are immutable, keeping status and body', async () => {
    const redirect = Response.redirect('https://x.example/', 301)
    const out = withAnswerHeaders(redirect, new Headers({ 'X-B': '2' }))
    expect(out).not.toBe(redirect)
    expect([out.status, out.headers.get('location'), out.headers.get('x-b')]).toEqual([301, 'https://x.example/', '2'])
  })

  it('merges Vary case-insensitively and leaves "*" alone', () => {
    const merged = withAnswerHeaders(new Response('', { headers: { Vary: 'origin' } }), new Headers({ Vary: 'Origin, Accept' }))
    expect(merged.headers.get('vary')).toBe('origin, Accept')
    const star = withAnswerHeaders(new Response('', { headers: { Vary: '*' } }), new Headers({ Vary: 'Origin' }))
    expect(star.headers.get('vary')).toBe('*')
  })
})
