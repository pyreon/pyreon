// @vitest-environment node
/**
 * What a middleware returns, through the real `createHandler` and `prerender`:
 * a `Response` answers, nothing continues, any other value refuses the request
 * and is logged once per middleware and type.
 */
import { h } from '@pyreon/core'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _runMiddleware } from '../canonical-path'
import { createHandler } from '../handler'
import type { Middleware, MiddlewareContext } from '../middleware'
import { _logNoResponse, _readMiddlewareAnswer, _resetMiddlewareAnswerLog } from '../middleware-answer'
import { oncePerRequest } from '../once-per-request'
import { prerender } from '../ssg'

const App = () => h('p', null, 'the page')

/** What undici and node-fetch export: a class of its own, with the standard's tag. */
class PackageResponse {
  readonly body: string

  constructor(body: string) {
    this.body = body
  }

  get [Symbol.toStringTag](): string {
    return 'Response'
  }
}

/** No answer, with how the log names each. */
const VALUES: [type: string, value: unknown][] = [
  ['false', false],
  ['true', true],
  ['a string', ''],
  ['a string', '/private-value'],
  ['a number', 403],
  ['a function', () => new Response('x')],
  ['an object', { email: 'private-value' }],
  ['an object', { redirect: '/private-value' }],
  ['an object', { redirect: new URL('http://a.test/private-value') }],
  ['an object', { status: 403 }],
  ['an object', new Request('http://a.test/private-value')],
  ['an Error', new Error('private-value')],
  ['an array', [new Response('private-value', { status: 403 })]],
]

/** A middleware as untyped code writes it. */
const returning = (value: unknown, name = 'gate'): Middleware =>
  Object.defineProperty((async () => value) as unknown as Middleware, 'name', { value: name })

const createContext = (): MiddlewareContext => {
  const req = new Request('http://a.test/orders')

  return { req, url: new URL(req.url), path: '/orders', headers: new Headers(), locals: {}, islandLocals: {} }
}

const get = (middleware: Middleware[], mode: 'string' | 'stream' = 'string'): Promise<Response> =>
  createHandler({ App, routes: [{ path: '/orders', component: App }], middleware, mode })(new Request('http://a.test/orders?id=visitor-query'))

const error = vi.spyOn(console, 'error')
const warn = vi.spyOn(console, 'warn')

