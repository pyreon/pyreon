// @vitest-environment node
/**
 * #5012 — zero's server opens ONE request scope per request at its outermost
 * layer, so every path a request takes runs in it: the middleware the ISR gate
 * runs in front of the cache, API routes, server actions, the data endpoint,
 * the render and a form action's re-render. A request the server builds for
 * itself on someone else's behalf (an ISR background revalidation) gets a
 * scope of its own. The owner of the request scope (`_requestOwner()`) is the
 * identity checked here; `@pyreon/query`'s `server-request-scope.ssr.test.ts`
 * checks the stores and clients that live in it.
 */
import type { IncomingMessage } from 'node:http'
import { constants, gunzipSync } from 'node:zlib'
import { h } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import type { RouteRecord } from '@pyreon/router'
import { _openRequestScope } from '@pyreon/runtime-server/internal'
import type { Middleware } from '@pyreon/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Form } from '../actions'
import { compressionMiddleware } from '../compression'
import { createServer } from '../entry-server'
import { _defineActionWithId, _resetActions } from '../internal'
import { onResponse } from '../response-hooks'
import { inDevRequestScope } from '../vite-plugin'

type Owner = ReturnType<typeof _requestOwner>

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Owners seen per request id (`x-id`), per phase. */
let owners: Map<string, Map<string, Owner>>

/** When set, every record is also reported here by Request object. */
let renderSeen: ((req: Request, phase: string) => void) | undefined

function record(req: Request, phase: string): void {
  renderSeen?.(req, phase)
  const id = req.headers.get('x-id') ?? 'none'
  let m = owners.get(id)
  if (!m) owners.set(id, (m = new Map()))
  m.set(phase, _requestOwner())
}

const recordMiddleware: Middleware = (ctx) => {
  record(ctx.req, 'middleware')
  ctx.locals.req = ctx.req
}

function Page() {
  return h('p', null, 'page')
}

function routes(onRender: () => void): RouteRecord[] {
  return [
    {
      path: '/',
      component: () => {
        onRender()

        return h(Page, null)
      },
    },
  ]
}

afterEach(() => {
  _resetActions()
  vi.restoreAllMocks()
})

