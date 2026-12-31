// @vitest-environment node
/**
 * Security headers and compression with NO config (0.60): every kind of answer
 * a real `createServer` gives carries them, `false` gives back the old
 * answers, and nothing that belongs to one visitor ends up in a cache.
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { RouterView } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { createHandler } from '@pyreon/server'
import { gunzipSync, constants } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cacheMiddleware, securityHeaders } from '../cache'
import { compressionMiddleware } from '../compression'
import { cspMiddleware, useNonce } from '../csp'
import type { CreateServerOptions } from '../entry-server'
import { createServer } from '../entry-server'
import { createISRHandler } from '../isr'
import { _resetSharedNonceWarning } from '../page-cache-control'
import type { ZeroConfig } from '../types'

const BIG = 'Pyreon compresses this paragraph. '.repeat(200)
const CSP = "object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'"
const PLATFORM = Symbol.for('pyreon.zero.platformCompression')

const Page: ComponentFn = () => h('main', null, h('p', null, BIG))

const Boom: ComponentFn = () => {
  throw new Error('render failed')
}

const NotFound: ComponentFn = () => h('p', null, 'nothing here')
const NoncePage: ComponentFn = () => h('p', { 'data-nonce': useNonce() }, 'page')

let releaseSlow: () => void
let slow: Promise<void>

const Slow: ComponentFn = (async () => {
  await slow

  return h('p', null, 'resolved-late')
}) as unknown as ComponentFn

const StreamPage: ComponentFn = () =>
  h(
    'main',
    null,
    h('h1', null, `shell ${BIG}`),
    h(Suspense as never, { fallback: h('p', null, 'loading'), children: h(Slow, null) } as never),
  )

const routes: RouteRecord[] = [
  {
    path: '/',
    component: () => h(RouterView, null),
    notFoundComponent: NotFound,
    children: [
      { path: '/', component: Page },
      { path: '/stream', component: StreamPage },
      { path: '/boom', component: Boom },
      { path: '/old', component: Page, redirect: '/' },
      { path: '/embed/chart', component: Page },
      { path: '/nonce', component: NoncePage },
    ],
  },
]

const apiRoutes = [
  { pattern: '/api/ok', module: { GET: () => Response.json({ ok: true }), POST: () => Response.json({ posted: true }) } },
  { pattern: '/api/bad', module: { GET: () => Response.json({ error: 'bad input' }, { status: 400 }) } },
  { pattern: '/api/moved', module: { GET: () => Response.redirect('https://elsewhere.example/', 302) } },
  { pattern: '/api/empty', module: { GET: () => new Response(null, { status: 204 }) } },
  { pattern: '/api/big', module: { GET: () => Response.json({ data: BIG }) } },
  { pattern: '/api/encoded', module: { GET: () => new Response(BIG, { headers: { 'Content-Type': 'text/plain', 'Content-Encoding': 'br' } }) } },
  { pattern: '/api/framed', module: { GET: () => new Response('own', { headers: { 'X-Frame-Options': 'SAMEORIGIN' } }) } },
  {
    pattern: '/api/boom',
    module: {
      GET: (): Response => {
        throw new Error('handler failed')
      },
    },
  },
]

const STRING: ZeroConfig = { mode: 'ssr', ssr: { mode: 'string' } }

function app(config: ZeroConfig = STRING, options: Partial<CreateServerOptions> = {}) {
  return createServer({ routes, apiRoutes, config, ...options })
}

function request(path: string, init: { origin?: string; method?: string; headers?: Record<string, string> } = {}): Request {
  return new Request(`${init.origin ?? 'http://site.example'}${path}`, {
    method: init.method ?? 'GET',
    headers: init.headers ?? {},
  })
}

function expectSecure(res: Response): void {
  expect(Object.fromEntries(['x-content-type-options', 'referrer-policy', 'cross-origin-opener-policy', 'permissions-policy', 'x-frame-options', 'content-security-policy'].map((n) => [n, res.headers.get(n)]))).toEqual({
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    // Not sent: it would cut a sign-in popup that returns to the app from its opener.
    'cross-origin-opener-policy': null,
    'permissions-policy': 'camera=(self), microphone=(self), geolocation=(self)',
    'x-frame-options': 'DENY',
    'content-security-policy': CSP,
  })
  expect(res.headers.get('x-xss-protection')).toBeNull()
}

beforeEach(() => {
  slow = new Promise((resolve) => (releaseSlow = resolve))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  releaseSlow()
  delete (globalThis as Record<symbol, unknown>)[PLATFORM]
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  _resetSharedNonceWarning()
})

describe('security headers are on without config', () => {
  it.each([
    ['a page', '/', 'GET', 200],
    ['a HEAD of a page', '/', 'HEAD', 200],
    ['a page nobody has', '/nope', 'GET', 404],
    ['a failed render', '/boom', 'GET', 500],
    ['a route redirect', '/old', 'GET', 307],
    ['the data endpoint', '/_pyreon/data?path=/', 'GET', 200],
    ['a bad data request', '/_pyreon/data', 'GET', 400],
    ['an unknown action', '/_zero/actions/nope', 'POST', 404],
    ['an API route', '/api/ok', 'GET', 200],
    ['an API POST', '/api/ok', 'POST', 200],
    ['an API error', '/api/bad', 'GET', 400],
    ['an API redirect', '/api/moved', 'GET', 302],
    ['an API 204', '/api/empty', 'GET', 204],
    ['a throwing API route', '/api/boom', 'GET', 500],
    ['a method no page has', '/', 'PUT', 405],
  ])('%s (%s %s)', async (_what, path, method, status) => {
    const headers = method === 'POST' ? { Origin: 'http://site.example' } : {}
    const res = await app()(request(path, { method, headers }))
    expect(res.status).toBe(status)
    expectSecure(res)
  })

  it('a streamed page', async () => {
    const res = await app({ mode: 'ssr', ssr: { mode: 'stream' } })(request('/stream'))
    expectSecure(res)
    releaseSlow()
    expect(await res.text()).toContain('resolved-late')
  })

  it('a middleware that answers, one that throws, and a route gate', async () => {
    const answer: Middleware = () => new Response('maintenance', { status: 503 })
    expectSecure(await app(STRING, { middleware: [answer] })(request('/')))
    const fail: Middleware = () => {
      throw new Error('gate failed')
    }
    const failed = await app(STRING, { middleware: [fail] })(request('/'))
    expect(failed.status).toBe(500)
    expectSecure(failed)
    const gated = app(STRING, { routeMiddleware: [{ pattern: '/', middleware: () => new Response(null, { status: 401 }) }] })
    const denied = await gated(request('/'))
    expect(denied.status).toBe(401)
    expectSecure(denied)
  })

  it('an ISR page, MISS and HIT, in mode isr and under an outer cache; the stored page has none of them', async () => {
    for (const handler of [
      app({ mode: 'isr', isr: { revalidate: 60 } }),
      // A server labels its pages `private`; the app says that this one is the same for everyone.
      createISRHandler(((inner) => (req) => inner(req))(app()), {
        revalidate: 60,
        responseFilter: (res) => new Response(res.body, { headers: { ...Object.fromEntries(res.headers), 'cache-control': 'public, max-age=60' } }),
      }),
    ]) {
      for (const state of ['MISS', 'HIT']) {
        const res = await handler(request('/'))
        expect(res.headers.get('x-isr-cache')).toBe(state)
        expectSecure(res)
        await res.text()
      }
    }
    const stored: Record<string, string>[] = []
    const store = {
      get: () => undefined,
      set: (_key: string, entry: { headers: Record<string, string> }) => void stored.push(entry.headers),
      delete: () => {},
    }
    await app({ mode: 'isr', isr: { revalidate: 60, store: store as never } })(request('/'))
    expect(stored).toHaveLength(1)
    expect(Object.keys(stored[0] ?? {}).filter((name) => /security|frame|permissions|opener|encoding/i.test(name))).toEqual([])
  })

  it('a header the answer sets itself wins, and its framing decision wins whole', async () => {
    const res = await app()(request('/api/framed'))
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(res.headers.get('content-security-policy')).not.toContain('frame-ancestors')
    const own: Middleware = (ctx) => void ctx.headers.set('Referrer-Policy', 'no-referrer')
    expect((await app(STRING, { middleware: [own] })(request('/'))).headers.get('referrer-policy')).toBe('no-referrer')
  })
})

describe('framing per route', () => {
  const PARTNER = 'https://partner.example'
  const config: ZeroConfig = { ...STRING, routeRules: { '/embed/**': { frame: ["'self'", PARTNER] } } }

  it('both headers follow the rule on its paths and the default elsewhere', async () => {
    const embed = await app(config)(request('/embed/chart'))
    expect(embed.headers.get('x-frame-options')).toBeNull()
    expect(embed.headers.get('content-security-policy')).toContain(`frame-ancestors 'self' ${PARTNER}`)
    expect(embed.headers.get('x-content-type-options')).toBe('nosniff')
    expectSecure(await app(config)(request('/')))
  })

  it('the most specific rule decides, whatever the spelling of the path', async () => {
    const strict: ZeroConfig = {
      ...STRING,
      security: { frame: 'same-origin' },
      routeRules: { '/api/**': { frame: false }, '/api/ok': { frame: 'deny' }, '/café/**': { frame: false } },
    }
    const xfo = async (path: string) => (await app(strict)(request(path))).headers.get('x-frame-options')
    expect(await xfo('/')).toBe('SAMEORIGIN')
    expect(await xfo('/api/bad')).toBeNull()
    for (const path of ['/api/ok', '/api/ok/', '/api//ok', '/api/%6Fk', '/%61pi/ok.html', '/api/ok?x=1']) expect(await xfo(path)).toBe('DENY')
    // A segment that does not decode changes nothing for the ones beside it.
    for (const path of ['/%61pi/%zz', '/caf%C3%A9/menu', '/caf%C3%A9/%zz']) expect([path, await xfo(path)]).toEqual([path, null])
  })

  it('an exact key wins over a pattern, also for the file its page is served from', async () => {
    const exact: ZeroConfig = {
      ...STRING,
      routeRules: {
        '/**': { frame: false },
        '/': { frame: 'deny' },
        '/docs/**': { frame: false },
        '/docs/*': { frame: false },
        '/docs': { frame: 'same-origin' },
      },
    }
    const xfo = async (path: string) => (await app(exact)(request(path))).headers.get('x-frame-options')
    for (const path of ['/', '/index.html', '/?x=1']) expect([path, await xfo(path)]).toEqual([path, 'DENY'])
    for (const path of ['/docs', '/docs/', '/docs.html', '/docs/index.html']) expect([path, await xfo(path)]).toEqual([path, 'SAMEORIGIN'])
    for (const path of ['/docs/intro', '/docs/intro/index.html', '/about']) expect([path, await xfo(path)]).toEqual([path, null])
  })

  it('an encoded slash gets the stricter of its two readings', async () => {
    const files: ZeroConfig = {
      ...STRING,
      security: { frame: 'same-origin' },
      routeRules: {
        '/files/**': { frame: false },
        '/files/private/**': { frame: 'deny' },
        '/docs/*': { frame: 'deny' },
        '/docs/*/*': { frame: false },
      },
    }
    const xfo = async (path: string) => (await app(files)(request(path))).headers.get('x-frame-options')
    for (const path of ['/files/private/a', '/files/private%2Fa', '/files/private%2fa', '/files%2Fprivate/a']) {
      expect([path, await xfo(path)]).toEqual([path, 'DENY'])
    }
    expect(await xfo('/files/a%2Fb')).toBeNull()
    expect(await xfo('/docs/a/b')).toBeNull()
    expect(await xfo('/docs/a%2Fb')).toBe('DENY')
  })

  it('under a route base the rule names the path without it', async () => {
    const based = app({ ...config, base: '/app/' })
    expect((await based(request('/app/embed/chart'))).headers.get('x-frame-options')).toBeNull()
    expect((await based(request('/app/'))).headers.get('x-frame-options')).toBe('DENY')
    // The same page answers without the base too (a proxy may have removed it), so it has the same rule.
    expect((await based(request('/embed/chart'))).headers.get('x-frame-options')).toBeNull()
    expect((await based(request('/application/embed/chart'))).headers.get('x-frame-options')).toBe('DENY')
  })
})