beforeEach(() => {
  _resetMiddlewareAnswerLog()
  error.mockReset().mockImplementation(() => {})
  warn.mockReset().mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe.each(['string', 'stream'] as const)('a middleware in front of a %s render', (mode) => {
  it('answers with a Response and continues with nothing', async () => {
    const answered = await get([returning(new Response('from the gate', { status: 418 }))], mode)
    expect([answered.status, await answered.text()]).toEqual([418, 'from the gate'])
    for (const nothing of [undefined, null]) {
      const page = await get([returning(nothing)], mode)
      expect(page.status).toBe(200)
      expect(await page.text()).toContain('the page')
    }
    expect([error.mock.calls, warn.mock.calls]).toEqual([[], []])
  })

  it('refuses the request when it returns a Response of another class, and says what to return', async () => {
    const later = vi.fn()
    const res = await get([returning(new PackageResponse('private-value')), later], mode)
    expect([res.status, await res.text()]).toEqual([500, 'Internal Server Error'])
    expect(later).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledTimes(1)
    const line = error.mock.calls[0]!.join(' ')
    expect(line).toContain('[Pyreon] Middleware "gate" returned a Response that is not the global one, so the request was refused with a 500.')
    expect(line).toContain('Return the global Response')
    expect(line).not.toMatch(/private-value|visitor-query|orders/)
  })

  it.each(['development', 'production'])('refuses the request for any other value, with one line per middleware, in %s', async (env) => {
    vi.stubEnv('NODE_ENV', env)
    for (const [type, value] of VALUES) {
      _resetMiddlewareAnswerLog()
      error.mockClear()
      const later = vi.fn()
      const chain = [returning(value, 'gate'), later]
      for (let i = 0; i < 3; i++) {
        const res = await get(chain, mode)
        expect([type, res.status, await res.text()]).toEqual([type, 500, 'Internal Server Error'])
      }
      await get([returning(value, 'language')], mode)
      expect(later).not.toHaveBeenCalled()
      const lines = error.mock.calls.map((c) => c.join(' '))
      expect(lines).toEqual(
        ['gate', 'language'].map((name) => expect.stringContaining(`[Pyreon] Middleware "${name}" returned ${type}, which is not an answer, so the request was refused with a 500.`)),
      )
      // How to continue, to redirect and to refuse.
      expect(lines[0]).toContain('`(ctx) => { ctx.locals.lang = … }`')
      expect(lines[0]).toContain("return new Response(null, { status: 302, headers: { Location: '/login' } }) (with your `base` in front, if you set one)")
      expect(lines[0]).toContain("return new Response('Forbidden', { status: 403 })")
      expect(lines[0]).not.toMatch(/private-value|visitor-query|orders/)
    }
    expect(warn).not.toHaveBeenCalled()
  })
})

it('logs a middleware once for each type it returns', async () => {
  let value: unknown
  const mw = Object.defineProperty((() => value) as unknown as Middleware, 'name', { value: 'gate' })
  for (value of [{ id: 1 }, false, '/login', { redirect: '/login' }, false, '/other', new PackageResponse('x'), { id: 2 }, new PackageResponse('y')]) await get([mw])
  const types = error.mock.calls.map((c) => /returned (.+?), (?:which|so)/.exec(String(c[0]))?.[1])
  expect(types).toEqual(['an object', 'false', 'a string', 'a Response that is not the global one'])
})

it('logs 20 lines in one process, and says so in the last one', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  const onError = vi.fn()
  for (let i = 0; i < 30; i++) {
    const handler = createHandler({ App, routes: [], middleware: [returning(false, `gate${i}`)], onError })
    expect((await handler(new Request('http://a.test/'))).status).toBe(500)
  }
  expect(error).toHaveBeenCalledTimes(20)
  const last = error.mock.calls.map((c) => String(c[0]).endsWith('This process logs no further lines about what a middleware returned.'))
  expect(last).toEqual([...Array.from({ length: 19 }, () => false), true])
  // The app's own reporting hears of every request.
  expect(onError).toHaveBeenCalledTimes(30)
})

describe('a function inside a registered middleware', () => {
  /** Runs `middleware` as zero's `compose` does, and as an app may write it. */
  const inside = (middleware: Middleware): Middleware => async (ctx) => _readMiddlewareAnswer(await middleware(ctx), middleware)
  const logged = () => error.mock.calls.map((c) => /^\[Pyreon\] (.+?), which/.exec(String(c[0]))?.[1])

  it('is logged once when it is built for every request, and another middleware still gets its line', async () => {
    const perRequest: Middleware = (ctx) => inside(returning(false))(ctx)
    for (let i = 0; i < 30; i++) expect((await get([perRequest])).status).toBe(500)
    await get([inside(returning(false))])
    await get([returning('/login', 'language')])
    expect(logged()).toEqual(['Middleware "gate" returned false', 'Middleware "gate" returned false', 'Middleware "language" returned a string'])
  })

  it('is logged with where the middleware is registered', async () => {
    const run = (where?: string) => _runMiddleware(createContext(), inside(returning(false)), where)
    await expect(run('of route "/a$&"')).rejects.toThrow('[Pyreon] Middleware "gate" of route "/a$&" returned false, which')
    await expect(run()).rejects.toThrow('[Pyreon] Middleware "gate" returned false, which')
    const other = new Error('returned nothing')
    await expect(_runMiddleware(createContext(), () => Promise.reject(other), 'of route "/a"')).rejects.toBe(other)
    expect(other.message).toBe('returned nothing')
  })
})

it('two middleware without a name get a line each', async () => {
  const [first, second] = [returning(false, ''), returning(false, '')]
  for (let i = 0; i < 2; i++) for (const mw of [first, second]) await get([mw])
  expect(error).toHaveBeenCalledTimes(2)
})

it('names a middleware without a name as anonymous, and reports the refusal to onError', async () => {
  const onError = vi.fn()
  const handler = createHandler({ App, routes: [], middleware: [returning('/login', '')], onError })
  expect((await handler(new Request('http://a.test/'))).status).toBe(500)
  expect(error.mock.calls[0]![0]).toContain('[Pyreon] An anonymous middleware returned a string')
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: error.mock.calls[0]![0] }), expect.objectContaining({ phase: 'middleware' }))
})

