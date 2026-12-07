// @vitest-environment node
/**
 * #5031 review: EVERY cache the framework owns or advises consults the one
 * per-visitor mark (`_requestPerVisitor`, set when a request's middleware
 * created request-scoped state before its render): OG images, server-island
 * fragments, the data endpoint, ISR (under a custom `cacheKey` too, unless it
 * is declared per visitor) and page headers (`createHandler`, tested in
 * `@pyreon/query`'s `server-request-scope-review.ssr.test.ts` with real
 * stores). Here the mark is set the way `@pyreon/store` / `@pyreon/query` set
 * it, through the runtime-server request-phase seam.
 */
import { createContext, h, pushContext } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import type { RouteRecord } from '@pyreon/router'
import { RouterView } from '@pyreon/router'
import { _holdResponseBody, _openRequestScope } from '@pyreon/runtime-server/internal'
import type { MiddlewareContext } from '@pyreon/server'
import { createHandler, serverIsland } from '@pyreon/server'
import { _resetServerIslands } from '@pyreon/server/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../og-route-shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../og-route-shared')>()),
  rasterizeOgSvg: vi.fn(async (svg: string) => new TextEncoder().encode(`PNG:${svg.length}`)),
}))

const { createOgImageMiddleware } = await import('../og-route')
const { createServerIslandMiddleware } = await import('../server-islands-middleware')
const { createIslandSigner } = await import('../server-island-token')
const { createDataEndpointMiddleware } = await import('../data-endpoint-middleware')
const { createISRHandler } = await import('../isr')
const { applyResponseHooks, onResponse } = await import('../response-hooks')

type Seam = { phase(): number; perVisitor(what: string): void }
const seam = (): Seam => (globalThis as { __PYREON_REQUEST_PHASE__?: Seam }).__PYREON_REQUEST_PHASE__!

/** Run `fn` as a server entry would: in `req`'s scope, the session middleware (optionally) marking it first. */
async function inRequest<T>(req: Request, perVisitor: boolean, fn: () => Promise<T>): Promise<T> {
  const scope = _openRequestScope(req)
  try {
    return await scope.run(async () => {
      if (perVisitor) seam().perVisitor('store "session"')
      return fn()
    })
  } finally {
    scope.release()
  }
}

const ctxFor = (req: Request): MiddlewareContext =>
  ({ req, url: new URL(req.url), path: new URL(req.url).pathname, locals: {}, headers: new Headers() }) as unknown as MiddlewareContext

afterEach(() => _resetServerIslands())

