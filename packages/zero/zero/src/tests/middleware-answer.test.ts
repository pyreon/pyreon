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
  _resetActions()
})

const paths: [what: string, url: string, init?: RequestInit][] = [
  ['a page', '/orders'],
  ['a page that matches no route', '/none'],
  ['a data request', '/_pyreon/data?path=/orders'],
  ['an API route', '/api/orders'],
  ['an action', '/_zero/actions/action_orders', { method: 'POST', body: 'null', headers: { 'content-type': 'application/json' } }],
  ['a page form post', '/orders?_action=action_orders', { method: 'POST', body: new URLSearchParams() }],
]

/** Refused: what a package such as undici exports has the standard's tag. */
const packageResponse = { [Symbol.toStringTag]: 'Response', status: 401 }
const wrong: [type: string, value: unknown][] = [['a Response that is not the global one', packageResponse]]

/** Continues, with one line in the log per middleware. */
const noAnswer: [type: string, value: unknown][] = [
  ['false', false],
  ['a string', '/login?private-value'],
  ['an object with a `redirect`', { redirect: '/private-value' }],
]

const send = (options: Partial<CreateServerOptions>, url: string, init?: RequestInit): Promise<Response> =>
  createServer({ routes, apiRoutes, ...options })(new Request(`http://a.test${url}`, init))

describe.each(paths)('in front of %s', (_what, url, init) => {
  it.each(wrong)('app middleware returning %s refuses the request', async (type, value) => {
    const res = await send({ middleware: [returning(value)] }, url, init)
    expect(res.status).toBe(500)
    expect(await res.text()).not.toMatch(/the (page|data|api|action)/)
    expect([renders, api.mock.calls.length, action.mock.calls.length]).toEqual([0, 0, 0])
    expect(error).toHaveBeenCalledTimes(1)
    const line = error.mock.calls[0]!.join(' ')
    expect(line).toContain(`[Pyreon] Middleware "gate" returned ${type}, so the request was refused`)
    expect(line).not.toMatch(/private-value|orders|none/)
  })

  it.each(noAnswer)('app middleware returning %s continues, with one line for all requests', async (type, value) => {
    const plain = await send({ middleware: [] }, url, init)
    const server = createServer({ routes, apiRoutes, middleware: [returning(value)] })
    for (let i = 0; i < 2; i++) expect((await server(new Request(`http://a.test${url}`, init))).status).toBe(plain.status)
    expect(error).not.toHaveBeenCalled()
    expect(warn.mock.calls.map((c) => c.join(' '))).toEqual([
      expect.stringContaining(`[Pyreon] Middleware "gate" returned ${type}, which is not an answer`),
    ])
    expect(warn.mock.calls.flat().join(' ')).not.toMatch(/private-value|orders|none/)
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
        expect.stringContaining(`[Pyreon] Middleware "middleware" of route "/orders" returned ${type}, so`),
      ])
    }
  })

  it.each([...noAnswer, ['an object', { id: 1 }]])('returning %s continues with the NEXT route middleware', async (type, value) => {
    const res = await send(guarded(returning(value), returning(new Response('next', { status: 401 }))), '/orders')
    expect([res.status, await res.text()]).toEqual([401, 'next'])
    expect(warn.mock.calls.map((c) => c.join(' '))).toEqual([expect.stringContaining(`"gate" of route "/orders" returned ${type}, which`)])
  })
})

describe('the ISR cache', () => {
  const isr = (middleware: Middleware[], revalidate = 60) =>
    createServer({ routes, config: { mode: 'isr', isr: { revalidate } }, middleware })
  const get = async (server: ReturnType<typeof isr>) => {
    const res = await server(new Request('http://a.test/orders'))
    return [res.status, res.headers.get('x-isr-cache'), /render \d+/.exec(await res.text())?.[0]]
  }

  it('never stores a refused request, and never answers one from the cache', async () => {
    let value: unknown = packageResponse
    const server = isr([(() => value) as unknown as Middleware])
    expect(await get(server)).toEqual([500, null, undefined])
    value = undefined
    expect(await get(server)).toEqual([200, 'MISS', 'render 1'])
    expect(await get(server)).toEqual([200, 'HIT', 'render 1'])
    value = packageResponse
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
      expect.stringContaining(`[Pyreon] The GET handler of API route "/api/orders/:id" returned ${type}, so`),
    ])
    await expect(createTestApiServer([{ pattern: '/x', module: { GET: handler } }]).request('/x')).rejects.toThrow('The GET handler of API route "/x"')
  })
})

describe('onLimit of rateLimitMiddleware', () => {
  const over = async (onLimit: () => unknown): Promise<Response> => {
    const server = createServer({ routes, middleware: [rateLimitMiddleware({ max: 1, keyFn: () => 'k', onLimit: onLimit as () => Response })] })
    await server(new Request('http://a.test/orders'))
    return server(new Request('http://a.test/orders'))
  }

  it.each([
    ['sync', (v: unknown) => v],
    ['async', async (v: unknown) => v],
    // oxlint-disable-next-line unicorn/no-thenable
    ['a promise of another library', (v: unknown) => ({ then: (done: (v: unknown) => void) => done(v) })],
  ] as const)('is read as a middleware is, and named (%s)', async (_kind, give) => {
    expect(await (await over(() => give(new Response('slow down', { status: 429 })))).text()).toBe('slow down')
    expect([error.mock.calls, warn.mock.calls]).toEqual([[], []])
    expect((await over(() => give('Too many'))).status).toBe(200)
    expect(warn.mock.calls.map((c) => c.join(' '))).toEqual([expect.stringMatching(/^\[Pyreon\] The `onLimit` of a rateLimitMiddleware returned a string, which/)])
    expect((await over(() => give(packageResponse))).status).toBe(500)
    expect(error.mock.calls[0]!.join(' ')).toMatch(/^\[Pyreon\] The `onLimit` of a rateLimitMiddleware returned a Response that is not the global one, so/)
  })

  it('gives its Response at once, for an app that calls the middleware itself', () => {
    const answer = new Response('slow down', { status: 429 })
    expect(rateLimitMiddleware({ max: 0, keyFn: () => 'k', onLimit: () => answer })(createTestContext('/orders'))).toBe(answer)
  })
})

describe('helpers that run a middleware', () => {
  it('compose stops at a refusal and continues past any other value', async () => {
    const last = vi.fn(() => new Response('last'))
    await expect(compose(returning(packageResponse, 'inner'), last)(createTestContext('/'))).rejects.toThrow('Middleware "inner" returned a Response')
    expect(last).not.toHaveBeenCalled()
    for (const value of [{ id: 1 }, false, '/login', { redirect: '/login' }]) {
      expect(await compose(returning(value), last)(createTestContext('/'))).toBeInstanceOf(Response)
    }
  })

  it('testMiddleware rejects as the server refuses', async () => {
    await expect(testMiddleware(returning(packageResponse), '/')).rejects.toThrow('Middleware "gate" returned a Response')
    for (const value of [undefined, false, '/login']) expect((await testMiddleware(returning(value), '/')).response).toBeUndefined()
  })

  it.each(wrong)("the dev server's pipeline rejects for %s, which dev answers with its error page", async (_type, value) => {
    const pipeline = createRequestPipeline({ routes, config: {}, middleware: [returning(value)] })
    await expect(runRequestPipeline(pipeline, createTestContext('/orders'))).rejects.toThrow('[Pyreon] Middleware "gate" returned')
  })
})
