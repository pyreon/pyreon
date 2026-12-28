/**
 * #5176: a cookie set while answering a request reaches the browser on
 * EVERY answer, once, whoever set it (middleware rotating the session, a
 * loader, an action, the gate itself) and whoever answers (the page render,
 * a loader's redirect or failure, a gate's 302/401/307, an action's data,
 * `fail()`, error or redirect, a form's 303, an API route), through every
 * caller (a page load, a client navigation's data request, the direct action
 * call, the enhanced `<Form>`, a no-JS form post). Before, only a rendered
 * page and the data endpoint sent them: a sign-in action called from the
 * client signed nobody in.
 *
 * A real `createServer` app with `sessionMiddleware`.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { LoaderContext, RouteRecord } from '@pyreon/router'
import { redirect } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fail, Form } from '../actions'
import type { ActionContext } from '../actions'
import { createServer } from '../entry-server'
import { _defineActionWithId, _resetActions } from '../internal'
import { getSession, sessionMiddleware } from '../session'
import type { ZeroConfig } from '../types'
import { createSigner } from '../utils/signed-cookie'

const ORIGIN = 'http://localhost'
const SECRET = 's'.repeat(32)
const config: ZeroConfig = { mode: 'ssr', ssr: { mode: 'string' } }
const signer = createSigner([SECRET], 'pyreon-session')

type Setter = 'middleware' | 'loader' | 'action'
type Session = Record<string, unknown> | null

/**
 * The app: `x-rotate` makes middleware write the session; `x-gate` makes app
 * middleware answer (302, 401, or a 307 that repeats the request once);
 * `x-mw-throw` makes middleware throw; `x-loader-writes` and
 * `x-action-writes` make the loaders and the action write it.
 */
function app(cfg: ZeroConfig = config) {
  const page = (loader: (ctx: LoaderContext) => unknown): RouteRecord => ({
    path: '',
    component: (() => h(Form, { action: write }, h('p', null, 'page'))) as ComponentFn,
    serverLoader: loader,
  })
  const loaderWrites = async ({ request }: LoaderContext) => {
    if (request.headers.get('x-loader-writes')) await getSession({ request }).set('by', 'loader')
    return { ok: true }
  }
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
  const routes: RouteRecord[] = [
    { ...page(() => ({ ok: true })), path: '/plain' },
    { ...page(loaderWrites), path: '/writes' },
    {
      ...page(async (ctx) => {
        await loaderWrites(ctx)
        throw redirect('/plain')
      }),
      path: '/writes-redirect',
    },
    {
      ...page(async (ctx) => {
        await loaderWrites(ctx)
        throw new Error('loader failed')
      }),
      path: '/writes-throw',
    },
    {
      ...page(async ({ request }) => {
        await getSession({ request }).destroy()
        throw redirect('/plain')
      }),
      path: '/logout',
    },
  ]
  const rotate: Middleware = async (ctx: MiddlewareContext) => {
    if (ctx.req.headers.get('x-rotate')) await getSession(ctx).set('by', 'middleware')
  }
  const appHeaders: Middleware = (ctx) => {
    ctx.headers.set('Access-Control-Allow-Origin', ORIGIN)
    ctx.headers.set('Server-Timing', 'mw;dur=1')
  }
  const gate: Middleware = (ctx) => {
    if (ctx.req.headers.get('x-mw-throw')) throw new Error('middleware failed')
    const kind = ctx.req.headers.get('x-gate')
    if (kind === '302') return new Response(null, { status: 302, headers: { Location: '/login', 'Set-Cookie': 'gate=1; Path=/' } })
    if (kind === '401') return new Response('no', { status: 401, headers: { 'Set-Cookie': 'gate=1; Path=/' } })
    if (kind === '307' && !ctx.url.searchParams.has('hop')) {
      const next = new URL(ctx.url.href)
      next.searchParams.set('hop', '1')
      return new Response(null, { status: 307, headers: { Location: next.pathname + next.search } })
    }
  }
  const apiRoutes = [{ pattern: '/api/ping', module: { GET: () => Response.json({ pong: true }) } }]

  return createServer({ routes, apiRoutes, config: cfg, middleware: [sessionMiddleware({ secret: SECRET }), rotate, appHeaders, gate] })
}

let write: ReturnType<typeof _defineActionWithId>

/** Registers the actions: each writes the session (or destroys it) and answers as named by `x-outcome`. */
function defineActions(): void {
  write = _defineActionWithId('cookie_write', async (ctx: ActionContext) => {
    const session = getSession(ctx.request)
    const outcome = ctx.request.headers.get('x-outcome') ?? 'data'
    if (outcome === 'logout') {
      await session.destroy()
      throw redirect('/plain')
    }
    if (ctx.request.headers.get('x-action-writes')) await session.set('by', 'action')
    if (outcome === 'fail') return fail(422, { field: 'bad' })
    if (outcome === 'error') throw new Error('action failed')
    if (outcome === 'redirect') throw redirect('/plain')

    return { ok: true }
  })
}