describe('per-visitor requests: framework-chosen cache headers', () => {
  it('OG image: public for an anonymous request, private once middleware created request state', async () => {
    const routes: RouteRecord[] = [
      { path: '/p', component: () => h('p', null, 'x'), og: async () => () => h('svg', null, 'card') } as unknown as RouteRecord,
    ]
    const mw = createOgImageMiddleware(routes, { revalidate: 60 })
    const get = async (perVisitor: boolean) => {
      const req = new Request('http://x/_zero/og/p.png')
      return inRequest(req, perVisitor, async () => (await mw(ctxFor(req))) as Response)
    }
    expect((await get(false)).headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60, stale-while-revalidate=60')
    expect((await get(true)).headers.get('cache-control')).toBe('private, no-store')
  })

  it('server-island fragment: its own cache for an anonymous request, private once middleware created request state', async () => {
    const signer = createIslandSigner({ secret: 'k'.repeat(32) })
    serverIsland(async () => () => h('em', null, 'hi'), { name: 'Cached', cache: 'public, max-age=60' })
    const mw = createServerIslandMiddleware([], signer)
    const get = async (perVisitor: boolean) => {
      const sig = await signer.sign('Cached', '/', '', Date.now() + 60_000)
      const req = new Request(`http://x/_pyreon/fragment/Cached?page=%2F&sig=${encodeURIComponent(sig)}`)
      return inRequest(req, perVisitor, async () => (await mw(ctxFor(req))) as Response)
    }
    expect((await get(false)).headers.get('cache-control')).toBe('public, max-age=60')
    expect((await get(true)).headers.get('cache-control')).toBe('private, no-store')
  })

  it('data endpoint: never shared-cacheable', async () => {
    const mw = createDataEndpointMiddleware([{ path: '/d', component: () => null, loader: () => ({ a: 1 }) } as unknown as RouteRecord])
    const req = new Request('http://x/_pyreon/data?path=%2Fd')
    const res = (await inRequest(req, true, async () => mw(ctxFor(req)))) as Response
    expect(res.headers.get('cache-control')).toBe('no-store')
  })
})

describe('round 3: a real channel (context middleware pushed) marks OG and island responses', () => {
  const Who = createContext('guest')
  const withContext = async <T>(req: Request, fn: () => Promise<T>): Promise<T> => {
    const scope = _openRequestScope(req)
    try {
      return await scope.run(async () => {
        pushContext(new Map([[Who.id, 'alice@x']])) // what an auth middleware does
        return fn()
      })
    } finally {
      scope.release()
    }
  }

  it('OG image and island fragment answer private, no-store', async () => {
    const routes: RouteRecord[] = [
      { path: '/p', component: () => h('p', null, 'x'), og: async () => () => h('svg', null, 'card') } as unknown as RouteRecord,
    ]
    const og = createOgImageMiddleware(routes, { revalidate: 60 })
    const ogReq = new Request('http://x/_zero/og/p.png')
    const ogRes = (await withContext(ogReq, async () => og(ctxFor(ogReq)))) as Response
    expect(ogRes.headers.get('cache-control')).toBe('private, no-store')

    const signer = createIslandSigner({ secret: 'k'.repeat(32) })
    serverIsland(async () => () => h('em', null, 'hi'), { name: 'Ctx', cache: 'public, max-age=60' })
    const mw = createServerIslandMiddleware([], signer)
    const sig = await signer.sign('Ctx', '/', '', Date.now() + 60_000)
    const islandReq = new Request(`http://x/_pyreon/fragment/Ctx?page=%2F&sig=${encodeURIComponent(sig)}`)
    const islandRes = (await withContext(islandReq, async () => mw(ctxFor(islandReq)))) as Response
    expect(islandRes.headers.get('cache-control')).toBe('private, no-store')
  })
})

describe('ISR: a custom cacheKey is per visitor only when declared (finding 1)', () => {
  const base = (mark: boolean) =>
    createHandler({
      App: () => h(RouterView, null),
      routes: [{ path: '/', component: () => h('p', null, 'page') }],
      clientEntry: false,
      middleware: [mark ? () => seam().perVisitor('store "session"') : () => undefined],
    })
  const byLocale = (req: Request) => `/|${req.headers.get('accept-language') ?? ''}`
  const run = async (isr: (req: Request) => Promise<Response>, req: Request) =>
    inRequest(req, false, async () => (await isr(req)).headers.get('x-isr-cache'))

  it('request state created before the render: refused under a locale key, cached under a declared per-visitor key', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const shared = createISRHandler(base(true), { revalidate: 60, cacheKey: byLocale })
    expect(await run(shared, new Request('http://x/'))).toBe('BYPASS')
    expect(await run(shared, new Request('http://x/'))).toBe('BYPASS')
    const declared = createISRHandler(base(true), { revalidate: 60, cacheKey: byLocale, cacheKeyPerVisitor: true })
    expect(await run(declared, new Request('http://x/'))).toBe('MISS')
    expect(await run(declared, new Request('http://x/'))).toBe('HIT')
    warn.mockRestore()
  })

  it('a credentialed request (the same class): refused under a locale key unless declared or the response is public', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const cookie = () => new Request('http://x/', { headers: { cookie: 'sid=alice', 'accept-language': 'en' } })
    const shared = createISRHandler(base(false), { revalidate: 60, cacheKey: byLocale })
    expect(await run(shared, cookie())).toBe('BYPASS')
    expect(warn.mock.calls.some((c) => String(c[0]).includes('cacheKeyPerVisitor: true'))).toBe(true)
    const declared = createISRHandler(base(false), { revalidate: 60, cacheKey: byLocale, cacheKeyPerVisitor: true })
    expect(await run(declared, cookie())).toBe('MISS')
    expect(await run(declared, cookie())).toBe('HIT')
    // A locale `Vary` stays allowed under any custom key (it is in the key).
    const vary = createISRHandler(
      createHandler({
        App: () => h(RouterView, null),
        routes: [{ path: '/', component: () => h('p', null, 'page') }],
        clientEntry: false,
        middleware: [(ctx) => void ctx.headers.set('vary', 'Accept-Language')],
      }),
      { revalidate: 60, cacheKey: byLocale },
    )
    expect(await run(vary, new Request('http://x/'))).toBe('MISS')
    expect(await run(vary, new Request('http://x/'))).toBe('HIT')
    warn.mockRestore()
  })

  it('dev: cacheKeyPerVisitor without a cacheKey function warns', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    createISRHandler(base(false), { revalidate: 60, cacheKeyPerVisitor: true })
    expect(warn.mock.calls.some((c) => String(c[0]).includes('`cacheKeyPerVisitor: true` has no effect'))).toBe(true)
    warn.mockRestore()
  })
})