it('a caller that knows no better name gets the own name of the function', () => {
  expect(() => _readMiddlewareAnswer('/login', { name: 'toLogin' })).toThrow('[Pyreon] Middleware "toLogin" returned a string')
  expect(() => _readMiddlewareAnswer('/login', { name: 'x' }, () => 'The handler of a test')).toThrow('[Pyreon] The handler of a test returned a string')
})

it('names a function as its file does, without the number a bundler adds', () => {
  const nameOf = (name: string) => {
    try {
      _readMiddlewareAnswer(false, { name })
    } catch (err) {
      return /^\[Pyreon\] (.*) returned false/.exec((err as Error).message)?.[1]
    }
  }
  expect(['middleware$1', 'middleware$12', 'auth$', '$1', 'a$1b', 'step2'].map(nameOf)).toEqual(
    ['middleware', 'middleware', 'auth$', '$1', 'a$1b', 'step2'].map((name) => `Middleware "${name}"`),
  )
})

it('an option that answers in the place of a default is logged with what happened instead', () => {
  const option = () => {}
  for (const value of ['private-value', 'other', new PackageResponse('x')]) _logNoResponse(value, option, 'The `onLimit` of a test', 'the request got the default 429')
  expect(error.mock.calls.map((c) => c.join(' '))).toEqual([
    expect.stringMatching(/^\[Pyreon\] The `onLimit` of a test returned a string, so the request got the default 429\. Return the global Response\./),
    expect.stringContaining('returned a Response that is not the global one, so'),
  ])
  expect(error.mock.calls.join(' ')).not.toContain('private-value')
})

it('names the function that `oncePerRequest` wraps', async () => {
  expect((await get([oncePerRequest(returning('/login', 'redeem'))])).status).toBe(500)
  expect(error.mock.calls.map((c) => c[0])).toEqual([expect.stringContaining('[Pyreon] Middleware "redeem" returned a string')])
})

it('the redirect the message suggests is a redirect to that page, under a base when it names the base', async () => {
  const to = (path: string): Middleware => () => new Response(null, { status: 302, headers: { Location: path } })
  const res = await get([to('/login')])
  expect([res.status, res.headers.get('location')]).toEqual([302, '/login'])
  const based = createHandler({
    App,
    base: '/app',
    routes: [{ path: '/orders', component: App }],
    middleware: [to('/app/login')],
  })
  expect((await based(new Request('http://a.test/app/orders'))).headers.get('location')).toBe('/app/login')
})

it('prerender stops with the message of a refusal, and writes no page', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'pyreon-prerender-answer-'))
  try {
    const handler = createHandler({ App, routes: [], middleware: [returning('/login')] })
    await expect(prerender({ handler, paths: ['/', '/about'], outDir })).rejects.toThrow(
      /^\[Pyreon\] Middleware "gate" returned a string, which is not an answer, so the request was refused/,
    )
    expect(await readdir(outDir)).toEqual([])
    // A handler that builds a new Request: the refusal is an error of each path.
    const result = await prerender({ handler: (req) => handler(new Request(req)), paths: ['/', '/about'], outDir })
    expect([result.pages, result.errors.map((e) => e.path)]).toEqual([0, ['/', '/about']])
    expect(await readdir(outDir)).toEqual([])
    const continues = createHandler({ App, routes: [], middleware: [returning(null)] })
    expect((await prerender({ handler: continues, paths: ['/'], outDir })).errors).toEqual([])
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
})
