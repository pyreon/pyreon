/**
 * `revalidateHandler`: what it refuses, what it calls, and that its answer is
 * what happened. The server it runs in here is the real `createServer`, with
 * the pages it keeps; the build and the dev server are in
 * `integration/revalidate-handler-build.test.ts`.
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiContext, ApiRouteEntry } from '../api-routes'
import { createServer } from '../entry-server'
import { createMemoryStore, type PagePurges } from '../isr'
import { type RevalidateHandlerOptions, revalidateHandler } from '../revalidate-handler'
import { onDemandLookup, sitePathUrl, timedRevalidateRoute, timedRevalidateWarning } from '../route-revalidate'
import type { ZeroConfig } from '../types'

const SECRET = 'super-secret-token-123'
const ENV = 'PYREON_REVALIDATE_SECRET'
const ENDPOINT = 'http://localhost/api/_pyreon-revalidate'

const page = (text: string) => () => h('p', null, text)

const routes = (): RouteRecord[] => [
  { path: '/', component: page('home') },
  { path: '/about', component: page('about'), meta: { revalidate: 60 } },
  { path: '/kept', component: page('kept'), meta: { revalidate: false } },
  { path: '/never', component: page('never'), meta: { revalidate: 0 } },
  { path: '/file', component: page('file'), meta: { renderMode: 'ssg', revalidate: false } },
  { path: '/ruled', component: page('ruled'), meta: { revalidate: 60 } },
  { path: '/posts/:id', component: page('post'), meta: { revalidate: 60 } },
  {
    path: '/shop',
    component: page('shop layout'),
    meta: { revalidate: 30 },
    children: [
      { path: '/shop/cart', component: page('cart') },
      { path: '/shop/old', component: page('old'), redirect: '/shop/cart' },
      { path: '/shop/moved', component: page('moved'), redirect: '/shop/cart', meta: { revalidate: 5 } },
      { path: '/shop/:rest*', component: page('rest') },
    ],
  },
  { path: '/docs/:rest*', component: page('docs'), meta: { revalidate: 60 } },
]

const config: ZeroConfig = { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60, cacheKey: 'path-only' } }

function post(path: string | null, init: { secret?: string | null; method?: string; query?: string } = {}): Request {
  const { secret = SECRET, method = 'POST', query = '' } = init
  const search = path === null ? '' : `?path=${encodeURIComponent(path)}`

  return new Request(`${ENDPOINT}${search}${query}`, {
    method,
    headers: secret === null ? {} : { authorization: `Bearer ${secret}` },
  })
}

/** A server whose only API route is the handler under test, exported for every method. */
function serve(options: RevalidateHandlerOptions, over: Partial<ZeroConfig> = {}, records = routes()) {
  const handler = revalidateHandler(options)
  const module = { GET: handler, POST: handler, PUT: handler, DELETE: handler }
  const apiRoutes: ApiRouteEntry[] = [
    { pattern: '/api/_pyreon-revalidate', module },
    { pattern: '/about/feed', module: { GET: () => new Response('feed') } },
  ]

  return createServer({ routes: records, apiRoutes, config: { ...config, ...over } })
}

let savedToken: string | undefined

beforeEach(() => {
  savedToken = process.env[ENV]
  process.env[ENV] = SECRET
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  if (savedToken === undefined) delete process.env[ENV]
  else process.env[ENV] = savedToken
})

describe('creating the handler', () => {
  it('needs onRevalidate, also from JavaScript', () => {
    for (const options of [undefined, {}, { onRevalidate: 'x' }]) {
      expect(() => revalidateHandler(options as never)).toThrow(/^\[Pyreon\] revalidateHandler needs `onRevalidate`/)
    }
  })
})