describe('createServer — one scope per request', () => {
  it('middleware, the API route and the render of one request share one scope; requests never share', async () => {
    owners = new Map()
    let current: Request | undefined
    const server = createServer({
      routes: routes(() => record(current as Request, 'render')),
      config: { mode: 'ssr', ssr: { mode: 'string' } },
      middleware: [
        recordMiddleware,
        (ctx) => {
          current = ctx.req
        },
      ],
      apiRoutes: [
        {
          pattern: '/api/x',
          module: {
            GET: async ({ request }) => {
              await sleep(1)
              record(request, 'api')

              return new Response('ok')
            },
          },
        },
      ],
    })
    await server(new Request('http://localhost/api/x', { headers: { 'x-id': 'a' } }))
    await (await server(new Request('http://localhost/', { headers: { 'x-id': 'b' } }))).text()
    const a = owners.get('a') as Map<string, Owner>
    const b = owners.get('b') as Map<string, Owner>
    expect(a.get('middleware')).not.toBeNull()
    expect(a.get('api')).toBe(a.get('middleware'))
    expect(b.get('render')).toBe(b.get('middleware'))
    expect(b.get('middleware')).not.toBe(a.get('middleware'))
    // Nothing is left open once the responses are produced.
    expect(_requestOwner()).toBeNull()
  })

  it('ISR: the middleware run in front of the cache shares the render’s scope; a background revalidation gets its own', async () => {
    owners = new Map()
    let renderReq: Request | undefined
    const server = createServer({
      routes: routes(() => record(renderReq as Request, 'render')),
      config: { mode: 'isr', isr: { revalidate: 0.001 } },
      middleware: [
        recordMiddleware,
        (ctx) => {
          renderReq = ctx.req
        },
      ],
    })
    // MISS: rendered for this request.
    await (await server(new Request('http://localhost/', { headers: { 'x-id': 'miss' } }))).text()
    const miss = owners.get('miss') as Map<string, Owner>
    expect(miss.get('render')).toBe(miss.get('middleware'))
    await sleep(5)
    // STALE: served from the cache and re-rendered in the background for the
    // cache, with a Request of the server's own (forwarding the trigger's
    // headers, so it records under the same id). Keyed by Request object.
    const byReq = new Map<Request, Map<string, Owner>>()
    const seenReqs: Request[] = []
    renderSeen = (req, phase) => {
      let m = byReq.get(req)
      if (!m) {
        byReq.set(req, (m = new Map()))
        seenReqs.push(req)
      }
      m.set(phase, _requestOwner())
    }
    const trigger = new Request('http://localhost/', { headers: { 'x-id': 'stale' } })
    const res = await server(trigger)
    expect(res.headers.get('x-isr-cache')).toBe('STALE')
    await sleep(20)
    renderSeen = undefined
    const reval = seenReqs.find((r) => r !== trigger) as Request
    expect(reval, 'the revalidation ran').toBeDefined()
    const triggerOwner = byReq.get(trigger)?.get('middleware')
    const revalOwners = byReq.get(reval) as Map<string, Owner>
    expect(triggerOwner).not.toBeNull()
    expect(revalOwners.get('render')).not.toBeNull()
    expect(revalOwners.get('render'), 'never the trigger’s scope').not.toBe(triggerOwner)
    expect(revalOwners.get('middleware'), 'its middleware ran in its own scope too').toBe(revalOwners.get('render'))
  })

  it('a no-JS form action’s re-render runs in the POST’s scope', async () => {
    owners = new Map()
    const action = _defineActionWithId('action_scope_rerender', async ({ request }) => {
      record(request, 'action')

      return { ok: true }
    })
    let postOwner: Owner = null
    let renderOwner: Owner = null
    const server = createServer({
      routes: [
        {
          path: '/new',
          component: () => {
            renderOwner = _requestOwner()

            return h('main', null, h(Form, { action }, h('input', { name: 'title' })))
          },
        },
      ],
      middleware: [
        (ctx) => {
          if (ctx.req.method === 'POST') postOwner = _requestOwner()
        },
      ],
    })
    const res = await server(
      new Request('http://localhost/new?_action=action_scope_rerender', {
        method: 'POST',
        body: new URLSearchParams({ title: 'x' }),
        headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://localhost', 'x-id': 'post' },
      }),
    )
    expect(res.status).toBe(200)
    await res.text()
    expect(postOwner).not.toBeNull()
    expect(owners.get('post')?.get('action')).toBe(postOwner)
    expect(renderOwner, 'the re-render shares the POST’s scope').toBe(postOwner)
  })

  it('the data endpoint’s loaders run in the request’s scope', async () => {
    let mwOwner: Owner = null
    let loaderOwner: Owner = null
    const server = createServer({
      routes: [
        {
          path: '/p',
          component: Page,
          serverLoader: () => {
            loaderOwner = _requestOwner()

            return { ok: true }
          },
        } as RouteRecord,
      ],
      middleware: [
        () => {
          mwOwner = _requestOwner()
        },
      ],
    })
    const res = await server(new Request('http://localhost/_pyreon/data?path=/p'))
    expect(res.status).toBe(200)
    expect(mwOwner).not.toBeNull()
    expect(loaderOwner).toBe(mwOwner)
  })
})

describe('createServer — response hooks run INSIDE the request scope (#5012 + #4997)', () => {
  /** A middleware whose response hook records whether it ran in its middleware's scope. */
  function hookRecorder(seen: Array<{ id: string; same: boolean; status: number }>): Middleware {
    return (ctx) => {
      const mwOwner = _requestOwner()
      onResponse(ctx, (response) => {
        const owner = _requestOwner()
        seen.push({ id: ctx.req.headers.get('x-id') ?? 'none', same: owner !== null && owner === mwOwner, status: response.status })

        return response
      })
    }
  }

  it.each(['string', 'stream'] as const)('ssr (%s): a page, an API route and a failing API route', async (mode) => {
    const seen: Array<{ id: string; same: boolean; status: number }> = []
    const server = createServer({
      routes: routes(() => undefined),
      config: { mode: 'ssr', ssr: { mode } },
      middleware: [hookRecorder(seen)],
      apiRoutes: [
        { pattern: '/api/x', module: { GET: async () => new Response('ok') } },
        {
          pattern: '/api/fail',
          module: {
            GET: async () => {
              throw new Error('api boom')
            },
          },
        },
      ],
    })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (const [id, path] of [['page', '/'], ['api', '/api/x'], ['fail', '/api/fail']] as const) {
      await (await server(new Request(`http://localhost${path}`, { headers: { 'x-id': id } }))).text()
    }
    expect(seen).toEqual([
      { id: 'page', same: true, status: 200 },
      { id: 'api', same: true, status: 200 },
      { id: 'fail', same: true, status: 500 },
    ])
    expect(_requestOwner()).toBeNull()
  })

  it('isr: MISS and HIT run the hooks in the request scope; the background revalidation runs none', async () => {
    const seen: Array<{ id: string; same: boolean; status: number }> = []
    const server = createServer({
      routes: routes(() => undefined),
      config: { mode: 'isr', isr: { revalidate: 0.001 } },
      middleware: [hookRecorder(seen)],
    })
    const miss = await server(new Request('http://localhost/', { headers: { 'x-id': 'miss' } }))
    expect(miss.headers.get('x-isr-cache')).toBe('MISS')
    await miss.text()
    await sleep(5)
    const stale = await server(new Request('http://localhost/', { headers: { 'x-id': 'stale' } }))
    expect(stale.headers.get('x-isr-cache')).toBe('STALE')
    await stale.text()
    // The revalidation forwards the trigger's headers (x-id: stale) and runs
    // the middleware again, but it is claimed: its hook never runs.
    await sleep(20)
    expect(seen).toEqual([
      { id: 'miss', same: true, status: 200 },
      { id: 'stale', same: true, status: 200 },
    ])
  })
})

