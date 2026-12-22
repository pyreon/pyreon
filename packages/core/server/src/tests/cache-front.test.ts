// @vitest-environment node
//
// `createHandler` exposes its middleware phase as a cache front (#5072): a
// cache wrapped around the handler runs the chain in front of itself, the
// handler restores what the front carried instead of running it again, and a
// response the cache serves without rendering gets THIS request's middleware
// headers.
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { _openHandlerScope } from '@pyreon/runtime-server/internal'
import { describe, expect, it, vi } from 'vitest'
import { _applyMiddlewareHeaders, _cacheFront, _callOnError, _headerNames, _noteFrontlessRender, _setCacheFront, keepCacheFront } from '../cache-front'
import { _newLocals } from '../locals'
import { createHandler } from '../handler'
import type { Middleware } from '../middleware'
import { useRequestLocals } from '../middleware'

setFlagsFromString('--expose-gc')
const gc = runInNewContext('gc') as () => void

const App = () => h(RouterView, null)
const Page = () => h('p', null, `Hi ${String(useRequestLocals().user ?? 'guest')}`)
const routes = [{ path: '/q', component: Page }]

/** A toy cache in front of `handler`: serves `stored` when set, else renders. */
function cacheAround(handler: (req: Request) => Promise<Response>, stored?: Response) {
  const front = _cacheFront(handler)!
  expect(front).toBeDefined()
  const cached = front.wrap(async (req) => stored?.clone() ?? handler(req))

  return async (req: Request) => {
    const scope = _openHandlerScope(req)
    const res = await scope.run(() => cached(req))

    return { res, perVisitor: scope.perVisitor, release: () => scope.release(), front }
  }
}

