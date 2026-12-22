// @vitest-environment node
/**
 * What a middleware returns, through the real `createHandler` and `prerender`:
 * a `Response` answers, nothing continues, an own `redirect` or a `Response` of
 * another class refuses the request, any other value continues. `false` and a
 * string are logged once per middleware, the rest in development only.
 */
import { h } from '@pyreon/core'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHandler } from '../handler'
import type { Middleware } from '../middleware'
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

  it.each([
    ['an object with a `redirect`', { redirect: '/private-value' }, "return Response.redirect(new URL('/login', ctx.url), 302)"],
    ['an object with a `redirect`', { redirect: new URL('http://a.test/private-value') }, "return Response.redirect(new URL('/login', ctx.url), 302)"],
    ['a Response that is not the global one', new PackageResponse('private-value'), 'Return the global Response'],
  ])('refuses the request when it returns %s, and says what to return', async (type, value, fix) => {
    const later = vi.fn()
    const res = await get([returning(value), later], mode)
    expect([res.status, await res.text()]).toEqual([500, 'Internal Server Error'])
    expect(later).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledTimes(1)
    const line = error.mock.calls[0]!.join(' ')
    expect(line).toContain(`[Pyreon] Middleware "gate" returned ${type}, so the request was refused with a 500.`)
    expect(line).toContain(fix)
    expect(line).not.toMatch(/private-value|visitor-query|orders/)
  })

  it.each(['development', 'production'])('continues for `false` and a string, with one line per middleware in %s', async (env) => {
    vi.stubEnv('NODE_ENV', env)
    for (const [type, value] of [['false', false], ['a string', ''], ['a string', 'private-value']] as const) {
      warn.mockClear()
      const later = vi.fn()
      const chain = [returning(value, 'gate'), returning(value, 'language'), later]
      for (let i = 0; i < 3; i++) expect(await (await get(chain, mode)).text()).toContain('the page')
      expect(later).toHaveBeenCalledTimes(3)
      const lines = warn.mock.calls.map((c) => c.join(' '))
      expect(lines).toEqual(['gate', 'language'].map((name) => expect.stringContaining(`[Pyreon] Middleware "${name}" returned ${type}, which is not an answer, so the request continued. From 0.60 on, `)))
      expect(lines[0]).toContain('`(ctx) => { if (isAdminPath(ctx)) return new Response(…) }`')
      expect(lines[0]).toContain('`(ctx) => { ctx.locals.lang = … }`')
      expect(lines[0]!.includes("return Response.redirect(new URL('/login', ctx.url), 302)")).toBe(typeof value === 'string')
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

it('warns about any other value in development only', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  expect((await get([returning({ email: 'x' })])).status).toBe(200)
  expect(warn).not.toHaveBeenCalled()
  expect((await get([returning({ redirect: '/login' })])).status).toBe(500)
  expect(error).toHaveBeenCalledTimes(1)
})

it('names a middleware without a name as anonymous, and reports the refusal to onError', async () => {
  const onError = vi.fn()
  const handler = createHandler({ App, routes: [], middleware: [returning({ redirect: '/login' }, '')], onError })
  expect((await handler(new Request('http://a.test/'))).status).toBe(500)
  expect(error.mock.calls[0]![0]).toContain('[Pyreon] An anonymous middleware returned an object')
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: error.mock.calls[0]![0] }), expect.objectContaining({ phase: 'middleware' }))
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
    const handler = createHandler({ App, routes: [], middleware: [returning({ redirect: '/login' })] })
    await expect(prerender({ handler, paths: ['/', '/about'], outDir })).rejects.toThrow(
      /^\[Pyreon\] Middleware "gate" returned an object with a `redirect`, so the request was refused/,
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
