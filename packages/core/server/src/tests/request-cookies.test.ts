import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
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

  test('an answer that gains a cookie is private: no shared-cache permission survives', async () => {
    const handler = createHandler({
      App,
      routes,
      middleware: [
        rotate,
        () => new Response('{}', { headers: { 'Cache-Control': 'public, max-age=60', 'CDN-Cache-Control': 'max-age=60', 'Surrogate-Control': 'max-age=60' } }),
      ],
    })
    const res = await handler(new Request('http://localhost/'))
    expect(sent(res)).toEqual(['sid=rotated; Path=/; HttpOnly'])
    expect(res.headers.get('cache-control')).not.toMatch(/public/)
    expect(res.headers.get('cache-control')).toMatch(/private/)
    expect(res.headers.get('cdn-cache-control')).toBeNull()
    expect(res.headers.get('surrogate-control')).toBeNull()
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
