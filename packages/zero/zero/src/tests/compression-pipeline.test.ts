// @vitest-environment node
/**
 * #4992 — the compression middleware compressed nothing: it stored the chosen
 * coding in `ctx.locals.__compressionEncoding`, which nothing read, and
 * added `Vary: Accept-Encoding` to an identity body. These specs send real
 * requests through `createServer` (the production pipeline: app middleware,
 * API routes, the ISR gate and cache, string and streamed SSR) and inspect
 * the headers AND the bytes.
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { brotliDecompressSync, constants, gunzipSync, zstdDecompressSync } from 'node:zlib'
import type { Middleware } from '@pyreon/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ApiRouteEntry } from '../api-routes'
import type { CompressionConfig } from '../compression'
import { compressionMiddleware, compressResponse } from '../compression'
import { createServer } from '../entry-server'
import { negotiateEncoding } from '../internal-server'

const BIG = 'Pyreon compresses this paragraph. '.repeat(200) // ~6.8 KB

const Page: ComponentFn = () => h('main', null, h('p', null, BIG))

const SLOW_MS = 150

const Slow: ComponentFn = (async () => {
  await new Promise((r) => setTimeout(r, SLOW_MS))
  return h('p', null, 'resolved-late')
}) as unknown as ComponentFn

const StreamPage: ComponentFn = () =>
  h(
    'main',
    null,
    h('h1', null, `shell ${BIG}`),
    h(Suspense as never, { fallback: h('p', null, 'loading'), children: h(Slow, null) } as never),
  )

function api(pattern: string, GET: (req: Request) => Response | Promise<Response>): ApiRouteEntry {
  return { pattern, module: { GET: ({ request }: { request: Request }) => GET(request) } as never }
}

const apiRoutes: ApiRouteEntry[] = [
  api('/api/big', () => Response.json({ data: BIG })),
  api('/api/small', () => Response.json({ ok: true })),
  api('/api/png', () => new Response(new Uint8Array(8000), { headers: { 'Content-Type': 'image/png' } })),
  api('/api/encoded', () =>
    new Response(BIG, { headers: { 'Content-Type': 'text/plain', 'Content-Encoding': 'br' } }),
  ),
  api('/api/no-transform', () =>
    new Response(BIG, { headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'public, no-transform' } }),
  ),
  api('/api/partial', () =>
    new Response(BIG, {
      status: 206,
      headers: { 'Content-Type': 'text/plain', 'Content-Range': `bytes 0-99/${BIG.length}` },
    }),
  ),
  api('/api/etag', () =>
    new Response(BIG, { headers: { 'Content-Type': 'text/plain', ETag: '"v1"', Vary: 'Cookie' } }),
  ),
  api('/api/empty', () => new Response(null, { status: 204 })),
  api('/api/redirect', () => new Response(null, { status: 302, headers: { Location: '/' } })),
  api('/api/sized', () =>
    new Response('x'.repeat(4000), { headers: { 'Content-Type': 'text/plain', 'Content-Length': '4000' } }),
  ),
]

function server(config: Parameters<typeof createServer>[0]['config'] = { mode: 'ssr', ssr: { mode: 'string' } }) {
  return createServer({
    routes: [
      { path: '/', component: Page },
      { path: '/stream', component: StreamPage },
    ],
    config,
    apiRoutes,
  })
}

function get(path: string, acceptEncoding?: string, method = 'GET'): Request {
  return new Request(`http://x${path}`, {
    method,
    headers: acceptEncoding === undefined ? {} : { 'Accept-Encoding': acceptEncoding },
  })
}

async function bytes(res: Response): Promise<Buffer> {
  return Buffer.from(await res.arrayBuffer())
}

function decode(encoding: string | null, buf: Buffer): string {
  if (encoding === 'br') return brotliDecompressSync(buf).toString('utf8')
  if (encoding === 'gzip') return gunzipSync(buf).toString('utf8')
  if (encoding === 'zstd') return zstdDecompressSync(buf).toString('utf8')

  return buf.toString('utf8')
}

const PLATFORM = Symbol.for('pyreon.zero.platformCompression')

afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[PLATFORM]
  vi.unstubAllEnvs()
})

describe('compression through createServer (#4992)', () => {
  it('compresses a string-mode SSR page with the preferred coding', async () => {
    const res = await server()(get('/', 'gzip, deflate, br'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-encoding')).toBe('br')
    expect(res.headers.get('vary')).toBe('Accept-Encoding')
    expect(res.headers.get('content-length')).toBeNull()
    const raw = await bytes(res)
    const html = decode('br', raw)
    expect(html).toContain(BIG)
    expect(raw.byteLength).toBeLessThan(html.length / 5)
  })

  it.each([
    ['gzip', 'gzip'],
    ['zstd', 'zstd'],
    ['br;q=0.5, gzip;q=0.9', 'gzip'],
    ['gzip;q=0.5, br;q=0.5', 'br'], // a tie goes to the server preference
    ['*', 'br'],
    ['br;q=0, *;q=0.1', 'zstd'],
    ['X-GZIP', 'gzip'],
  ])('Accept-Encoding %s → %s', async (accept, expected) => {
    const res = await server()(get('/', accept))
    expect(res.headers.get('content-encoding')).toBe(expected)
    expect(decode(expected, await bytes(res))).toContain(BIG)
  })

  it.each([undefined, '', 'identity', 'br;q=0, gzip;q=0, zstd;q=0', 'compress'])(
    'Accept-Encoding %j → identity body, still Vary',
    async (accept) => {
      const res = await server()(get('/', accept))
      expect(res.headers.get('content-encoding')).toBeNull()
      expect(res.headers.get('vary')).toBe('Accept-Encoding')
      expect((await bytes(res)).toString('utf8')).toContain(BIG)
    },
  )

  it('streams a compressed streamed SSR response: the shell decodes before the boundary resolves', async () => {
    const res = await server({ mode: 'ssr', ssr: { mode: 'stream' } })(get('/stream', 'gzip'))
    expect(res.headers.get('content-encoding')).toBe('gzip')
    const reader = (res.body as ReadableStream<Uint8Array>).getReader()
    const parts: Buffer[] = []
    let textAtShell = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(Buffer.from(value))
      // A sync-flushed gzip prefix decodes as far as it goes.
      const so_far = gunzipSync(Buffer.concat(parts), { finishFlush: constants.Z_SYNC_FLUSH }).toString('utf8')
      if (textAtShell === '' && so_far.includes('shell')) textAtShell = so_far
    }
    // ORDERING, not latency (see streaming-default.test.ts): when the shell
    // is decodable, the late boundary has not arrived. A compressor that
    // never flushed would deliver both at once.
    expect(textAtShell).toContain('shell')
    expect(textAtShell).not.toContain('resolved-late')
    expect(gunzipSync(Buffer.concat(parts)).toString('utf8')).toContain('resolved-late')
  })

  it('compresses API route responses above the threshold, not below', async () => {
    const big = await server()(get('/api/big', 'gzip'))
    expect(big.headers.get('content-encoding')).toBe('gzip')
    expect(JSON.parse(decode('gzip', await bytes(big)))).toEqual({ data: BIG })

    const small = await server()(get('/api/small', 'gzip'))
    expect(small.headers.get('content-encoding')).toBeNull()
    expect(small.headers.get('vary')).toBe('Accept-Encoding')
    expect(await small.json()).toEqual({ ok: true })
  })

  it('honours a known Content-Length against the threshold and drops it when compressing', async () => {
    const res = await server()(get('/api/sized', 'gzip'))
    expect(res.headers.get('content-encoding')).toBe('gzip')
    expect(res.headers.get('content-length')).toBeNull()
    expect(decode('gzip', await bytes(res))).toBe('x'.repeat(4000))
  })

  it('compresses below the threshold when the client refuses identity', async () => {
    const res = await server()(get('/api/small', 'gzip, identity;q=0'))
    expect(res.headers.get('content-encoding')).toBe('gzip')
    expect(JSON.parse(decode('gzip', await bytes(res)))).toEqual({ ok: true })
  })

  it.each([
    ['/api/png', 'a non-text content type', false],
    ['/api/encoded', 'an already-encoded body', false],
    ['/api/no-transform', 'Cache-Control: no-transform', false],
    ['/api/partial', 'partial content (206)', false],
    ['/api/empty', 'a 204', false],
    ['/api/redirect', 'a redirect', false],
  ])('leaves %s alone (%s)', async (path, _why, vary) => {
    const res = await server()(get(path, 'br, gzip'))
    const before = res.headers.get('content-encoding')
    expect(before === null || path === '/api/encoded').toBe(true)
    if (path === '/api/encoded') expect(before).toBe('br')
    expect(res.headers.get('vary') !== null).toBe(vary)
  })

  it('merges Vary and weakens a strong ETag when it compresses', async () => {
    const res = await server()(get('/api/etag', 'gzip'))
    expect(res.headers.get('content-encoding')).toBe('gzip')
    expect(res.headers.get('vary')).toBe('Cookie, Accept-Encoding')
    expect(res.headers.get('etag')).toBe('W/"v1"')
  })

  it('HEAD: no body coding, the Vary a GET would carry', async () => {
    const res = await server()(get('/', 'gzip', 'HEAD'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-encoding')).toBeNull()
    expect(res.headers.get('vary')).toBe('Accept-Encoding')
    expect(res.body).toBeNull()
  })

  it('ISR: the cache stores identity, every requester gets its own coding (MISS and HIT)', async () => {
    const handler = server({ mode: 'isr', isr: { revalidate: 60 } })
    const miss = await handler(get('/', 'gzip'))
    expect(miss.headers.get('content-encoding')).toBe('gzip')
    expect(decode('gzip', await bytes(miss))).toContain(BIG)

    const hitPlain = await handler(get('/'))
    expect(hitPlain.headers.get('content-encoding')).toBeNull()
    expect((await bytes(hitPlain)).toString('utf8')).toContain(BIG)

    const hitBr = await handler(get('/', 'br'))
    expect(hitBr.headers.get('content-encoding')).toBe('br')
    expect(decode('br', await bytes(hitBr))).toContain(BIG)
  })

  it('does nothing where the platform compresses (adapter marker)', async () => {
    ;(globalThis as Record<symbol, unknown>)[PLATFORM] = 'vercel'
    const res = await server()(get('/', 'br, gzip'))
    expect(res.headers.get('content-encoding')).toBeNull()
    expect(res.headers.get('vary')).toBeNull()
  })

  it('a filter can skip a response', async () => {
    const handler = createServer({
      routes: [{ path: '/', component: Page }],
      config: { mode: 'ssr', ssr: { mode: 'string' }, compression: { filter: (req) => !new URL(req.url).pathname.startsWith('/') } },
    })
    const res = await handler(get('/', 'gzip'))
    expect(res.headers.get('content-encoding')).toBeNull()
  })

  it('custom encodings restrict what is offered', async () => {
    const handler = createServer({
      routes: [{ path: '/', component: Page }],
      config: { mode: 'ssr', ssr: { mode: 'string' }, compression: { encodings: ['gzip'] } },
    })
    const res = await handler(get('/', 'br, gzip'))
    expect(res.headers.get('content-encoding')).toBe('gzip')
  })
})

// In development this app gets an error that names `compression`. A deployed one
// has to answer, with one compression: its own, for the requests it takes.
describe('a deployed app whose own middleware calls compressionMiddleware() itself', () => {
  const PATHS = ['/', '/stream', '/api/big', '/locked']

  /** Asks for `path` with br and gzip, from an app that compresses everything but `/api/*` and guards `/locked`. */
  async function answer(path: string, options?: CompressionConfig) {
    vi.stubEnv('NODE_ENV', 'production')
    const compress = compressionMiddleware(options)
    const own: Middleware = (ctx) => {
      const early = ctx.url.pathname.startsWith('/api/') ? undefined : compress(ctx)

      return early ?? (ctx.url.pathname === '/locked' ? new Response(BIG, { status: 401 }) : undefined)
    }
    const handler = createServer({
      routes: [
        { path: '/', component: Page },
        { path: '/stream', component: StreamPage },
        { path: '/locked', component: Page },
      ],
      middleware: [own],
      config: { mode: 'ssr', ssr: { mode: path === '/stream' ? 'stream' : 'string' } },
      apiRoutes,
    })
    const res = await handler(get(path, 'br, gzip'))

    return { status: res.status, encoding: res.headers.get('content-encoding'), vary: res.headers.get('vary'), body: await bytes(res) }
  }

  it.each(PATHS)('%s is compressed once, and says so once', async (path) => {
    const { status, encoding, vary, body } = await answer(path)
    expect(status).toBe(path === '/locked' ? 401 : 200)
    expect(encoding).toBe('br')
    expect(vary).toBe('Accept-Encoding')
    // One decoding gives the text, so there was one encoding.
    expect(decode('br', body)).toContain(BIG)
  })

  it('its own options count for what it compresses, the config for the rest', async () => {
    const gzip: CompressionConfig = { encodings: ['gzip'] }
    for (const path of ['/', '/stream', '/locked']) {
      const { encoding, body } = await answer(path, gzip)
      expect([path, encoding]).toEqual([path, 'gzip'])
      expect(decode('gzip', body)).toContain(BIG)
    }
    expect((await answer('/api/big', gzip)).encoding).toBe('br')

    const none = await answer('/', { filter: () => false })
    expect(none.encoding).toBeNull()
    expect(none.body.toString('utf8')).toContain(BIG)
  })
})

