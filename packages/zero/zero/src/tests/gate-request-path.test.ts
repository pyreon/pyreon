// @vitest-environment node
/**
 * Middleware and the router see the same path.
 *
 * One table: every kind of request that serves or acts for a page (the page,
 * streamed, its data, its OG image, its server-island fragments, its actions
 * by endpoint and by form post, an API route) × every way to spell a path. In
 * each cell a rule written against the page's path (`ctx.url.pathname` and
 * `ctx.path`) decides: the request is refused, or it never reaches the page.
 *
 * An endpoint the pipeline mounts without a row here fails twice: `ENDPOINTS`
 * is a `Record` over every kind (typecheck), and the mounted chain is counted.
 */
import { brotliDecompressSync } from 'node:zlib'
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { resolveRoute, RouterView } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { oncePerRequest, serverIsland, useRequestLocals } from '@pyreon/server'
import { _resetServerIslands } from '@pyreon/server/internal'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiRouteEntry } from '../api-routes'
import { compressionMiddleware } from '../compression'
import { requestUrl } from '../data-request'
import { createServer } from '../entry-server'
import { _defineActionWithId, _registerActionRoutes, _resetActions } from '../internal'
import { loggerMiddleware } from '../logger'
import { createRequestPipeline, routingPathname } from '../pipeline'
import { rateLimitMiddleware } from '../rate-limit'
import type { EndpointKind } from '../request-pages'
import { routeBaseOf } from '../config'
import { createIslandSigner } from '../server-island-token'
import { getSession, sessionMiddleware } from '../session'
import type { RouteMiddlewareEntry, ZeroConfig } from '../types'

vi.mock('../og-route-shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../og-route-shared')>()),
  rasterizeOgSvg: vi.fn(async () => new TextEncoder().encode('PNG')),
}))

const ORIGIN = 'http://localhost'
const SECRET = 's'.repeat(32)
const signer = createIslandSigner({ secret: SECRET })

/** What ran for the page: any entry means the request reached it. What it serves says SECRET, for a cache that runs nothing. */
let reached: string[] = []

const reach = <T>(what: string, value: T): T => {
  reached.push(what)

  return value
}

const page = (name: string, path: string): RouteRecord =>
  ({
    path,
    component: () => reach(`${name} component`, h('p', null, `SECRET ${name}`)),
    serverLoader: async () => reach(`${name} loader`, { name: `SECRET ${name}` }),
    og: async () => () => reach(`${name} og`, h('svg', { width: 10, height: 10 })),
  }) as unknown as RouteRecord

const routes: RouteRecord[] = [
  {
    path: '/',
    component: () => h('main', null, h(RouterView, null)),
    notFoundComponent: () => h('p', null, 'not found'),
    children: [
      { path: '/', component: () => h('p', null, 'home') },
      { path: '/public', component: () => h('p', null, 'public') },
      page('area', '/admin/area'),
      page('docs', '/docs/:slug*'),
    ],
  } as RouteRecord,
]

/** The guarded pages: a URL, the route the router serves it with, and the action it declares. */
const TARGETS = [
  { path: '/admin/area', route: '/admin/area', action: 'path_area_action' },
  { path: '/docs/internal/plan', route: '/docs/:slug*', action: 'path_docs_action' },
  { path: '/docs/@caf%C3%A9/plan', route: '/docs/:slug*', action: 'path_docs_action' },
] as const

type Target = (typeof TARGETS)[number]

const apiRoutes = [
  { pattern: '/api/admin/keys', module: { GET: () => reach('api', new Response('SECRET KEYS')), POST: () => reach('api', new Response('SECRET KEYS')) } },
  { pattern: '/api/items/:id', module: { GET: () => new Response('item') } },
] as unknown as ApiRouteEntry[]

/** A rule on the page's path: under the base, and (a proxy removed it) without. */
const guard =
  (base: string): Middleware =>
  (ctx) => {
    if (ctx.req.headers.get('x-admin') === 'yes') return undefined
    const rules = ['/admin/area', '/docs/internal', '/docs/@caf%C3%A9', '/docs/:slug', '/api/admin'].map((rule) => base + rule)
    const hit = (path: string) => rules.some((rule) => path.startsWith(rule))

    // The two forms the docs show: the URL's pathname, and `ctx.path`.
    return hit(ctx.url.pathname) && hit(ctx.path) ? new Response('refused', { status: 403 }) : undefined
  }

const app = (base: string, config: ZeroConfig = {}) =>
  createServer({
    routes,
    apiRoutes,
    middleware: [guard(base)],
    serverIslands: { secret: SECRET },
    config: { mode: 'ssr', ssr: { mode: 'string' }, ...(base ? { base } : {}), ...config },
  })

type Spell = (path: string) => string

interface Row {
  /** Requests for `target`, every path in them written by `spell`, `base` in front where an app has it. */
  requests: (target: Target, spell: Spell, base: string) => Request[] | Promise<Request[]>
  config?: ZeroConfig
}

const request = (path: string, init?: RequestInit) => new Request(ORIGIN + path, init)
const form = { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN }, body: 'a=1' }
const json = { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: '{}' }

/** `path` under the base with the base written plainly, with it part of the spelling, and outside it. */
const places = (path: string, spell: Spell, base: string): string[] =>
  base === '' ? [spell(path)] : [base + spell(path), spell(base + path), spell(path)]

/** Whether the router serves `path` with `route`: only then does a render of `path` sign a marker for it. */
const serves = (path: string, route: string, base: string): boolean => {
  const { pathname } = new URL(path.replace(/^\/{2,}/, '/'), ORIGIN)
  const own = base !== '' && pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname

  return resolveRoute(own, routes).matched.at(-1)?.path === route
}

const encode = (c: string) => `%${c.charCodeAt(0).toString(16)}`

/** One row per endpoint the pipeline mounts. A new `EndpointKind` does not compile without one. */
const ENDPOINTS: Record<EndpointKind, Row> = {
  api: {
    requests: (_target, spell, base) =>
      places('/api/admin/keys', spell, base).flatMap((path) => [request(path), request(path, form)]),
  },
  data: {
    requests: ({ path }, spell, base) => [
      ...places('/_pyreon/data', (p) => p, base).map((at) => request(`${at}?path=${encodeURIComponent(spell(path))}`)),
      ...places('/_pyreon/data', spell, base).map((at) => request(`${at}?path=${encodeURIComponent(path)}`)),
    ],
  },
  og: {
    requests: ({ path }, spell, base) => [
      ...places('/_zero/og', (p) => p, base).map((at) => request(`${at}${spell(path)}.png`)),
      ...places(`/_zero/og${path}.png`, spell, base).map((at) => request(at)),
    ],
  },
  fragment: {
    requests: async ({ path, route }, spell, base) => {
      const urls: string[] = []
      for (const own of places(path, spell, base).filter((at) => serves(at, route, base))) {
        const sig = await signer.sign('PathIsland', own, '', 0)
        const query = `?page=${encodeURIComponent(own)}&sig=${encodeURIComponent(sig)}`
        urls.push(...places('/_pyreon/fragment/PathIsland', (p) => p, base).map((at) => at + query))
      }

      return urls.map((url) => request(url))
    },
  },
  action: {
    requests: ({ action, path }, spell, base) =>
      places(`/_zero/actions/${action}`, spell, base).flatMap((at) => [
        request(at, json),
        request(at, { ...json, headers: { ...json.headers, 'x-zero-action': '1' } }),
        // The page it says it was sent from does not choose the gate.
        request(at, { ...json, headers: { ...json.headers, referer: `${ORIGIN}${base}/public` } }),
        request(at, { ...json, headers: { ...json.headers, referer: ORIGIN + base + spell(path) } }),
        ...[`${base}/public`, base + spell(path), spell(path)].map((from) =>
          request(at, { ...json, headers: { ...json.headers, 'x-zero-action-page': from } }),
        ),
      ]),
  },
  'page-action': {
    requests: ({ action, path }, spell, base) =>
      [...places(path, spell, base), ...places('/public', spell, base), `${base}/`].flatMap((at) => [
        request(`${at}?_action=${action}`, form),
        request(`${at}?_action=${action}`, { ...form, headers: { ...form.headers, 'x-zero-action': '1' } }),
      ]),
  },
}

