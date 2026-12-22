// @vitest-environment node
//
// #5012: `ctx.locals` is the ONE channel from middleware to the page. The page
// receives a frozen snapshot taken when its render starts, and a request whose
// locals carry a value (not `undefined` / `null`, framework keys excepted) is
// per-visitor: every response it sends grants no shared-cache permission (one
// exit, `finish`), and ISR, deciding from the request's mark and never from a
// header, neither serves it a shared entry nor stores or shares its render.
import { AsyncLocalStorage } from 'node:async_hooks'
import { type ComponentFn, h } from '@pyreon/core'
import { createRouter, RouterView } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { createHandler, holdUntilBodyEnds, keepCacheFront, remoteAddress, renderPage, useRequestLocals } from '@pyreon/server'
import { onResponse } from '@pyreon/server/internal'
import { createISRHandler, createServer, getContext } from '@pyreon/zero/server'
import { sessionMiddleware } from '@pyreon/zero/session'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const p = (html: string) => html.match(/<p>[^]*?<\/p>/)?.[0] ?? '(no p)'
const App = () => h(RouterView, null)
const email = (req: Request) => req.headers.get('x-forwarded-email')
const ALICE = { 'x-forwarded-email': 'alice@x' }

/** The documented auth guard: the key stays UNSET for anonymous visitors. */
const auth: Middleware = (ctx) => {
  const user = email(ctx.req)
  if (user) ctx.locals.user = user
}

const pub: Middleware = (ctx) => {
  ctx.headers.set('cache-control', 'public, s-maxage=60')
}

const Nav: ComponentFn = () => h('p', null, `Hi ${String(useRequestLocals().user ?? 'guest')}`)
const routes = [{ path: '/q', component: Nav }]

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => warn.mockRestore())

const isrServer = (middleware: Middleware[], extra: Record<string, unknown> = {}) =>
  createServer({ routes, config: { mode: 'isr', isr: { revalidate: 60, ...extra } }, middleware })

describe('locals: presence marks the request (string, stream, ISR)', () => {
  it.each(['string', 'stream'] as const)('createHandler %s: alice private with every shared-cache header gone; anonymous keeps the app’s', async (mode) => {
    const handler = createHandler({ App, routes, mode, middleware: [pub, auth] })
    const alice = await handler(new Request('http://x/q', { headers: ALICE }))
    expect(p(await alice.text())).toBe('<p>Hi alice@x</p>')
    expect(alice.headers.get('cache-control')).toBe('private')
    expect(alice.headers.get('x-pyreon-per-visitor')).toBe('locals')
    const anon = await handler(new Request('http://x/q'))
    expect(p(await anon.text())).toBe('<p>Hi guest</p>')
    expect(anon.headers.get('cache-control')).toBe('public, s-maxage=60')
    expect(anon.headers.get('x-pyreon-per-visitor')).toBeNull()
  })

  it('ISR: alice BYPASS (never stored); anonymous MISS then HIT; a logged-in visitor is never served the shared entry', async () => {
    const isr = isrServer([auth])
    const alice = await isr(new Request('http://x/q', { headers: ALICE }))
    expect(alice.headers.get('x-isr-cache')).toBe('BYPASS')
    expect(p(await alice.text())).toBe('<p>Hi alice@x</p>')
    const a1 = await isr(new Request('http://x/q'))
    expect([a1.headers.get('x-isr-cache'), p(await a1.text())]).toEqual(['MISS', '<p>Hi guest</p>'])
    const a2 = await isr(new Request('http://x/q'))
    expect([a2.headers.get('x-isr-cache'), p(await a2.text())]).toEqual(['HIT', '<p>Hi guest</p>'])
    const bob = await isr(new Request('http://x/q', { headers: { 'x-forwarded-email': 'bob@x' } }))
    expect([bob.headers.get('x-isr-cache'), p(await bob.text())]).toEqual(['BYPASS', '<p>Hi bob@x</p>'])
  })

  it('a custom cacheKey does not lift it (probeCacheKey: a locale key)', async () => {
    const isr = isrServer([auth], { cacheKey: (req: Request) => `${new URL(req.url).pathname}::${req.headers.get('accept-language') ?? 'en'}` })
    const alice = await isr(new Request('http://x/q', { headers: ALICE }))
    expect(alice.headers.get('x-isr-cache')).toBe('BYPASS')
    await alice.text()
    const anon = await isr(new Request('http://x/q'))
    expect(p(await anon.text())).toBe('<p>Hi guest</p>')
  })

  it('null and undefined count as absent', async () => {
    const handler = createHandler({
      App,
      routes,
      middleware: [pub, (ctx) => {
        ctx.locals.user = null
        ctx.locals.flag = undefined
      }],
    })
    const res = await handler(new Request('http://x/q'))
    expect(res.headers.get('cache-control')).toBe('public, s-maxage=60')
  })

  it('framework locals never mark: CSP nonce, remote address (on the Request), zero getContext, an empty session', async () => {
    const isr = isrServer([
      (ctx) => {
        ctx.locals.cspNonce = 'n0nce'
        getContext(ctx).userId = 'alice'
      },
      sessionMiddleware({ secret: 'x'.repeat(32) }),
    ])
    const req = new Request('http://x/q')
    ;(req as unknown as Record<symbol, unknown>)[Symbol.for('pyreon.remoteAddress')] = '10.0.0.1'
    expect(remoteAddress(req)).toBe('10.0.0.1')
    expect((await isr(req)).headers.get('x-isr-cache')).toBe('MISS')
    expect((await isr(new Request('http://x/q'))).headers.get('x-isr-cache')).toBe('HIT')
  })

  it('a session WITH data marks', async () => {
    const isr = isrServer([
      sessionMiddleware({ secret: 'x'.repeat(32) }),
      async (ctx) => {
        if (email(ctx.req)) {
          const s = ctx.locals.__pyreonSession as { set(k: string, v: unknown): Promise<void> }
          await s.set('user', email(ctx.req))
        }
      },
    ])
    expect((await isr(new Request('http://x/q', { headers: ALICE }))).headers.get('x-isr-cache')).toBe('BYPASS')
  })
})

