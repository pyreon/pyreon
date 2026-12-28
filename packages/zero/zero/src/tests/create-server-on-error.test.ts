import type { ServerErrorInfo } from '@pyreon/server'
import { createHandler, wrapServer } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _defineActionWithId, _resetActions } from '../internal'
import { createServer } from '../entry-server'
import { createISRHandler } from '../isr'
import { zeroServerParts } from '../server-parts'

// `createServer({ onError })` reaches every server error site zero owns:
// API routes / middleware, the SSR render, and server actions — which catch
// their own errors, so without the forwarding in `runActionHandler` the hook
// never saw a failed action.
describe('createServer — onError', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    errorSpy.mockRestore()
    _resetActions()
  })

  const home = () => 'home' as unknown as ReturnType<typeof import('@pyreon/core').h>

  function server(seen: Array<{ error: unknown; info: ServerErrorInfo }>) {
    return createServer({
      routes: [
        { path: '/', component: home },
      ],
      config: { mode: 'ssr', ssr: { mode: 'string' } },
      apiRoutes: [
        {
          pattern: '/api/fail',
          module: {
            GET: () => {
              throw new Error('api failed')
            },
          },
        },
      ],
      onError: (error, info) => void seen.push({ error, info }),
    })
  }

  it('reports a throwing server action with phase "action"', async () => {
    const seen: Array<{ error: unknown; info: ServerErrorInfo }> = []
    const handler = server(seen)
    _defineActionWithId('action_boom', async () => {
      throw new Error('action failed')
    })
    const res = await handler(
      new Request('http://localhost/_zero/actions/action_boom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
    )
    expect(res.status).toBe(500)
    expect(seen.map((s) => [s.info.phase, (s.error as Error).message])).toEqual([['action', 'action failed']])
  })

  it('reports a throwing API route with phase "middleware"', async () => {
    const seen: Array<{ error: unknown; info: ServerErrorInfo }> = []
    const res = await server(seen)(new Request('http://localhost/api/fail'))
    expect(res.status).toBe(500)
    expect(seen.map((s) => [s.info.phase, (s.error as Error).message])).toEqual([['middleware', 'api failed']])
  })

  it('every kind of server hands on who hears of an error that belongs to no request', () => {
    const seen: Array<{ error: unknown; info: ServerErrorInfo }> = []
    const page = createHandler({ App: home, routes: [{ path: '/', component: home }], onError: (error, info) => void seen.push({ error, info }) })
    const own = server(seen)
    const failure = new Error('not saved')
    for (const each of [own, wrapServer(own, own), createISRHandler(page, { revalidate: 60 })]) zeroServerParts(each)?.unhandled?.(failure)
    expect(seen).toEqual(Array.from({ length: 3 }, () => ({ error: failure, info: { phase: 'unhandled' } })))
  })

  it('does not report a successful request', async () => {
    const seen: Array<{ error: unknown; info: ServerErrorInfo }> = []
    const res = await server(seen)(new Request('http://localhost/'))
    expect(res.status).toBe(200)
    expect(seen).toEqual([])
  })
})

describe('createServer — onError behind a cache (#5067 review)', () => {
  afterEach(() => _resetActions())

  const home = () => 'home' as unknown as ReturnType<typeof import('@pyreon/core').h>
  type Seen = Array<{ error: unknown; info: ServerErrorInfo }>
  const make = (seen: Seen, mode: 'ssr' | 'isr') =>
    createServer({
      routes: [{ path: '/', component: home }],
      config: mode === 'isr' ? { mode: 'isr', isr: { revalidate: 60 } } : { mode: 'ssr', ssr: { mode: 'string' } },
      apiRoutes: [{ pattern: '/api/fail', module: { GET: () => { throw new Error('api failed') } } }],
      middleware: [(ctx) => {
        if (ctx.req.headers.get('x-break')) throw new Error('page middleware failed')
      }],
      onError: (error, info) => void seen.push({ error, info }),
    })

  it.each([
    ["mode: 'isr'", (seen: Seen) => make(seen, 'isr')],
    ["mode: 'isr' in wrapServer", (seen: Seen) => {
      const server = make(seen, 'isr')

      return wrapServer(server, (req) => server(req))
    }],
  ])('%s: an API route, an action and a page middleware failure all reach onError; an endpoint is never cached', async (_label, build) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const seen: Seen = []
      const handler = build(seen)
      _defineActionWithId('action_behind_cache', async () => {
        throw new Error('action failed')
      })
      expect((await handler(new Request('http://localhost/api/fail'))).status).toBe(500)
      const api2 = await handler(new Request('http://localhost/api/fail'))
      expect([api2.status, api2.headers.get('x-isr-cache')]).toEqual([500, null])
      const action = await handler(
        new Request('http://localhost/_zero/actions/action_behind_cache', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }),
      )
      expect(action.status).toBe(500)
      expect((await handler(new Request('http://localhost/', { headers: { 'x-break': '1' } }))).status).toBe(500)
      expect(seen.map((s) => [s.info.phase, (s.error as Error).message])).toEqual([
        ['middleware', 'api failed'],
        ['middleware', 'api failed'],
        ['action', 'action failed'],
        ['middleware', 'page middleware failed'],
      ])
    } finally {
      error.mockRestore()
    }
  })
})
