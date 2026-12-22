// @vitest-environment node
/**
 * What a middleware returns, through the real `createHandler` and `prerender`:
 * a `Response` answers, nothing continues, a `Response` of another class refuses
 * the request, any other value continues. `false`, a string and an own `redirect`
 * are logged once per middleware, the rest in development only.
 */
import { h } from '@pyreon/core'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHandler } from '../handler'
import type { Middleware } from '../middleware'
import { _readMiddlewareAnswer, _resetMiddlewareAnswerLog } from '../middleware-answer'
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

/** A middleware as untyped code writes it. */
const returning = (value: unknown, name = 'gate'): Middleware =>
  Object.defineProperty((async () => value) as unknown as Middleware, 'name', { value: name })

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

  it.each(['development', 'production'])('continues for `false`, a string and an own `redirect`, with one line per middleware in %s', async (env) => {
    vi.stubEnv('NODE_ENV', env)
    const redirect = 'an object with a `redirect`'
    const values = [
      ['false', false],
      ['a string', ''],
      ['a string', 'private-value'],
      [redirect, { user: 'private-value', redirect: '/private-value' }],
      [redirect, { redirect: new URL('http://a.test/private-value') }],
    ] as const
    for (const [type, value] of values) {
      warn.mockClear()
      const later = vi.fn()
      const chain = [returning(value, 'gate'), returning(value, 'language'), later]
      for (let i = 0; i < 3; i++) expect(await (await get(chain, mode)).text()).toContain('the page')
      expect(later).toHaveBeenCalledTimes(3)
      const lines = warn.mock.calls.map((c) => c.join(' '))
      expect(lines).toEqual(['gate', 'language'].map((name) => expect.stringContaining(`[Pyreon] Middleware "${name}" returned ${type}, which is not an answer, so the request continued. From 0.60 on, this refuses`)))
      expect(lines[0]).toContain('`(ctx) => { if (isAdminPath(ctx)) return new Response(…) }`')
      expect(lines[0]).toContain('`(ctx) => { ctx.locals.lang = … }`')
      expect(lines[0]!.includes("return Response.redirect(new URL('/login', ctx.url), 302)")).toBe(value !== false)
      expect(lines[0]).not.toMatch(/private-value|visitor-query|orders/)
    }
    expect(error).not.toHaveBeenCalled()
  })

  it('continues for any other value, with one development warning per middleware', async () => {
    const values = [{ email: 'private-value' }, 1, true, ['private-value'], () => {}, new Request('http://a.test/private-value'), { redirect: true }]
    for (const value of values) {
      warn.mockClear()
      const mw = returning(value, 'loadUser')
      const later = vi.fn()
      for (let i = 0; i < 2; i++) {
        const res = await get([mw, later], mode)
        expect(await res.text()).toContain('the page')
      }
      expect(later).toHaveBeenCalledTimes(2)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]!.join(' ')).toMatch(/^\[Pyreon\] Middleware "loadUser" returned an? [a-z]+, which is not an answer/)
      expect(warn.mock.calls[0]!.join(' ')).not.toMatch(/private-value|visitor-query|orders|0\.60/)
    }
    expect(error).not.toHaveBeenCalled()
  })
})

it('logs a middleware once for each type it returns', async () => {
  let value: unknown = { id: 1 }
  const mw = Object.defineProperty((() => value) as unknown as Middleware, 'name', { value: 'gate' })
  for (value of [{ id: 1 }, false, '/login', { redirect: '/login' }, false, '/other', { id: 2 }]) await get([mw])
  const types = warn.mock.calls.map((c) => /returned (.+?), which/.exec(String(c[0]))?.[1])
  expect(types).toEqual(['an object', 'false', 'a string', 'an object with a `redirect`'])
})

it('logs 20 lines in one process, and says so in the last one', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  // A function of its own for every request.
  for (let i = 0; i < 30; i++) await get([returning(false)])
  expect(warn).toHaveBeenCalledTimes(20)
  const last = warn.mock.calls.map((c) => String(c[0]).endsWith('This process logs no further lines about what a middleware returned.'))
  expect(last).toEqual([...Array.from({ length: 19 }, () => false), true])
})

it('warns about any other value in development only', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  expect((await get([returning({ email: 'x' })])).status).toBe(200)
  expect(warn).not.toHaveBeenCalled()
  expect((await get([returning(new PackageResponse('x'))])).status).toBe(500)
  expect(error).toHaveBeenCalledTimes(1)
})

it('names a middleware without a name as anonymous, and reports the refusal to onError', async () => {
  const onError = vi.fn()
  const handler = createHandler({ App, routes: [], middleware: [returning(new PackageResponse('x'), '')], onError })
  expect((await handler(new Request('http://a.test/'))).status).toBe(500)
  expect(error.mock.calls[0]![0]).toContain('[Pyreon] An anonymous middleware returned a Response')
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: error.mock.calls[0]![0] }), expect.objectContaining({ phase: 'middleware' }))
})

it('a caller that knows no better name gets the own name of the function', () => {
  expect(_readMiddlewareAnswer('/login', { name: 'toLogin' })).toBe(undefined)
  expect(_readMiddlewareAnswer('/login', { name: 'x' }, () => 'The handler of a test')).toBe(undefined)
  expect(warn.mock.calls.map((c) => String(c[0]).split(' returned ')[0])).toEqual([
    '[Pyreon] Middleware "toLogin"',
    '[Pyreon] The handler of a test',
  ])
  expect(() => _readMiddlewareAnswer(new PackageResponse('x'), { name: 'proxy' })).toThrow('[Pyreon] Middleware "proxy" returned a Response')
})

it('names the function that `oncePerRequest` wraps', async () => {
  expect((await get([oncePerRequest(returning('/login', 'redeem'))])).status).toBe(200)
  expect(warn.mock.calls.map((c) => c[0])).toEqual([expect.stringContaining('[Pyreon] Middleware "redeem" returned a string')])
})

it('the redirect the message suggests is a redirect to that page, under a base when it names the base', async () => {
  const res = await get([(ctx) => Response.redirect(new URL('/login', ctx.url), 302)])
  expect([res.status, res.headers.get('location')]).toEqual([302, 'http://a.test/login'])
  const based = createHandler({
    App,
    base: '/app',
    routes: [{ path: '/orders', component: App }],
    middleware: [(ctx) => Response.redirect(new URL('/app/login', ctx.url), 302)],
  })
  expect((await based(new Request('http://a.test/app/orders'))).headers.get('location')).toBe('http://a.test/app/login')
})

it('prerender stops with the message of a refusal, and writes no page', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'pyreon-prerender-answer-'))
  try {
    const handler = createHandler({ App, routes: [], middleware: [returning(new PackageResponse('x'))] })
    await expect(prerender({ handler, paths: ['/', '/about'], outDir })).rejects.toThrow(
      /^\[Pyreon\] Middleware "gate" returned a Response that is not the global one, so the request was refused/,
    )
    expect(await readdir(outDir)).toEqual([])
    // A handler that builds a new Request: the refusal is an error of each path.
    const result = await prerender({ handler: (req) => handler(new Request(req)), paths: ['/', '/about'], outDir })
    expect([result.pages, result.errors.map((e) => e.path)]).toEqual([0, ['/', '/about']])
    expect(await readdir(outDir)).toEqual([])
    const continues = createHandler({ App, routes: [], middleware: [returning(false)] })
    expect((await prerender({ handler: continues, paths: ['/'], outDir })).errors).toEqual([])
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
})
