/**
 * An answer whose handling read or wrote the session, or whose visitor sees a preview, is for that visitor only, whoever
 * built it: `Cache-Control: private, no-store` and `Vary: Cookie`, unless it has a `Cache-Control` of its own.
 */
import { h } from '@pyreon/core'
import { redirect } from '@pyreon/router'
import type { RouteRecord } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { createHandler } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionContext } from '../actions'
import { fail } from '../actions'
import { createServer } from '../entry-server'
import { _defineActionWithId, _registerActionRoutes, _resetActions } from '../internal'
import { createPreviewHandler, previewMiddleware } from '../preview'
import { getSession, requireUser, sessionMiddleware } from '../session'

const ORIGIN = 'http://localhost'
const secret = 's'.repeat(32)
const token = 't'.repeat(32)
const PRIVATE = ['private, no-store', 'Cookie']

const userOf = (request: Request): unknown => getSession({ request }).get('userId') ?? null
const reads: Middleware = (ctx) => void getSession(ctx).has('userId')

/** What middleware does to give the handlers behind it another Request. */
const replacesRequest: Middleware = (ctx) => {
  ctx.req = new Request(ctx.req, { headers: { ...Object.fromEntries(ctx.req.headers), 'x-user': 'ada' } })
}

const Page = () => h('p', null, 'everyone')

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a page that does not exist is one of the cases
const routes: RouteRecord[] = [
  { path: '/', component: Page },
  { path: '/loader', component: Page, loader: ({ request }) => userOf(request!) },
  { path: '/data', component: Page, serverLoader: async ({ request }) => userOf(request!) },
  { path: '/moved', component: Page, loader: ({ request }) => (userOf(request!), redirect('/')) },
  { path: '/data-moved', component: Page, serverLoader: async ({ request }) => (userOf(request!), redirect('/')) },
  { path: '/guarded', component: Page, beforeEnter: () => redirect('/') },
]

const get = (answer: (request: Request) => Response) => ({ GET: ({ request }: { request: Request }) => answer(request) })

const apiRoutes = Object.entries({
  '/api/me': get((request) => Response.json({ user: userOf(request) })),
  '/api/write': {
    POST: async ({ request }: { request: Request }) => {
      await getSession({ request }).set('userId', 'ada')

      return Response.json({})
    },
  },
  '/api/boom': get((request) => {
    throw new Error(`boom ${userOf(request)}`)
  }),
  '/api/public': get((request) => Response.json({ user: userOf(request) }, { headers: { 'cache-control': 'public, max-age=60' } })),
  '/api/same': {
    POST: async ({ request }: { request: Request }) => {
      await getSession({ request }).set('userId', 'ada')

      return Response.json({}, { headers: { 'cache-control': 'private, no-cache' } })
    },
  },
  '/api/plain': get(() => Response.json({})),
}).map(([pattern, module]) => ({ pattern, module }))

type Mode = 'ssr' | 'isr'

const serverWith = (middleware: Middleware[] = [], mode: Mode = 'ssr', first: Middleware[] = []) =>
  createServer({
    routes,
    apiRoutes,
    config: { mode, ssr: { mode: 'string' }, ...(mode === 'isr' ? { isr: { revalidate: 60 } } : {}) },
    middleware: [...first, previewMiddleware({ secret }), createPreviewHandler({ secret, token }), sessionMiddleware({ secret }), ...middleware],
  })

/** `Cache-Control`, and `Vary` without `Accept-Encoding`: that one says that the server compresses, not whose answer it is. */
const caching = (res: Response): (string | null)[] => {
  const vary = res.headers.get('vary')?.split(', ').filter((name) => name !== 'Accept-Encoding').join(', ')

  return [res.headers.get('cache-control'), vary || null]
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  _resetActions()
  _registerActionRoutes({})
})

