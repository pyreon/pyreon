// @vitest-environment node
/**
 * What a middleware returns, on every path of a zero app: the app's own and a
 * route's middleware, in front of a page, its data, an API route, an action
 * and the ISR cache, in `createServer` and in the pipeline `zero dev` runs.
 * The rule itself (which value means what): `@pyreon/server`'s
 * `middleware-answer.test.ts`.
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { _resetMiddlewareAnswerLog } from '@pyreon/server/internal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiRouteEntry } from '../api-routes'
import { createServer, type CreateServerOptions } from '../entry-server'
import { _defineActionWithId, _resetActions } from '../internal'
import { compose } from '../middleware'
import { createRequestPipeline, runRequestPipeline } from '../pipeline'
import { rateLimitMiddleware } from '../rate-limit'
import { createTestApiServer, createTestContext, testMiddleware } from '../testing'

const returning = (value: unknown, name = 'gate'): Middleware =>
  Object.defineProperty((async () => value) as unknown as Middleware, 'name', { value: name })

let renders = 0

const routes: RouteRecord[] = [
  {
    path: '/orders',
    component: () => h('p', null, `the page, render ${++renders}`),
    serverLoader: async () => ({ total: 'the data' }),
  },
]

const api = vi.fn(() => new Response('the api'))
const apiRoutes: ApiRouteEntry[] = [{ pattern: '/api/orders', module: { GET: api } }]
const action = vi.fn(async () => 'the action')

const error = vi.spyOn(console, 'error')
const warn = vi.spyOn(console, 'warn')

beforeEach(() => {
  _resetMiddlewareAnswerLog()
  renders = 0
  api.mockClear()
  action.mockClear()
  error.mockReset().mockImplementation(() => {})
  warn.mockReset().mockImplementation(() => {})
  _defineActionWithId('action_orders', action)
})

afterEach(() => {
  vi.unstubAllEnvs()
  _resetActions()
})

const paths: [what: string, url: string, init?: RequestInit][] = [
  ['a page', '/orders'],
  ['a page that matches no route', '/none'],
  ['a data request', '/_pyreon/data?path=/orders'],
  ['an API route', '/api/orders'],
  ['an action', '/_zero/actions/action_orders', { method: 'POST', body: 'null', headers: { 'content-type': 'application/json' } }],
  ['a page form post', '/orders?_action=action_orders', { method: 'POST', body: new URLSearchParams(), headers: { origin: 'http://a.test' } }],
]

/** What a package such as undici exports has the standard's tag. */
const packageResponse = { [Symbol.toStringTag]: 'Response', status: 401 }

/** Refused, with one line in the log per middleware. */
const wrong: [type: string, value: unknown][] = [
  ['a Response that is not the global one', packageResponse],
  ['false', false],
  ['a string', '/login?private-value'],
  ['an object', { redirect: '/private-value' }],
  ['an object', { status: 403, email: 'private-value' }],
  ['an Error', new Error('private-value')],
  ['an array', [new Response('private-value')]],
]

const send = (options: Partial<CreateServerOptions>, url: string, init?: RequestInit): Promise<Response> =>
  createServer({ routes, apiRoutes, ...options })(new Request(`http://a.test${url}`, init))

describe.each(paths)('in front of %s', (_what, url, init) => {
  it.each(wrong)('app middleware returning %s refuses every request, with one line and nothing of it for the visitor', async (type, value) => {
    vi.stubEnv('NODE_ENV', 'production')
    const server = createServer({ routes, apiRoutes, middleware: [returning(value)] })
    for (let i = 0; i < 2; i++) {
      const res = await server(new Request(`http://a.test${url}`, init))
      expect([res.status, await res.text()]).toEqual([500, 'Internal Server Error'])
    }
    expect([renders, api.mock.calls.length, action.mock.calls.length]).toEqual([0, 0, 0])
    const lines = error.mock.calls.map((c) => c.join(' '))
    expect(lines).toEqual([expect.stringMatching(new RegExp(`^\\[Pyreon\\] Middleware "gate" returned ${type}, .*so the request was refused with a 500\\.`))])
    expect(lines[0]).not.toMatch(/private-value|orders|none/)
  })

  it.each([undefined, null])('app middleware returning %s continues', async (value) => {
    const plain = await send({ middleware: [] }, url, init)
    expect((await send({ middleware: [returning(value)] }, url, init)).status).toBe(plain.status)
    expect([error.mock.calls, warn.mock.calls]).toEqual([[], []])
  })
})