describe('the snapshot the page receives', () => {
  it('a key middleware adds after the render started never reaches it; a write throws', async () => {
    let late!: () => void
    const gate = new Promise<void>((r) => (late = r))
    let writeError: unknown
    const Page: ComponentFn = () => {
      late()
      try {
        ;(useRequestLocals() as Record<string, unknown>).user = 'x'
      } catch (err) {
        writeError = err
      }

      return h('p', null, `${String(useRequestLocals().late ?? 'none')}`)
    }
    const handler = createHandler({
      App,
      routes: [{ path: '/q', component: Page, loader: async () => sleep(5) }],
      middleware: [(ctx) => {
        void gate.then(() => {
          ctx.locals.late = 'alice@x'
        })
      }],
    })
    const res = await handler(new Request('http://x/q'))
    expect(p(await res.text())).toBe('<p>none</p>')
    expect(String(writeError)).toContain('[Pyreon] useRequestLocals() is read-only')
  })

  it('a getter runs once when the render starts; a non-enumerable key is not visible (and does not mark)', async () => {
    let reads = 0
    const Page: ComponentFn = () => {
      const l = useRequestLocals()
      return h('p', null, `${String(l.computed)}|${String(l.computed)}|${String(l.hidden ?? 'hidden')}`)
    }
    const handler = createHandler({
      App,
      routes: [{ path: '/q', component: Page }],
      middleware: [pub, (ctx) => {
        Object.defineProperty(ctx.locals, 'hidden', { value: 'alice@x', enumerable: false })
      }],
    })
    const res = await handler(new Request('http://x/q'))
    expect(p(await res.text())).toBe('<p>undefined|undefined|hidden</p>')
    expect(res.headers.get('cache-control')).toBe('public, s-maxage=60')
    const withGetter = createHandler({
      App,
      routes: [{ path: '/q', component: Page }],
      middleware: [(ctx) => {
        Object.defineProperty(ctx.locals, 'computed', { get: () => ++reads, enumerable: true })
      }],
    })
    expect(p(await (await withGetter(new Request('http://x/q'))).text())).toBe('<p>1|1|hidden</p>')
    expect(reads).toBe(1)
  })
})