describe('an answer that read the session', () => {
  it.each<[string, number, string, RequestInit?]>([
    ['a page', 200, '/loader'],
    ['the data of a page', 200, '/_pyreon/data?path=/data'],
    ['a loader that redirects', 307, '/moved'],
    ['a server loader that redirects', 307, '/data-moved'],
    ['an API route', 200, '/api/me'],
    ['an API route that wrote it', 200, '/api/write', { method: 'POST' }],
    ['an API route that throws', 500, '/api/boom'],
  ])('%s', async (_, status, path, init) => {
    const res = await serverWith()(new Request(ORIGIN + path, init))
    expect([res.status, ...caching(res)]).toEqual([status, ...PRIVATE])
  })

  it.each<[string, number, Middleware]>([
    ['JSON', 200, (ctx) => Response.json({ user: getSession(ctx).get('userId') ?? null })],
    ['HTML', 200, (ctx) => new Response(`<p>${getSession(ctx).get('userId')}</p>`, { headers: { 'content-type': 'text/html' } })],
    ['a redirect', 302, (ctx) => (reads(ctx), Response.redirect(`${ORIGIN}/login`, 302))],
    ['requireUser()', 401, requireUser()],
    ['requireUser() with a sign-in page', 302, requireUser({ redirectTo: '/login' })],
  ])('a middleware that answers: %s', async (_, status, middleware) => {
    const res = await serverWith([middleware])(new Request(`${ORIGIN}/`))
    expect([res.status, ...caching(res)]).toEqual([status, ...PRIVATE])
  })

  it.each([
    ['a page', '/', 200],
    ['a page that does not exist', '/nope', 404],
    ['a page whose guard redirects', '/guarded', 307],
    ['an API route', '/api/plain', 200],
  ])('read by a middleware that goes on: %s', async (_, path, status) => {
    const res = await serverWith([reads])(new Request(ORIGIN + path))
    expect([res.status, ...caching(res)]).toEqual([status, ...PRIVATE])
  })

  it.each<[string, Middleware[], Middleware[]]>([
    ['before the session', [replacesRequest], []],
    ['after the session', [], [replacesRequest]],
  ])('when a middleware replaced the request %s', async (_, first, then) => {
    const answers: Middleware = (ctx) => Response.json({ user: getSession(ctx).get('userId') ?? null })
    expect(caching(await serverWith([...then, answers], 'ssr', first)(new Request(`${ORIGIN}/`)))).toEqual(PRIVATE)
  })

  it('an API route behind a middleware that replaced the request', async () => {
    const server = serverWith([], 'ssr', [replacesRequest])
    expect(caching(await server(new Request(`${ORIGIN}/api/me`)))).toEqual(PRIVATE)
    expect(caching(await server(new Request(`${ORIGIN}/api/write`, { method: 'POST' })))).toEqual(PRIVATE)
  })

  it('when the app runs the session through a queue of its own', async () => {
    const jobs: (() => Promise<void>)[] = []
    let running = false
    /** One at a time, all of them called by the first request that finds the queue empty. */
    const queued = <T>(job: () => T | Promise<T>): Promise<T> =>
      new Promise((resolve, reject) => {
        jobs.push(() => Promise.resolve().then(job).then(resolve, reject))
        if (running) return
        running = true
        void (async () => {
          for (let next = jobs.shift(); next !== undefined; next = jobs.shift()) await next()
          running = false
        })()
      })
    const session = sessionMiddleware({ secret })
    const server = createServer({ routes, apiRoutes, config: { mode: 'ssr' }, middleware: [(ctx) => queued(() => session(ctx))] })
    const answers = await Promise.all([1, 2, 3].map(() => server(new Request(`${ORIGIN}/api/me`))))
    expect(answers.map(caching)).toEqual([PRIVATE, PRIVATE, PRIVATE])
  })

  it('a middleware that throws', async () => {
    const res = await serverWith([reads, () => { throw new Error('boom') }])(new Request(`${ORIGIN}/`))
    expect([res.status, ...caching(res)]).toEqual([500, ...PRIVATE])
  })
})

describe('an action that read the session', () => {
  const act = (outcome: string, enhanced: boolean) => {
    _registerActionRoutes({ who: '/' })
    _defineActionWithId('who', ({ request }: ActionContext) => {
      const user = userOf(request)
      if (outcome === 'redirect') throw redirect('/')

      return outcome === 'fail' ? fail(422, { user }) : { user }
    })
    const headers: Record<string, string> = { origin: ORIGIN, 'content-type': enhanced ? 'application/json' : 'application/x-www-form-urlencoded' }
    if (enhanced) headers['x-zero-action'] = '1'

    return serverWith()(
      enhanced
        ? new Request(`${ORIGIN}/_zero/actions/who`, { method: 'POST', headers, body: '{}' })
        : new Request(`${ORIGIN}/?_action=who`, { method: 'POST', headers, body: '' }),
    )
  }

  it.each(['data', 'fail', 'redirect'])('called through JavaScript: %s', async (outcome) => {
    const res = await act(outcome, true)
    expect(res.headers.get('cache-control')).toMatch(/no-store/)
  })

  it('a form without JavaScript that redirects', async () => {
    const res = await act('redirect', false)
    expect([res.status, ...caching(res)]).toEqual([303, ...PRIVATE])
  })

  it.each([['data', 200], ['fail', 422]])('a form without JavaScript that shows its page again: %s', async (outcome, status) => {
    const res = await act(outcome as string, false)
    expect([res.status, res.headers.get('cache-control')]).toEqual([status, 'private, no-store'])
  })
})

