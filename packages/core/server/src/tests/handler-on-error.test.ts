import type { ComponentFn } from '@pyreon/core'
import { ErrorBoundary, h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { redirect, RouterView } from '@pyreon/router'
import { createHandler, type HandlerOptions } from '../handler'
import type { ServerErrorInfo } from '../middleware'
import { _serverParts, wrapServer } from '../server-parts'

const REPORTED: unique symbol = Symbol.for('pyreon.reportedErrors') as never

// `createHandler({ onError })` — the one place an app can forward server
// errors to Sentry / OpenTelemetry. Before it, every server error went only to
// `console.error`, so there was nothing to plug a reporter into.
describe('createHandler — onError', () => {
  const Home: ComponentFn = () => h('div', null, 'home')
  const Boom: ComponentFn = () => {
    throw new Error('render exploded')
  }
  const routes = [
    { path: '/', component: Home },
    { path: '/boom', component: Boom },
  ]
  const App: ComponentFn = () => h(RouterView, null)
  let failure: Error
  const fail = (): never => {
    throw failure
  }

  const isNoted = (error: Error): boolean =>
    (globalThis as { [REPORTED]?: WeakSet<Error> })[REPORTED]?.has(error) === true

  let errorSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => errorSpy.mockRestore())

  const collect = () => {
    const seen: Array<{ error: unknown; info: ServerErrorInfo }> = []
    return { seen, onError: (error: unknown, info: ServerErrorInfo) => void seen.push({ error, info }) }
  }

  test('a throwing middleware is reported with phase "middleware" and the request', async () => {
    const { seen, onError } = collect()
    const failure = new Error('db down')
    const handler = createHandler({
      App,
      routes,
      onError,
      middleware: [
        () => {
          throw failure
        },
      ],
    })
    const req = new Request('http://localhost/api/x')
    const res = await handler(req)
    expect(res.status).toBe(500)
    expect(await res.text()).toBe('Internal Server Error')
    expect(seen).toHaveLength(1)
    expect(seen[0]!.error).toBe(failure)
    expect(seen[0]!.info.phase).toBe('middleware')
    expect(seen[0]!.info.request).toBe(req)
  })

  test('a failed string-mode render is reported with phase "render"', async () => {
    const { seen, onError } = collect()
    const handler = createHandler({ App, routes, onError })
    const res = await handler(new Request('http://localhost/boom'))
    expect(res.status).toBe(500)
    expect(seen.map((s) => s.info.phase)).toEqual(['render'])
    expect((seen[0]!.error as Error).message).toBe('render exploded')
  })

  test('a failed stream-mode render (before the shell) is reported with phase "render"', async () => {
    const { seen, onError } = collect()
    const handler = createHandler({
      App,
      routes: [{ path: '/', component: Home, loader: () => Promise.reject(new Error('loader exploded')) }],
      mode: 'stream',
      onError,
    })
    const res = await handler(new Request('http://localhost/'))
    expect(res.status).toBe(500)
    expect(seen.map((s) => [s.info.phase, (s.error as Error).message])).toEqual([['render', 'loader exploded']])
  })

  test('a middleware can report an error it handled itself via ctx.reportError', async () => {
    const { seen, onError } = collect()
    const handled = new Error('upstream 503')
    const handler = createHandler({
      App,
      routes,
      onError,
      middleware: [
        (ctx) => {
          ctx.reportError?.(handled, 'reported')
          return new Response('busy', { status: 503 })
        },
      ],
    })
    const res = await handler(new Request('http://localhost/'))
    expect(res.status).toBe(503)
    expect(seen).toEqual([{ error: handled, info: expect.objectContaining({ phase: 'reported' }) }])
  })

  test('redirects and successful renders never reach onError', async () => {
    const { seen, onError } = collect()
    const handler = createHandler({
      App,
      routes: [
        { path: '/', component: Home },
        { path: '/old', component: Home, beforeEnter: () => redirect('/') },
      ],
      onError,
    })
    expect((await handler(new Request('http://localhost/'))).status).toBe(200)
    await handler(new Request('http://localhost/old'))
    expect(seen).toEqual([])
  })

  test('a throwing or rejecting hook is caught and never changes the response', async () => {
    const throwing = createHandler({
      App,
      routes,
      onError: () => {
        throw new Error('hook broke')
      },
    })
    expect((await throwing(new Request('http://localhost/boom'))).status).toBe(500)

    const rejecting = createHandler({ App, routes, onError: () => Promise.reject(new Error('async hook broke')) })
    expect((await rejecting(new Request('http://localhost/boom'))).status).toBe(500)
    await new Promise((r) => setTimeout(r, 0))
    const logged: string[] = errorSpy.mock.calls.map((c: unknown[]) => String(c[0]))
    expect(logged.filter((m) => m.includes('onError hook itself failed'))).toHaveLength(2)
  })

  test('without onError the handler behaves as before (console line only)', async () => {
    const handler = createHandler({ App, routes })
    expect((await handler(new Request('http://localhost/boom'))).status).toBe(500)
    expect(errorSpy).toHaveBeenCalled()
  })

  // The stream's head goes out with the first chunk, after the headers: a head
  // that cannot be serialized there (a throwing `titleTemplate`) is left out,
  // and reported once with phase "stream", not as a caught render error.
  test('a streamed head that cannot be serialized is reported with phase "stream"', async () => {
    const { seen, onError } = collect()
    const headFailure = new Error('template exploded')
    const Titled: ComponentFn = () => {
      useHead({
        title: 'T',
        titleTemplate: () => {
          throw headFailure
        },
      })

      return h('p', null, 'titled')
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Titled }], mode: 'stream', onError })
    const res = await handler(new Request('http://localhost/'))
    const html = await res.text()
    expect(res.status).toBe(200)
    expect(html).toContain('<p>titled</p>')
    expect(html).not.toContain('<title>')
    expect(seen).toEqual([{ error: headFailure, info: expect.objectContaining({ phase: 'stream' }) }])
  })

  test('without onError, the same streamed head is only logged', async () => {
    const Titled: ComponentFn = () => {
      useHead({
        title: 'T',
        titleTemplate: () => {
          throw new Error('template exploded')
        },
      })

      return h('p', null, 'titled')
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Titled }], mode: 'stream' })
    const res = await handler(new Request('http://localhost/'))
    expect(await res.text()).toContain('<p>titled</p>')
    expect(errorSpy.mock.calls.some((args: unknown[]) => String(args[1]).includes('useHead() could not be serialized'))).toBe(true)
  })

  // The servers that zero writes look there before they report an error in a promise that nothing waits for:
  // the same error can be in the log for its request already.
  test.each<[from: string, page: ComponentFn, options: Partial<HandlerOptions>]>([
    ['a middleware', Home, { middleware: [() => fail()] }],
    ['ctx.reportError, with an onError', Home, { onError: () => {}, middleware: [(ctx) => ctx.reportError?.(failure, 'reported')] }],
    ['a render', () => fail(), {}],
    ['a streamed render', () => fail(), { mode: 'stream' }],
    ['a component that a boundary replaces', () => h(ErrorBoundary, { fallback: () => 'instead' }, h(() => fail(), null)), {}],
    ['a streamed head', () => (useHead({ title: 'T', titleTemplate: () => fail() }), 'page'), { mode: 'stream' }],
  ])('an error that is in the log or that onError got is noted: %s', async (_, page, options) => {
    failure = new Error('noted')
    const handler = createHandler({ App, routes: [{ path: '/', component: page }], ...options })
    await (await handler(new Request('http://localhost/'))).text()
    expect(isNoted(failure)).toBe(true)
  })

  test('ctx.reportError without an onError: nobody has the error, so it is not noted', async () => {
    failure = new Error('nobody has it')
    const handler = createHandler({ App, routes, middleware: [(ctx) => ctx.reportError?.(failure, 'reported')] })
    expect((await handler(new Request('http://localhost/'))).status).toBe(200)
    expect(errorSpy).not.toHaveBeenCalled()
    expect(isNoted(failure)).toBe(false)
  })

  test('an error that belongs to no request is reported with phase "unhandled"', async () => {
    const { seen, onError } = collect()
    const failure = new Error('not saved')
    const handler = createHandler({ App, routes, onError })
    // A function around the server hands it on.
    _serverParts(wrapServer(handler, handler))?.unhandled?.(failure)
    expect(seen).toEqual([{ error: failure, info: { phase: 'unhandled' } }])

    const failing = createHandler({ App, routes, onError: async () => { throw new Error('hook') } })
    _serverParts(failing)?.unhandled?.(failure)
    await Promise.resolve()
    expect(errorSpy).toHaveBeenCalledWith('[Pyreon] The onError hook itself failed:', new Error('hook'))
    expect(_serverParts(createHandler({ App, routes }))).not.toHaveProperty('unhandled')
  })
})