describe('one exit: every response of a per-visitor request', () => {
  it('G1: a page a middleware renders with renderPage({ locals }) and answers with', async () => {
    const handler = createHandler({
      App,
      routes,
      middleware: [pub, auth, async (ctx) => {
        const r = await renderPage(App, () => createRouter({ routes, url: '/q' }), '/q', { request: ctx.req, locals: ctx.locals })
        return new Response(r.kind === 'html' ? r.appHtml : '', { headers: ctx.headers })
      }],
    })
    const res = await handler(new Request('http://x/q', { headers: ALICE }))
    expect(await res.text()).toContain('Hi alice@x')
    expect(res.headers.get('cache-control')).toBe('private')
  })

  it('a response hook that sets public cannot undo it', async () => {
    const handler = createHandler({
      App,
      routes,
      middleware: [auth, (ctx) => {
        onResponse(ctx, (res) => {
          const headers = new Headers(res.headers)
          headers.set('cache-control', 'public, max-age=600')
          headers.set('cdn-cache-control', 'max-age=600')

          return new Response(res.body, { status: res.status, headers })
        })
      }],
    })
    const res = await handler(new Request('http://x/q', { headers: ALICE }))
    expect(res.headers.get('cache-control')).toBe('private, max-age=600')
    expect(res.headers.get('cdn-cache-control')).toBeNull()
  })

  it('a loader redirect and a failing render of a marked request are private too', async () => {
    const handler = createHandler({
      App,
      routes: [
        { path: '/r', component: Nav, loader: async () => { const { redirect } = await import('@pyreon/router'); redirect(`/u/${String(useRequestLocals().user)}`) } },
        { path: '/e', component: () => { throw new Error('boom') } },
      ],
      middleware: [pub, auth],
    })
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const r = await handler(new Request('http://x/r', { headers: ALICE }))
    expect(r.status).toBe(307)
    expect(r.headers.get('cache-control')).toBe('private, no-cache')
    const e = await handler(new Request('http://x/e', { headers: ALICE }))
    expect(e.status).toBe(500)
    // A failed render is `no-store` for every request; the per-visitor exit
    // keeps that and adds `private`.
    expect(e.headers.get('cache-control')).toBe('private, no-store')
    err.mockRestore()
  })
})

describe('ISR decides from the mark, never from a header (H1)', () => {
  it('a responseFilter that rebuilds the headers cannot get a marked render stored', async () => {
    const isr = isrServer([auth], {
      responseFilter: (res: Response) => new Response(res.body, { status: res.status, headers: { 'content-type': 'text/html' } }),
    })
    await (await isr(new Request('http://x/q', { headers: ALICE }))).text()
    const anon = await isr(new Request('http://x/q'))
    expect(anon.headers.get('x-isr-cache')).toBe('MISS')
    expect(p(await anon.text())).toBe('<p>Hi guest</p>')
  })

  it('createISRHandler around a handler with no cache front (a plain function): the mark set during the render decides, a rebuilding responseFilter cannot override it', async () => {
    const inner = createHandler({ App, routes, middleware: [auth] })
    const isr = createISRHandler((req: Request) => inner(req), {
      revalidate: 60,
      responseFilter: (res: Response) => new Response(res.body, { status: res.status, headers: { 'content-type': 'text/html' } }),
    })
    const alice = await isr(new Request('http://x/q', { headers: ALICE }))
    expect(alice.headers.get('x-isr-cache')).toBe('BYPASS')
    expect(p(await alice.text())).toBe('<p>Hi alice@x</p>')
    const anon = await isr(new Request('http://x/q'))
    expect(anon.headers.get('x-isr-cache')).toBe('MISS')
    expect(p(await anon.text())).toBe('<p>Hi guest</p>')
  })

  it('a marked request never coalesces onto, or leads, a shared render', async () => {
    // Deterministic: the anonymous render is held open (its loader waits on a
    // gate) while the signed-in requests arrive, so they COULD coalesce onto
    // it; the gate opens only once all three are in flight.
    let entered = (): void => undefined
    const anonInRender = new Promise<void>((r) => (entered = r))
    let release = (): void => undefined
    const gate = new Promise<void>((r) => (release = r))
    const Slow: ComponentFn = () => h('p', null, `Hi ${String(useRequestLocals().user ?? 'guest')}`)
    const isr = createServer({
      routes: [{ path: '/q', component: Slow, loader: async () => {
        entered()
        await gate
      } }],
      config: { mode: 'isr', isr: { revalidate: 60 } },
      middleware: [auth],
    })
    const anonP = isr(new Request('http://x/q'))
    await anonInRender
    const aliceP = isr(new Request('http://x/q', { headers: ALICE }))
    const bobP = isr(new Request('http://x/q', { headers: { 'x-forwarded-email': 'bob@x' } }))
    release()
    const [alice, anon, bob] = await Promise.all([aliceP, anonP, bobP])
    expect(p(await alice.text())).toBe('<p>Hi alice@x</p>')
    expect(p(await anon.text())).toBe('<p>Hi guest</p>')
    expect(p(await bob.text())).toBe('<p>Hi bob@x</p>')
  })
})