const PAGES: Record<string, Row> = {
  page: {
    requests: ({ path }, spell, base) =>
      places(path, spell, base).flatMap((at) => [request(at), request(at, { method: 'HEAD' }), request(`${at}?tab=1`)]),
  },
  'streamed page': {
    requests: ({ path }, spell, base) => places(path, spell, base).map((at) => request(at)),
    config: { ssr: { mode: 'stream' } },
  },
  'cached page': {
    requests: ({ path }, spell, base) => places(path, spell, base).map((at) => request(at)),
    config: { mode: 'isr', isr: { revalidate: 60 } },
  },
}

const ROWS: Record<string, Row> = { ...PAGES, ...ENDPOINTS }

/** `path` with its last inner slash replaced (a one-segment path has none). */
const inner = (path: string, separator: string) => path.replace(/(?!^)\/(?=[^/]*$)/, separator)

const SPELLINGS: Record<string, Spell> = {
  'as it is': (p) => p,
  'trailing slash': (p) => `${p}/`,
  'trailing slashes': (p) => `${p}//`,
  'doubled first slash': (p) => `/${p}`,
  'three slashes': (p) => `//${p}`,
  'doubled inner slash': (p) => inner(p, '//'),
  'dot segment': (p) => `/.${p}`,
  'dot segment, doubled slash': (p) => `/./${p}`,
  'encoded dot segment': (p) => `/%2e${p}`,
  'parent segment': (p) => `/x/..${p}`,
  'parent segment, doubled slash': (p) => `/x/../${p}`,
  'inner dot segment': (p) => inner(p, '/./'),
  backslash: (p) => p.replace('/', '\\'),
  'slash and backslash': (p) => p.replace('/', '/\\'),
  'inner backslash': (p) => inner(p, '\\'),
  'encoded inner slash': (p) => inner(p, '%2F'),
  'encoded inner slash, lower case': (p) => inner(p, '%2f'),
  'encoded inner slashes': (p) => `/${p.slice(1).replaceAll('/', '%2F')}`,
  'encoded parent segment': (p) => inner(p, '/x%2F..%2F'),
  'encoded backslash': (p) => inner(p, '%5C'),
  'encoded letter': (p) => p.replace(/[a-z](?=[^/]*$)/, encode),
  'every letter encoded': (p) => p.replace(/%..|[a-z]/gi, (c) => (c.length === 1 ? encode(c) : c)),
  'at sign encoded': (p) => p.replace('@', '%40'),
  'lower-case escapes': (p) => p.replace(/%../g, (escape) => escape.toLowerCase()),
  'doubly encoded letter': (p) => p.replace(/[a-z](?=[^/]*$)/, (c) => encodeURIComponent(encode(c))),
  'other case': (p) => p.toUpperCase(),
}

/** The answer after the redirects a browser would follow, each on this origin. */
async function follow(handler: (req: Request) => Promise<Response>, first: Request): Promise<Response> {
  let res = await handler(first)
  for (let hop = 0; res.status === 308 && first.method !== 'POST'; hop++) {
    const location = res.headers.get('location') as string
    expect(location).toMatch(/^\/(?![/\\])/)
    expect(hop).toBeLessThan(1)
    res = await handler(new Request(new URL(location, first.url), { method: first.method, headers: first.headers }))
  }

  return res
}

const admin = (req: Request): Request => {
  req.headers.set('x-admin', 'yes')

  return req
}

beforeAll(() => {
  serverIsland(async () => (() => reach('island', h('b', null, 'SECRET island'))) as ComponentFn, { name: 'PathIsland' })
  for (const { action } of TARGETS) _defineActionWithId(action, async () => reach('action', { done: 'SECRET action' }))
  _defineActionWithId('path_undeclared_action', async () => reach('undeclared action', { done: true }))
  _registerActionRoutes({ path_area_action: '/admin/area', path_docs_action: '/docs/:slug*' })
})

afterAll(() => {
  _resetServerIslands()
  _resetActions()
  _registerActionRoutes({})
})

beforeEach(() => {
  reached = []
})

describe('every endpoint the pipeline mounts is in the table', () => {
  const none: Middleware = () => undefined

  it.each(['', '/app'])('base %j: the chain is the fixed steps and one endpoint per row', (base) => {
    const pipeline = createRequestPipeline({
      routes,
      apiRoutes,
      middleware: [none],
      routeMiddleware: [{ pattern: '/public', middleware: none }],
      config: { ...(base ? { base } : {}), i18n: { locales: ['en', 'de'], defaultLocale: 'en' } },
    })
    expect([...(pipeline.endpoints ?? [])].sort()).toEqual(Object.keys(ENDPOINTS).sort())
    // Compression, the security headers, the canonical path, the gates, and the
    // base strip under a base. An endpoint pushed onto the chain without naming
    // its page is one too many.
    const fixed = base === '' ? 4 : 5
    expect(pipeline.middleware).toHaveLength(fixed + Object.keys(ENDPOINTS).length)
  })
})

describe.each(['', '/app'])('a rule on the page path holds, base %j', (base) => {
  describe.each(Object.entries(ROWS))('%s', (_kind, row) => {
    const handler = app(base, row.config)

    it('reaches the page for an admitted request, and for no other', async () => {
      for (const target of TARGETS) {
        for (const req of await row.requests(target, (p) => p, base)) {
          reached = []
          const res = await follow(handler, admin(req))
          expect(res.status, req.url).toBe(200)
          await res.text()
          // From here on the cached page is a HIT: nothing runs for it.
          if (res.headers.get('x-isr-cache') !== 'HIT') expect(reached, req.url).not.toEqual([])
        }
        for (const req of await row.requests(target, (p) => p, base)) {
          reached = []
          const res = await follow(handler, req)
          expect(await res.text(), req.url).not.toContain('SECRET')
          expect(res.status, req.url).toBe(403)
          expect(reached, req.url).toEqual([])
        }
      }
    })

    it.each(Object.entries(SPELLINGS))('%s', async (_name, spell) => {
      for (const target of TARGETS) {
        for (const req of await row.requests(target, spell, base)) {
          const what = `${req.method} ${req.url}`
          const res = await follow(handler, req)
          expect(await res.text(), what).not.toContain('SECRET')
          expect(reached, what).toEqual([])
          expect(res.status, what).toBeLessThan(500)
        }
      }
    })
  })
})