describe('response hooks release a held body they replace (finding 6)', () => {
  it('replaced unread: the request ends; piped by the replacement: it ends with that read', async () => {
    const tick = signal(0)
    const sseFor = (req: Request, runs: { n: number }) =>
      _holdResponseBody(
        new Response(
          new ReadableStream({
            start(c) {
              effect(() => {
                tick()
                runs.n++
              })
              c.enqueue(new TextEncoder().encode('data: x\n\n'))
              c.close()
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
        req,
      )
    const replacing = { n: 0 }
    const replacedReq = new Request('http://x/a')
    const replaced = await inRequest(replacedReq, false, async () => {
      onResponse(ctxFor(replacedReq), () => new Response('maintenance', { status: 503 }))
      return applyResponseHooks(replacedReq, sseFor(replacedReq, replacing))
    })
    expect(await replaced.text()).toBe('maintenance')
    await new Promise((r) => setTimeout(r, 0))
    tick.set(1)
    expect(replacing.n).toBe(1) // the effect was disposed with its request

    const piping = { n: 0 }
    const pipedReq = new Request('http://x/b')
    const piped = await inRequest(pipedReq, false, async () => {
      onResponse(ctxFor(pipedReq), (res) => new Response(res.body!.pipeThrough(new TransformStream()), res))
      return applyResponseHooks(pipedReq, sseFor(pipedReq, piping))
    })
    tick.set(2)
    expect(piping.n).toBe(2) // still held: the effect lives
    expect(await piped.text()).toBe('data: x\n\n')
    tick.set(3)
    expect(piping.n).toBe(2) // released once the body was read
  })
})


describe('response hooks cannot undo the per-visitor downgrade (#5031 review round 4, finding 4)', () => {
  it('a hook that sets public on a per-visitor request: the final response is private again', async () => {
    const hook = (res: Response) => {
      const headers = new Headers(res.headers)
      headers.set('cache-control', 'public, s-maxage=60')
      return new Response(res.body, { status: res.status, headers })
    }
    const run = (perVisitor: boolean) => {
      const req = new Request('http://x/p')
      return inRequest(req, perVisitor, async () => {
        onResponse(ctxFor(req), hook)
        return applyResponseHooks(req, new Response('page', { headers: { 'cache-control': 'private' } }))
      })
    }
    const marked = await run(true)
    expect(marked.headers.get('cache-control')).toBe('private')
    expect(marked.headers.get('x-pyreon-per-visitor')).toBe('store "session"')
    expect(await marked.text()).toBe('page')
    // An anonymous request keeps what the hook chose.
    expect((await run(false)).headers.get('cache-control')).toBe('public, s-maxage=60')
  })
})