describe('a throwing getter on ctx.locals in front of the ISR cache (#5067 review item 7)', () => {
  it('answers 500 and reports the [Pyreon] error naming the key, never a bare rejection', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const isr = isrServer([(ctx) => {
        Object.defineProperty(ctx.locals, 'boom', { get: () => { throw new Error('nope') }, enumerable: true })
      }])
      const res = await isr(new Request('http://x/q'))
      expect(res.status).toBe(500)
      const logged = error.mock.calls.flat().find((e): e is Error => e instanceof Error)
      expect(logged?.message).toContain('[Pyreon] Reading ctx.locals[boom] for the page threw')
    } finally {
      error.mockRestore()
    }
  })
})

describe('ISR stores the render’s headers, not the middleware’s (H4)', () => {
  it('a per-visitor header set by middleware is never replayed to another visitor', async () => {
    const isr = isrServer([(ctx) => {
      const user = email(ctx.req)
      if (user) ctx.headers.set('x-user', user)
      ctx.headers.set('x-request', 'r')
    }])
    const first = await isr(new Request('http://x/q', { headers: ALICE }))
    expect(first.headers.get('x-isr-cache')).toBe('MISS')
    expect(first.headers.get('x-user')).toBe('alice@x')
    const anon = await isr(new Request('http://x/q'))
    expect(anon.headers.get('x-isr-cache')).toBe('HIT')
    expect(anon.headers.get('x-user')).toBeNull()
    expect(anon.headers.get('x-request')).toBe('r')
  })
})

describe('ISR keeps the security headers middleware sets on every HIT (#5067 review M1, probeC)', () => {
  const appHeaders: Middleware = (ctx) => {
    ctx.headers.set('x-frame-options', 'DENY')
    ctx.headers.set('content-security-policy', "frame-ancestors 'none'")
    ctx.headers.set('strict-transport-security', 'max-age=63072000')
    ctx.headers.set('cache-control', 'public, max-age=60')
  }
  const NAMES = ['x-frame-options', 'content-security-policy', 'strict-transport-security', 'cache-control']
  const show = (r: Response) => NAMES.map((n) => r.headers.get(n) ?? '-').join(' | ')
  const EXPECTED = "DENY | frame-ancestors 'none' | max-age=63072000 | public, max-age=60"

  it.each([
    ['createISRHandler(createServer(...)) (the documented revalidateTag setup)', () => createISRHandler(createServer({ routes, middleware: [appHeaders] }), { revalidate: 60 })],
    ['createISRHandler(createHandler(...))', () => createISRHandler(createHandler({ App, routes, middleware: [appHeaders] }), { revalidate: 60 })],
    ["createServer mode: 'isr' (gate in front)", () => isrServer([appHeaders])],
  ])('%s: MISS and HIT', async (_label, make) => {
    const isr = make()
    const miss = await isr(new Request('http://x/q'))
    await miss.text()
    const hit = await isr(new Request('http://x/q'))
    await hit.text()
    expect([miss.headers.get('x-isr-cache'), show(miss)]).toEqual(['MISS', EXPECTED])
    expect([hit.headers.get('x-isr-cache'), show(hit)]).toEqual(['HIT', EXPECTED])
  })
})

