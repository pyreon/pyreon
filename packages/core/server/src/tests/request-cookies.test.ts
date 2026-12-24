import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { _provideTransfer, type TransferPart } from '@pyreon/reactivity/internal'
import { notFound, redirect, RouterView } from '@pyreon/router'
import type { RouteRecord } from '@pyreon/router'
import { createHandler } from '../handler'
import type { Middleware } from '../middleware'
import { _withRequestCookies } from '../request-cookies'

// #5176: the cookies a request's middleware and loaders put on `ctx.headers`
// go out on WHATEVER answers the request, not only on a rendered page.
const App: ComponentFn = () => h(RouterView, null)
const Page: ComponentFn = () => h('p', null, 'page')

/** Middleware that sets a session cookie, as a session store rotating it does. */
const rotate: Middleware = (ctx) => {
  ctx.headers.append('Set-Cookie', 'sid=rotated; Path=/; HttpOnly')
}

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
const routes: RouteRecord[] = [
  { path: '/', component: Page },
  { path: '/redir', component: Page, loader: () => { throw redirect('/') } },
  { path: '/boom', component: Page, loader: () => { throw new Error('boom') } },
  { path: '/guard-nf', component: Page, beforeEnter: () => { throw notFound() } },
]

function sent(res: Response): string[] {
  return res.headers.getSetCookie()
}

