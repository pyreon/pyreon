import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { createHandler, REMOTE_ADDRESS, remoteAddress } from '../handler'
import { buildScriptsFast } from '../html'
import type { Middleware } from '../middleware'

const App = () => h(RouterView, null)
const routes = [{ path: '/', component: () => h('p', null, 'page') }]

describe('createHandler — REMOTE_ADDRESS', () => {
  it('remoteAddress(req) reads the adapter-supplied socket address; it is NOT put in ctx.locals (#5012)', async () => {
    let seen: unknown = 'unset'
    let inLocals: unknown = 'unset'
    const probe: Middleware = (ctx) => {
      seen = remoteAddress(ctx.req)
      // Not an own enumerable key: dev keeps only a warning accessor there.
      inLocals = Object.keys(ctx.locals).includes('remoteAddress') || ctx.locals.remoteAddress !== undefined
    }
    const handler = createHandler({ App, routes, middleware: [probe] })
    const req = new Request('http://localhost/')
    ;(req as unknown as Record<symbol, unknown>)[REMOTE_ADDRESS] = '203.0.113.7'
    const res = await handler(req)
    expect(seen).toBe('203.0.113.7')
    // Every locals key reaches the page and makes it per-visitor.
    expect(inLocals).toBe(false)
    expect(res.headers.get('x-pyreon-per-visitor')).toBeNull()
  })

  it('remoteAddress(req) is undefined when no adapter supplied one (or it is empty)', () => {
    expect(remoteAddress(new Request('http://localhost/'))).toBeUndefined()
    const empty = new Request('http://localhost/')
    ;(empty as unknown as Record<symbol, unknown>)[REMOTE_ADDRESS] = ''
    expect(remoteAddress(empty)).toBeUndefined()
  })
})

describe('createHandler — a throwing middleware', () => {
  it('costs the request a 500 and logs it, instead of rejecting', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const boom: Middleware = () => {
        throw new Error('bad body')
      }
      const handler = createHandler({ App, routes, middleware: [boom] })
      const res = await handler(new Request('http://localhost/api/x'))
      expect(res.status).toBe(500)
      expect(await res.text()).toBe('Internal Server Error')
      expect(err).toHaveBeenCalledWith('[Pyreon] Middleware failed for %s:', '/api/x', expect.any(Error))
    } finally {
      err.mockRestore()
    }
  })
})

describe('buildScriptsFast — nonce', () => {
  it('puts a sanitized nonce on the loader-data script', () => {
    const out = buildScriptsFast('<script src="/e.js"></script>', { '/': { a: 1 } }, 'ab"c<d> e')
    expect(out).toContain('<script nonce="abcde">window.__PYREON_LOADER_DATA__=')
  })

  it('omits the attribute when the nonce sanitizes to empty or is absent', () => {
    expect(buildScriptsFast('X', { '/': 1 }, '"<>')).toContain('<script>window.__PYREON_LOADER_DATA__=')
    expect(buildScriptsFast('X', { '/': 1 })).toContain('<script>window.__PYREON_LOADER_DATA__=')
  })
})
