/**
 * A page is stored only when the cache can run the app's middleware again for
 * the next visitor. It can when it knows of it: middleware of the handler itself
 * and of `wrapServer` runs in front of the cache. Middleware that a function
 * hides runs inside the render, so such a page is not stored, whatever its
 * headers say.
 */
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { createHandler, type Middleware, wrapServer } from '@pyreon/server'
import { createServer, type CreateServerOptions } from '../entry-server'
import { _isrRendersInProgress, _resetHiddenMiddlewareReport, createISRHandler, type ISRHandler } from '../isr'

type Handler = (req: Request) => Promise<Response>

const Page = () => h('p', null, 'members')

const routes = [
  { path: '/', component: Page },
  { path: '/page', component: Page },
  { path: '/free', component: Page },
  { path: '*', component: () => h('p', null, 'not found') },
]

const App = () => h(RouterView, null)

const named: Middleware = (ctx) => {
  ctx.headers.set('x-user', ctx.req.headers.get('x-who') ?? '-')
}

const gate: Middleware = (ctx) => (ctx.req.headers.has('x-ok') ? undefined : new Response('no', { status: 403 }))

/** Every page says that it is the same for everyone. */
const isr = {
  revalidate: 60,
  responseFilter: (res: Response) => new Response(res.body, { status: res.status, headers: { ...Object.fromEntries(res.headers), 'cache-control': 'public' } }),
}

const PASSED_ON: Array<[string, (inner: Handler) => Handler]> = [
  ['the same request', (inner) => (req) => inner(req)],
  ['a copy', (inner) => (req) => inner(new Request(req))],
]

const said = () => vi.mocked(console.warn).mock.calls.filter(([line]) => String(line).includes('is around a function that calls a handler with middleware'))

/** What three visitors get at `path`; the second one is not let in by `gate`. */
async function visits(server: Handler, path: string): Promise<string[]> {
  const got: string[] = []
  for (const who of ['ann', 'ben', 'cat']) {
    const res = await server(new Request(`http://x${path}`, { headers: { 'x-who': who, ...(who === 'ben' ? {} : { 'x-ok': '1' }) } }))
    got.push([res.status, res.headers.get('x-isr-cache'), res.headers.get('x-user')].filter(Boolean).join(' '))
    await res.text()
  }

  return got
}

const STORED = ['200 MISS', '200 HIT', '200 HIT']
const PASSED = ['200 BYPASS', '200 BYPASS', '200 BYPASS']
const NAMED = ['200 BYPASS ann', '200 BYPASS ben', '200 BYPASS cat']