describe('Strict-Transport-Security', () => {
  const hsts = async (origin: string, config: ZeroConfig = STRING) =>
    (await app(config)(request('/api/ok', { origin }))).headers.get('strict-transport-security')

  it('only on production https, and never for a local host', async () => {
    expect(await hsts('https://site.example')).toBeNull() // not production
    vi.stubEnv('NODE_ENV', 'production')
    expect(await hsts('https://site.example')).toBe('max-age=31536000')
    expect(await hsts('http://site.example')).toBeNull()
    for (const host of ['localhost', 'localhost:3000', 'app.localhost', '127.0.0.1', '192.168.1.20:8443', '[::1]', 'nas.local', 'app.test']) {
      expect([host, await hsts(`https://${host}`)]).toEqual([host, null])
    }
    expect(await hsts('https://site.example', { ...STRING, security: { hsts: false } })).toBeNull()
  })

  it('an app that sends its own keeps it', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const own: Middleware = (ctx) => void ctx.headers.set('Strict-Transport-Security', 'max-age=5')
    const res = await app(STRING, { middleware: [own] })(request('/', { origin: 'https://site.example' }))
    expect(res.headers.get('strict-transport-security')).toBe('max-age=5')
  })
})

describe('compression is on without config', () => {
  const gzip = { 'Accept-Encoding': 'gzip' }

  it('compresses a page and an API answer once', async () => {
    for (const path of ['/', '/api/big']) {
      const res = await app()(request(path, { headers: gzip }))
      expect(res.headers.get('content-encoding')).toBe('gzip')
      expect(res.headers.get('vary')).toBe('Accept-Encoding')
      expect(gunzipSync(Buffer.from(await res.arrayBuffer())).toString()).toContain(BIG)
    }
  })

  it('leaves a body that already has a Content-Encoding alone', async () => {
    const res = await app()(request('/api/encoded', { headers: { 'Accept-Encoding': 'br, gzip' } }))
    expect(res.headers.get('content-encoding')).toBe('br')
    expect(await res.text()).toBe(BIG)
  })

  it('does nothing where the platform compresses', async () => {
    ;(globalThis as Record<symbol, unknown>)[PLATFORM] = 'cloudflare'
    const res = await app()(request('/', { headers: gzip }))
    expect(res.headers.get('content-encoding')).toBeNull()
    expect(res.headers.get('vary')).toBeNull()
  })

  it('a streamed page sends its first bytes while the slow part is still pending', async () => {
    const res = await app({ mode: 'ssr', ssr: { mode: 'stream' } })(request('/stream', { headers: gzip }))
    expect(res.headers.get('content-encoding')).toBe('gzip')
    const reader = (res.body as ReadableStream<Uint8Array>).getReader()
    const parts: Buffer[] = []
    const text = () => gunzipSync(Buffer.concat(parts), { finishFlush: constants.Z_SYNC_FLUSH }).toString()
    // `slow` resolves only below: a compressor (or a size check) that waited
    // for the whole body would hang here.
    while (parts.length === 0 || !text().includes('shell')) {
      const { value, done } = await reader.read()
      expect(done).toBe(false)
      parts.push(Buffer.from(value as Uint8Array))
    }
    expect(text()).not.toContain('resolved-late')
    releaseSlow()
    for (let next = await reader.read(); !next.done; next = await reader.read()) parts.push(Buffer.from(next.value))
    expect(gunzipSync(Buffer.concat(parts)).toString()).toContain('resolved-late')
  })

  it('a small body whose size was not declared keeps a known size', async () => {
    const res = await app()(request('/api/ok', { headers: gzip }))
    expect(res.headers.get('content-encoding')).toBeNull()
    const { value, done } = await (res.body as ReadableStream<Uint8Array>).getReader().read()
    expect([done, new TextDecoder().decode(value)]).toEqual([false, '{"ok":true}'])
  })

  it('a range request is answered uncompressed', async () => {
    const res = await app()(request('/api/big', { headers: { ...gzip, Range: 'bytes=0-9' } }))
    expect(res.headers.get('content-encoding')).toBeNull()
  })

  it('`filter` from the entry config skips a response', async () => {
    const filter = (req: Request) => !new URL(req.url).pathname.startsWith('/api/')
    const server = app({ ...STRING, compression: { filter } })
    expect((await server(request('/api/big', { headers: gzip }))).headers.get('content-encoding')).toBeNull()
    expect((await server(request('/', { headers: gzip }))).headers.get('content-encoding')).toBe('gzip')
  })
})