describe('a gate reads the session, then a middleware sets public headers for every page', () => {
  const makesPublic: Middleware = (ctx) => {
    ctx.headers.set('cache-control', 'public, s-maxage=60')
    ctx.headers.set('cdn-cache-control', 'max-age=60')
  }

  const page = async (server: ReturnType<typeof serverWith>, cookie?: string) => {
    const { headers } = await server(new Request(`${ORIGIN}/`, { headers: cookie === undefined ? {} : { cookie } }))

    return [headers.get('cache-control'), headers.get('cdn-cache-control')]
  }

  it.each(['ssr', 'isr'] as const)('mode %s: no cache may share the page of a visitor whose session holds data', async (mode) => {
    const server = serverWith([reads, makesPublic], mode)
    const signIn = await server(new Request(`${ORIGIN}/api/write`, { method: 'POST' }))
    const cookie = signIn.headers.getSetCookie()[0]!.split(';')[0]!
    expect(await page(server, cookie)).toEqual(['private', null])
    // The page of everybody else is the same for all of them.
    expect(await page(server)).toEqual(['public, s-maxage=60', 'max-age=60'])
  })
})

describe('what stays as it is', () => {
  it('the value the framework would set, when the app set it', async () => {
    expect(caching(await serverWith()(new Request(`${ORIGIN}/api/same`, { method: 'POST' })))).toEqual(['private, no-cache', null])
  })

  it('an answer with a Cache-Control of its own', async () => {
    expect(caching(await serverWith()(new Request(`${ORIGIN}/api/public`)))).toEqual(['public, max-age=60', null])
  })

  it('an answer to a request that read no session', async () => {
    const server = serverWith()
    expect(caching(await server(new Request(`${ORIGIN}/api/plain`)))).toEqual([null, null])
    expect(caching(await server(new Request(`${ORIGIN}/`)))).toEqual(['private, no-cache', null])
  })
})

it('a visitor who sees a preview gets private answers from API routes too', async () => {
  const server = serverWith()
  const enter = await server(new Request(`${ORIGIN}/api/preview?token=${token}`))
  const cookie = enter.headers.getSetCookie()[0]!.split(';')[0]!
  expect(caching(await server(new Request(`${ORIGIN}/api/plain`, { headers: { cookie } })))).toEqual(PRIVATE)
})

it('a plain createHandler() answers the same way', async () => {
  const handler = createHandler({ App: Page, routes, middleware: [sessionMiddleware({ secret }), (ctx) => Response.json({ user: getSession(ctx).get('userId') ?? null })] })
  expect(caching(await handler(new Request(`${ORIGIN}/`)))).toEqual(PRIVATE)
})

it('a middleware that answers in front of stored pages', async () => {
  const answers: Middleware = (ctx) => new Response(`<p>${getSession(ctx).get('userId')}</p>`, { headers: { 'content-type': 'text/html' } })
  expect(caching(await serverWith([answers], 'isr')(new Request(`${ORIGIN}/`)))).toEqual(PRIVATE)
})

it('a page is stored, and one that read the session is not', async () => {
  const seen = async (server: ReturnType<typeof serverWith>) => {
    const res = await server(new Request(`${ORIGIN}/`))

    return [res.headers.get('x-isr-cache'), ...caching(res)]
  }
  const stored = serverWith([], 'isr')
  expect([await seen(stored), await seen(stored)]).toEqual([
    ['MISS', 'private, no-cache', null],
    ['HIT', 'private, no-cache', null],
  ])
  const own = serverWith([reads], 'isr')
  expect([await seen(own), await seen(own)]).toEqual([
    ['BYPASS', ...PRIVATE],
    ['BYPASS', ...PRIVATE],
  ])
})