describe('a request has one path', () => {
  const seen: string[] = []
  const see: Middleware = (ctx) => {
    seen.push(`${ctx.url.pathname} ${ctx.path}`)
  }
  const handler = createServer({ routes, apiRoutes, middleware: [see], config: { mode: 'ssr', ssr: { mode: 'string' } } })

  beforeEach(() => {
    seen.length = 0
  })

  it.each([
    ['//public', '/public'],
    ['/public//', '/public/'],
    ['/%70ublic?x=%2F%2Fy', '/public?x=%2F%2Fy'],
    ['//example.com', '/example.com'],
    ['///example.com/a', '/example.com/a'],
    ['/\\example.com', '/example.com'],
    ['/.//example.com', '/example.com'],
    ['//example.com//..//x', '/example.com/x'],
    ['/caf%c3%a9', '/caf%C3%A9'],
  ])('GET %s is sent to %s before any middleware runs', async (path, location) => {
    for (const method of ['GET', 'HEAD']) {
      const res = await handler(request(path, { method }))
      expect(res.status).toBe(308)
      expect(res.headers.get('location')).toBe(location)
      // Resolved as a browser does, it stays on this origin.
      expect(new URL(location, ORIGIN).origin).toBe(ORIGIN)
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
    expect(seen).toEqual([])
  })

  it.each(['/public', '/public/', '/Public', '/docs/a%40b', '/docs/caf%C3%A9', '/docs/100%', '/docs/a%20b'])(
    'GET %s is served as it is',
    async (path) => {
      const res = await handler(request(path))
      expect(res.status).not.toBe(308)
      expect(seen[0]).toBe(`${path} ${path}`)
    },
  )

  it('another method, and an endpoint, are not redirected: the path is rewritten in place', async () => {
    const post = await handler(request('//api//admin/keys', form))
    expect(await post.text()).toBe('SECRET KEYS')
    const get = await handler(request('//api/admin/%6beys'))
    expect(await get.text()).toBe('SECRET KEYS')
    expect(seen).toEqual(['/api/admin/keys /api/admin/keys', '/api/admin/keys /api/admin/keys'])
  })
})

describe('what app-wide middleware sees: the URL sent, then each page the request acts for', () => {
  const observed = async (req: Request, options: { base?: string } = {}) => {
    const seen: string[] = []
    const handler = createServer({
      routes,
      apiRoutes,
      serverIslands: { secret: SECRET },
      middleware: [(ctx) => void seen.push(`${ctx.path} <- ${requestUrl(ctx).pathname}`)],
      config: { mode: 'ssr', ssr: { mode: 'string' }, ...(options.base ? { base: options.base } : {}) },
    })
    await (await handler(req)).text()

    return seen
  }

  it('an action: the page that declares it, or that page as the visitor has it open', async () => {
    const at = '/_zero/actions/path_docs_action'
    const own = `${at} <- ${at}`
    expect(await observed(request(at, json))).toEqual([own, `/docs/:slug* <- ${at}`])
    const from = (referer: string) => request(at, { ...json, headers: { ...json.headers, referer } })
    expect(await observed(from(`${ORIGIN}/docs/a/b?tab=1`))).toEqual([own, `/docs/a/b?tab=1 <- ${at}`])
    // Another page, or another site, does not stand for it.
    expect(await observed(from(`${ORIGIN}/public`))).toEqual([own, `/docs/:slug* <- ${at}`])
    expect(await observed(from('https://example.com/docs/a'))).toEqual([own, `/docs/:slug* <- ${at}`])
  })

  it('an action called with an origin-only Referer: the page the caller names in its header', async () => {
    const at = '/_zero/actions/path_docs_action'
    const shown = async (page: string, referer: string | null = `${ORIGIN}/`, base = '') => {
      const headers = { ...json.headers, 'x-zero-action-page': page, ...(referer === null ? {} : { referer }) }

      return (await observed(request(base + at, { ...json, headers }), { base })).at(-1)?.split(' <- ')[0]
    }
    for (const referer of [`${ORIGIN}/`, null]) expect(await shown('/docs/a/b', referer)).toBe('/docs/a/b')
    expect(await shown('//docs//%61', null)).toBe('/docs/a')
    expect(await shown('/app/docs/a', null, '/app')).toBe('/app/docs/a')
    // With the query, when the Referer is that page too.
    expect(await shown('/docs/a/b', `${ORIGIN}/docs/a/b?tab=1`)).toBe('/docs/a/b?tab=1')
    // Only a path of this app that is the page declaring the action.
    for (const page of ['/public', '/admin/area', 'docs/a', '//example.com/docs/a', 'https://example.com/docs/a', at, '']) {
      expect(await shown(page), page).toBe('/docs/:slug*')
      expect(await shown(page, `${ORIGIN}/docs/x`), page).toBe('/docs/x')
    }
    expect(await shown('/docs/a', null, '/app')).toBe('/app/docs/:slug*')
  })

  it('an action called from another page: its page, with the params the two share', async () => {
    const tree = ['/', '/:locale', '/:locale/contact', '/:locale/:rest*'].map((path) => page(path, path))
    _registerActionRoutes({ path_area_action: '/admin/area', path_docs_action: '/docs/:slug*', path_contact_action: '/:locale/contact' })
    _defineActionWithId('path_contact_action', async () => ({ done: true }))
    const seen: string[] = []
    const handler = createServer({ routes: tree, middleware: [(ctx) => void seen.push(ctx.path)], config: { mode: 'ssr', ssr: { mode: 'string' } } })
    for (const [from, shown] of [
      ['/en', '/en/contact'],
      ['/de/a/b', '/de/contact'],
      ['/pt%2FBR/a', '/pt%2FBR/contact'],
      // Dots would name another page.
      ['/a%2F..%2F..', '/:locale/contact'],
      ['/', '/:locale/contact'],
    ]) {
      await handler(request('/_zero/actions/path_contact_action', { ...json, headers: { ...json.headers, 'x-zero-action-page': from as string } }))
      expect(seen.pop(), from).toBe(shown)
    }
  })

  it('an action called from another origin: its page by the route pattern', async () => {
    const seen: string[] = []
    const handler = createServer({
      routes,
      middleware: [(ctx) => void seen.push(ctx.path)],
      actions: { corsOrigins: ['https://admin.example.com'] },
      config: { mode: 'ssr', ssr: { mode: 'string' } },
    })
    const headers = { ...json.headers, origin: 'https://admin.example.com', referer: 'https://admin.example.com/docs/a', 'x-zero-action': '1' }
    const at = '/_zero/actions/path_docs_action'
    const res = await handler(request(at, { ...json, headers }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ kind: 'data', status: 200 })
    expect(seen).toEqual([at, '/docs/:slug*'])
  })

  it.each(['', '/app'])('a form posted to another page is on that page, whatever its Referer (base "%s")', async (base) => {
    const tree = ['/', '/:locale', '/:locale/contact', '/:locale/:rest*'].map((path) => page(path, path))
    _registerActionRoutes({ path_area_action: '/admin/area', path_docs_action: '/docs/:slug*', path_contact_action: '/:locale/contact' })
    let ran = 0
    _defineActionWithId('path_contact_action', async () => ({ ran: ++ran }))
    const seen: string[] = []
    // A locale gate: an unknown first segment is sent to the default locale.
    const locale: Middleware = (ctx) => {
      seen.push(ctx.url.pathname)
      // Behind a proxy that removes the base it is asked without it, too.
      const own = base && ctx.url.pathname.startsWith(base) ? ctx.url.pathname.slice(base.length) : ctx.url.pathname

      return own.startsWith('/en/') ? undefined : Response.redirect(`${ORIGIN}${base}/en${own}`, 302)
    }
    const handler = createServer({
      routes: tree,
      routeMiddleware: [{ pattern: '/:locale/contact', middleware: locale }],
      config: { mode: 'ssr', ssr: { mode: 'string' }, ...(base ? { base } : {}) },
    })
    for (const referer of [undefined, `${ORIGIN}/`, `${ORIGIN}${base}/en/about`]) {
      const headers = { ...form.headers, ...(referer === undefined ? {} : { referer }) }
      for (const at of new Set([`${base}/en/about`, '/en/about'])) {
        seen.length = ran = 0
        expect((await handler(request(`${at}?_action=path_contact_action`, { ...form, headers }))).status, `${at} from ${referer}`).toBe(200)
        expect(seen[0], `${at} from ${referer}`).toBe(`${base}/en/contact`)
        expect(ran).toBe(1)
      }
    }
  })

  it('an action no page declares: its own endpoint', async () => {
    const at = '/_zero/actions/path_undeclared_action'
    expect(await observed(request(at, json))).toEqual([`${at} <- ${at}`])
  })

  it('a form post: first the declaring page, when it is another one', async () => {
    expect(await observed(request('/admin/area?_action=path_area_action', form))).toEqual([
      '/admin/area?_action=path_area_action <- /admin/area',
    ])
    expect(await observed(request('/public?_action=path_area_action', form))).toEqual([
      '/admin/area <- /public',
      '/public?_action=path_area_action <- /public',
    ])
  })

  it('an OG image and a fragment: their page', async () => {
    const image = '/_zero/og/admin/area.png'
    expect(await observed(request(image))).toEqual([`${image} <- ${image}`, `/admin/area <- ${image}`])
    const sig = await signer.sign('PathIsland', '/admin/area', '', 0)
    const fragment = '/_pyreon/fragment/PathIsland'
    const query = `?page=/admin/area&sig=${sig}`
    expect(await observed(request(fragment + query))).toEqual([
      `${fragment}${query} <- ${fragment}`,
      `/admin/area <- ${fragment}`,
    ])
  })

  it('a data request: its page only', async () => {
    const at = '/_pyreon/data'
    expect(await observed(request(`${at}?path=/admin/area`))).toEqual([`/admin/area <- ${at}`])
    // Reached outside the base, its page is the same one: once is enough.
    expect(await observed(request(`${at}?path=/admin/area`), { base: '/app' })).toEqual([`/app/admin/area <- ${at}`])
  })

  it('an action outside the base: the endpoint in both forms, then its page', async () => {
    const at = '/_zero/actions/path_area_action'
    expect(await observed(request(at, json), { base: '/app' })).toEqual([
      `${at} <- ${at}`,
      `/app${at} <- /app${at}`,
      `/app/admin/area <- ${at}`,
    ])
  })

  it('a page outside the base: as sent, then under the base', async () => {
    expect(await observed(request('/public'), { base: '/app' })).toEqual(['/public <- /public', '/app/public <- /app/public'])
    expect(await observed(request('/app/public'), { base: '/app' })).toEqual(['/app/public <- /app/public'])
    // The base is removed once: this is no page of the app.
    expect(await observed(request('/app/app/admin/area'), { base: '/app' })).toEqual([
      '/app/app/admin/area <- /app/app/admin/area',
    ])
    expect(reached).toEqual([])
  })

  it('a param with an escape the router decodes: as sent, then as the router reads it', async () => {
    expect(await observed(request('/docs/a%2Fb'))).toEqual(['/docs/a%2Fb <- /docs/a%2Fb', '/docs/a/b <- /docs/a/b'])
    for (const [sent, routed] of [
      ['/docs/%40me', '/docs/@me'],
      ['/docs/%5Bme%5D', '/docs/[me]'],
      ['/docs/a%7Cb', '/docs/a|b'],
    ]) {
      expect(await observed(request(sent as string))).toEqual([`${sent} <- ${sent}`, `${routed} <- ${routed}`])
      expect(await observed(request(routed as string))).toEqual([`${routed} <- ${routed}`])
    }
    // An API route's params are not decoded: it has the path as sent.
    expect(await observed(request('/api/items/%40me'))).toEqual(['/api/items/%40me <- /api/items/%40me'])
  })
})

describe('for more than one URL, only middleware that can depend on it runs again', () => {
  const ran: string[] = []
  const mark = (name: string, does: (ctx: Parameters<Middleware>[0]) => unknown = () => undefined): Middleware => (ctx) => {
    does(ctx)
    ran.push(name)
  }
  const chain = async (middleware: Middleware[], req: Request, routeMiddleware: RouteMiddlewareEntry[] = []) => {
    ran.length = 0
    const handler = createServer({ routes, routeMiddleware, middleware, config: { mode: 'ssr', ssr: { mode: 'string' } } })
    await (await handler(req)).text()

    return [...ran]
  }
  const action = () => request('/_zero/actions/path_area_action', json)

  it('the first one that reads ctx.url or ctx.path, and everything after it', async () => {
    const token = mark('token', (ctx) => ctx.req.headers.get('cookie'))
    for (const key of ['url', 'path'] as const) {
      const reads = mark('path', (ctx) => ctx[key])
      expect(await chain([token, reads, mark('after')], action())).toEqual(['token', 'path', 'after', 'path', 'after'])
    }
    expect(await chain([token, mark('after')], action())).toEqual(['token', 'after'])
  })

  it('the URL requestUrl(ctx) gives is the same for both, so reading it does not count', async () => {
    expect(await chain([mark('sent', requestUrl), mark('after')], action())).toEqual(['sent', 'after'])
  })

  it("zero's logger and session do not count either", async () => {
    const own = [loggerMiddleware({ format: () => null }), sessionMiddleware({ secret: SECRET })]
    expect(await chain([...own, mark('after')], action())).toEqual(['after'])
  })

  it('oncePerRequest(middleware) runs once, and does not count', async () => {
    const consumes = oncePerRequest(mark('token', (ctx) => ctx.url))
    expect(await chain([consumes, mark('after')], action())).toEqual(['token', 'after'])
    expect(await chain([mark('path', (ctx) => ctx.url), consumes, mark('after')], action())).toEqual(['path', 'token', 'after', 'path', 'after'])
  })

  it('an app that calls the built-in middleware itself reaches its own rule, and compresses once', async () => {
    const [log, compress] = [loggerMiddleware({ format: () => null }), compressionMiddleware({ threshold: 0 })]
    const auth: Middleware = () => new Response('sign in', { status: 401 })
    const chains: Middleware[] = [
      (ctx) => log(ctx) ?? compress(ctx) ?? auth(ctx),
      (ctx) => {
        const answer = log(ctx) || compress(ctx)
        if (answer) return answer

        return auth(ctx)
      },
    ]
    const headers = { 'accept-encoding': 'br' }
    /** Status, coding, `Vary` and text of each answer; the text decoded once. */
    const answers = async (own: ZeroConfig = {}) => {
      const all: unknown[][] = []
      for (const middleware of chains) {
        const app = createServer({ routes, middleware: [middleware], config: { mode: 'ssr', ssr: { mode: 'string' }, ...own } })
        for (const req of [request('/admin/area', { headers }), request('/_zero/actions/path_area_action', { ...json, headers: { ...json.headers, ...headers } })]) {
          const res = await app(req)
          const coding = res.headers.get('content-encoding')
          const body = Buffer.from(await res.arrayBuffer())
          all.push([res.status, coding, res.headers.get('vary'), (coding === 'br' ? brotliDecompressSync(body) : body).toString()])
        }
      }

      return all
    }
    const once = [401, 'br', 'Accept-Encoding', 'sign in']
    // What the message says to do, which development gives when both compress.
    expect(await answers({ compression: false })).toEqual([once, once, once, once])
    // A deployed app that still has both: its own compression takes over.
    vi.stubEnv('NODE_ENV', 'production')
    try {
      expect(await answers()).toEqual([once, once, once, once])
    } finally {
      vi.unstubAllEnvs()
    }
    expect(reached).toEqual([])
  })

  it('oncePerRequest(middleware): a link that works once works once, however its token is written', async () => {
    const used = new Set<string>()
    const redeem: Middleware = (ctx) => {
      const token = decodeURIComponent(ctx.url.pathname.split('/').pop() ?? '')
      if (used.has(token)) return new Response('used', { status: 410 })
      used.add(token)
    }
    const handler = createServer({
      routes: [page('verify', '/verify/:token')],
      routeMiddleware: [{ pattern: '/verify/:token', middleware: oncePerRequest(redeem) }],
      config: { mode: 'ssr', ssr: { mode: 'string' } },
    })
    for (const token of ['abc', 'YWJj%3D%3D']) {
      expect((await handler(request(`/verify/${token}`))).status).toBe(200)
      expect((await handler(request(`/verify/${token}`))).status).toBe(410)
    }
  })

  it('route middleware, by the same rule', async () => {
    const entries: RouteMiddlewareEntry[] = [
      { pattern: '/admin/area', middleware: [mark('token'), mark('path', (ctx) => ctx.url), mark('after')] },
    ]
    expect(await chain([], action(), entries)).toEqual(['token', 'path', 'after', 'path', 'after'])
  })

  it('a page request runs everything once', async () => {
    const all = [mark('token'), mark('path', (ctx) => ctx.url), mark('after')]
    expect(await chain(all, request('/admin/area'))).toEqual(['token', 'path', 'after'])
  })

  it('afterwards ctx is a plain object, with the path a middleware wrote', async () => {
    let ctx: Parameters<Middleware>[0] | undefined
    const rewrite: Middleware = (own) => {
      ctx = own
      if (own.path === '/docs/%40a') own.path = '/public'
    }
    await chain([rewrite], request('/docs/%40a'))
    expect(ctx?.path).toBe('/public')
    for (const key of ['url', 'path']) expect(Object.getOwnPropertyDescriptor(ctx, key)).toHaveProperty('writable', true)
  })
})

describe('ctx.locals belong to the URL the middleware saw', () => {
  const run = (middleware: Middleware[], routeMiddleware: RouteMiddlewareEntry[] = []) => {
    const seen: unknown[] = []
    const shows = (name: string) => () => {
      seen.push([name, { ...useRequestLocals() }.on])

      return h('p', null, name)
    }
    const own = [
      { path: '/login', component: shows('login') },
      { path: '/admin/area', component: shows('area') },
      { path: '/docs/:slug*', component: shows('docs') },
    ] as RouteRecord[]
    const handler = createServer({ routes: own, middleware, routeMiddleware, config: { mode: 'ssr', ssr: { mode: 'string' } } })

    return { seen, status: async (req: Request) => (await handler(req)).status }
  }
  const allows =
    (isPublic: (path: string) => boolean): Middleware =>
    (ctx) => {
      if (isPublic(ctx.url.pathname)) ctx.locals.isPublic = true
    }
  const requires: Middleware = (ctx) => (ctx.locals.isPublic ? undefined : new Response('sign in', { status: 401 }))

  it('a decision kept there for one URL does not count for the next', async () => {
    const { status } = run([allows((path) => path === '/login' || path.startsWith('/_zero/') || path === '/docs/%40me'), requires])
    expect(await status(request('/login'))).toBe(200)
    expect(await status(request('/admin/area'))).toBe(401)
    expect(await status(request('/login?_action=path_area_action', form))).toBe(401)
    expect(await status(request('/_zero/actions/path_area_action', json))).toBe(401)
    expect(await status(request('/_zero/og/admin/area.png'))).toBe(401)
    expect(await status(request('/docs/%40me'))).toBe(401)
    expect(reached).toEqual([])
  })

  it('also where a middleware replaces the object, and when the trailing slash is asked for', async () => {
    const replaces: Middleware = (ctx) => {
      if (ctx.url.pathname.startsWith('/_zero/')) ctx.locals = { isPublic: true }
    }
    expect(await run([replaces, requires]).status(request('/_zero/actions/path_area_action', json))).toBe(401)
    const slash: Middleware = (ctx) => {
      if (ctx.url.pathname !== '/admin/area') return undefined
      ctx.locals.isPublic = true

      return Response.redirect(`${ORIGIN}/admin/area/`, 308)
    }
    const handler = run([slash, (ctx) => (ctx.url.pathname.startsWith('/admin') ? requires(ctx) : undefined)])
    expect(await handler.status(request('/_zero/actions/path_area_action', json))).toBe(401)
  })

  it('what is written before the first middleware that reads the URL stays, and what a once-per-request one writes', async () => {
    const wrote: unknown[] = []
    const { status } = run([
      (ctx) => void (ctx.locals.before = 'kept'),
      (ctx) => void (ctx.locals.path = ctx.path),
      oncePerRequest(async (ctx) => {
        await Promise.resolve()
        ctx.locals.once = 'kept'
        ctx.locals.path = `once ${String(ctx.locals.path)}`
      }),
      (ctx) => {
        // The app's own keys: zero keeps one of its own there.
        wrote.push(Object.fromEntries(Object.entries(ctx.locals).filter(([key]) => !key.startsWith('pyreon:'))))
        ctx.locals.after = true
      },
    ])
    expect(await status(request('/docs/%40me'))).toBe(200)
    expect(wrote).toEqual([
      { before: 'kept', once: 'kept', path: 'once /docs/%40me' },
      { before: 'kept', once: 'kept', path: 'once /docs/%40me' },
    ])
  })

  it('what only the URL sent has set reaches what answers it, and no middleware of a later URL', async () => {
    const later: unknown[] = []
    const got: unknown[] = []
    serverIsland(async () => (() => (got.push({ ...useRequestLocals() }.widget), h('b', null, 'x'))) as ComponentFn, { name: 'PathLocalsIsland' })
    const handler = createServer({
      routes,
      serverIslands: { secret: SECRET },
      middleware: [
        (ctx) => {
          if (ctx.url.pathname.startsWith('/_pyreon/fragment/')) ctx.locals.widget = 'kept'
          ctx.locals.on = ctx.url.pathname
        },
        (ctx) => void later.push([ctx.locals.on, ctx.locals.widget]),
      ],
      config: { mode: 'ssr', ssr: { mode: 'string' } },
    })
    const sig = await signer.sign('PathLocalsIsland', '/public', '', 0)
    const at = '/_pyreon/fragment/PathLocalsIsland'
    expect((await handler(request(`${at}?page=%2Fpublic&sig=${encodeURIComponent(sig)}`))).status).toBe(200)
    expect(got).toEqual(['kept'])
    expect(later).toEqual([
      [at, 'kept'],
      ['/public', undefined],
    ])
  })

  it.each<[string, (ctx: MiddlewareContext) => void]>([
    ['has a property that cannot be deleted', (ctx) => void Object.defineProperty(ctx.locals, 'user', { enumerable: true, get: () => 'ann' })],
    ['is frozen', (ctx) => void Object.freeze(ctx.locals)],
    ['is sealed', (ctx) => void Object.seal(Object.assign(ctx.locals, { on: ctx.path }))],
    ['is replaced by a frozen one', (ctx) => void (ctx.locals = Object.freeze({ [ctx.path]: true }))],
  ])('every URL of a request is served when the object %s', async (_, close) => {
    const { status } = run([(ctx) => void ctx.path, close])
    expect(await status(request('/docs/%40me'))).toBe(200)
    expect(await status(request('/login?_action=path_area_action', form))).toBe(200)
    expect(await status(request('/_zero/actions/path_area_action', json))).toBe(200)
  })

  it('the last URL is the page rendered: its locals reach it', async () => {
    const on: Middleware = (ctx) => void (ctx.locals.on = ctx.url.pathname)
    const { seen, status } = run([on])
    expect(await status(request('/docs/%40me'))).toBe(200)
    expect(seen.splice(0)).toEqual([['docs', '/docs/@me']])
    // A form posted to one page with another page's action renders the first.
    expect(await status(request('/login?_action=path_area_action', form))).toBe(200)
    expect(seen).toEqual([['login', '/login']])
  })
})

describe('a rule on an endpoint path still holds', () => {
  it.each(['/_zero/actions/', '/_zero/og/', '/_pyreon/fragment/'])('%s', async (prefix) => {
    const handler = createServer({
      routes,
      serverIslands: { secret: SECRET },
      middleware: [(ctx) => (ctx.url.pathname.startsWith(prefix) ? new Response('refused', { status: 403 }) : undefined)],
      config: { mode: 'ssr', ssr: { mode: 'string' } },
    })
    const sig = await signer.sign('PathIsland', '/admin/area', '', 0)
    const all = [
      request('/_zero/actions/path_area_action', json),
      request('/_zero/og/admin/area.png'),
      request(`/_pyreon/fragment/PathIsland?page=/admin/area&sig=${sig}`),
    ]
    for (const req of all) expect((await handler(req)).status, req.url).toBe(new URL(req.url).pathname.startsWith(prefix) ? 403 : 200)
  })
})

describe('a gate answer reaches the caller of the endpoint', () => {
  const answering = (middleware: Middleware, config: ZeroConfig = {}) =>
    createServer({
      routes,
      middleware: [middleware],
      serverIslands: { secret: SECRET },
      config: { mode: 'ssr', ssr: { mode: 'string' }, ...config },
    })
  const at = '/_zero/actions/path_area_action'
  const enhanced = (referer: string) =>
    request(at, { ...json, headers: { ...json.headers, 'x-zero-action': '1', referer: ORIGIN + referer } })
  const signIn: Middleware = (ctx) =>
    ctx.url.pathname.startsWith('/admin')
      ? new Response(null, { status: 302, headers: { location: `/login?next=${encodeURIComponent(ctx.path)}` } })
      : undefined

  it('a sign-in redirect of an action names the page the visitor was on', async () => {
    const res = await answering(signIn)(enhanced('/public?x=1'))
    expect(await res.json()).toEqual({ kind: 'redirect', to: '/login?next=%2Fpublic%3Fx%3D1', document: true })
    expect(reached).toEqual([])
  })

  it('the page the visitor was on, by the header a call sends, when the Referer has no path', async () => {
    const req = enhanced('/')
    req.headers.set('x-zero-action-page', '/public')
    expect(await (await answering(signIn)(req)).json()).toEqual({ kind: 'redirect', to: '/login?next=%2Fpublic', document: true })
  })

  it('a sign-in redirect of a form post names the page posted to', async () => {
    for (const base of ['', '/app']) {
      const gate: Middleware = (ctx) =>
        ctx.url.pathname.startsWith(`${base}/admin`)
          ? new Response(null, { status: 302, headers: { location: `${base}/login?next=${encodeURIComponent(ctx.path)}`, 'x-why': 'sign in' } })
          : undefined
      const res = await answering(gate, base ? { base } : {})(request(`${base}/public?x=1&_action=path_area_action`, form))
      expect(res.headers.get('location')).toBe(`${base}/login?next=${encodeURIComponent(`${base}/public?x=1`)}`)
      expect(res.headers.get('x-why')).toBe('sign in')
    }
    const elsewhere: Middleware = () => new Response(null, { status: 302, headers: { location: `${ORIGIN}//example.com/x` } })
    const res = await answering(elsewhere)(request('/public?_action=path_area_action', form))
    expect(new URL(res.headers.get('location') as string, ORIGIN).origin).toBe(ORIGIN)
  })

  it('a redirect of a fragment is a refusal: its fetch would follow it', async () => {
    const sig = await signer.sign('PathIsland', '/admin/area', '', 0)
    const res = await answering(signIn)(request(`/_pyreon/fragment/PathIsland?page=/admin/area&sig=${sig}`))
    expect([res.status, res.headers.get('cache-control')]).toEqual([403, 'no-store'])
    expect(reached).toEqual([])
  })

  it('a redirect to the same path on another origin sends the endpoint request there', async () => {
    const https: Middleware = (ctx) => Response.redirect(ctx.url.href.replace('http:', 'https:'), 308)
    const pagesOnly: Middleware = (ctx) => (ctx.url.pathname.startsWith('/_') ? undefined : https(ctx))
    const sig = await signer.sign('PathIsland', '/admin/area', '', 0)
    for (const redirects of [https, pagesOnly]) {
      const handler = answering(redirects)
      for (const req of [
        request(at, json),
        request('/_zero/og/admin/area.png?v=2'),
        request(`/_pyreon/fragment/PathIsland?page=/admin/area&sig=${sig}`),
      ]) {
        const res = await handler(req)
        expect([res.status, res.headers.get('location')]).toEqual([308, req.url.replace('http:', 'https:')])
      }
    }
  })

  it('middleware that adds or removes the trailing slash of a page does not stop its endpoints', async () => {
    const adds: Middleware = ({ url: { pathname } }) =>
      pathname.endsWith('/') || pathname.startsWith('/_') ? undefined : Response.redirect(`${ORIGIN}${pathname}/`, 308)
    const sig = await signer.sign('PathIsland', '/admin/area', '', 0)
    const handler = answering(adds)
    for (const req of [
      request(at, json),
      request('/_zero/og/admin/area.png'),
      request(`/_pyreon/fragment/PathIsland?page=/admin/area&sig=${sig}`),
    ]) {
      reached = []
      const res = await handler(req)
      expect(res.status, req.url).toBe(200)
      await res.text()
      expect(reached, req.url).not.toEqual([])
    }
  })
})

describe("zero's own middleware agrees", () => {
  const post = (path: string) => request(path, form)
  const limited = (include: string[], base = '') =>
    createServer({
      routes,
      apiRoutes,
      serverIslands: { secret: SECRET },
      middleware: [rateLimitMiddleware({ max: 1, include, key: () => 'one' })],
      config: { mode: 'ssr', ssr: { mode: 'string' }, ...(base ? { base } : {}) },
    })

  it.each(Object.entries(SPELLINGS))('rateLimitMiddleware({ include }) counts an API route: %s', async (_name, spell) => {
    const handler = limited(['/api/*'])
    await handler(post('/api/admin/keys'))
    reached = []
    const res = await handler(post(spell('/api/admin/keys')))
    expect(res.status === 429 || reached.length === 0).toBe(true)
  })

  it('an exact rule covers the trailing slash the router ignores', async () => {
    const handler = limited(['/public'])
    expect((await handler(request('/public'))).status).toBe(200)
    expect((await handler(request('/public/'))).status).toBe(429)
  })

  it('a rule under the base covers an endpoint and a page reached without it', async () => {
    for (const [rule, path] of [
      ['/app/api/*', '/api/admin/keys'],
      ['/app/_zero/actions/*', '/_zero/actions/path_area_action'],
      ['/app/public', '/public'],
    ] as const) {
      const handler = limited([rule], '/app')
      const send = (at: string) => handler(rule === '/app/public' ? request(at) : request(at, json))
      expect((await send(`/app${path}`)).status).toBe(200)
      expect((await send(path)).status).toBe(429)
    }
    const data = limited(['/app/_pyreon/*'], '/app')
    expect((await data(request('/app/_pyreon/data?path=/admin/area'))).status).toBe(200)
    expect(await (await data(request('/_pyreon/data?path=/admin/area'))).json()).toEqual({ document: true })
  })

  /** The status of the same request sent two times, with a limit of one. */
  const twice = async (exclude: string, req: () => Request) => {
    const handler = createServer({
      routes,
      middleware: [rateLimitMiddleware({ max: 1, exclude: [exclude], key: () => 'one' })],
      config: { mode: 'ssr', ssr: { mode: 'string' }, base: '/app' },
    })

    return [(await handler(req())).status, (await handler(req())).status]
  }

  it('a request a proxy sends without the base is exempt by a rule in either form', async () => {
    const call = '/_zero/actions/path_area_action'
    for (const rule of ['/public', '/app/public', '/app/*']) expect(await twice(rule, () => request('/public')), rule).toEqual([200, 200])
    for (const rule of ['/_zero/*', '/app/_zero/*']) expect(await twice(rule, () => request(call, json)), rule).toEqual([200, 200])
    // Another page's action still counts.
    for (const rule of ['/public', '/admin/*']) expect(await twice(rule, () => request(call, json)), rule).toEqual([200, 429])
    // Sent with the base, its path has one form.
    expect(await twice('/public', () => request('/app/public'))).toEqual([200, 429])
  })

  it.each([
    { rule: '/docs/%40me', same: ['/docs/%40me', '/docs/@me'], other: ['/docs/me', '/docs/%2540me', '/docs/%252540me', '/docs/@me/plan'] },
    { rule: '/docs/@me', same: ['/docs/%40me', '/docs/@me'], other: ['/docs/me', '/docs/%2540me', '/docs/%252540me', '/docs/@me/plan'] },
    { rule: '/docs/%2540me', same: ['/docs/%2540me'], other: ['/docs/%40me', '/docs/@me', '/docs/%252540me'] },
    // The middleware runs for both readings of a `%2F`, text in a name and a `/`: a rule for one of them is not enough.
    { rule: '/docs/a%2Fb', same: [], other: ['/docs/a%2Fb', '/docs/a/b', '/docs/a%252Fb', '/docs/a'] },
    { rule: '/docs/a/b', same: ['/docs/a/b'], other: ['/docs/a%2Fb', '/docs/a%252Fb'] },
    { rule: '/docs/a%2F*', same: [], other: ['/docs/a/b', '/docs/a%2Fb', '/docs/a'] },
    { rule: '/docs/a%2Fb/*', same: [], other: ['/docs/a%2Fb/c', '/docs/a/b/c', '/docs/a/b'] },
    { rule: '/docs/a/*', same: ['/docs/a/b', '/docs/a/b%2Fc'], other: ['/docs/a%2Fb', '/docs/a%252Fb', '/docs/a'] },
  ])('an exclude rule names a page in either form: $rule', async ({ rule, same, other }) => {
    for (const path of same) expect([path, ...(await twice(rule, () => request(path)))]).toEqual([path, 200, 200])
    for (const path of other) expect([path, ...(await twice(rule, () => request(path)))]).toEqual([path, 200, 429])
  })

  it('an exclude rule that does not decode names no page', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const name of ['50%', '%zz', '%E0%A4%A', '%zz/*']) {
      const rule = `/docs/${name}`
      for (const path of [rule, `/docs/${name.replace('%', '%25')}`, '/docs/50', '/docs/%zz/a']) {
        expect([rule, path, (await twice(rule, () => request(path)))[1]]).toEqual([rule, path, 429])
      }
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(`\`exclude\` has "${rule}", which is no address`))
    }
    expect(await twice('/docs/50%25', () => request('/docs/50%'))).toEqual([200, 200])
    warn.mockRestore()
  })

  it('a rule on the page and a rule on the endpoint both limit an action; one request counts once', async () => {
    for (const include of [['/admin/*'], ['/_zero/actions/*'], ['/admin/*', '/_zero/actions/*']]) {
      const handler = limited(include)
      const call = () => handler(request('/_zero/actions/path_area_action', json))
      expect((await call()).status).toBe(200)
      expect((await call()).status).toBe(429)
    }
    // Posted to another page, it is gated for both pages and counted once.
    const everywhere = createServer({
      routes,
      middleware: [rateLimitMiddleware({ max: 1, key: () => 'one' })],
      config: { mode: 'ssr', ssr: { mode: 'string' } },
    })
    expect((await everywhere(post('/public?_action=path_area_action'))).status).toBe(200)
    expect((await everywhere(post('/public?_action=path_area_action'))).status).toBe(429)
  })

  it.each([
    ['an action of an exempt page counts', { exclude: ['/admin/*'] }, '/_zero/actions/path_area_action', 429],
    ['also when `include` names the page', { include: ['/admin/*'], exclude: ['/admin/area'] }, '/_zero/actions/path_area_action', 429],
    ['an exempt endpoint does not', { exclude: ['/_zero/actions/*'] }, '/_zero/actions/path_area_action', 200],
    ["another page's action, posted to an exempt page, counts", { exclude: ['/public'] }, '/public?_action=path_area_action', 429],
    ['a form post between exempt pages does not', { exclude: ['/public', '/admin/*'] }, '/public?_action=path_area_action', 200],
  ])('rateLimitMiddleware({ exclude }): %s', async (_label, rules, path, second) => {
    const handler = createServer({
      routes,
      middleware: [rateLimitMiddleware({ max: 1, ...rules, key: () => 'one' })],
      config: { mode: 'ssr', ssr: { mode: 'string' } },
    })
    const send = async () => (await handler(path.includes('?') ? post(path) : request(path, json))).status
    expect([await send(), await send()]).toEqual([200, second])
  })

  it('a request gated for two URLs is logged once, and keeps one session', async () => {
    const lines: string[] = []
    const visits: unknown[] = []
    const handler = createServer({
      routes,
      middleware: [
        // Reads the URL, so everything from here on runs for each of the two.
        (ctx) => void ctx.url.pathname,
        loggerMiddleware({ format: (entry) => (lines.push(entry.path), null) }),
        sessionMiddleware({ secret: SECRET }),
        async (ctx) => {
          const session = getSession(ctx)
          await session.set('pages', [...((session.get('pages') as string[]) ?? []), ctx.url.pathname])
          visits.push(session.get('pages'))
        },
      ],
      config: { mode: 'ssr', ssr: { mode: 'string' } },
    })
    await (await handler(post('/public?_action=path_area_action'))).text()
    expect(lines).toEqual(['/public?_action=path_area_action'])
    expect(visits).toEqual([['/admin/area'], ['/admin/area', '/public']])
  })
})

