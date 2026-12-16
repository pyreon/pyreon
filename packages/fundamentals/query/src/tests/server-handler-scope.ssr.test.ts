// @vitest-environment node
//
// #5012: middleware, API routes and server actions run in the request's
// HANDLER scope, so request-scoped state they use (a module-level
// `QueryClient`, `defineStore` stores, `useCookie`, state-tree hooks,
// `provide()`, effects) is per request, never process-wide. The page render
// runs in its OWN scope and never sees the handler's: data reaches the page
// only through `ctx.locals` (see `server-handler-scope-cache.ssr.test.ts`).
// Driven through `@pyreon/server`'s `createHandler` and `@pyreon/zero`'s
// `createServer`, string and stream mode, with interleaved visitors.
import { type ComponentFn, type Context, createUniqueId, h, provide, useContext, type VNodeChild } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { createHandler, renderPage } from '@pyreon/server'
import { defineStore } from '@pyreon/store'
import { setCookieSource, useCookie } from '@pyreon/storage'
import { model } from '@pyreon/state-tree'
import { createServer } from '@pyreon/zero/server'
import { _defineActionWithId, _resetActions } from '@pyreon/zero/internal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider, dehydrate, hydrate } from '../index'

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
const useSession = defineStore('handler-scope-session', () => ({ user: signal<string | null>(null) }))

let seen: Seen[] = []
let pageReq: Request | undefined

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const userOf = (req: Request) => req.headers.get('x-user') ?? 'anonymous'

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
  // The page learns which request it renders through a module slot (no
  // locals: those would make the response per-visitor).
  pageReq = ctx.req
}

async function apiGet(req: Request): Promise<Response> {
  await maybeWrite(req, 'api')

  return Response.json(observe(req, 'api'))
}

function App() {
  return h(QueryClientProvider, { client }, h(RouterView, null) as VNodeChild)
}

const Page: ComponentFn = () => {
  const req = pageReq as Request
  const entry = observe(req, 'page')

  return h('p', null, `${String(entry.query)}|${String(entry.store)}`)
}

function serverHandler(mode: Mode): (req: Request) => Promise<Response> {
  const api: Middleware = (ctx) => (ctx.url.pathname === '/api/me' ? apiGet(ctx.req) : undefined)
  const action: Middleware = async (ctx) => {
    if (ctx.url.pathname !== '/action') return
    await maybeWrite(ctx.req, 'action')

    return Response.json(observe(ctx.req, 'action'))
  }

  return createHandler({ App, routes: [{ path: '/', component: Page }], mode, middleware: [appMiddleware, api, action] })
}

function zeroHandler(mode: Mode): (req: Request) => Promise<Response> {
  _defineActionWithId('action_handler_scope', async (ctx) => {
    await maybeWrite(ctx.request, 'action')

    return observe(ctx.request, 'action')
  })

  return createServer({
    routes: [{ path: '/', component: Page }],
    config: { mode: 'ssr', ssr: { mode } },
    middleware: [appMiddleware],
    apiRoutes: [{ pattern: '/api/me', module: { GET: ({ request }: { request: Request }) => apiGet(request) } }],
  })
}

const writers = ['middleware', 'api', 'action'] as const
const readers: Phase[] = ['middleware', 'api', 'action', 'page']