describe('route middleware', () => {
  const guarded = (...middleware: Middleware[]): Partial<CreateServerOptions> => ({ routeMiddleware: [{ pattern: '/orders', middleware }] })

  it.each(wrong)('returning %s refuses the page and its data, and names the route', async (type, value) => {
    for (const url of ['/orders', '/_pyreon/data?path=/orders']) {
      error.mockClear()
      const res = await send(guarded(returning(value, 'middleware')), url)
      expect(res.status).toBe(500)
      expect(await res.text()).not.toMatch(/the (page|data)/)
      expect(error.mock.calls.map((c) => c.join(' '))).toEqual([
        expect.stringContaining(`[Pyreon] Middleware "middleware" of route "/orders" returned ${type}, `),
      ])
    }
  })

  it('inside compose is named by its route, once for each route', async () => {
    const gate = () => compose(returning(false))
    const server = createServer({
      routes: ['/a', '/b'].map((path) => ({ path, component: () => null })),
      routeMiddleware: [
        { pattern: '/a', middleware: [gate()] },
        // Built for every request.
        { pattern: '/b', middleware: [(ctx) => gate()(ctx)] },
      ],
    })
    for (let i = 0; i < 30; i++) for (const path of ['/a', '/b']) expect((await server(new Request(`http://a.test${path}`))).status).toBe(500)
    expect(error.mock.calls.map((c) => c.join(' '))).toEqual(
      ['/a', '/b'].map((path) => expect.stringContaining(`[Pyreon] Middleware "gate" of route "${path}" returned false, which`)),
    )
  })

  it('returning nothing continues with the NEXT route middleware, and no other value does', async () => {
    const next = vi.fn(() => new Response('next', { status: 401 }))
    for (const value of [undefined, null]) {
      const res = await send(guarded(returning(value), next), '/orders')
      expect([res.status, await res.text()]).toEqual([401, 'next'])
    }
    expect(next).toHaveBeenCalledTimes(2)
    for (const [, value] of wrong) expect((await send(guarded(returning(value), next), '/orders')).status).toBe(500)
    expect(next).toHaveBeenCalledTimes(2)
  })
})

describe('the ISR cache', () => {
  const isr = (middleware: Middleware[], revalidate = 60) =>
    createServer({ routes, config: { mode: 'isr', isr: { revalidate } }, middleware })
  const get = async (server: ReturnType<typeof isr>) => {
    const res = await server(new Request('http://a.test/orders'))
    return [res.status, res.headers.get('x-isr-cache'), /render \d+/.exec(await res.text())?.[0]]
  }

  it.each(wrong)('never stores a request refused for %s, and never answers one from the cache', async (_type, refused) => {
    let value: unknown = refused
    const server = isr([(() => value) as unknown as Middleware])
    expect(await get(server)).toEqual([500, null, undefined])
    value = undefined
    expect(await get(server)).toEqual([200, 'MISS', 'render 1'])
    expect(await get(server)).toEqual([200, 'HIT', 'render 1'])
    value = refused
    expect(await get(server)).toEqual([500, null, undefined])
  })

  it('keeps the stored page when a background render is refused', async () => {
    // The visitor's own run passes; the background render's run does not.
    let runs = 0
    let refuseAfter = Number.POSITIVE_INFINITY
    const server = isr([(() => (++runs > refuseAfter ? packageResponse : undefined)) as unknown as Middleware], 0.05)
    expect(await get(server)).toEqual([200, 'MISS', 'render 1'])
    await new Promise((r) => setTimeout(r, 80))
    refuseAfter = runs + 1
    expect(await get(server)).toEqual([200, 'STALE', 'render 1'])
    await vi.waitFor(() => expect(error.mock.calls.flat().join(' ')).toContain('returned a Response that is not the global one, so the request was refused'))
    refuseAfter = Number.POSITIVE_INFINITY
    expect((await get(server))[2]).toBe('render 1')
    expect(renders).toBeLessThanOrEqual(2)
  })
})