describe('an outer createISRHandler runs the wrapped entry’s middleware in front of its cache (#5072, probe A5)', () => {
  const tagged: Middleware = (ctx) => {
    const user = email(ctx.req)
    if (user) ctx.locals.user = user
    ctx.headers.set('x-req-for', user ?? 'anon')
  }
  const shapes: [string, (middleware: Middleware[]) => (req: Request) => Promise<Response>][] = [
    ['createISRHandler(createServer(...))', (middleware) => createISRHandler(createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' } }, middleware }), { revalidate: 60 })],
    ['createISRHandler(createHandler(...))', (middleware) => createISRHandler(createHandler({ App, routes, middleware }), { revalidate: 60 })],
    ["createServer mode: 'isr'", (middleware) => isrServer(middleware)],
    ['createISRHandler(createISRHandler(createHandler(...))) (nested)', (middleware) => createISRHandler(createISRHandler(createHandler({ App, routes, middleware }), { revalidate: 60 }), { revalidate: 60 })],
    ['createISRHandler(keepCacheFront(wrapper, createServer(...)))', (middleware) => {
      const server = createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' } }, middleware })
      return createISRHandler(keepCacheFront((req: Request) => server(req), server), { revalidate: 60 })
    }],
  ]

  it.each(shapes)('%s: a signed-in visitor is never served the shared entry; a HIT carries only its own middleware headers', async (label, make) => {
    const isr = make([tagged])
    // zero's createServer decides a page's Cache-Control on the final response
    // (#5083): private by default (shared caches only with the opt-in
    // isr.sharedCache); the in-process cache still stores and serves. A
    // createHandler alone adds no header.
    const shared = label.includes('createServer') ? 'private, no-cache' : '-'
    const seen: string[] = []
    for (const who of ['alice@x', null, null, 'bob@x', null]) {
      const res = await isr(new Request('http://x/q', who ? { headers: { 'x-forwarded-email': who } } : {}))
      seen.push(`${res.headers.get('x-isr-cache')} ${p(await res.text())} for=${res.headers.get('x-req-for')} cc=${res.headers.get('cache-control') ?? '-'}`)
    }
    expect(seen).toEqual([
      'BYPASS <p>Hi alice@x</p> for=alice@x cc=private, no-cache',
      `MISS <p>Hi guest</p> for=anon cc=${shared}`,
      `HIT <p>Hi guest</p> for=anon cc=${shared}`,
      'BYPASS <p>Hi bob@x</p> for=bob@x cc=private, no-cache',
      `HIT <p>Hi guest</p> for=anon cc=${shared}`,
    ])
  })

  it.each([
    ['createServer mode: \'isr\' + sharedCache', (middleware: Middleware[]) => createServer({ routes, config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60, sharedCache: {} } }, middleware })],
    ['createISRHandler(createServer(...), { sharedCache })', (middleware: Middleware[]) => createISRHandler(createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' } }, middleware }), { revalidate: 60, sharedCache: {} })],
  ])('%s (opt-in): anonymous visitors get a shared page, a signed-in one never does', async (_label, make) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const isr = make([tagged])
    const seen: string[] = []
    for (const who of ['alice@x', null, null, 'bob@x', null]) {
      const res = await isr(new Request('http://x/q', who ? { headers: { 'x-forwarded-email': who } } : {}))
      seen.push(`${res.headers.get('x-isr-cache')} ${p(await res.text())} cc=${res.headers.get('cache-control') ?? '-'}`)
    }
    expect(seen).toEqual([
      'BYPASS <p>Hi alice@x</p> cc=private, no-cache',
      'MISS <p>Hi guest</p> cc=public, max-age=0, s-maxage=60',
      'HIT <p>Hi guest</p> cc=public, max-age=0, s-maxage=60',
      'BYPASS <p>Hi bob@x</p> cc=private, no-cache',
      'HIT <p>Hi guest</p> cc=public, max-age=0, s-maxage=60',
    ])
  })

  it.each(shapes)('%s: middleware runs once per request; a middleware answer is never cached', async (_label, make) => {
    let runs = 0
    const counting: Middleware = (ctx) => {
      runs++
      if (ctx.req.headers.get('x-deny') !== null) return new Response('denied', { status: 401 })
    }
    const isr = make([counting])
    for (let i = 0; i < 3; i++) await (await isr(new Request('http://x/q'))).text()
    expect(runs).toBe(3)
    const denied = await isr(new Request('http://x/q', { headers: { 'x-deny': '1' } }))
    expect([denied.status, await denied.text(), runs]).toEqual([401, 'denied', 4])
  })

  it.each(shapes.filter(([label]) => !label.includes('keepCacheFront')))('%s: the SAME Request handled twice (a retrying wrapper) runs the middleware both times', async (_label, make) => {
    let runs = 0
    const counted: Middleware = (ctx) => {
      runs++
      tagged(ctx)
      ctx.headers.set('x-frame-options', 'DENY')
    }
    const isr = make([counted])
    await (await isr(new Request('http://x/q'))).text() // the shared entry exists
    const anon = new Request('http://x/q')
    const alice = new Request('http://x/q', { headers: ALICE })
    const seen: string[] = []
    for (const req of [anon, anon, alice, alice]) {
      const before = runs
      const res = await isr(req)
      seen.push(`${res.headers.get('x-isr-cache')} ${p(await res.text())} xfo=${res.headers.get('x-frame-options')} mw=${runs - before}`)
    }
    expect(seen).toEqual([
      'HIT <p>Hi guest</p> xfo=DENY mw=1',
      'HIT <p>Hi guest</p> xfo=DENY mw=1',
      'BYPASS <p>Hi alice@x</p> xfo=DENY mw=1',
      'BYPASS <p>Hi alice@x</p> xfo=DENY mw=1',
    ])
  })

  it('a wrapper that hides the front: dev warns once with the fix (keepCacheFront), and middleware runs only on a MISS', async () => {
    let runs = 0
    const inner = createHandler({ App, routes, middleware: [() => void runs++] })
    const isr = createISRHandler((req: Request) => inner(req), { revalidate: 60 })
    for (let i = 0; i < 3; i++) await (await isr(new Request('http://x/q'))).text()
    expect(runs).toBe(1)
    const said = warn.mock.calls.filter((c: unknown[]) => String(c[0]).includes('keepCacheFront(wrapper, handler)'))
    expect(said).toHaveLength(1)
    expect(String(said[0]?.[0])).toContain('[Pyreon] createISRHandler cached a handler whose middleware ran AFTER the cache lookup')
  })

  it('a wrapper that hides zero’s createServer: the warning is said exactly once', async () => {
    const server = createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' } }, middleware: [tagged] })
    const isr = createISRHandler((req: Request) => server(req), { revalidate: 60 })
    await (await isr(new Request('http://x/q'))).text()
    expect(warn.mock.calls.filter((c: unknown[]) => String(c[0]).includes('keepCacheFront(wrapper, handler)'))).toHaveLength(1)
  })

  it('the response hooks middleware registers run on a HIT too, and once on a MISS', async () => {
    const seen: string[] = []
    const logger: Middleware = (ctx) => {
      onResponse(ctx, (res) => {
        seen.push(res.headers.get('x-isr-cache') ?? '-')
        return res
      })
    }
    const isr = createISRHandler(createHandler({ App, routes, middleware: [logger] }), { revalidate: 60 })
    await (await isr(new Request('http://x/q'))).text()
    await (await isr(new Request('http://x/q'))).text()
    expect(seen).toEqual(['MISS', 'HIT'])
  })

  it('the fronted handler keeps the invalidation methods', async () => {
    const isr = createISRHandler(createHandler({ App, routes }), { revalidate: 60 })
    await (await isr(new Request('http://x/q'))).text()
    expect(await isr.revalidateNow('/q')).toEqual({ dropped: true })
    expect((await isr(new Request('http://x/q'))).headers.get('x-isr-cache')).toBe('MISS')
  })
})

describe('ISR background revalidation is detached from the triggering visitor', () => {
  it('runs in the context the ISR handler was created in, not the request’s (a foreign AsyncLocalStorage)', async () => {
    const foreign = new AsyncLocalStorage<string>()
    const seenInRender: (string | undefined)[] = []
    // Deterministic: the clock is moved past the window, and the background
    // revalidation's render resolves a promise instead of being waited for.
    let revalidated = (): void => undefined
    const secondRender = new Promise<void>((r) => (revalidated = r))
    const Page: ComponentFn = () => {
      seenInRender.push(foreign.getStore())
      if (seenInRender.length === 2) revalidated()
      return h('p', null, 'x')
    }
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    try {
      const isr = createServer({ routes: [{ path: '/q', component: Page }], config: { mode: 'isr', isr: { revalidate: 60 } } })
      await (await isr(new Request('http://x/q'))).text()
      clock.mockReturnValue(now + 61_000)
      await foreign.run('alice-span', async () => {
        const stale = await isr(new Request('http://x/q'))
        expect(stale.headers.get('x-isr-cache')).toBe('STALE')
        await stale.text()
      })
      await secondRender
      expect(seenInRender).toEqual([undefined, undefined])
    } finally {
      clock.mockRestore()
    }
  })
})

describe('holdUntilBodyEnds (non-SSE streamed bodies)', () => {
  it('keeps the request alive until the body ends', async () => {
    const { effect, signal } = await import('@pyreon/reactivity')
    const s = signal(0)
    let runs = 0
    const handler = createHandler({
      App,
      routes,
      middleware: [(ctx) => {
        let sent = 0
        const body = new ReadableStream<Uint8Array>({
          pull(c) {
            if (sent === 0) effect(() => { s(); runs++ })
            c.enqueue(new TextEncoder().encode(`${sent++}\n`))
            if (sent === 3) c.close()
          },
        })

        return holdUntilBodyEnds(new Response(body, { headers: { 'content-type': 'application/x-ndjson' } }), ctx.req)
      }],
    })
    const res = await handler(new Request('http://x/stream'))
    const reader = res.body!.getReader()
    await reader.read()
    s.set(1)
    expect(runs).toBe(2)
    while (!(await reader.read()).done) {
      /* drain */
    }
    s.set(2)
    expect(runs).toBe(2)
  })
})