describe('who may call it', () => {
  const never = () => vi.fn(() => true)

  it.each(['GET', 'PUT', 'DELETE'])('%s answers 405', async (method) => {
    const onRevalidate = never()
    expect((await serve({ onRevalidate })(post('/about', { method }))).status).toBe(405)
    expect(onRevalidate).not.toHaveBeenCalled()
  })

  it.each([
    ['no secret', post('/about', { secret: null })],
    ['a blank secret', post('/about', { secret: ' ' })],
    ['no path', post(null)],
  ])('%s answers 400', async (_label, request) => {
    const onRevalidate = never()
    expect((await serve({ onRevalidate })(request)).status).toBe(400)
    expect(onRevalidate).not.toHaveBeenCalled()
  })

  it.each([
    ['same length, first character differs', `X${SECRET.slice(1)}`],
    ['same length, last character differs', `${SECRET.slice(0, -1)}X`],
    ['the beginning of the secret', SECRET.slice(0, 3)],
    ['the secret and more', `${SECRET}X`],
  ])('a wrong secret answers 403: %s', async (_label, secret) => {
    const onRevalidate = never()
    expect((await serve({ onRevalidate })(post('/about', { secret }))).status).toBe(403)
    expect(onRevalidate).not.toHaveBeenCalled()
  })

  it('answers 500 and calls nothing when the server has no secret', async () => {
    delete process.env[ENV]
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onRevalidate = never()
    const server = serve({ onRevalidate })
    const res = await server(post('/about', { secret: 'anything' }))
    expect(res.status).toBe(500)
    expect(await res.text()).toContain(ENV)
    expect((await server(post('/about', { secret: 'anything' }))).status).toBe(500)
    expect(onRevalidate).not.toHaveBeenCalled()
    // Once: anybody can send such a call, and the log must not fill up.
    expect(error.mock.calls).toEqual([[expect.stringContaining(`${ENV} is not set`)]])
  })

  it('does not take the secret under its former name, and the log says what the name is now', async () => {
    delete process.env[ENV]
    vi.stubEnv('VERCEL_REVALIDATE_TOKEN', SECRET)
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onRevalidate = never()
    expect((await serve({ onRevalidate })(post('/about'))).status).toBe(500)
    expect(onRevalidate).not.toHaveBeenCalled()
    expect(String(error.mock.calls[0]?.[0])).toContain(`VERCEL_REVALIDATE_TOKEN is set, but its name is ${ENV}`)
  })

  it('white space around the secret of the server is no part of it', async () => {
    vi.stubEnv('PYREON_REVALIDATE_SECRET', ` ${SECRET}\n`)
    expect((await serve({ onRevalidate: () => true })(post('/about'))).status).toBe(200)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubEnv('PYREON_REVALIDATE_SECRET', ' \n')
    expect((await serve({ onRevalidate: () => true })(post('/about'))).status).toBe(500)
  })

  it('reads the secret from the variable `secretEnvVar` names', async () => {
    delete process.env[ENV]
    vi.stubEnv('MY_REVALIDATE_SECRET', 'another-secret')
    const server = serve({ onRevalidate: () => true, secretEnvVar: 'MY_REVALIDATE_SECRET' })
    expect((await server(post('/about', { secret: 'another-secret' }))).status).toBe(200)
    expect((await server(post('/about'))).status).toBe(403)
  })

  it('refuses the secret in the URL, also the right one, and says so once in the log', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onRevalidate = never()
    const server = serve({ onRevalidate })
    const inQuery = () => server(post('/about', { secret: null, query: `&secret=${SECRET}` }))
    const res = await inQuery()
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('Authorization: Bearer')
    expect((await inQuery()).status).toBe(400)
    expect(onRevalidate).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledTimes(1)
    const line = String(error.mock.calls[0]?.[0])
    expect(line).toMatch(/^\[Pyreon\] revalidateHandler:/)
    expect(line).toContain('NOT being revalidated')
    expect(line).toContain(`rotate ${ENV}`)
    expect(line).not.toContain(SECRET)
  })

  it('uses the header when both are sent, and still says that the URL has the secret', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const server = serve({ onRevalidate: () => true })
    expect((await server(post('/about'))).status).toBe(200)
    expect(error).not.toHaveBeenCalled()
    expect((await server(post('/about', { query: `&secret=${SECRET}` }))).status).toBe(200)
    expect(String(error.mock.calls[0]?.[0])).toContain('alongside the header, which was used')
  })
})

