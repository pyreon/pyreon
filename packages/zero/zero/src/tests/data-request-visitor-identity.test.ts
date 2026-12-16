/**
 * #5173: state the framework keeps per visitor request, keyed by the
 * `Request` object, is the same on a client navigation's data request
 * (`/_pyreon/data`) as on a full page load of the same URL.
 *
 * Since #5143 a server loader on the data endpoint gets a Request built for
 * the PAGE's URL (`pageRequest`). That object is not the one the middleware
 * saw, so every lookup keyed by the middleware's Request missed: `isPreview`
 * gave no drafts and `getSession({ request })` threw. The framework now links
 * the Requests it builds for a visitor to the visitor's own request, and the
 * lookups follow the link. The same holds for the other Requests the
 * framework builds for a visitor: a form action's re-render GET.
 *
 * Every case runs a real `createServer` app, once as a full page load and
 * once against the data endpoint, with the middleware in both orders.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { LoaderContext, RouteRecord } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { remoteAddress } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Form } from '../actions'
import { createServer } from '../entry-server'
import { _defineActionWithId, _resetActions } from '../internal'
import { createPreviewHandler, isPreview, PREVIEW_COOKIE, previewMiddleware } from '../preview'
import { getSession, sessionMiddleware } from '../session'
import type { ZeroConfig } from '../types'
import { createSigner } from '../utils/signed-cookie'

const ORIGIN = 'http://localhost'
const SECRET = 's'.repeat(32)
const PREVIEW_SECRET = 'p'.repeat(32)
const TOKEN = 't'.repeat(32)
const config: ZeroConfig = { mode: 'ssr', ssr: { mode: 'string' } }

interface Seen {
  preview: boolean
  user: unknown
  rotated: unknown
}

const Page: ComponentFn = () => h('p', null, 'page')

/** Writes the session in middleware AFTER sessionMiddleware: the loader must read this write. */
const rotate: Middleware = async (ctx: MiddlewareContext) => {
  await getSession(ctx).set('rotated', 'by-middleware')
}

function app(order: 'session-first' | 'preview-first', seen: Seen[]) {
  const loader = async ({ request }: LoaderContext): Promise<{ ok: true }> => {
    const session = getSession<{ userId?: string; rotated?: string; visits?: number }>({ request })
    seen.push({ preview: isPreview({ request }), user: session.get('userId'), rotated: session.get('rotated') })
    await session.set('visits', (session.get('visits') ?? 0) + 1)

    return { ok: true }
  }
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
  const routes: RouteRecord[] = [{ path: '/post', component: Page, serverLoader: loader }]
  const session = sessionMiddleware({ secret: SECRET })
  const preview = previewMiddleware({ secret: PREVIEW_SECRET })
  const middleware = order === 'session-first' ? [session, rotate, preview] : [preview, session, rotate]

  return createServer({ routes, config, middleware })
}

async function sessionCookie(data: Record<string, unknown>): Promise<string> {
  const signer = createSigner([SECRET], 'pyreon-session')

  return `pyreon_session=${await signer.sign(data, 3600)}`
}

async function previewCookie(): Promise<string> {
  const ctx: MiddlewareContext = {
    req: new Request(`${ORIGIN}/api/preview?token=${TOKEN}&redirect=/post`),
    url: new URL(`${ORIGIN}/api/preview?token=${TOKEN}&redirect=/post`),
    path: '/api/preview',
    headers: new Headers(),
    locals: {},
  }
  const res = (await createPreviewHandler({ secret: PREVIEW_SECRET, token: TOKEN })(ctx)) as Response

  return res.headers.getSetCookie()[0]!.split(';')[0]!
}

/** The page load and the data request for `/post`, with the same cookies. */
const requests = (cookie: string): Record<'page' | 'data', Request> => ({
  page: new Request(`${ORIGIN}/post`, { headers: { cookie } }),
  data: new Request(`${ORIGIN}/_pyreon/data?path=${encodeURIComponent('/post')}`, { headers: { cookie } }),
})

let errorSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  errorSpy.mockRestore()
  _resetActions()
})