describe('createHandler as a cache front', () => {
  it('runs middleware once, marks a request with visitor data before the cache, and the handler restores the carried state', async () => {
    let runs = 0
    const auth: Middleware = (ctx) => {
      runs++
      const user = ctx.req.headers.get('x-user')
      if (user) ctx.locals.user = user
      ctx.headers.set('x-mw', 'yes')
    }
    const run = cacheAround(createHandler({ App, routes, middleware: [auth] }))
    const req = new Request('http://x/q', { headers: { 'x-user': 'alice' } })
    const { res, perVisitor, release, front } = await run(req)
    expect([await res.text(), perVisitor, runs]).toEqual([expect.stringContaining('<p>Hi alice</p>'), true, 1])
    expect(res.headers.get('x-mw')).toBe('yes')
    expect([...front.middlewareHeaders(req)!]).toEqual(['content-type', 'x-mw'])
    release()
  })

  it('a HIT gets this request’s middleware headers, Set-Cookie replaced; a middleware answer never reaches the cache', async () => {
    const mw: Middleware = (ctx) => {
      if (ctx.req.headers.get('x-deny')) return new Response('denied', { status: 401 })
      ctx.headers.set('x-req', ctx.req.headers.get('x-id') ?? '-')
      ctx.headers.append('set-cookie', 'a=1')
    }
    const stored = new Response('<p>cached</p>', { headers: { 'content-type': 'text/html', 'set-cookie': 'old=1', 'x-req': 'first' } })
    const run = cacheAround(createHandler({ App, routes, middleware: [mw] }), stored)
    const hit = await run(new Request('http://x/q', { headers: { 'x-id': 'second' } }))
    expect([hit.res.headers.get('x-req'), hit.res.headers.getSetCookie(), hit.res.headers.get('content-type')]).toEqual(['second', ['a=1'], 'text/html'])
    hit.release()
    const denied = await run(new Request('http://x/q', { headers: { 'x-deny': '1' } }))
    expect([denied.res.status, await denied.res.text()]).toEqual([401, 'denied'])
    denied.release()
  })

  it('a throwing middleware or locals getter in front answers 500 and reports the error', async () => {
    const onError = vi.fn()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const getter: Middleware = (ctx) => {
        Object.defineProperty(ctx.locals, 'boom', { get: () => { throw new Error('nope') }, enumerable: true })
      }
      const run = cacheAround(createHandler({ App, routes, middleware: [getter], onError }))
      const res = await run(new Request('http://x/q'))
      expect(res.res.status).toBe(500)
      expect(String(onError.mock.calls[0]?.[0])).toContain('[Pyreon] Reading ctx.locals[boom] for the page threw')
      res.release()
    } finally {
      error.mockRestore()
    }
  })

  it('helpers: unchanged response kept as is; names; the front is read back from the handler', () => {
    const res = new Response('x')
    expect(_applyMiddlewareHeaders(res, new Headers({ 'content-type': 'text/plain' }))).toBe(res)
    expect([..._headerNames(new Headers({ a: '1', b: '2' }))]).toEqual(['a', 'b'])
    const plain = async () => new Response('y')
    expect(_cacheFront(plain)).toBeUndefined()
    const front = { wrap: (c: (r: Request) => Promise<Response>) => c, middlewareHeaders: () => undefined }
    expect(_cacheFront(_setCacheFront(plain, front))).toBe(front)
  })

  it('keepCacheFront forwards a front through a wrapper; a hidden front warns once when its entry runs for a front-less ISR render', async () => {
    const handler = createHandler({ App, routes })
    const wrapper = keepCacheFront((req: Request) => handler(req), handler)
    expect(_cacheFront(wrapper)).toBe(_cacheFront(handler))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      for (let i = 0; i < 2; i++) {
        const req = new Request('http://x/q')
        _noteFrontlessRender(req)
        await (await handler(req)).text()
      }
      expect(warn.mock.calls.filter((c) => String(c[0]).includes('keepCacheFront(wrapper, handler)'))).toHaveLength(1)
    } finally {
      warn.mockRestore()
    }
  })

  it('a Request a middleware puts in ctx.req is the one behind it, and hears when the visitor leaves', async () => {
    const named = (name: string): Middleware => (ctx) => {
      const names = [ctx.req.headers.get('x-names'), name].filter(Boolean).join(' ')
      ctx.req = new Request(ctx.req, { headers: { 'x-names': names } })
    }
    const visitor = new AbortController()
    const req = new Request('http://x/q', { headers: { 'x-names': 'visitor' }, signal: visitor.signal })
    let state = 'none'
    // Waits for the signal and for nothing else, so nothing else keeps the requests between alive.
    const waits: Middleware = async (ctx) => {
      const names = ctx.req.headers.get('x-names')
      state = 'waiting'
      await new Promise((resolve) => ctx.req.signal.addEventListener('abort', resolve, { once: true }))
      state = 'heard'

      return new Response(names)
    }
    const handler = createHandler({ App, routes, middleware: [named('first'), named('second'), named('third'), waits] })
    const answer = handler(req)
    await vi.waitFor(() => expect(state).toBe('waiting'))
    for (let i = 0; i < 5; i++) {
      gc()
      await new Promise((resolve) => setTimeout(resolve))
    }
    visitor.abort()
    const heard = await Promise.race([answer.then(() => true), new Promise((resolve) => setTimeout(resolve, 1000, false))])
    expect(heard).toBe(true)
    expect(await (await answer).text()).toBe('visitor first second third')
  })

  it('_callOnError: a throwing or rejecting hook is logged, never thrown', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const req = new Request('http://x/')
      _callOnError(undefined, new Error('x'), req, 'middleware')
      _callOnError(() => { throw new Error('hook') }, new Error('x'), req, 'middleware')
      _callOnError(async () => { throw new Error('async hook') }, new Error('x'), req, 'render')
      await Promise.resolve()
      await Promise.resolve()
      expect(error.mock.calls.filter((c) => String(c[0]).includes('[Pyreon] The onError hook itself failed'))).toHaveLength(2)
    } finally {
      error.mockRestore()
    }
  })

  it('assigning the removed ctx.locals.remoteAddress (dev) defines an ordinary key', () => {
    const locals = _newLocals()
    locals.remoteAddress = '10.0.0.1'
    expect([Object.keys(locals), locals.remoteAddress]).toEqual([['remoteAddress'], '10.0.0.1'])
  })
})