async function start(): Promise<string> {
  return `pyreon_session=${await signer.sign({ user: 'alice' }, 3600)}`
}

/** Every `pyreon_session` cookie the response sets, decoded (`null` = a deletion). */
async function sessions(res: Response): Promise<Session[]> {
  const out: Session[] = []
  for (const cookie of res.headers.getSetCookie()) {
    if (!cookie.startsWith('pyreon_session=')) continue
    const value = cookie.slice('pyreon_session='.length).split(';')[0]!
    out.push(value === '' ? null : ((await signer.verify(value)) as Session))
  }

  return out
}

type Caller = 'page' | 'data' | 'direct' | 'enhanced' | 'nojs'

function request(caller: Caller, path: string, cookie: string, headers: Record<string, string>): Request {
  const all = { cookie, origin: ORIGIN, ...headers }
  if (caller === 'page') return new Request(`${ORIGIN}${path}`, { headers: all })
  if (caller === 'data') return new Request(`${ORIGIN}/_pyreon/data?path=${encodeURIComponent(path)}`, { headers: all })
  if (caller === 'direct') {
    return new Request(`${ORIGIN}/_zero/actions/cookie_write`, {
      method: 'POST',
      body: '{}',
      headers: { ...all, 'content-type': 'application/json', accept: 'application/json', 'x-zero-action': '1', referer: `${ORIGIN}${path}` },
    })
  }
  const body = new URLSearchParams({ x: '1' })
  const form = { ...all, 'content-type': 'application/x-www-form-urlencoded' }

  return new Request(`${ORIGIN}${path}?_action=cookie_write`, {
    method: 'POST',
    body,
    headers: caller === 'enhanced' ? { ...form, 'x-zero-action': '1', accept: 'application/json' } : form,
  })
}

let errorSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  defineActions()
})

afterEach(() => {
  errorSpy.mockRestore()
  _resetActions()
})

interface Case {
  caller: Caller
  answer: string
  path: string
  headers: Record<string, string>
  /** Status of the final answer. */
  status: number
}

const PAGE_ANSWERS: Array<[string, string, Record<string, string>, number, number]> = [
  // [answer, path, headers, page status, data status]
  ['the rendered page', '/plain', {}, 200, 200],
  ['a loader’s redirect', '/writes-redirect', {}, 307, 200],
  ['a loader that throws', '/writes-throw', {}, 500, 500],
  ['a gate’s 302', '/plain', { 'x-gate': '302' }, 302, 200],
  ['a gate’s 401', '/plain', { 'x-gate': '401' }, 401, 401],
  ['a middleware that throws', '/plain', { 'x-mw-throw': '1' }, 500, 500],
]

const ACTION_ANSWERS: Array<[string, Record<string, string>, Record<Exclude<Caller, 'page' | 'data'>, number>]> = [
  ['data', { 'x-outcome': 'data' }, { direct: 200, enhanced: 200, nojs: 200 }],
  ['fail()', { 'x-outcome': 'fail' }, { direct: 422, enhanced: 422, nojs: 422 }],
  ['an error', { 'x-outcome': 'error' }, { direct: 500, enhanced: 500, nojs: 500 }],
  ['a redirect', { 'x-outcome': 'redirect' }, { direct: 200, enhanced: 200, nojs: 303 }],
  ['a gate’s 302', { 'x-gate': '302' }, { direct: 200, enhanced: 200, nojs: 302 }],
  ['a gate’s 401', { 'x-gate': '401' }, { direct: 401, enhanced: 401, nojs: 401 }],
  ['a gate’s 307 re-run', { 'x-gate': '307' }, { direct: 307, enhanced: 307, nojs: 307 }],
]

const cases: Case[] = []

for (const [answer, path, headers, pageStatus, dataStatus] of PAGE_ANSWERS) {
  cases.push({ caller: 'page', answer, path, headers, status: pageStatus })
  cases.push({ caller: 'data', answer, path, headers, status: dataStatus })
}

for (const [answer, headers, status] of ACTION_ANSWERS) {
  for (const caller of ['direct', 'enhanced', 'nojs'] as const) {
    cases.push({ caller, answer, path: '/plain', headers, status: status[caller] })
  }
}

/** Who can write the session before `c` answers. */
function settersFor(c: Case): Setter[] {
  const actionRuns = c.caller !== 'page' && c.caller !== 'data' && !c.headers['x-gate'] && !c.headers['x-mw-throw']
  const loaderRuns = (c.caller === 'page' || c.caller === 'data') && c.path.startsWith('/writes') && !c.headers['x-gate'] && !c.headers['x-mw-throw']

  return ['middleware', ...(loaderRuns ? ['loader' as const] : []), ...(actionRuns ? ['action' as const] : [])]
}