describe.each(['session-first', 'preview-first'] as const)('data request vs page load, middleware %s (#5173)', (order) => {
  it.each(['page', 'data'] as const)('%s: the loader reads the session middleware wrote, and its writes go out', async (kind) => {
    const seen: Seen[] = []
    const res = await app(order, seen)(requests(await sessionCookie({ userId: 'u1' }))[kind])
    expect(res.status).toBe(200)
    expect(seen).toEqual([{ preview: false, user: 'u1', rotated: 'by-middleware' }])
    // The loader's session write (and the middleware's) reaches the visitor.
    const set = res.headers.getSetCookie().find((c) => c.startsWith('pyreon_session='))
    expect(set).toBeDefined()
    const value = set!.slice('pyreon_session='.length).split(';')[0]!
    const signer = createSigner([SECRET], 'pyreon-session')
    expect(await signer.verify(value)).toEqual({ userId: 'u1', rotated: 'by-middleware', visits: 1 })
  })

  it.each(['page', 'data'] as const)('%s: a verified preview cookie gives drafts', async (kind) => {
    const seen: Seen[] = []
    const cookie = `${await previewCookie()}; ${await sessionCookie({})}`
    const res = await app(order, seen)(requests(cookie)[kind])
    expect(res.status).toBe(200)
    expect(seen.map((s) => s.preview)).toEqual([true])
  })

  it.each(['page', 'data'] as const)('%s: a forged preview cookie gives no drafts', async (kind) => {
    const seen: Seen[] = []
    const cookie = `${PREVIEW_COOKIE}=forged.signature; ${await sessionCookie({})}`
    const res = await app(order, seen)(requests(cookie)[kind])
    expect(res.status).toBe(200)
    expect(seen.map((s) => s.preview)).toEqual([false])
  })

  it.each(['page', 'data'] as const)('%s: an expired preview cookie gives no drafts', async (kind) => {
    const signer = createSigner([PREVIEW_SECRET], 'pyreon-preview')
    const expired = await signer.sign(true, -10)
    const seen: Seen[] = []
    const cookie = `${PREVIEW_COOKIE}=${expired}; ${await sessionCookie({})}`
    const res = await app(order, seen)(requests(cookie)[kind])
    expect(res.status).toBe(200)
    expect(seen.map((s) => s.preview)).toEqual([false])
  })
})

/** The session value in the `pyreon_session` cookie a response sets, verified. */
async function sessionSent(res: Response): Promise<unknown> {
  const set = res.headers.getSetCookie().filter((c) => c.startsWith('pyreon_session='))
  expect(set).toHaveLength(1)

  return createSigner([SECRET], 'pyreon-session').verify(set[0]!.slice('pyreon_session='.length).split(';')[0]!)
}