describe('createServer + compressionMiddleware: a held server-sent-events body (#5012 + #4992)', () => {
  /** An API route whose events an effect pushes after the handler returned. */
  function sseServer(tick: ReturnType<typeof signal<number>>, runs: { n: number }) {
    return createServer({
      routes: routes(() => undefined),
      config: { mode: 'ssr' },
      middleware: [compressionMiddleware({ threshold: 0, encodings: ['gzip'] })],
      apiRoutes: [
        {
          pattern: '/events',
          module: {
            GET: async () =>
              new Response(
                new ReadableStream<Uint8Array>({
                  start(c) {
                    effect(() => {
                      const n = tick()
                      runs.n++
                      c.enqueue(new TextEncoder().encode(`data: ${n}\n\n`))
                      if (n >= 2) c.close()
                    })
                  },
                }),
                { headers: { 'content-type': 'text/event-stream' } },
              ),
          },
        },
      ],
    })
  }
  const get = () => new Request('http://localhost/events', { headers: { 'accept-encoding': 'gzip' } })
  const decoded = (parts: Uint8Array[]) =>
    gunzipSync(Buffer.concat(parts), { finishFlush: constants.Z_SYNC_FLUSH }).toString().replace(/\n\n/g, ' ').trim()

  it('events arrive compressed one by one; the scope is released when the body ends', async () => {
    const tick = signal(0)
    const runs = { n: 0 }
    const res = await sseServer(tick, runs)(get())
    expect(res.headers.get('content-encoding')).toBe('gzip')
    const reader = (res.body as ReadableStream<Uint8Array>).getReader()
    const parts: Uint8Array[] = []
    const next = async (): Promise<string> => {
      for (;;) {
        const r = await reader.read()
        if (r.done) return 'done'
        parts.push(r.value)
        const text = decoded(parts)
        if (text) return text
      }
    }
    expect(await next()).toBe('data: 0')
    tick.set(1)
    // Read until event 1 decodes (it is flushed on its own, before event 2 exists).
    let text = decoded(parts)
    while (!text.includes('data: 1')) {
      const r = await reader.read()
      expect(r.done).toBe(false)
      parts.push(r.value as Uint8Array)
      text = decoded(parts)
    }
    expect(text).toBe('data: 0 data: 1')
    tick.set(2)
    for (;;) {
      const r = await reader.read()
      if (r.done) break
      parts.push(r.value)
    }
    expect(gunzipSync(Buffer.concat(parts)).toString()).toBe('data: 0\n\ndata: 1\n\ndata: 2\n\n')
    expect(runs.n).toBe(3)
    tick.set(3)
    expect(runs.n, 'the effect was disposed with its request').toBe(3)
  })

  it('a client cancel releases the scope', async () => {
    const tick = signal(0)
    const runs = { n: 0 }
    const res = await sseServer(tick, runs)(get())
    const reader = (res.body as ReadableStream<Uint8Array>).getReader()
    await reader.read()
    tick.set(1)
    expect(runs.n).toBe(2) // held: the effect lives
    await reader.cancel()
    await sleep(5)
    tick.set(1.5)
    expect(runs.n, 'the effect was disposed with its request').toBe(2)
  })
})

describe('dev server — inDevRequestScope', () => {
  it('runs in the scope the dev pipeline stashed on the request, or as is without one', async () => {
    const req = {} as IncomingMessage
    expect(inDevRequestScope(req, () => _requestOwner())).toBeNull()
    const scope = _openRequestScope(new Request('http://localhost/'))
    ;(req as unknown as Record<symbol, unknown>)[Symbol.for('pyreon.zero.devRequestScope')] = scope
    const inside = await inDevRequestScope(req, async () => _requestOwner())
    expect(inside).not.toBeNull()
    expect(await scope.run(async () => _requestOwner())).toBe(inside)
    scope.release()
  })
})