describe('which paths it accepts', () => {
  const ask = async (path: string, over: Partial<ZeroConfig> = {}) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const onRevalidate = vi.fn((_path: string, _page: { prerendered: boolean }) => true)
    const res = await serve({ onRevalidate }, over)(post(path))

    return { status: res.status, text: await res.text(), called: onRevalidate.mock.calls }
  }

  it.each([
    ['a page', '/about'],
    ['a page that is kept until somebody revalidates it', '/kept'],
    ['an id of a dynamic route', '/posts/42'],
    ['a page below a layout that exports it', '/shop/cart'],
    ['a catch-all that exports it', '/docs/a/b'],
    ['a redirect that exports it', '/shop/moved'],
  ])('%s: %s', async (_label, path) => {
    const { status, text, called } = await ask(path)
    expect(status).toBe(200)
    expect(JSON.parse(text)).toEqual({ accepted: true, path })
    expect(called).toEqual([[path, { prerendered: false }]])
  })

  it.each([
    ['no route', '/admin/secrets'],
    ['a page without `revalidate`', '/'],
    ['a page that no cache keeps', '/never'],
    ['a catch-all below a layout that exports it', '/shop/anything'],
    ['a redirect below a layout that exports it', '/shop/old'],
    ['an API route', '/api/_pyreon-revalidate'],
    ['an API route below a page', '/about/feed'],
    ['an endpoint of zero', '/_pyreon/data'],
    ['another host', 'https://example.com/about'],
    ['another host without a scheme', '//example.com/about'],
    ['no slash in front', 'about'],
    ['a query', '/about?x=1'],
    ['a fragment', '/about#x'],
    ['a backslash', '/\\example.com'],
    ['a dot segment', '/posts/../about'],
    ['a dot segment at the end', '/posts/..'],
    ['an encoded dot segment', '/posts/%2e%2E/about'],
    ['an encoded slash', '/posts/a%2Fb'],
    ['an encoded backslash', '/posts/a%5cb'],
    ['a line break', '/posts/a\nb'],
    ['an encoded line break', '/posts/a%0ab'],
    ['an encoded zero byte', '/posts/a%00'],
  ])('refuses %s with the same 404', async (_label, path) => {
    const { status, text, called } = await ask(path)
    expect([status, text, called]).toEqual([404, 'Not found', []])
  })

  it('refuses the not-found page', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const records: RouteRecord[] = [
      {
        path: '/',
        component: page('layout'),
        meta: { revalidate: 60 },
        notFoundComponent: page('nothing here'),
        children: [{ path: '/about', component: page('about') }],
      } as RouteRecord,
    ]
    const server = serve({ onRevalidate: () => true }, {}, records)
    expect((await server(new Request('http://localhost/nope'))).status).toBe(404)
    expect((await server(post('/nope'))).status).toBe(404)
    expect((await server(post('/about'))).status).toBe(200)
  })

  it('refuses an endpoint, also when a catch-all page matches its path', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const server = serve({ onRevalidate: () => true }, {}, [
      { path: '/:rest*', component: page('rest'), meta: { revalidate: 60 } },
    ])
    expect((await server(post('/anything'))).status).toBe(200)
    for (const path of ['/about/feed', '/api/_pyreon-revalidate', '/_pyreon/data']) {
      expect([path, (await server(post(path))).status]).toEqual([path, 404])
    }
  })

  it('hands on the path as a request for the page has it', async () => {
    const { called } = await ask('/posts/žluť a')
    expect(called[0]?.[0]).toBe(new URL('http://localhost/posts/žluť a').pathname)
  })

  it('takes the path with the base, like a request for the page', async () => {
    const lookup = onDemandLookup(routes(), { ...config, base: '/app/' }, () => false)
    expect(lookup('/app/about')).toEqual({ pathname: '/app/about', prerendered: false })
    expect(lookup('/about')).toEqual({ refused: 'it is outside the base path of the app' })
    expect(lookup('/apple')).toEqual({ refused: 'it is outside the base path of the app' })
  })

  it('says why in the development log, and never in the answer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const server = serve({ onRevalidate: () => true })
    const texts: string[] = []
    for (const path of ['/never', '/shop/anything', '/nope']) texts.push(await (await server(post(path))).text())
    expect(new Set(texts)).toEqual(new Set(['Not found']))
    expect(warn.mock.calls.map(([line]) => line)).toEqual([
      '[Pyreon] revalidateHandler refused "/never": the route /never exports `revalidate = 0`, so no cache keeps it.',
      '[Pyreon] revalidateHandler refused "/shop/anything": the route /shop/:rest* exports no `revalidate`.',
      '[Pyreon] revalidateHandler refused "/nope": no page has this path.',
    ])
  })

  it('logs nothing about a refused path in production', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const server = serve({ onRevalidate: () => true })
    vi.stubEnv('NODE_ENV', 'production')
    expect((await server(post('/nope'))).status).toBe(404)
    expect(warn).not.toHaveBeenCalled()
  })

  it('a path with a line break cannot write a second line into the log', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await serve({ onRevalidate: () => true })(post('/a\n[Pyreon] all is well'))
    expect(String(warn.mock.calls[0]?.[0])).not.toContain('\n')
  })
})