describe('compressResponse', () => {
  it('compresses a streamed body without reading it whole first', async () => {
    let pulled = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++
        if (pulled > 3) return controller.close()
        controller.enqueue(new TextEncoder().encode(BIG))
      },
    })
    const res = await compressResponse(new Response(body, { headers: { 'Content-Type': 'text/html' } }), 'gzip')
    expect(res.headers.get('content-encoding')).toBe('gzip')
    expect(decode('gzip', await bytes(res))).toBe(BIG.repeat(3))
  })

  it('answers with a short first chunk before the next one is there', async () => {
    let finish = (): void => {}
    const rest = new Promise<void>((resolve) => {
      finish = resolve
    })
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(new TextEncoder().encode('shell'))
        await rest
        controller.enqueue(new TextEncoder().encode(', then the rest'))
        controller.close()
      },
    })
    const answer = compressResponse(new Response(body, { headers: { 'Content-Type': 'text/html' } }), 'gzip')
    const first = await Promise.race([
      answer.then(() => 'answered'),
      new Promise<string>((resolve) => setTimeout(() => resolve('held back'), 2000)),
    ])
    finish()
    expect(first).toBe('answered')
    expect(decode('gzip', await bytes(await answer))).toBe('shell, then the rest')
  })

  it('keeps status and statusText', async () => {
    const res = await compressResponse(
      new Response(BIG, { status: 201, statusText: 'Created', headers: { 'Content-Type': 'text/html' } }),
      'br',
    )
    expect(res.status).toBe(201)
    expect(res.statusText).toBe('Created')
    expect(decode('br', await bytes(res))).toBe(BIG)
  })
})

describe('negotiateEncoding', () => {
  const all = ['br', 'zstd', 'gzip', 'deflate'] as const
  it.each([
    [null, null, true],
    ['', null, true],
    ['gzip', 'gzip', true],
    ['gzip;q=0.2, br;q=0.8', 'br', true],
    ['gzip;q=1.0, br;q=1', 'br', true],
    ['br;q=0', null, true],
    ['br;q=abc', null, true],
    ['br;q=1.5', null, true],
    ['*;q=0', null, false],
    ['*;q=0, identity', null, true],
    ['gzip, identity;q=0', 'gzip', false],
    ['deflate', 'deflate', true],
  ])('%j → %j (identity acceptable: %j)', (header, encoding, identityAcceptable) => {
    expect(negotiateEncoding(header, all)).toEqual({ encoding, identityAcceptable })
  })
})
