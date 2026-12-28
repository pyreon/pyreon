/**
 * A gate's answer to a client navigation's data request, on the wire (#5084).
 *
 * Every client navigation to a route with a server loader is a `fetch` of
 * `/_pyreon/data?path=<page>`, and the page's gates (app-wide and route
 * middleware) run on it first. A gate's raw 302 was FOLLOWED by `fetch` to the
 * login page's HTML (`res.json()` then threw), `requireUser`'s `next=` named the
 * internal endpoint, and a 401 surfaced as "data endpoint returned HTTP 401".
 * The pipeline now presents the PAGE url to the gates and turns their answer
 * into the JSON envelope the router understands.
 *
 * Node environment on purpose: happy-dom's `Headers` hides `Set-Cookie` (a
 * browser forbids reading it), and the cookie surviving is one of the claims.
 * The client navigations are in `data-request-gate-client.test.ts`.
 */
import type { Middleware } from '@pyreon/server'
import { describe, expect, it } from 'vitest'
import { dataUrl, get, makeServer, ORIGIN } from './data-request-gate.fixture'
import { dataRequestOf, requestUrl } from '../data-request'
import { loggerMiddleware } from '../logger'
import { rateLimitMiddleware } from '../rate-limit'
import { seoMiddleware } from '../seo'

describe('a gate redirect answering a data request becomes the { redirect } envelope', () => {
  it('requireUser({ redirectTo }) on a _layout: 200 JSON, private no-store, next= the page', async () => {
    const res = await get(makeServer(), dataUrl('/dash'), { headers: { accept: 'application/json' } })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/json')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('location')).toBeNull()
    expect(await res.json()).toEqual({ redirect: { to: '/login?next=%2Fdash', status: 302 } })
  })

  it('next= keeps the page query, never the endpoint URL', async () => {
    const res = await get(makeServer(), dataUrl('/dash?tab=billing'))
    expect(await res.json()).toEqual({ redirect: { to: '/login?next=%2Fdash%3Ftab%3Dbilling', status: 302 } })
  })

  it('an app-level middleware redirect built from ctx.url', async () => {
    const authEverywhere: Middleware = (ctx) => {
      if (ctx.url.pathname === '/login' || ctx.req.headers.get('x-user')) return undefined
      return Response.redirect(new URL(`/login?next=${encodeURIComponent(ctx.url.pathname)}`, ctx.url), 302)
    }
    const res = await get(makeServer([authEverywhere]), dataUrl('/open'))
    expect(await res.json()).toEqual({ redirect: { to: '/login?next=%2Fopen', status: 302 } })
  })

  it('a full page load (no JS) is still the gate’s real 302 with next= the page', async () => {
    const res = await get(makeServer(), '/dash?tab=1')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login?next=%2Fdash%3Ftab%3D1')
  })

  it('Set-Cookie and Vary on the gate redirect survive into the envelope', async () => {
    const res = await get(makeServer(), dataUrl('/cookie'))
    expect(res.status).toBe(200)
    expect(res.headers.getSetCookie()).toEqual(['flash=please-sign-in; Path=/; HttpOnly'])
    expect(res.headers.get('vary')).toContain('Cookie')
    expect(await res.json()).toEqual({ redirect: { to: '/login', status: 302 } })
  })

  it('a cross-origin redirect is passed as an absolute URL, carrying the page URL', async () => {
    const res = await get(makeServer(), dataUrl('/sso'))
    expect(await res.json()).toEqual({
      redirect: { to: `https://auth.example.com/login?return=${encodeURIComponent(`${ORIGIN}/sso`)}`, status: 302 },
    })
  })

  it('a target built from ctx.req.url (the endpoint URL) is rewritten to the page', async () => {
    const fromRawRequest: Middleware = (ctx) => {
      if (ctx.url.pathname !== '/open') return undefined
      const raw = new URL(ctx.req.url)
      return Response.redirect(new URL(`/login?next=${encodeURIComponent(raw.pathname + raw.search)}`, raw), 302)
    }
    const res = await get(makeServer([fromRawRequest]), dataUrl('/open'))
    expect(await res.json()).toEqual({ redirect: { to: '/login?next=%2Fopen', status: 302 } })
  })

  it('rewriting next= leaves the rest of the query byte-for-byte (no %20 → + re-encoding)', async () => {
    const withExtras: Middleware = (ctx) => {
      if (ctx.url.pathname !== '/open') return undefined
      const raw = new URL(ctx.req.url)
      return new Response(null, {
        status: 302,
        headers: { location: `/login?q=a%20b&next=${encodeURIComponent(raw.pathname + raw.search)}&r=%7E` },
      })
    }
    const res = await get(makeServer([withExtras]), dataUrl('/open'))
    expect(await res.json()).toEqual({ redirect: { to: '/login?q=a%20b&next=%2Fopen&r=%7E', status: 302 } })
  })

  it('a redirect to the endpoint URL itself on another scheme (http→https) becomes its page', async () => {
    const canonical: Middleware = (ctx) => {
      if (ctx.req.headers.get('x-forwarded-proto') !== 'http') return undefined
      const raw = new URL(ctx.req.url)
      raw.protocol = 'https:'

      return Response.redirect(raw.href, 301)
    }
    const res = await get(makeServer([canonical]), dataUrl('/open?q=1'), { headers: { 'x-forwarded-proto': 'http' } })
    expect(await res.json()).toEqual({ redirect: { to: 'https://localhost/open?q=1', status: 301 } })
  })

  it('a non-http(s) Location is never handed to the client: the page loads as a document', async () => {
    const evil: Middleware = (ctx) =>
      ctx.url.pathname === '/open'
        ? new Response(null, { status: 302, headers: { location: 'javascript:alert(1)' } })
        : undefined
    const res = await get(makeServer([evil]), dataUrl('/open'))
    expect(await res.json()).toEqual({ document: true })
  })

  it("under a base: the gate sees the based page, and requireUser's `redirectTo` is a path of the app", async () => {
    const server = makeServer([], '/app/')
    const wire = await get(server, dataUrl('/dash', '/app'))
    expect(await wire.json()).toEqual({ redirect: { to: '/login?next=%2Fapp%2Fdash', status: 302 } })
    const full = await get(server, '/app/dash')
    expect(full.headers.get('location')).toBe('/app/login?next=%2Fapp%2Fdash')
  })

  it('under a base: a target outside the base stays absolute, so the client loads it as a document', async () => {
    const toOutside: Middleware = (ctx) =>
      ctx.url.pathname === '/app/open' ? Response.redirect(new URL('/login', ctx.url), 302) : undefined
    const wire = await get(makeServer([toOutside], '/app/'), dataUrl('/open', '/app'))
    expect(await wire.json()).toEqual({ redirect: { to: `${ORIGIN}/login`, status: 302 } })
  })

  it('under a base: a same-origin target inside the base becomes a base-less router path', async () => {
    const toLoginInBase: Middleware = (ctx) =>
      ctx.url.pathname === '/app/open' ? Response.redirect(new URL('/app/login?from=gate', ctx.url), 307) : undefined
    const wire = await get(makeServer([toLoginInBase], '/app/'), dataUrl('/open', '/app'))
    expect(await wire.json()).toEqual({ redirect: { to: '/login?from=gate', status: 307 } })
  })
})

