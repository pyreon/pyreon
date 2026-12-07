// @vitest-environment node
//
// #5012: a server request is ONE request scope, from its first middleware to
// the end of its response. Middleware, API routes and server actions used to
// run outside any request scope, so what they wrote to a module-level
// `QueryClient` or a `defineStore` store landed on the process-wide instance:
// the next visitor's API route, action or middleware read it, and the writer's
// own page render did not see it. Checked through `@pyreon/server`'s
// `createHandler` and `@pyreon/zero`'s `createServer` (API routes, actions,
// middleware), string and stream mode, with interleaved concurrent visitors.
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { createHandler, useRequestLocals } from '@pyreon/server'
import { defineStore } from '@pyreon/store'
import { createServer } from '@pyreon/zero/server'
import { _defineActionWithId, _resetActions } from '@pyreon/zero/internal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '../index'

type Phase = 'middleware' | 'api' | 'action' | 'page'
type Mode = 'string' | 'stream'

interface Seen {
  id: string
  user: string
  phase: Phase
  query: unknown
  store: unknown
}

// Module-level, as an app declares them.
const client = new QueryClient()
const useSession = defineStore('scope-5012-session', () => ({ user: signal<string | null>(null) }))

let seen: Seen[] = []

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const userOf = (req: Request) => req.headers.get('x-user') ?? 'anonymous'

/** Record what this request reads from every request-scoped primitive in `phase`. */
function observe(req: Request, phase: Phase): Seen {
  const entry: Seen = {
    id: req.headers.get('x-id') ?? '?',
    user: userOf(req),
    phase,
    query: client.getQueryData(['me']) ?? null,
    store: useSession().store.user(),
  }
  seen.push(entry)

  return entry
}

/** A signed-in visitor writes their own data in the phase their request names (`x-write`). */
async function maybeWrite(req: Request, phase: Phase): Promise<void> {
  const user = userOf(req)
  if (user === 'anonymous' || req.headers.get('x-write') !== phase) return
  await sleep(Number(req.headers.get('x-delay') ?? 0))
  client.setQueryData(['me'], `secret-of-${user}`)
  useSession().store.user.set(user)
}

const appMiddleware: Middleware = async (ctx: MiddlewareContext) => {
  await maybeWrite(ctx.req, 'middleware')
  if (ctx.url.searchParams.has('read-mw')) observe(ctx.req, 'middleware')
}

async function apiGet(req: Request): Promise<Response> {
  await maybeWrite(req, 'api')

  return Response.json(observe(req, 'api'))
}

function App() {
  return h(QueryClientProvider, { client }, h(RouterView, null) as VNodeChild)
}

/** Hands the render its request (the page reads through the same module-level objects). */
const exposeRequest: Middleware = (ctx) => {
  ctx.locals.req = ctx.req
}

const Page: ComponentFn = () => {
  const entry = observe(useRequestLocals().req as Request, 'page')

  return h('p', null, `${String(entry.query)}|${String(entry.store)}`)
}

/** `createHandler`: the API route and the action are middleware, as in any custom server. */
function serverHandler(mode: Mode): (req: Request) => Promise<Response> {
  const api: Middleware = (ctx) => (ctx.url.pathname === '/api/me' ? apiGet(ctx.req) : undefined)
  const action: Middleware = async (ctx) => {
    if (ctx.url.pathname !== '/action') return
    await maybeWrite(ctx.req, 'action')

    return Response.json(observe(ctx.req, 'action'))
  }

  return createHandler({ App, routes: [{ path: '/', component: Page }], mode, middleware: [appMiddleware, exposeRequest, api, action] })
}

/** `@pyreon/zero`'s `createServer`: a real API route, a real server action, app middleware. */
function zeroHandler(mode: Mode): (req: Request) => Promise<Response> {
  _defineActionWithId('action_scope_5012', async (ctx) => {
    await maybeWrite(ctx.request, 'action')

    return observe(ctx.request, 'action')
  })

  return createServer({
    routes: [{ path: '/', component: Page }],
    config: { mode: 'ssr', ssr: { mode } },
    middleware: [appMiddleware, exposeRequest],
    apiRoutes: [{ pattern: '/api/me', module: { GET: ({ request }: { request: Request }) => apiGet(request) } }],
  })
}

const writers = ['middleware', 'api', 'action'] as const
const readers: Phase[] = ['middleware', 'api', 'action', 'page']

/** The request a visitor sends to READ in `phase` (and write in `write`, when signed in). */
function visit(kind: 'server' | 'zero', v: { phase: Phase; user: string | null; id: string; write: string; delay: number }): Request {
  const { phase, user, id, write, delay } = v
  const headers: Record<string, string> = { 'x-id': id, 'x-write': write, 'x-delay': String(delay) }
  if (user) headers['x-user'] = user
  if (phase === 'action') {
    const url = kind === 'zero' ? 'http://localhost/_zero/actions/action_scope_5012' : 'http://localhost/action'

    return new Request(url, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: '{}' })
  }
  const path = phase === 'api' ? '/api/me' : phase === 'middleware' ? '/api/me?read-mw' : '/'

  return new Request(`http://localhost${path}`, { headers })
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  seen = []
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  _resetActions()
})