describe('the request’s cookies reach every answer (#5176)', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => errorSpy.mockRestore())

  const answers: Array<[string, Middleware[], string, RequestInit?]> = [
    ['a later middleware’s 302 (a gate)', [rotate, () => new Response(null, { status: 302, headers: { Location: '/login' } })], '/'],
    ['a later middleware’s 401', [rotate, () => new Response('no', { status: 401 })], '/'],
    ['Response.redirect() (immutable headers)', [rotate, () => Response.redirect('http://localhost/login', 302)], '/'],
    ['a middleware that throws (500)', [rotate, () => { throw new Error('db down') }], '/'],
    ['a loader’s redirect', [rotate], '/redir'],
    ['a failed render', [rotate], '/boom'],
    ['a guard’s notFound()', [rotate], '/guard-nf'],
    ['the 405 for a POST nothing handled', [rotate], '/', { method: 'POST' }],
    ['the rendered page (unchanged)', [rotate], '/'],
  ]

  for (const mode of ['string', 'stream'] as const) {
    for (const [label, middleware, path, init] of answers) {
      test(`${mode}: ${label} carries the cookie once`, async () => {
        const handler = createHandler({ App, routes, middleware, mode })
        const res = await handler(new Request(`http://localhost${path}`, init))
        expect(sent(res)).toEqual(['sid=rotated; Path=/; HttpOnly'])
        await res.body?.cancel()
      })
    }
  }

  test('a cookie the answer sets itself wins over the middleware’s for the same name, domain and path', async () => {
    const handler = createHandler({
      App,
      routes,
      middleware: [
        rotate,
        (ctx) => {
          ctx.headers.append('Set-Cookie', 'theme=dark; Path=/')
        },
        () => new Response(null, { status: 302, headers: { Location: '/', 'Set-Cookie': 'sid=; Path=/; Max-Age=0' } }),
      ],
    })
    const res = await handler(new Request('http://localhost/'))
    expect(sent(res)).toEqual(['theme=dark; Path=/', 'sid=; Path=/; Max-Age=0'])
  })

  test('an answer that gains a cookie is private: it keeps no cache permission', async () => {
    const handler = createHandler({
      App,
      routes,
      middleware: [rotate, () => new Response('{}', { headers: { 'Cache-Control': 'max-age=60' } })],
    })
    const res = await handler(new Request('http://localhost/'))
    expect(sent(res)).toEqual(['sid=rotated; Path=/; HttpOnly'])
    expect(res.headers.get('cache-control')).toMatch(/private/)
  })

  // A locale or A/B cookie must not turn the CDN off, and a cookie must never
  // be stored with a shared answer: such an answer never carries cookies.
  for (const [label, grant] of [
    ['public', { 'Cache-Control': 'public, max-age=60' }],
    ['s-maxage', { 'Cache-Control': 'max-age=0, s-maxage=600' }],
    ['CDN-Cache-Control', { 'CDN-Cache-Control': 'max-age=60' }],
    ['Surrogate-Control', { 'Surrogate-Control': 'max-age=60' }],
  ] as const) {
    test(`an answer that grants shared caching itself (${label}) stays exactly as it is`, async () => {
      const own = new Response('{}', { headers: grant })
      const handler = createHandler({ App, routes, middleware: [rotate, () => own] })
      const res = await handler(new Request('http://localhost/'))
      expect(res).toBe(own)
      expect(sent(res)).toEqual([])
      expect(res.headers.get('x-pyreon-per-visitor')).toBeNull()
    })
  }

  for (const [label, grant] of [
    ['public, no-store', { 'Cache-Control': 'public, no-store' }],
    ['a CDN no-store next to public', { 'Cache-Control': 'public, max-age=60', 'CDN-Cache-Control': 'no-store' }],
  ] as const) {
    test(`no-store wins (${label}): the cookie is carried and the answer goes out private`, async () => {
      const handler = createHandler({ App, routes, middleware: [rotate, () => new Response('{}', { headers: grant })] })
      const res = await handler(new Request('http://localhost/'))
      expect(sent(res)).toEqual(['sid=rotated; Path=/; HttpOnly'])
      expect(res.headers.get('cache-control')).toMatch(/private/)
      expect(res.headers.get('cache-control')).not.toMatch(/public/)
    })
  }

  test('a CDN header that forbids storing grants nothing: the cookie is carried', async () => {
    const handler = createHandler({
      App,
      routes,
      middleware: [rotate, () => new Response('{}', { headers: { 'CDN-Cache-Control': 'no-store' } })],
    })
    expect(sent(await handler(new Request('http://localhost/')))).toEqual(['sid=rotated; Path=/; HttpOnly'])
  })

  test('an answer that sets a cookie of its own and grants shared caching keeps it, as before', async () => {
    const own = new Response('{}', { headers: { 'Cache-Control': 'public, max-age=60', 'Set-Cookie': 'ab=b; Path=/' } })
    const handler = createHandler({ App, routes, middleware: [rotate, () => own] })
    const res = await handler(new Request('http://localhost/'))
    expect(res).toBe(own)
    expect(sent(res)).toEqual(['ab=b; Path=/'])
  })

  test('one module-level Response returned to every visitor is never edited', async () => {
    const DENIED = new Response(null, { status: 401, headers: { 'X-Static': '1' } })
    const handler = createHandler({
      App,
      routes,
      middleware: [
        (ctx) => {
          ctx.headers.append('Set-Cookie', `sid=${ctx.req.headers.get('x-visitor')}; Path=/`)
        },
        () => DENIED,
      ],
    })
    const a = await handler(new Request('http://localhost/', { headers: { 'x-visitor': 'a' } }))
    const b = await handler(new Request('http://localhost/', { headers: { 'x-visitor': 'b' } }))
    expect([sent(a), sent(b)]).toEqual([['sid=a; Path=/'], ['sid=b; Path=/']])
    expect([...DENIED.headers]).toEqual([['x-static', '1']])
  })

  test('only Set-Cookie is carried onto a Response something returned', async () => {
    const handler = createHandler({
      App,
      routes,
      middleware: [
        (ctx) => {
          ctx.headers.set('X-Frame-Options', 'DENY')
          ctx.headers.set('Access-Control-Allow-Origin', 'https://app.example')
        },
        rotate,
        () => Response.json({ ok: true }),
      ],
    })
    const res = await handler(new Request('http://localhost/api'))
    expect(sent(res)).toEqual(['sid=rotated; Path=/; HttpOnly'])
    expect(res.headers.get('x-frame-options')).toBeNull()
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
    expect(res.headers.get('content-type')).toMatch(/application\/json/)
  })

  test('a request whose middleware set no cookie gets the very same Response back', async () => {
    const own = new Response(null, { status: 204, headers: { 'Cache-Control': 'public, max-age=60' } })
    const handler = createHandler({ App, routes, middleware: [() => own] })
    const res = await handler(new Request('http://localhost/'))
    expect(res).toBe(own)
    expect(res.headers.get('cache-control')).toBe('public, max-age=60')
  })
})