describe('what it answers', () => {
  const answer = async (onRevalidate: RevalidateHandlerOptions['onRevalidate'], path = '/about') => {
    const res = await serve({ onRevalidate })(post(path))

    return { status: res.status, text: await res.text() }
  }

  it.each([
    ['true', () => true],
    ['a promise of true', async () => true],
    ['an entry the cache dropped', () => ({ dropped: true })],
    ['nothing in the cache: the next visitor gets a new render', () => ({ dropped: false })],
    ['the pages of a tag', () => ({ dropped: 3 })],
    ['a tag no page has', () => ({ dropped: 0 })],
    ['a host that said yes', () => new Response(null, { status: 201 })],
  ])('accepted for %s', async (_label, onRevalidate) => {
    const { status, text } = await answer(onRevalidate)
    expect([status, JSON.parse(text)]).toEqual([200, { accepted: true, path: '/about' }])
  })

  it.each([
    ['false', () => false],
    ['a host that said no', () => new Response('quota', { status: 429 })],
  ])('not accepted for %s', async (_label, onRevalidate) => {
    const { status, text } = await answer(onRevalidate)
    expect([status, JSON.parse(text)]).toEqual([502, { accepted: false, path: '/about' }])
  })

  // On Node, Bun and Cloudflare the page is a file: the server never keeps it.
  it.each([true, false])('a prerendered page is not made fresh by a purge (dropped: %s)', async (dropped) => {
    const { status, text } = await answer(() => ({ dropped }), '/file')
    expect(status).toBe(409)
    expect(JSON.parse(text)).toMatchObject({ accepted: false, path: '/file', reason: expect.stringContaining('new deployment') })
  })

  it('a prerendered page is accepted when a deployment was started', async () => {
    const onRevalidate = vi.fn(() => new Response(null, { status: 201 }))
    const res = await serve({ onRevalidate })(post('/file'))
    expect(await res.json()).toEqual({ accepted: true, path: '/file' })
    expect(onRevalidate).toHaveBeenCalledWith('/file', { prerendered: true })
  })

  it('a page is prerendered by a route rule and by the app mode too', async () => {
    const seen: unknown[] = []
    const onRevalidate = (path: string, { prerendered }: { prerendered: boolean }) => {
      seen.push([path, prerendered])

      return true
    }
    await serve({ onRevalidate }, { routeRules: { '/ruled': { renderMode: 'ssg' } } })(post('/ruled'))
    await serve({ onRevalidate })(post('/ruled'))
    await serve({ onRevalidate }, { mode: 'ssg' })(post('/about'))
    expect(seen).toEqual([['/ruled', true], ['/ruled', false], ['/about', true]])
  })

  it('an error answers 500 without its text, and the log has it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failure = new Error('connect ECONNREFUSED 10.0.0.7:6379')
    for (const onRevalidate of [
      () => {
        throw failure
      },
      () => Promise.reject(failure),
    ]) {
      expect(await answer(onRevalidate)).toEqual({ status: 500, text: 'Revalidation failed' })
    }
    expect(error.mock.calls).toEqual([
      ['[Pyreon] revalidateHandler: `onRevalidate` failed for /about', failure],
      ['[Pyreon] revalidateHandler: `onRevalidate` failed for /about', failure],
    ])
  })

  it.each([undefined, null, 'ok', {}])('a callback that returns %j is an error, not a success', async (value) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await answer(() => value as never)).status).toBe(500)
    expect(String(error.mock.calls[0]?.[1])).toMatch(/^Error: \[Pyreon\] revalidateHandler: `onRevalidate` must return/)
  })
})

