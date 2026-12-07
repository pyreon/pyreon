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
import { h } from '@pyreon/core'
import { _requestOwner } from '@pyreon/reactivity/internal'
import type { RouteRecord } from '@pyreon/router'
import { _openRequestScope } from '@pyreon/runtime-server/internal'
import type { Middleware } from '@pyreon/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Form } from '../actions'
import { createServer } from '../entry-server'
import { _defineActionWithId, _resetActions } from '../internal'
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
