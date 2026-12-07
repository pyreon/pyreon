import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { createHandler } from '../handler'
import type { Middleware } from '../middleware'
import {
  applyResponseHooks,
  claimResponseHooks,
  onResponse,
  recordResponseError,
  type ResponseOutcome,
  withResponseHooks,
} from '../response-hooks'

// Response hooks (`@pyreon/server/internal`): a middleware registers a hook on
// its request and the OUTERMOST entry runs it on the final response. Before
// `createHandler` ran them, a hook-based middleware (zero's request logger,
// compression) did nothing under a plain `createHandler`: the logger logged
// no line at all.
describe('createHandler: response hooks', () => {
  const Home: ComponentFn = () => h('div', null, 'home')
  const Boom: ComponentFn = () => {
    throw new Error('render exploded')
  }
  const routes = [
    { path: '/', component: Home },
    { path: '/boom', component: Boom },
  ]
  const App: ComponentFn = () => h(RouterView, null)

  let errorSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => errorSpy.mockRestore())

  const observing = (seen: Array<{ status: number; outcome: ResponseOutcome | undefined }>): Middleware =>
    (ctx) => {
      onResponse(ctx, (response, _req, outcome) => {
        seen.push({ status: response.status, outcome })
        const headers = new Headers(response.headers)
        headers.set('x-hooked', '1')

        return new Response(response.body, { status: response.status, headers })
      })
    }

  test('runs the hooks on every response it answers, with the failure that produced a 500', async () => {
    const seen: Array<{ status: number; outcome: ResponseOutcome | undefined }> = []
    const handler = createHandler({
      App,
      routes,
      middleware: [
        observing(seen),
        (ctx) => {
          if (ctx.url.pathname === '/mw') throw new Error('mw down')
          if (ctx.url.pathname === '/api') return new Response('api', { status: 201 })
          if (ctx.url.pathname === '/handled') {
            ctx.reportError?.(new Error('handled'), 'reported')
            return new Response('ok')
          }

          return undefined
        },
      ],
    })
    const page = await handler(new Request('http://x/'))
    expect(page.headers.get('x-hooked')).toBe('1')
    expect(await page.text()).toContain('home')
    expect((await handler(new Request('http://x/api'))).headers.get('x-hooked')).toBe('1')
    await handler(new Request('http://x/mw'))
    await handler(new Request('http://x/boom'))
    await handler(new Request('http://x/handled'))
    expect(seen.map((s) => s.status)).toEqual([200, 201, 500, 500, 200])
    expect(seen[0]?.outcome).toBeUndefined()
    expect(String(seen[2]?.outcome?.error)).toContain('mw down')
    expect(String(seen[3]?.outcome?.error)).toContain('render exploded')
    expect(seen[4]?.outcome?.error).toBeUndefined()
    expect(String(seen[4]?.outcome?.reported)).toContain('handled')
  })

  test('stream mode: the hook sees the streamed response without reading it', async () => {
    const seen: Array<{ status: number; outcome: ResponseOutcome | undefined }> = []
    const handler = createHandler({ App, routes, mode: 'stream', middleware: [observing(seen)] })
    const res = await handler(new Request('http://x/'))
    expect(seen).toHaveLength(1)
    expect(res.headers.get('x-hooked')).toBe('1')
    expect(await res.text()).toContain('home')
  })

  test('a request an outer entry claimed: the inner handler leaves the hooks to it (they run once, outside)', async () => {
    const order: string[] = []
    const inner = createHandler({
      App,
      routes,
      middleware: [
        (ctx) => {
          onResponse(ctx, (response) => {
            order.push(`hook:${response.headers.get('x-outer') ?? 'inner'}`)
            return response
          })
        },
      ],
    })
    const outer = withResponseHooks(async (req) => {
      const res = await inner(req)
      const headers = new Headers(res.headers)
      headers.set('x-outer', 'outer')
      order.push('outer-transform')

      return new Response(res.body, { status: res.status, headers })
    })
    await (await outer(new Request('http://x/'))).text()
    expect(order).toEqual(['outer-transform', 'hook:outer'])
  })

  test('a handler that rejects still runs the hooks on a stand-in 500, then rethrows', async () => {
    const seen: ResponseOutcome[] = []
    const failure = new Error('adapter level')
    const wrapped = withResponseHooks(async (req) => {
      onResponse({ req }, (response, _r, outcome) => {
        seen.push({ ...outcome, reported: response.status })
        return response
      })
      throw failure
    })
    await expect(wrapped(new Request('http://x/'))).rejects.toBe(failure)
    expect(seen).toEqual([{ error: failure, reported: 500 }])
  })

  test('nothing is recorded for a request without hooks; a claimed request is claimed once', async () => {
    const req = new Request('http://x/')
    recordResponseError(req, new Error('ignored'))
    let outcome: ResponseOutcome | undefined = { error: 'sentinel' }
    onResponse({ req }, (response, _r, o) => {
      outcome = o
      return response
    })
    await applyResponseHooks(req, new Response('x'))
    expect(outcome).toBeUndefined()
    expect(claimResponseHooks(req)).toBe(true)
    expect(claimResponseHooks(req)).toBe(false)
  })

  test('a hook that throws before reading the body is skipped; after reading it, the request gets a 500', async () => {
    const skipReq = new Request('http://x/a')
    onResponse({ req: skipReq }, () => {
      throw new Error('early')
    })
    expect((await applyResponseHooks(skipReq, new Response('kept'))).status).toBe(200)

    const readReq = new Request('http://x/b')
    onResponse({ req: readReq }, async (response) => {
      await response.text()
      throw new Error('late')
    })
    expect((await applyResponseHooks(readReq, new Response('lost'))).status).toBe(500)
    expect(errorSpy).toHaveBeenCalledTimes(2)
  })
})