describe('`false` gives back the old answers', () => {
  const off: ZeroConfig = { ...STRING, security: false, compression: false }

  it.each(['/', '/nope', '/api/ok', '/api/moved', '/api/boom', '/_pyreon/data?path=/'])('%s: not one header more', async (path) => {
    vi.stubEnv('NODE_ENV', 'production')
    const res = await app(off)(request(path, { origin: 'https://site.example', headers: { 'Accept-Encoding': 'gzip' } }))
    const added = [...res.headers.keys()].filter((name) => /security|frame|sniff|content-type-options|permissions|opener|referrer|encoding|vary/i.test(name))
    expect(added).toEqual([])
  })

  it('the two middlewares work in a list again', async () => {
    const server = app(off, { middleware: [compressionMiddleware(), securityHeaders()] })
    const res = await server(request('/', { headers: { 'Accept-Encoding': 'gzip' } }))
    expectSecure(res)
    expect(res.headers.get('content-encoding')).toBe('gzip')
  })
})

describe('the config key owns it: a middleware that does the same', () => {
  const run = async (middleware: Middleware, config = STRING) => {
    const seen: unknown[] = []
    const server = app(config, { middleware: [middleware], onError: (error) => void seen.push(error) })
    const res = await server(request('/', { headers: { 'Accept-Encoding': 'gzip' } }))

    return { res, message: seen.map(String).join('\n') }
  }

  it('is an error in development that names the key and the codemod', async () => {
    const security = await run(securityHeaders())
    expect(security.res.status).toBe(500)
    expect(security.message).toMatch(/\[Pyreon\] securityHeaders\(\) is in a middleware list.*`security`.*codemod zero-security-defaults/s)
    const compression = await run(compressionMiddleware())
    expect(compression.message).toMatch(/\[Pyreon\] compressionMiddleware\(\) is in a middleware list.*`compression`/s)
    // Found inside a route's own middleware too, where no list shows it.
    const nested: Middleware = (ctx) => securityHeaders()(ctx)
    expect((await run(nested)).message).toContain('securityHeaders() is in a middleware list')
  })

  it('takes the request over in production, so its filter still protects', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { res } = await run(compressionMiddleware({ filter: () => false }))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-encoding')).toBeNull()
    const once = await run(compressionMiddleware({ encodings: ['gzip'] }))
    expect(gunzipSync(Buffer.from(await once.res.arrayBuffer())).toString()).toContain(BIG)
    const framed = await run(securityHeaders({ frame: 'same-origin' }))
    expect(framed.res.headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(framed.res.headers.get('content-security-policy')).toContain("frame-ancestors 'self'")
  })

  it('both stay the way to do it on a plain createHandler', async () => {
    const handler = createHandler({ App: Page, routes, middleware: [compressionMiddleware(), securityHeaders()] })
    const res = await handler(request('/', { headers: { 'Accept-Encoding': 'gzip' } }))
    expectSecure(res)
    expect(res.headers.get('content-encoding')).toBe('gzip')
  })
})