describe('a refusing gate answering a data request becomes { document: true } with its status', () => {
  it('requireUser() without redirectTo: 401 kept, JSON envelope, no loader data', async () => {
    const wire = await get(makeServer(), dataUrl('/locked'))
    expect(wire.status).toBe(401)
    expect(wire.headers.get('content-type')).toBe('application/json')
    expect(wire.headers.get('cache-control')).toBe('private, no-store')
    const body = await wire.text()
    expect(JSON.parse(body)).toEqual({ document: true })
    expect(body).not.toContain('SECRET_glocked')
    // What the document load then shows: the gate's own answer.
    const full = await get(makeServer(), '/locked')
    expect(full.status).toBe(401)
    expect(await full.text()).toBe('Unauthorized')
  })

  it('a 403 gate: its shared-cache headers never reach the envelope', async () => {
    const wire = await get(makeServer(), dataUrl('/forbidden'))
    expect(wire.status).toBe(403)
    expect(wire.headers.get('cache-control')).toBe('private, no-store')
    expect(await wire.json()).toEqual({ document: true })
  })

  it('an admitted request still gets the data', async () => {
    const res = await get(makeServer(), dataUrl('/open'))
    expect(res.status).toBe(200)
    expect(JSON.stringify(await res.json())).toContain('OPEN')
  })
})

describe('the gates see the PAGE on a data request', () => {
  it('ctx.url / ctx.path are the page; ctx.req.url is still the endpoint URL', async () => {
    const seen: Array<{ url: string; path: string; req: string }> = []
    const probe: Middleware = (ctx) => {
      seen.push({ url: ctx.url.href, path: ctx.path, req: ctx.req.url })
    }
    await get(makeServer([probe]), dataUrl('/open?x=1'))
    expect(seen).toEqual([{ url: `${ORIGIN}/open?x=1`, path: '/open?x=1', req: `${ORIGIN}${dataUrl('/open?x=1')}` }])
  })

  it('a path-scoped app middleware now gates the data of the pages it guards', async () => {
    // Before: `ctx.url.pathname` was `/_pyreon/data`, so this rule never ran
    // for a client navigation and `/admin/report`'s server data was served.
    const adminOnly: Middleware = (ctx) =>
      ctx.url.pathname.startsWith('/admin') && ctx.req.headers.get('x-admin') !== 'yes'
        ? new Response('Forbidden', { status: 403 })
        : undefined
    const server = makeServer([adminOnly])
    const denied = await get(server, dataUrl('/admin/report'))
    expect(denied.status).toBe(403)
    expect(await denied.text()).not.toContain('ADMIN_SECRET')
    const ok = await get(server, dataUrl('/admin/report'), { headers: { 'x-admin': 'yes' } })
    expect(JSON.stringify(await ok.json())).toContain('ADMIN_SECRET')
  })

  it('an invalid target is not translated: the endpoint answers 400', async () => {
    const res = await get(makeServer(), '/_pyreon/data?path=%2F%5Cevil.com')
    expect(res.status).toBe(400)
  })
})