describe('a form post and its re-rendered page', () => {
  it('renders the page posted to, at its canonical path', async () => {
    const loaded: string[] = []
    const posted = {
      path: '/posted/here',
      component: () => h('p', null, 'posted'),
      serverLoader: async ({ request: own }: { request: Request }) => void loaded.push(own.url),
    } as unknown as RouteRecord
    const handler = createServer({ routes: [posted], config: { mode: 'ssr', ssr: { mode: 'string' } } })
    const res = await handler(request('//posted//here?_action=path_area_action&a=1', form))
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('posted')
    expect(loaded).toEqual([`${ORIGIN}/posted/here?a=1`])
  })
})

describe('route middleware is decided by the record the router serves', () => {
  const TAG = Symbol.for('pyreon.zero.routeGate')
  const denies: Middleware = () => new Response('refused', { status: 401 })
  const i18n = { locales: ['en', 'it'], defaultLocale: 'en', detectLocale: false }
  const tree = [
    { path: '/', component: () => h('p', null, 'home') },
    { ...page('shop', '/shop') },
    { ...page('italian admin', '/it/admin'), [TAG]: 'git' },
    { ...page('new user', '/users/new') },
    { ...page('user', '/users/:id'), [TAG]: 'guser' },
  ] as RouteRecord[]
  const tagged: RouteMiddlewareEntry[] = [
    { pattern: '/it/admin', gate: 'git', middleware: denies },
    { pattern: '/users/:id', gate: 'guser', middleware: denies },
  ]
  const byPattern = tagged.map(({ pattern, middleware }) => ({ pattern, middleware }))

  it.each([
    ['tagged records', tagged],
    ['entries written by hand, matched by pattern', byPattern],
  ])('a page whose first segment is also a locale keeps its middleware (%s)', async (_label, routeMiddleware) => {
    const handler = createServer({ routes: tree, routeMiddleware, config: { mode: 'ssr', ssr: { mode: 'string' }, i18n } })
    for (const path of ['/it/admin', '/it/admin/', '/_pyreon/data?path=/it/admin', '/_zero/og/it/admin.png']) {
      const res = await handler(request(path))
      await res.text()
      expect(res.status, path).toBe(401)
      expect(reached, path).toEqual([])
    }
    expect((await handler(request('/shop'))).status).toBe(200)
  })

  it('a page also runs the middleware of a page whose pattern matches its URL', async () => {
    const handler = createServer({ routes: tree, routeMiddleware: tagged, config: { mode: 'ssr', ssr: { mode: 'string' } } })
    expect((await handler(request('/users/7'))).status).toBe(401)
    expect((await handler(request('/users/new'))).status).toBe(401)
  })

  it.each([
    ['tagged', { gate: 'gslug' }],
    ['written by hand', {}],
  ])('the locale in a path is no value of a param (%s)', async (_label, gate) => {
    const own = [
      { path: '/', component: () => h('p', null, 'home') },
      { path: '/it', component: () => h('p', null, 'inizio') },
      { ...page('slug', '/:slug'), [TAG]: 'gslug' },
    ] as RouteRecord[]
    const routeMiddleware = [{ pattern: '/:slug', ...gate, middleware: denies }]
    const handler = createServer({ routes: own, routeMiddleware, config: { mode: 'ssr', ssr: { mode: 'string' }, i18n } })
    expect((await handler(request('/it'))).status).toBe(200)
    expect((await handler(request('/about'))).status).toBe(401)
  })

  it('an entry whose id no record carries is still matched by its pattern', async () => {
    const handler = createServer({
      routes: [page('area', '/admin/area')],
      routeMiddleware: [{ pattern: '/admin/area', gate: 'gnowhere', middleware: denies }],
      config: { mode: 'ssr', ssr: { mode: 'string' } },
    })
    expect((await handler(request('/admin/area'))).status).toBe(401)
  })
})