describe('called outside an API route', () => {
  it('answers 500 and says how to export it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onRevalidate = vi.fn(() => true)
    const request = post('/about')
    const ctx: ApiContext = { request, url: new URL(request.url), path: '/', params: {}, headers: request.headers }
    expect((await revalidateHandler({ onRevalidate })(ctx)).status).toBe(500)
    expect(onRevalidate).not.toHaveBeenCalled()
    expect(String(error.mock.calls[0]?.[0])).toContain('Export it as `POST`')
  })

  it('works behind a wrapper that passes the context on', async () => {
    const handler = revalidateHandler({ onRevalidate: () => true })
    const server = createServer({
      routes: routes(),
      apiRoutes: [{ pattern: '/hook', module: { POST: (ctx) => handler({ ...ctx }) } }],
      config,
    })
    const request = new Request('http://localhost/hook?path=/about', {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}` },
    })
    expect((await server(request)).status).toBe(200)
  })
})

describe('with the pages the server keeps', () => {
  function app(over: Partial<ZeroConfig> = {}, purge?: (server: PagePurges, path: string) => ReturnType<RevalidateHandlerOptions['onRevalidate']>) {
    let renders = 0
    const store = createMemoryStore({ maxEntries: 5000 })
    const set = vi.spyOn(store, 'set')
    const Post = () => {
      renders++

      return h('p', null, `render ${renders}`)
    }
    const records: RouteRecord[] = [
      { path: '/posts/:id', component: Post, meta: { revalidate: 60 } },
      { path: '/quiet', component: Post },
    ]
    const POST = revalidateHandler({
      onRevalidate: (path) => (purge ? purge(server, path) : server.revalidateNow(path)),
    })
    const { isr, ...rest } = over
    const server = createServer({
      routes: records,
      apiRoutes: [{ pattern: '/api/_pyreon-revalidate', module: { POST } }],
      config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60, store, ...isr }, ...rest },
    })
    const get = async (path: string) => {
      const res = await server(new Request(`http://localhost${path}`))

      return `${res.headers.get('x-isr-cache')} ${/render \d+/.exec(await res.text())?.[0]}`
    }

    return { server, get, set, renders: () => renders }
  }

  it('the next visitor gets a new page', async () => {
    const { server, get } = app()
    expect([await get('/posts/1'), await get('/posts/1')]).toEqual(['MISS render 1', 'HIT render 1'])
    const res = await server(post('/posts/1'))
    expect([res.status, await res.json()]).toEqual([200, { accepted: true, path: '/posts/1' }])
    expect(await get('/posts/1')).toBe('MISS render 2')
  })

  it('works under a base path', async () => {
    const { server, get } = app({ base: '/app/' })
    expect([await get('/app/posts/1'), await get('/app/posts/1')]).toEqual(['MISS render 1', 'HIT render 1'])
    const call = (path: string) =>
      server(new Request(`http://localhost/app/api/_pyreon-revalidate?path=${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${SECRET}` },
      }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect((await call('/posts/1')).status).toBe(404)
    expect(await get('/app/posts/1')).toBe('HIT render 1')
    expect((await call('/app/posts/1')).status).toBe(200)
    expect(await get('/app/posts/1')).toBe('MISS render 2')
  })

  it('a path is the page without a query; a tag reaches the others', async () => {
    const one = app()
    await one.get('/posts/1')
    await one.get('/posts/1?page=2')
    expect((await one.server(post('/posts/1'))).status).toBe(200)
    expect([await one.get('/posts/1'), await one.get('/posts/1?page=2')]).toEqual(['MISS render 3', 'HIT render 2'])

    const all = app(
      { isr: { tagsForRequest: (req) => [new URL(req.url).pathname] } },
      (server, path) => server.revalidateTag(path),
    )
    await all.get('/posts/1')
    await all.get('/posts/1?page=2')
    await all.get('/posts/2')
    expect((await all.server(post('/posts/1'))).status).toBe(200)
    expect([await all.get('/posts/1'), await all.get('/posts/1?page=2'), await all.get('/posts/2')]).toEqual([
      'MISS render 4',
      'MISS render 5',
      'HIT render 3',
    ])
  })

  it('a page that the store cannot delete is not accepted, and the log says why', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { delete: _delete, ...store } = createMemoryStore()
    const { server, get } = app({ isr: { store } })
    await get('/posts/1')
    const res = await server(post('/posts/1'))
    expect([res.status, await res.json()]).toEqual([502, { accepted: false, path: '/posts/1' }])
    expect(await get('/posts/1')).toBe('HIT render 1')
    expect(error.mock.calls.map(([line]) => String(line))).toEqual([expect.stringMatching(/\/posts\/1 is not fresh.*`delete`/)])
  })

  it('a thousand ids nobody asked for render nothing and store nothing', async () => {
    const { server, get, set, renders } = app()
    await get('/posts/1')
    const before = [renders(), set.mock.calls.length]
    for (let i = 0; i < 1000; i++) expect((await server(post(`/posts/made-up-${i}`))).status).toBe(200)
    expect([renders(), set.mock.calls.length]).toEqual(before)
    expect(await get('/posts/1')).toBe('HIT render 1')
  })

  it('the cache and the handler agree about every route', async () => {
    const { server, get } = app()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect((await server(post('/quiet'))).status).toBe(404)
    // The app's window keeps it, but its route did not say that it may change.
    expect([await get('/quiet'), await get('/quiet')]).toEqual(['MISS render 1', 'HIT render 1'])
  })
})