beforeEach(() => {
  _resetHiddenMiddlewareReport()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe.each(PASSED_ON)('a function that hands on %s', (_, wrap) => {
  describe.each(['string', 'stream'] as const)('to createHandler, %s', (mode) => {
    const serve = (middleware: Middleware[]) => createISRHandler(wrap(createHandler({ App, routes, mode, middleware })), isr)

    it('stores the pages of a handler without middleware', async () => {
      expect(await visits(serve([]), '/page')).toEqual(STORED)
      expect(said()).toEqual([])
    })

    it('stores none behind middleware: each visitor gets their own headers, and a gate asks each of them', async () => {
      expect(await visits(serve([named]), '/page')).toEqual(NAMED)
      expect(await visits(serve([gate]), '/page')).toEqual(['200 BYPASS', '403 BYPASS', '200 BYPASS'])
    })
  })

  describe('to createServer', () => {
    const serve = (options: Partial<CreateServerOptions>) =>
      createISRHandler(wrap(createServer({ routes, ...options, config: { mode: 'ssr', ssr: { mode: 'string' }, ...options.config } })), isr)

    it('stores the pages of a server without middleware of the app', async () => {
      expect(await visits(serve({}), '/page')).toEqual(STORED)
    })

    it.each<[string, Partial<CreateServerOptions>]>([
      ['the entry', { middleware: [named] }],
      ['the config', { config: { middleware: [named] } }],
    ])('stores none behind middleware of %s', async (_name, options) => {
      expect(await visits(serve(options), '/page')).toEqual(NAMED)
    })

    it('stores none of the pages that middleware of a route runs for, and the others', async () => {
      const server = serve({ routeMiddleware: [{ pattern: '/page', middleware: named }] })
      expect(await visits(server, '/page')).toEqual(NAMED)
      expect(await visits(server, '/free')).toEqual(STORED)
    })

    it('does not store the root page, which the language of the visitor decides', async () => {
      const server = serve({ config: { i18n: { locales: ['en', 'de'], defaultLocale: 'en' } } })
      expect(await visits(server, '/')).toEqual(PASSED)
      expect((await server(new Request('http://x/', { headers: { 'accept-language': 'de' } }))).status).toBe(302)
      expect(await visits(server, '/free')).toEqual(STORED)
    })

    it('does not store that root page either when a filter drops its Vary', async () => {
      const responseFilter = (res: Response) => {
        const free = isr.responseFilter(res)
        free.headers.delete('vary')

        return free
      }
      const i18n = { locales: ['en', 'de'], defaultLocale: 'en' }
      const inner = createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' }, i18n } })
      expect(await visits(createISRHandler(wrap(inner), { ...isr, responseFilter }), '/')).toEqual(PASSED)
    })
  })

  it('a render in the background that meets middleware takes the stored page out', async () => {
    let now = 1000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    let inner = createHandler({ App, routes })
    const server = createISRHandler(wrap((req) => inner(req)), { ...isr, revalidate: 1 })
    expect(await visits(server, '/page')).toEqual(STORED)

    inner = createHandler({ App, routes, middleware: [named] })
    now += 5000
    expect((await server(new Request('http://x/page'))).headers.get('x-isr-cache')).toBe('STALE')
    await vi.waitFor(async () => expect(await visits(server, '/page')).toEqual(NAMED))
  })
})

describe('a cache that knows the middleware', () => {
  it.each(['createServer', 'createServer in wrapServer', 'createHandler'])('stores the page and runs all of it for every visitor: %s', async (kind) => {
    const ran: string[] = []
    const app: Middleware = (ctx) => {
      ran.push(`app ${ctx.req.headers.get('x-who')}`)

      return named(ctx)
    }
    const ofRoute: Middleware = (ctx) => {
      ran.push(`route ${ctx.req.headers.get('x-who')}`)

      return gate(ctx)
    }
    const zero = createServer({ routes, middleware: [app], routeMiddleware: [{ pattern: '/page', middleware: ofRoute }], config: { mode: 'isr' } })
    const server = {
      createServer: zero,
      'createServer in wrapServer': wrapServer(zero, (req) => zero(req)),
      createHandler: createISRHandler(createHandler({ App, routes, middleware: [app, ofRoute] }), isr),
    }[kind]!
    const got = await visits(server, '/page')
    expect([got[0], got[1]!.split(' ')[0], got[2]]).toEqual(['200 MISS ann', '403', '200 HIT cat'])
    expect(ran).toEqual(['ann', 'ben', 'cat'].flatMap((who) => [`app ${who}`, `route ${who}`]))
    expect(said()).toEqual([])
  })
})

describe('a stored page past its window, behind middleware the cache knows', () => {
  let now = 1000
  let version = 1
  let ran = 0
  const counted: Middleware = (ctx) => {
    ran++

    return named(ctx)
  }
  const pages = ['/', '/page'].map((path) => ({ path, component: () => h('p', null, () => `v${version}`) }))
  const options = { ...isr, revalidate: 1 }
  const inHandler = (middleware: Middleware[], more = {}) => createISRHandler(createHandler({ App, routes: pages, middleware }), { ...options, ...more })
  const inServer = (more: Partial<CreateServerOptions>) => createServer({ routes: pages, middleware: [counted], ...more, config: { mode: 'isr', isr: { revalidate: 1 }, ...more.config } })
  const wrapped = <S extends Handler>(server: S): S => wrapServer(server, (req) => server(req))

  const settled = (server: Handler) => vi.waitFor(() => expect(_isrRendersInProgress(server as ISRHandler)).toBe(0))

  /** One visitor: what they get, how often middleware ran for it, a background render included. */
  async function visit(server: Handler, path: string, who = 'ann', headers = {}): Promise<string> {
    ran = 0
    const res = await server(new Request(`http://x${path}`, { headers: { 'x-who': who, ...headers } }))
    const shown = /v\d/.exec((await res.text()).replaceAll(/<!--.*?-->/g, ''))?.[0]
    await settled(server)

    return [res.headers.get('x-isr-cache'), shown, res.headers.get('x-user'), ran].filter((part) => part !== null).join(' ')
  }

  /** The app has a new version, and the stored page is past its window. */
  const age = (): void => {
    version++
    now += 5000
  }

  beforeEach(() => {
    now = 1000
    version = 1
    vi.spyOn(Date, 'now').mockImplementation(() => now)
  })

  it.each<[string, string, () => Handler]>([
    ['createServer', '/page', () => inServer({})],
    ['createServer in wrapServer', '/page', () => wrapped(inServer({}))],
    ['middleware of a route', '/page', () => inServer({ middleware: [], routeMiddleware: [{ pattern: '/page', middleware: counted }] })],
    ['a page of its own mode', '/page', () => inServer({ config: { mode: 'ssr', routeRules: { '/page': { renderMode: 'isr' } } } })],
    ['createHandler', '/page', () => inHandler([counted])],
    ['createHandler in wrapServer', '/page', () => createISRHandler(wrapped(createHandler({ App, routes: pages, middleware: [counted] })), options)],
  ])('is served once more and renewed in the background, where the middleware runs too: %s', async (_name, path, make) => {
    const server = make()
    expect(await visit(server, path, 'ann')).toBe('MISS v1 ann 1')
    expect(await visit(server, path, 'ben')).toBe('HIT v1 ben 1')
    age()
    expect(await visit(server, path, 'cat')).toBe('STALE v1 cat 2')
    expect(await visit(server, path, 'dan')).toBe('HIT v2 dan 1')
    age()
    expect(await visit(server, path, 'eve')).toBe('STALE v2 eve 2')
    expect(await visit(server, path, 'fay')).toBe('HIT v3 fay 1')
    expect(said()).toEqual([])
  })

  it('is renewed at the root, where the language of the visitor decides', async () => {
    const server = inServer({ middleware: [], config: { i18n: { locales: ['en', 'de'], defaultLocale: 'en' } } })
    expect(await visit(server, '/')).toBe('MISS v1 0')
    age()
    expect(await visit(server, '/')).toBe('STALE v1 0')
    expect(await visit(server, '/')).toBe('HIT v2 0')
    expect(said()).toEqual([])
  })

  it('behind a gate, is renewed with the request of the visitor whom the gate let in', async () => {
    const server = inHandler([gate])
    const visitor = { 'x-ok': '1' }
    expect(await visit(server, '/page', 'ann', visitor)).toBe('MISS v1 0')
    age()
    expect(await visit(server, '/page', 'ann', visitor)).toBe('STALE v1 0')
    expect(await visit(server, '/page', 'ann', visitor)).toBe('HIT v2 0')
  })

  it('stays when middleware answers the background render, which is said once', async () => {
    const server = inHandler([gate], { revalidateRequest: (req: Request) => new Request(req.url) })
    const visitor = { 'x-ok': '1' }
    expect(await visit(server, '/page', 'ann', visitor)).toBe('MISS v1 0')
    age()
    expect(await visit(server, '/page', 'ann', visitor)).toBe('STALE v1 0')
    expect(await visit(server, '/page', 'ann', visitor)).toBe('STALE v1 0')
    const lines = vi.mocked(console.warn).mock.calls.map(([line]) => String(line)).filter((line) => line.includes('to the background render'))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('answered 403 to the background render of /page')
    expect(lines[0]).toContain('isr.revalidateRequest')
  })

  it('is not rendered for nobody: middleware that took longer than a background render may', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let letGo = (): void => {}
    let renders = 0
    const slowThirdTime: Middleware = () => (++ran === 2 ? new Promise<void>((resolve) => (letGo = resolve)) : undefined)
    const component = () => h('p', null, `v${++renders}`)
    const server = createISRHandler(createHandler({ App, routes: [{ path: '/page', component }], middleware: [slowThirdTime] }), { ...options, revalidateTimeoutMs: 20 })
    expect(await visit(server, '/page')).toBe('MISS v1 1')
    age()
    expect(await visit(server, '/page')).toBe('STALE v1 2')
    letGo()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(renders).toBe(1)
  })
})

describe('a function in wrapServer', () => {
  it('leaves the middleware in front of the cache, which stores the page', async () => {
    const handler = createHandler({ App, routes, middleware: [named, gate] })
    const server = createISRHandler(wrapServer(handler, (req) => handler(req)), isr)
    expect(await visits(server, '/page')).toEqual(['200 MISS ann', '403', '200 HIT cat'])
    expect(said()).toEqual([])
  })

  it('that calls another handler: the cache knows nothing of the middleware of that one', async () => {
    const known = createHandler({ App, routes, middleware: [gate] })
    const other = createHandler({ App, routes, middleware: [named] })
    const server = createISRHandler(wrapServer(known, (req) => (req.url.endsWith('/free') ? known(req) : other(req))), isr)
    expect(await visits(server, '/page')).toEqual(['200 BYPASS ann', '403', '200 BYPASS cat'])
    expect(await visits(server, '/free')).toEqual(['200 MISS', '403', '200 HIT'])
  })
})

it('around a server with a page cache of its own, only that is said', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const inner = createServer({ routes, middleware: [named], config: { mode: 'isr' } })
  const server = createISRHandler((req) => inner(req), isr)
  expect(await visits(server, '/page')).toEqual(NAMED)
  expect(error.mock.calls.map(([line]) => String(line).split('.')[0])).toEqual(['[Pyreon] createISRHandler is around a function that calls a server with a page cache of its own'])
  expect(said()).toEqual([])
})

it.each(['development', 'production'])('says once per process what to write, in %s', async (env) => {
  vi.stubEnv('NODE_ENV', env)
  for (let i = 0; i < 2; i++) {
    const handler = createHandler({ App, routes, middleware: [named] })
    await visits(createISRHandler((req) => handler(req), isr), '/page')
  }
  expect(said()).toHaveLength(1)
  expect(said()[0]?.[0]).toMatch(/^\[Pyreon\] Your pages are not cached: /)
  expect(said()[0]?.[0]).toContain('createISRHandler(wrapServer(handler, yourFunction), options)')
  expect(said()[0]?.[0]).toContain('pass the options to createServer({ config: { isr: { … } } }), remove createISRHandler')
})