describe('a form action re-render is the same visitor (#5173)', () => {
  function actionApp(seen: Seen[]) {
    const action = _defineActionWithId('action_visitor_save', async () => ({ saved: true }))
    const loader = async ({ request }: LoaderContext): Promise<{ ok: true }> => {
      const session = getSession<{ userId?: string; rotated?: string; visits?: number }>({ request })
      seen.push({ preview: isPreview({ request }), user: session.get('userId'), rotated: session.get('rotated') })
      await session.set('visits', (session.get('visits') ?? 0) + 1)

      return { ok: true }
    }
    const routes: RouteRecord[] = [
      { path: '/edit', component: () => h(Form, { action }, h('input', { name: 'x' })), serverLoader: loader },
    ]
    const middleware = [sessionMiddleware({ secret: SECRET }), rotate, previewMiddleware({ secret: PREVIEW_SECRET })]

    return createServer({ routes, config, middleware })
  }

  const post = (cookie: string): Request =>
    new Request(`${ORIGIN}/edit?_action=action_visitor_save`, {
      method: 'POST',
      body: new URLSearchParams({ x: '1' }),
      headers: { cookie, origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
    })

  it('the re-rendered page reads the session and preview, and its session write goes out', async () => {
    const seen: Seen[] = []
    const res = await actionApp(seen)(post(`${await previewCookie()}; ${await sessionCookie({ userId: 'u1' })}`))
    expect(res.status).toBe(200)
    expect(seen).toEqual([{ preview: true, user: 'u1', rotated: 'by-middleware' }])
    expect(await sessionSent(res)).toEqual({ userId: 'u1', rotated: 'by-middleware', visits: 1 })
  })

  it('a forged preview cookie gives no drafts on the re-render', async () => {
    const seen: Seen[] = []
    const res = await actionApp(seen)(post(`${PREVIEW_COOKIE}=forged.sig; ${await sessionCookie({ userId: 'u1' })}`))
    expect(res.status).toBe(200)
    expect(seen.map((s) => s.preview)).toEqual([false])
  })
})

describe('the data answer is this visitor’s and never cacheable (#5173 review)', () => {
  /** App middleware that sets CDN and page validators on every answer, as a site-wide CDN policy does. */
  const cdnPolicy: Middleware = (ctx) => {
    ctx.headers.set('CDN-Cache-Control', 'public, max-age=300')
    ctx.headers.set('Surrogate-Control', 'max-age=300')
    ctx.headers.set('Cloudflare-CDN-Cache-Control', 'max-age=300')
    ctx.headers.set('ETag', '"page"')
    ctx.headers.set('Last-Modified', 'Wed, 01 Jan 2025 00:00:00 GMT')
    ctx.headers.set('Expires', 'Wed, 01 Jan 2031 00:00:00 GMT')
    ctx.headers.set('Content-Security-Policy', "default-src 'self'")
    ctx.headers.set('Location', '/elsewhere')
    if (ctx.req.headers.get('x-refuse')) return new Response('no', { status: 401, headers: ctx.headers })
  }
  const shared = ['cdn-cache-control', 'surrogate-control', 'cloudflare-cdn-cache-control', 'etag', 'last-modified', 'expires', 'location', 'content-length', 'content-encoding']

  function cdnApp() {
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
    const routes: RouteRecord[] = [
      {
        path: '/cart',
        component: Page,
        serverLoader: async ({ request }: LoaderContext) => {
          await getSession<{ cart?: string[] }>({ request }).set('cart', ['sku-1'])
          return { ok: true }
        },
      },
    ]

    return createServer({ routes, config, middleware: [sessionMiddleware({ secret: SECRET }), cdnPolicy] })
  }

  it('a loader answer that wrote the session: private, no-store, no shared-cache headers, the cookie kept', async () => {
    const res = await cdnApp()(new Request(`${ORIGIN}/_pyreon/data?path=%2Fcart`))
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('content-type')).toBe('application/json')
    expect(shared.filter((name) => res.headers.has(name))).toEqual([])
    // Headers that do not describe caching or a body still go out.
    expect(res.headers.get('content-security-policy')).toBe("default-src 'self'")
    expect(await sessionSent(res)).toEqual({ cart: ['sku-1'] })
  })

  it('a gate’s own answer (its envelope) gets the same headers', async () => {
    const data = new Request(`${ORIGIN}/_pyreon/data?path=%2Fcart`, { headers: { 'x-refuse': '1' } })
    const res = await cdnApp()(data)
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ document: true })
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(shared.filter((name) => res.headers.has(name))).toEqual([])
  })

  it('an action request’s gate envelope (#5159) drops the same list', async () => {
    _defineActionWithId('a_cdn', () => 'ran')
    const action = new Request(`${ORIGIN}/_zero/actions/a_cdn`, {
      method: 'POST',
      body: new URLSearchParams({ x: '1' }),
      headers: { 'x-refuse': '1', 'X-Zero-Action': '1', origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
    })
    const res = await cdnApp()(action)
    expect(res.status).toBe(401)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(shared.filter((name) => res.headers.has(name))).toEqual([])
    expect(res.headers.get('content-security-policy')).toBe("default-src 'self'")
  })
})

describe('the derived Request carries what the runtime attached to the visitor’s (#5173 review)', () => {
  const REMOTE = Symbol.for('pyreon.remoteAddress')
  /** A visitor Request as the node/bun adapters and Cloudflare Workers give it. */
  const visitor = (url: string, init: RequestInit = {}): Request => {
    const req = new Request(url, init)
    ;(req as unknown as Record<PropertyKey, unknown>)[REMOTE] = '203.0.113.7'
    Object.defineProperty(req, 'cf', { value: { country: 'CZ' }, configurable: true })

    return req
  }
  const readsPlatform = async ({ request }: LoaderContext): Promise<string> =>
    `${remoteAddress(request!)}|${JSON.stringify((request as unknown as { cf?: unknown }).cf)}`

  it('a data request’s loader sees the socket address and cf a page load sees', async () => {
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
    const routes: RouteRecord[] = [{ path: '/ip', component: Page, serverLoader: readsPlatform }]
    const server = createServer({ routes, config })
    const data = await server(visitor(`${ORIGIN}/_pyreon/data?path=%2Fip`))
    expect(await data.json()).toEqual({ data: { 0: '203.0.113.7|{"country":"CZ"}' } })
  })

  it('a form action’s re-render too', async () => {
    const action = _defineActionWithId('action_platform', async () => ({ ok: true }))
    const seenBy: string[] = []
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
    const routes: RouteRecord[] = [
      {
        path: '/f',
        component: () => h(Form, { action }, h('input', { name: 'x' })),
        serverLoader: async (ctx: LoaderContext) => void seenBy.push(await readsPlatform(ctx)),
      },
    ]
    const server = createServer({ routes, config })
    const res = await server(
      visitor(`${ORIGIN}/f?_action=action_platform`, {
        method: 'POST',
        body: new URLSearchParams({ x: '1' }),
        headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
      }),
    )
    expect(res.status).toBe(200)
    expect(seenBy).toEqual(['203.0.113.7|{"country":"CZ"}'])
  })
})