describe('sitePathUrl', () => {
  it('gives the pathname of a request, or nothing', () => {
    expect(sitePathUrl('/a b')?.pathname).toBe('/a%20b')
    expect(sitePathUrl('/a/')?.pathname).toBe('/a/')
    expect(sitePathUrl('/.well-known/x')?.pathname).toBe('/.well-known/x')
    expect(sitePathUrl('/v1.2/...')?.pathname).toBe('/v1.2/...')
    expect(sitePathUrl('')).toBeUndefined()
    expect(sitePathUrl('/./a')).toBeUndefined()
  })
})

describe('files that export a time', () => {
  it('names the route when the value is a time, and not for `false`', () => {
    const records = routes()
    expect(['/about', '/posts/1', '/shop/cart', '/never', '/kept', '/', '/nope'].map((p) => timedRevalidateRoute(records, p))).toEqual([
      '/about', '/posts/:id', '/shop/cart', '/never', undefined, undefined, undefined,
    ])
  })

  it('gives a way out that fits the output', () => {
    const withServer = timedRevalidateWarning('/about', true)
    const withoutServer = timedRevalidateWarning('/about', false)
    expect(withServer).toMatch(/^\[Pyreon\] .*: \/about\.\n/)
    expect(withServer).toContain("export const renderMode = 'isr'")
    expect(withServer).toContain('`revalidateHandler`')
    expect(withoutServer).toContain("zero({ mode: 'isr' })")
    expect(withoutServer).not.toContain('revalidateHandler')
  })
})