describe('an API route handler', () => {
  it.each(wrong)('returning %s is refused, and named by its route', async (type, value) => {
    const handler = (() => value) as unknown as () => Response
    const res = await send({ apiRoutes: [{ pattern: '/api/orders/:id', module: { GET: handler } }] }, '/api/orders/visitor-id')
    expect(res.status).toBe(500)
    expect(error.mock.calls.map((c) => c.join(' '))).toEqual([
      expect.stringContaining(`[Pyreon] The GET handler of API route "/api/orders/:id" returned ${type}, `),
    ])
    await expect(createTestApiServer([{ pattern: '/x', module: { GET: handler } }]).request('/x')).rejects.toThrow('The GET handler of API route "/x"')
  })
})

describe('onLimit of rateLimitMiddleware', () => {
  const DEFAULT = [429, '{"error":"Too many requests"}']
  const over = async (onLimit: () => unknown): Promise<Response> => {
    const server = createServer({ routes, middleware: [rateLimitMiddleware({ max: 1, key: () => 'k', onLimit: onLimit as () => Response })] })
    await server(new Request('http://a.test/orders'))
    return server(new Request('http://a.test/orders'))
  }

  it.each([
    ['sync', (v: unknown) => v],
    ['async', async (v: unknown) => v],
    // oxlint-disable-next-line unicorn/no-thenable
    ['a promise of another library', (v: unknown) => ({ then: (done: (v: unknown) => void) => done(v) })],
  ] as const)('gives its Response, and the default 429 when it returns none (%s)', async (_kind, give) => {
    const read = async (value: unknown) => {
      const res = await over(() => give(value))

      return [res.status, await res.text()]
    }
    expect(await read(new Response('slow down', { status: 420 }))).toEqual([420, 'slow down'])
    for (const nothing of [undefined, null]) expect(await read(nothing)).toEqual(DEFAULT)
    expect([error.mock.calls, warn.mock.calls]).toEqual([[], []])
    for (const [type, value] of wrong) {
      error.mockClear()
      expect([type, ...(await read(value))]).toEqual([type, ...DEFAULT])
      const line = `[Pyreon] The \`onLimit\` of a rateLimitMiddleware returned ${type}, so the request got the default 429.`
      expect(error.mock.calls.map((c) => c.join(' '))).toEqual([expect.stringContaining(line)])
      expect(error.mock.calls.join(' ')).not.toContain('private-value')
    }
    expect(renders).toBe(3 + wrong.length)
  })

  it('gives its Response at once, for an app that calls the middleware itself', () => {
    const answer = new Response('slow down', { status: 429 })
    expect(rateLimitMiddleware({ max: 0, key: () => 'k', onLimit: () => answer })(createTestContext('/orders'))).toBe(answer)
  })
})

describe('helpers that run a middleware', () => {
  it('compose stops at a refusal and continues past nothing', async () => {
    const last = vi.fn(() => new Response('last'))
    for (const [type, value] of wrong) {
      await expect(compose(returning(value, 'inner'), last)(createTestContext('/'))).rejects.toThrow(`Middleware "inner" returned ${type}`)
    }
    expect(last).not.toHaveBeenCalled()
    for (const value of [undefined, null]) expect(await compose(returning(value), last)(createTestContext('/'))).toBeInstanceOf(Response)
  })

  it('testMiddleware rejects as the server refuses', async () => {
    for (const [type, value] of wrong) await expect(testMiddleware(returning(value), '/')).rejects.toThrow(`Middleware "gate" returned ${type}`)
    for (const value of [undefined, null]) expect((await testMiddleware(returning(value), '/')).response).toBeUndefined()
  })

  it.each(wrong)("the dev server's pipeline rejects for %s, which dev answers with its error page", async (_type, value) => {
    const pipeline = createRequestPipeline({ routes, config: {}, middleware: [returning(value)] })
    await expect(runRequestPipeline(pipeline, createTestContext('/orders'))).rejects.toThrow('[Pyreon] Middleware "gate" returned')
  })
})