function visit(kind: 'server' | 'zero', v: { phase: Phase; user: string | null; id: string; write: string; delay: number }): Request {
  const { phase, user, id, write, delay } = v
  const headers: Record<string, string> = { 'x-id': id, 'x-write': write, 'x-delay': String(delay) }
  if (user) headers['x-user'] = user
  if (phase === 'action') {
    const url = kind === 'zero' ? 'http://localhost/_zero/actions/action_handler_scope' : 'http://localhost/action'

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
] as const)('%s, %s mode: one handler scope per request', (kind, mode) => {
  it('nobody reads another visitor’s writes; middleware, API route and action of one request share one scope; the page sees none of it', async () => {
    const handler = kind === 'server' ? serverHandler(mode) : zeroHandler(mode)
    const requests: Request[] = []
    let n = 0
    for (const write of writers) {
      for (const phase of readers) {
        for (const user of ['alice', 'bob', null]) {
          requests.push(visit(kind, { phase, user, id: `r${n++}`, write, delay: (n * 7) % 5 }))
        }
      }
    }
    // Pages run one at a time (they find their request through a module
    // slot); everything else interleaves.
    const pages = requests.filter((r) => new URL(r.url).pathname === '/')
    const others = requests.filter((r) => new URL(r.url).pathname !== '/')
    await Promise.all(
      others.map(async (req) => {
        const res = await handler(req)
        expect(res.status, req.url).toBe(200)
        await res.text()
      }),
    )
    for (const req of pages) {
      const res = await handler(req)
      expect(res.status).toBe(200)
      // The page never shows what this request's middleware wrote (as on main).
      expect(await res.text()).toContain('<p>null|null</p>')
    }

    const wrong: string[] = []
    for (const entry of seen) {
      const req = requests.find((r) => r.headers.get('x-id') === entry.id) as Request
      const write = req.headers.get('x-write') as Phase
      const own =
        entry.user !== 'anonymous' && entry.phase !== 'page' && (write === entry.phase || write === 'middleware')
      const query = own ? `secret-of-${entry.user}` : null
      const store = own ? entry.user : null
      if (entry.query !== query || entry.store !== store) {
        wrong.push(`${entry.user} (writes in ${write}) read in ${entry.phase}: ${String(entry.query)} / ${String(entry.store)}`)
      }
    }
    expect(wrong).toEqual([])
    // A page component can run more than once per render; every read is checked above.
    expect(seen.length).toBeGreaterThanOrEqual(36)

    // Nothing reached the process-wide instances.
    expect(client.getQueryData(['me'])).toBeUndefined()
    expect(useSession().store.user()).toBeNull()
  })

  it('no "outside a request" warning for middleware, API routes or actions: they run in a request', async () => {
    const handler = kind === 'server' ? serverHandler(mode) : zeroHandler(mode)
    for (const write of writers) {
      for (const phase of readers) {
        const res = await handler(visit(kind, { phase, user: 'alice', id: `w-${write}-${phase}`, write, delay: 0 }))
        expect(res.status).toBe(200)
        await res.text()
      }
    }
    const outside = (warn.mock.calls as unknown[][]).map((c) => String(c[0])).filter((m) => /OUTSIDE/.test(m))
    expect(outside).toEqual([])
  })
})