describe('no nonce in a shared copy', () => {
  const nonce = cspMiddleware({ directives: { scriptSrc: ["'self'", "'nonce'"] } })
  const nonceOf = (res: Response) => /'nonce-([^']+)'/.exec(res.headers.get('content-security-policy') ?? '')?.[1]

  it('ISR never stores a page with one: every visitor gets its own', async () => {
    const handler = app({ mode: 'isr', isr: { revalidate: 60, sharedCache: {} } }, { middleware: [nonce] })
    const seen = new Set<string | undefined>()
    for (let i = 0; i < 2; i++) {
      const res = await handler(request('/nonce'))
      const value = nonceOf(res)
      expect(value).toBeTruthy()
      expect(await res.text()).toContain(`data-nonce="${value}"`)
      expect(res.headers.get('x-isr-cache')).not.toBe('HIT')
      expect(res.headers.get('cache-control')).toBe('private, no-cache')
      seen.add(value)
    }
    expect(seen.size).toBe(2)
  })

  it.each([false, true])('cacheMiddleware cannot make it public (report-only: %s)', async (reportOnly) => {
    const rule = cacheMiddleware({ rules: [{ match: '/*', control: 'public, max-age=0, s-maxage=300' }] })
    const csp = cspMiddleware({ directives: { scriptSrc: ["'nonce'"] }, reportOnly })
    const cdn: Middleware = (ctx) => void ctx.headers.set('CDN-Cache-Control', 'max-age=300')
    const res = await app(STRING, { middleware: [rule, csp, cdn] })(request('/nonce'))
    expect(res.headers.get('cache-control')).toBe('private, max-age=0')
    expect(res.headers.get('cdn-cache-control')).toBeNull()
    expect(vi.mocked(console.warn).mock.calls.flat().join('\n')).toContain('[Pyreon] A page with a CSP nonce asked a shared cache')
    // Without a nonce the rule applies as written.
    const plain = await app(STRING, { middleware: [rule] })(request('/nonce'))
    expect(plain.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=300')
  })
})