describe('the session written while answering reaches the browser once, on every answer (#5176)', () => {
  for (const c of cases) {
    for (const setter of settersFor(c)) {
      it(`${c.caller} · ${c.answer} · written by the ${setter}`, async () => {
        const headers: Record<string, string> = { ...c.headers }
        if (setter === 'middleware') headers['x-rotate'] = '1'
        if (setter === 'action') headers['x-action-writes'] = '1'
        if (setter === 'loader') headers['x-loader-writes'] = '1'
        const res = await app()(request(c.caller, c.path, await start(), headers))
        expect(res.status).toBe(c.status)
        expect(await sessions(res)).toEqual([{ user: 'alice', by: setter }])
        // A gate's own cookie stays, once.
        if (c.headers['x-gate'] === '302' || c.headers['x-gate'] === '401') {
          expect(res.headers.getSetCookie().filter((v) => v.startsWith('gate='))).toHaveLength(1)
        }
        // Whatever carries a session cookie is never stored by a shared cache.
        expect(res.headers.get('cache-control') ?? '').toMatch(/private|no-store/)
        expect(res.headers.get('cache-control') ?? '').not.toMatch(/public/)
        await res.body?.cancel()
      })
    }
  }
})

describe('logout: destroying the session then redirecting sends the deletion', () => {
  for (const caller of ['direct', 'enhanced', 'nojs'] as const) {
    it(`an action, ${caller}`, async () => {
      const res = await app()(request(caller, '/plain', await start(), { 'x-outcome': 'logout' }))
      expect(await sessions(res)).toEqual([null])
      // What the page clears for: the mark, and in the answer to a framework caller which answer it was.
      expect(res.headers.getSetCookie().join()).toMatch(/pyreon_signed_out=\w+; Path=\//)
      if (caller !== 'nojs') expect(res.headers.get('x-zero-signed-out')).toBe('1')
    })
  }
  for (const caller of ['page', 'data'] as const) {
    it(`a loader, ${caller}`, async () => {
      const res = await app()(request(caller, '/logout', await start(), {}))
      expect(await sessions(res)).toEqual([null])
    })
  }
})

describe('what else a framework answer carries', () => {
  it('an action answer carries the middleware’s headers (CORS, Server-Timing), as the data answer does', async () => {
    for (const caller of ['direct', 'enhanced'] as const) {
      const res = await app()(request(caller, '/plain', await start(), {}))
      expect(res.headers.get('access-control-allow-origin'), caller).toBe(ORIGIN)
      expect(res.headers.get('server-timing'), caller).toBe('mw;dur=1')
      expect(res.headers.get('x-zero-action-answer'), caller).toBe('1')
      expect(res.headers.get('cache-control'), caller).toBe('private, no-store')
    }
  })

  it('a gate’s action envelope too', async () => {
    const res = await app()(request('direct', '/plain', await start(), { 'x-gate': '401' }))
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(res.headers.get('x-zero-action-answer')).toBe('1')
  })

  it('a gate’s data-request envelope too', async () => {
    const res = await app()(request('data', '/plain', await start(), { 'x-gate': '401' }))
    expect(await res.json()).toEqual({ document: true })
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN)
    expect(res.headers.get('server-timing')).toBe('mw;dur=1')
  })

  it('a Response the app returns itself (an API route) gets only the cookies', async () => {
    const res = await app()(new Request(`${ORIGIN}/api/ping`, { headers: { cookie: await start(), 'x-rotate': '1' } }))
    expect(await res.json()).toEqual({ pong: true })
    expect(await sessions(res)).toEqual([{ user: 'alice', by: 'middleware' }])
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
    expect(res.headers.get('server-timing')).toBeNull()
    expect(res.headers.get('cache-control')).toMatch(/private/)
  })

  it('an API route answer with no cookie written is untouched', async () => {
    const res = await app()(new Request(`${ORIGIN}/api/ping`))
    expect(res.headers.getSetCookie()).toEqual([])
    expect(res.headers.get('cache-control')).toBeNull()
  })
})

describe('a cached render mode never stores or shares an answer that carries a visitor’s cookie', () => {
  const isr: ZeroConfig = { mode: 'isr', isr: { revalidate: 60, sharedCache: {} } }

  for (const [label, path, headers] of [
    ['a loader’s redirect after a session write', '/writes-redirect', { 'x-loader-writes': '1' }],
    ['a loader’s redirect after middleware rotated the session', '/writes-redirect', { 'x-rotate': '1' }],
    ['a page whose loader wrote the session', '/writes', { 'x-loader-writes': '1' }],
    ['a gate’s 302 after middleware rotated the session', '/plain', { 'x-rotate': '1', 'x-gate': '302' }],
  ] as const) {
    it(label, async () => {
      const server = app(isr)
      const first = await server(request('page', path, await start(), headers))
      expect((await sessions(first)).length).toBe(1)
      expect(first.headers.get('cache-control') ?? '').not.toMatch(/public|s-maxage/)
      expect(first.headers.get('cdn-cache-control')).toBeNull()
      await first.body?.cancel()
      // The next visitor (no cookie, nothing written) gets none of it.
      const next = await server(new Request(`${ORIGIN}${path}`))
      expect(next.headers.getSetCookie().filter((c) => c.startsWith('pyreon_session='))).toEqual([])
      await next.body?.cancel()
    })
  }
})