describe('HEAD on a data request', () => {
  it('a gate redirect: the envelope status and headers, no body', async () => {
    const res = await get(makeServer(), dataUrl('/dash'), { method: 'HEAD' })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/json')
    expect(res.headers.get('location')).toBeNull()
    expect(await res.text()).toBe('')
  })

  it('an admitted request: the endpoint answers HEAD like GET, without the body', async () => {
    const head = await get(makeServer(), dataUrl('/open'), { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('content-type')).toBe('application/json')
    expect(await head.text()).toBe('')
  })

  it('other methods are still refused', async () => {
    const res = await get(makeServer(), dataUrl('/open'), { method: 'POST' })
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('GET, HEAD')
  })
})

// Review of #5092: the gates see the page URL on a data request, so a
// middleware that targets ENDPOINTS by path must still see the endpoint. Each
// first-party middleware that matches by path is checked here; user code
// asks `dataRequestOf(ctx)` / `requestUrl(ctx)` (`@pyreon/zero/server`).
describe('path-matching middleware on a data request', () => {
  it('dataRequestOf(ctx) says it is one, with the endpoint URL and the page; requestUrl(ctx) is the endpoint URL', async () => {
    const seen: unknown[] = []
    const probe: Middleware = (ctx) => {
      const info = dataRequestOf(ctx)
      seen.push({ info: info && { endpoint: info.endpointUrl.href, page: info.page.href }, request: requestUrl(ctx).href })
    }
    const server = makeServer([probe])
    await get(server, dataUrl('/open?x=1'))
    await get(server, '/open?x=1')
    expect(seen).toEqual([
      { info: { endpoint: `${ORIGIN}${dataUrl('/open?x=1')}`, page: `${ORIGIN}/open?x=1` }, request: `${ORIGIN}${dataUrl('/open?x=1')}` },
      { info: null, request: `${ORIGIN}/open?x=1` },
    ])
  })

  it("rateLimitMiddleware({ include: ['/_pyreon/*'] }) still limits data requests", async () => {
    const server = makeServer([rateLimitMiddleware({ max: 1, include: ['/_pyreon/*'] })])
    expect((await get(server, dataUrl('/open'))).status).toBe(200)
    const limited = await get(server, dataUrl('/open'))
    expect(limited.status).toBe(429)
    expect(await limited.json()).toEqual({ document: true })
  })

  it("rateLimitMiddleware({ include: ['/admin/*'] }) also limits the data of /admin pages", async () => {
    const server = makeServer([rateLimitMiddleware({ max: 1, include: ['/admin/*'] })])
    await get(server, dataUrl('/admin/report'))
    expect((await get(server, dataUrl('/admin/report'))).status).toBe(429)
    expect((await get(server, dataUrl('/open'))).status).toBe(200)
  })

  it("rateLimitMiddleware({ exclude: ['/_pyreon/*'] }) leaves data requests alone", async () => {
    const server = makeServer([rateLimitMiddleware({ max: 1, exclude: ['/_pyreon/*'] })])
    await get(server, dataUrl('/open'))
    expect((await get(server, dataUrl('/open'))).status).toBe(200)
  })

  it('loggerMiddleware logs the URL the request was sent to', async () => {
    const lines: string[] = []
    const server = makeServer([
      loggerMiddleware({
        format: (e) => {
          lines.push(e.path)
          return null
        },
      }),
    ])
    await get(server, dataUrl('/open?x=1'))
    expect(lines).toEqual([dataUrl('/open?x=1')])
  })

  it('an endpoint middleware answers only its own URL, never a data request for that path', async () => {
    const server = makeServer([seoMiddleware({ robots: { rules: [{ userAgent: '*', allow: '/' }] } } as never)])
    expect((await get(server, '/robots.txt')).status).toBe(200)
    const data = await get(server, dataUrl('/robots.txt'))
    expect(data.headers.get('content-type')).toBe('application/json')
    // The data endpoint answered (no route matches), not the robots endpoint.
    expect(await data.json()).toEqual({ data: {} })
  })
})