describe('the handler scope ends with the response', () => {
  it('an effect a middleware creates is disposed once the handler answered (string and stream)', async () => {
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
      const responses = await Promise.all(Array.from({ length: 20 }, () => handler(new Request('http://localhost/'))))
      expect(runs, mode).toBe(20)
      base.set(base() + 1)
      expect(runs, `${mode}: no middleware effect outlived its handler`).toBe(20)
      await Promise.all(responses.map((r) => r.text()))
    }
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

// ─── Rounds 1–6: middleware state never reaches the page ─────────────────────
// Each shape a review round found reaching the page from middleware (S1–S4,
// Q1–Q2, M1, F1a–c, F2a–b, G2, C1, U5). Under the handler scope none can: the
// page renders exactly what it renders with no middleware at all (main's
// output), and the next anonymous visitor through ISR gets the same.

const GUEST = '<p>guest|guest|null|guest|-|nobody|guest|0</p>'

const Who: Context<string> = { id: Symbol('who'), defaultValue: 'nobody' }

const useAuth = defineStore('handler-scope-auth', () => ({
  user: signal<string>('guest'),
  roles: signal<string[]>([]),
  plain: { name: 'guest' },
}))

const useTree = model({ state: { user: 'guest' } }).asHook('handler-scope-tree')
let cookieHeader = ''

const ShapePage: ComponentFn = () => {
  const auth = useAuth().store
  const cookie = useCookie<{ name: string }>('prefs', { name: 'guest' })
  const fields = [
    auth.user(),
    auth.plain.name,
    String(client.getQueryData(['me']) ?? null),
    cookie().name,
    auth.roles().join(',') || '-',
    useContext(Who),
    useTree().user(),
    String(client.getMutationCache().getAll().length),
  ]

  return h('p', null, fields.join('|'))
}

const SHAPES: Record<string, Middleware> = {
  'S1 in-place push': () => {
    useAuth().store.roles().push('admin')
    useAuth().store.user.set('alice@x')
  },
  'S2 update returning the same object': () => {
    useAuth().store.plain.name = 'alice@x'
  },
  'S4 un-awaited write after the render began': () => {
    void sleep(1).then(() => useAuth().store.user.set('alice@x'))
  },
  'Q1 ensureQueryData initialData': async () => {
    await client.ensureQueryData({ queryKey: ['me'], queryFn: async () => 'alice@x', initialData: 'alice@x' })
  },
  'Q2 hydrate()': () => {
    const other = new QueryClient({ shareAcrossRequests: true })
    other.setQueryData(['me'], 'alice@x')
    hydrate(client, dehydrate(other))
  },
  'M1 a mutation': async () => {
    await client.getMutationCache().build(client, { mutationFn: async () => 'alice@x' }).execute(undefined)
  },
  'G2 late setState on a query': () => {
    void sleep(1).then(() => client.getQueryCache().find({ queryKey: ['me'] })?.setState({ data: 'alice@x' }))
  },
  'F1a visitor-derived cookie default': () => {
    useCookie('prefs', { name: 'alice@x' })
  },
  'F1b cookie default mutated in place': () => {
    useCookie<{ name: string }>('prefs', { name: 'guest' })().name = 'alice@x'
  },
  'C1 state-tree hook': () => {
    useTree().user.set('alice@x')
  },
  'U5 provide() in middleware': () => {
    provide(Who, 'alice@x')
  },
}

describe('rounds 1–6: middleware state never reaches the page', () => {
  beforeEach(() => setCookieSource(() => cookieHeader))
  afterEach(() => setCookieSource(null))

  it.each(Object.keys(SHAPES))('%s', async (shape) => {
    const mw = SHAPES[shape]!
    const routes = [{ path: '/q', component: ShapePage }]
    const bodies: string[] = []
    for (const mode of ['string', 'stream'] as const) {
      const handler = createHandler({ App, routes, mode, middleware: [mw] })
      bodies.push(await (await handler(new Request('http://x/q'))).text())
    }
    const isr = createServer({ routes, config: { mode: 'isr', isr: { revalidate: 60 } }, middleware: [mw] })
    const isrAlice = await isr(new Request('http://x/q'))
    bodies.push(await isrAlice.text())
    const anon = await isr(new Request('http://x/q'))
    bodies.push(await anon.text())
    // No locals, but the page reads a cookie (`useCookie('prefs')`), so it
    // depends on the visitor and is never cached (#5068); both render fresh,
    // and both are the guest page.
    expect([isrAlice.headers.get('x-isr-cache'), anon.headers.get('x-isr-cache')]).toEqual(['BYPASS', 'BYPASS'])
    for (const body of bodies) {
      expect(body).toContain(GUEST)
      expect(body).not.toContain('alice')
    }
  })
})

// ─── G8 / G4: render APIs called from a handler frame ───────────────────────

describe('render APIs in an API route or middleware never inherit its state (G8, G4)', () => {
  const Mail: ComponentFn<{ to: string }> = (props) =>
    h('p', null, `to=${props.to};viewer=${String(useSession().store.user())};q=${String(client.getQueryData(['me']) ?? null)};who=${useContext(Who)};id=${createUniqueId()}`)

  it.each(['renderToString', 'renderToStream'] as const)('%s for carol, inside admin’s request; two mails in one request', async (api) => {
    const render = async (to: string): Promise<string> => {
      if (api === 'renderToString') return renderToString(h(Mail, { to }))
      return new Response(renderToStream(h(Mail, { to })).pipeThrough(new TextEncoderStream())).text()
    }
    const mails: string[] = []
    const handler = createServer({
      routes: [{ path: '/', component: () => h('p', null, 'x') }],
      config: { mode: 'ssr' },
      middleware: [
        () => {
          useSession().store.user.set('admin@x')
          client.setQueryData(['me'], 'TOKEN-admin@x')
          provide(Who, 'admin@x')
          createUniqueId()
        },
      ],
      apiRoutes: [
        {
          pattern: '/api/mail',
          module: {
            GET: async () => {
              mails.push(await render('carol@x'), await render('dave@x'))
              return Response.json({ ok: true })
            },
          },
        },
      ],
    })
    await (await handler(new Request('http://x/api/mail'))).text()
    expect(mails).toEqual([
      '<p>to=carol@x;viewer=null;q=null;who=nobody;id=pyreon-1</p>',
      '<p>to=dave@x;viewer=null;q=null;who=nobody;id=pyreon-1</p>',
    ])
  })

  it('a page a middleware renders with renderPage({ request }) starts its ids at 1 and sees no middleware state', async () => {
    let html = ''
    const handler = createHandler({
      App,
      routes: [{ path: '/', component: () => h('p', null, `${String(useSession().store.user())};${createUniqueId()}`) }],
      middleware: [
        async (ctx) => {
          useSession().store.user.set('alice@x')
          createUniqueId()
          const { createRouter } = await import('@pyreon/router')
          const result = await renderPage(App, () => createRouter({ routes: [{ path: '/', component: () => h('p', null, `${String(useSession().store.user())};${createUniqueId()}`) }], url: '/' }), '/', { request: ctx.req })
          html = result.kind === 'html' ? result.appHtml : result.kind

          return new Response(html)
        },
      ],
    })
    await (await handler(new Request('http://x/'))).text()
    expect(html).toContain('<p>null;pyreon-1</p>')
  })
})
