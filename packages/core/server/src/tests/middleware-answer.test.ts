// @vitest-environment node
/**
 * What a middleware returns, through the real `createHandler` and `prerender`:
 * a `Response` answers, nothing continues, a value that reads as an answer
 * (`false`, a path, `{ redirect }`) refuses the request, any other value
 * continues with one development warning.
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
    const page = await get([returning(undefined)], mode)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('the page')
    expect([error.mock.calls, warn.mock.calls]).toEqual([[], []])
  })

  it.each([
    ['false', false],
    ['a string', '/login?next=private-value'],
    ['an object with a `redirect` key', { redirect: '/private-value' }],
  ])('refuses the request when it returns %s, and says what to return', async (type, value) => {
    const later = vi.fn()
    const res = await get([returning(value), later], mode)
    expect([res.status, await res.text()]).toEqual([500, 'Internal Server Error'])
    expect(later).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledTimes(1)
    const line = error.mock.calls[0]!.join(' ')
    expect(line).toContain(`[Pyreon] Middleware "gate" returned ${type}, so the request was refused with a 500.`)
    expect(line).toContain("return Response.redirect(new URL('/login', ctx.url), 302)")
    expect(line).not.toMatch(/private-value|visitor-query|orders/)
  })

  it('continues for any other value, with one development warning per middleware', async () => {
    const values = [{ email: 'private-value' }, 1, true, null, ['private-value'], () => {}]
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
      expect(warn.mock.calls[0]!.join(' ')).toMatch(/^\[Pyreon\] Middleware "loadUser" returned (an? [a-z]+|null), which is not an answer/)
      expect(warn.mock.calls[0]!.join(' ')).not.toMatch(/private-value|visitor-query|orders/)
    }
    expect(error).not.toHaveBeenCalled()
  })
})

it('warns in development only', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  expect((await get([returning({ email: 'x' })])).status).toBe(200)
  expect(warn).not.toHaveBeenCalled()
  expect((await get([returning(false)])).status).toBe(500)
  expect(error).toHaveBeenCalledTimes(1)
})

it('names a middleware without a name as anonymous, and reports the refusal to onError', async () => {
  const onError = vi.fn()
  const handler = createHandler({ App, routes: [], middleware: [returning(false, '')], onError })
  expect((await handler(new Request('http://a.test/'))).status).toBe(500)
  expect(error.mock.calls[0]![0]).toContain('[Pyreon] An anonymous middleware returned false')
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: error.mock.calls[0]![0] }), expect.objectContaining({ phase: 'middleware' }))
})

it('the redirect the message suggests is a redirect to that page', async () => {
  const res = await get([(ctx) => Response.redirect(new URL('/login', ctx.url), 302)])
  expect([res.status, res.headers.get('location')]).toEqual([302, 'http://a.test/login'])
})

it('prerender stops with the message, and writes no page', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'pyreon-prerender-answer-'))
  try {
    const handler = createHandler({ App, routes: [], middleware: [returning('/login')] })
    await expect(prerender({ handler, paths: ['/', '/about'], outDir })).rejects.toThrow(
      /^\[Pyreon\] Middleware "gate" returned a string, so the request was refused/,
    )
    expect(await readdir(outDir)).toEqual([])
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
})