describe('_withRequestCookies', () => {
  test('the last value set for a name, domain and path goes out, once', () => {
    const headers = new Headers()
    headers.append('Set-Cookie', 'a=1; Path=/')
    headers.append('Set-Cookie', 'a=2; Path=/')
    headers.append('Set-Cookie', 'a=3; Path=/admin')
    headers.append('Set-Cookie', 'a=4; Path=/; Domain=.Example.com')
    const res = _withRequestCookies(new Response(null, { headers: { 'Set-Cookie': 'a=own; Path=/; Domain=example.com' } }), headers)
    expect(res.headers.getSetCookie()).toEqual(['a=2; Path=/', 'a=3; Path=/admin', 'a=own; Path=/; Domain=example.com'])
  })

  test('nothing to add returns the same Response', () => {
    const headers = new Headers({ 'Set-Cookie': 'a=1; Path=/' })
    const res = new Response(null, { headers: { 'Set-Cookie': 'a=1; Path=/' } })
    expect(_withRequestCookies(res, headers)).toBe(res)
  })
})

describe('_withRequestCookies: answers that cannot be rebuilt', () => {
  const carried = new Headers({ 'Set-Cookie': 'locale=en; Path=/' })

  test('a protocol switch (101) is returned untouched', () => {
    // A spec-conforming Response constructor refuses 101, so fake its status.
    const switching = new Response(null, { status: 200 })
    Object.defineProperty(switching, 'status', { value: 101 })
    expect(_withRequestCookies(switching, carried)).toBe(switching)
  })

  test('a Cloudflare WebSocket answer is returned untouched', () => {
    const upgrade = new Response(null, { status: 200 })
    Object.defineProperty(upgrade, 'webSocket', { value: {} })
    expect(_withRequestCookies(upgrade, carried)).toBe(upgrade)
  })

  test('a network error (Response.error(), status 0) is returned untouched', () => {
    // Its copy would throw: `new Response()` refuses status 0.
    const failed = Response.error()
    expect(_withRequestCookies(failed, carried)).toBe(failed)
  })

  test('the copy keeps Cloudflare’s encodeBody', () => {
    const inits: ResponseInit[] = []
    const Real = globalThis.Response
    class Recording extends Real {
      constructor(body?: BodyInit | null, init?: ResponseInit) {
        super(body, init)
        if (init !== undefined) inits.push(init)
      }
    }
    const precompressed = new Real('gz', { headers: { 'Content-Encoding': 'gzip' } })
    Object.defineProperty(precompressed, 'encodeBody', { value: 'manual' })
    vi.stubGlobal('Response', Recording)
    try {
      _withRequestCookies(precompressed, carried)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(inits.at(-1)).toMatchObject({ encodeBody: 'manual' })
  })

  test('Partitioned is part of a cookie’s identity', () => {
    const headers = new Headers()
    headers.append('Set-Cookie', 'id=1; Path=/; Secure; Partitioned')
    const res = _withRequestCookies(new Response(null, { headers: { 'Set-Cookie': 'id=2; Path=/; Secure' } }), headers)
    expect(res.headers.getSetCookie()).toEqual(['id=1; Path=/; Secure; Partitioned', 'id=2; Path=/; Secure'])
  })

  test('a name is what the browser stores: spaces and tabs around it do not count, any other character does', () => {
    const headers = new Headers()
    headers.append('Set-Cookie', 'id=1; Path=/')
    const own = (cookie: string): string[] =>
      _withRequestCookies(new Response(null, { headers: { 'Set-Cookie': cookie } }), headers).headers.getSetCookie()

    expect(own('id \t=2; \tPath = / ')).toEqual(['id \t=2; \tPath = /'])
    for (const char of ['\u00a0', '\v', '\f']) {
      expect(own(`${char}id=2; Path=/`)).toEqual(['id=1; Path=/', `${char}id=2; Path=/`])
      expect(own(`id=2; Path=/${char}`)).toEqual(['id=1; Path=/', `id=2; Path=/${char}`])
      expect(own(`id=2; ${char}Path=/`)).toEqual(['id=1; Path=/', `id=2; ${char}Path=/`])
    }
  })
})

// #5163 writes store state into a streamed page at every interleave point,
// after the response's headers left. Those scripts read only the request's
// store registry: the cookies and the per-visitor decision are the same
// with and without them.
describe('streamed transfer scripts leave the cookies and the private rule alone', () => {
  const SSR = Symbol.for('pyreon.ssr')
  const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

  /** The active request's store registry. */
  function storeRegistry(): Map<string, unknown> {
    const resolve = (globalThis as { __PYREON_REQUEST_REGISTRY__?: (n: string) => Map<string, unknown> | undefined })
      .__PYREON_REQUEST_REGISTRY__

    return resolve!('store')!
  }

  // The producer @pyreon/store registers when it loads.
  _provideTransfer('store', () => storeRegistry() as Map<string, TransferPart>)

  /** An entry that follows the transfer writer's contract, in the active request's store registry. */
  function storeEntry(id: string, state: Record<string, unknown>): void {
    storeRegistry().set(id, {
      get state() {
        return { ...state }
      },
      [SSR]: true,
    })
  }

  async function Late(props: { state: { n: number } }) {
    await tick(5)
    props.state.n = 2

    return h('p', null, 'late')
  }

  function page(withStore: boolean): ComponentFn {
    return () => {
      const state = { n: 1 }
      if (withStore) storeEntry('counter', state)

      return h('div', null, h('p', null, 'shell'), h(Suspense, { fallback: 'wait' }, h(Late as unknown as ComponentFn, { state })))
    }
  }

  const visitor: Middleware = (ctx) => {
    ctx.headers.append('Set-Cookie', 'sid=rotated; Path=/; HttpOnly')
    ctx.headers.append('Set-Cookie', 'locale=en; Path=/')
    ctx.headers.set('Cache-Control', 'public, max-age=60')
    ctx.locals.user = { id: 'u1' }
  }

  test('the same Set-Cookie and Cache-Control with and without the scripts', async () => {
    const answer = async (withStore: boolean) => {
      // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: one page
      const handler = createHandler({ App, routes: [{ path: '/', component: page(withStore) }], middleware: [visitor], mode: 'stream', clientEntry: false })
      const res = await handler(new Request('http://localhost/'))

      return { cookies: sent(res), cache: res.headers.get('cache-control'), html: await res.text() }
    }
    const plain = await answer(false)
    const withScripts = await answer(true)
    expect(withScripts.html.match(/<script[^>]*>[^<]*__PYREON_TRANSFER__/g)?.length).toBe(2)
    expect(plain.html).not.toContain('__PYREON_TRANSFER__')
    expect(withScripts.cookies).toEqual(['sid=rotated; Path=/; HttpOnly', 'locale=en; Path=/'])
    expect(withScripts.cookies).toEqual(plain.cookies)
    // The visitor's locals make the page private either way.
    expect(withScripts.cache).toBe(plain.cache)
    expect(withScripts.cache).not.toContain('public')
  })
})