describe('the base in another spelling', () => {
  it.each(['/caf%c3%a9/', '/café', '/caf%C3%A9', '/%63af%C3%A9//'])('%s serves the app at /caf%%C3%%A9', async (base) => {
    expect(routeBaseOf(base, undefined)).toBe('/caf%C3%A9/')
    expect(routeBaseOf(undefined, base)).toBe('/caf%C3%A9/')
    const handler = app(base)
    for (const path of ['/caf%C3%A9/public', '/caf%C3%A9/_pyreon/data?path=/public']) expect((await handler(request(path))).status).toBe(200)
    expect((await handler(request('/caf%c3%a9/public'))).headers.get('location')).toBe('/caf%C3%A9/public')
    // The rule of this app is written with the base as configured, which is no path a request has.
    const ruled = createServer({
      routes,
      middleware: [guard('/caf%C3%A9')],
      config: { mode: 'ssr', ssr: { mode: 'string' }, base },
    })
    for (const path of ['/caf%C3%A9/admin/area', '/admin/area', '/caf%C3%A9/_pyreon/data?path=/admin/area']) {
      const res = await ruled(request(path))
      expect(await res.text(), path).not.toContain('SECRET')
      expect(reached, path).toEqual([])
    }
  })
})

describe('routingPathname', () => {
  it('still names the page of an endpoint URL', () => {
    const at = (path: string) => routingPathname(new URL(path, ORIGIN), {})
    expect(at('/_zero/og/admin/area.png')).toBe('/admin/area')
    expect(at('/_pyreon/data?path=%2F%2Fadmin%2F%2Farea')).toBe('/admin/area')
  })
})