describe.each([
  ['server', 'string'],
  ['server', 'stream'],
  ['zero', 'string'],
  ['zero', 'stream'],
] as const)('%s createHandler, %s mode', (kind, mode) => {
  it('alice, bob and anonymous, interleaved: nobody reads another visitor’s writes; each request reads its own', async () => {
    const handler = kind === 'server' ? serverHandler(mode) : zeroHandler(mode)
    const requests: Request[] = []
    let n = 0
    // Every writer phase × every reader phase, for alice and bob, each
    // followed by anonymous reads in every phase: 3 × 4 × 3 = 36 requests.
    for (const write of writers) {
      for (const phase of readers) {
        for (const user of ['alice', 'bob', null]) {
          requests.push(visit(kind, { phase, user, id: `r${n++}`, write, delay: (n * 7) % 5 }))
        }
      }
    }
    const bodies = await Promise.all(
      requests.map(async (req) => {
        const res = await handler(req)
        expect(res.status, req.url).toBe(200)

        return res.text()
      }),
    )
    expect(bodies.length).toBe(36)

    // A signed-in visitor reads what it wrote itself: in the phase that
    // wrote it, and after a middleware write in its API route, action and
    // page. Nothing else, ever: an anonymous visitor reads nothing at all.
    const wrong: string[] = []
    for (const entry of seen) {
      const req = requests.find((r) => r.headers.get('x-id') === entry.id) as Request
      const write = req.headers.get('x-write') as Phase
      const wroteBefore = entry.user !== 'anonymous' && (write === 'middleware' || write === entry.phase)
      const query = wroteBefore ? `secret-of-${entry.user}` : null
      const store = wroteBefore ? entry.user : null
      if (entry.query !== query || entry.store !== store) {
        wrong.push(`${entry.user} (writes in ${write}) read in ${entry.phase}: ${String(entry.query)} / ${String(entry.store)}`)
      }
    }
    expect(wrong).toEqual([])
    expect(seen.length).toBeGreaterThanOrEqual(36)

    // Nothing reached the process-wide instances.
    expect(client.getQueryData(['me'])).toBeUndefined()
    expect(useSession().store.user()).toBeNull()
  })
})

describe('the request scope ends with the response', () => {
  it('an effect a middleware creates is disposed once the response is produced (string) or streamed (stream)', async () => {
    const base = signal(0)
    let runs = 0
    const mw: Middleware = () => {
      effect(() => {
        base()
        runs++
      })
    }
    for (const mode of ['string', 'stream'] as const) {
      runs = 0
      const handler = createHandler({ App, routes: [{ path: '/', component: () => h('p', null, 'x') }], mode, middleware: [mw] })
      await Promise.all(Array.from({ length: 20 }, async () => (await handler(new Request('http://localhost/'))).text()))
      expect(runs, mode).toBe(20)
      base.set(base() + 1)
      expect(runs, `${mode}: no middleware effect outlived its request`).toBe(20)
    }
  })

  it('a stream keeps the scope until its body has been sent', async () => {
    const base = signal(0)
    let runs = 0
    const mw: Middleware = () => {
      effect(() => {
        base()
        runs++
      })
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: () => h('p', null, 'x') }], mode: 'stream', middleware: [mw] })
    const res = await handler(new Request('http://localhost/'))
    // Response returned, body not read yet: the request is still being sent.
    base.set(1)
    expect(runs).toBe(2)
    await res.text()
    base.set(2)
    expect(runs).toBe(2)
  })

  it('a cancelled stream ends the scope', async () => {
    const base = signal(0)
    let runs = 0
    const mw: Middleware = () => {
      effect(() => {
        base()
        runs++
      })
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: () => h('p', null, 'x') }], mode: 'stream', middleware: [mw] })
    const res = await handler(new Request('http://localhost/'))
    await res.body?.cancel()
    await sleep(5)
    base.set(1)
    expect(runs).toBe(1)
  })

  it('what a middleware wrote is collected after its request (no module-level retention)', async () => {
    const gc = (globalThis as { gc?: () => void }).gc
    expect(gc, 'run with --expose-gc (packages/fundamentals/query/vitest.config.ts)').toBeTypeOf('function')
    const refs: WeakRef<object>[] = []
    const mw: Middleware = (ctx) => {
      const user = userOf(ctx.req)
      client.setQueryData(['big'], { user, payload: new Array(1e4).fill(user) })
      refs.push(new WeakRef(client.getQueryData(['big']) as object), new WeakRef(useSession()))
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: () => h('p', null, 'x') }], middleware: [mw] })
    for (let i = 0; i < 20; i++) {
      await (await handler(new Request('http://localhost/', { headers: { 'x-user': `u${i}` } }))).text()
    }
    await sleep(10)
    gc!()
    await sleep(0)
    gc!()
    expect(refs.length).toBe(40)
    expect(refs.filter((r) => r.deref() !== undefined).length, 'request objects still alive').toBe(0)
    expect(client.getQueryData(['big'])).toBeUndefined()
  })
})

describe('requests the server builds for itself', () => {
  it('an entry for ANOTHER request inside a request gets its own scope (ISR background revalidation)', async () => {
    const inner = createHandler({
      App,
      routes: [{ path: '/', component: Page }],
      middleware: [exposeRequest],
    })
    let html = ''
    const outer = createHandler({
      App,
      routes: [{ path: '/', component: () => h('p', null, 'outer') }],
      middleware: [
        async (ctx) => {
          client.setQueryData(['me'], 'secret-of-alice')
          useSession().store.user.set('alice')
          // A revalidation re-renders for the cache with a request of its own.
          html = await (await inner(new Request('http://localhost/', { headers: { 'x-id': 'reval' } }))).text()
          observe(ctx.req, 'middleware')
        },
      ],
    })
    await (await outer(new Request('http://localhost/', { headers: { 'x-user': 'alice', 'x-id': 'trigger' } }))).text()
    expect(html).toContain('<p>null|null</p>')
    expect(seen.find((s) => s.id === 'trigger')).toMatchObject({ query: 'secret-of-alice', store: 'alice' })
  })
})
