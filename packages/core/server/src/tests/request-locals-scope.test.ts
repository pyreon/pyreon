import { h } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { createRouter, RouterView } from '@pyreon/router'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { _openHandlerScope, _requestPerVisitor } from '@pyreon/runtime-server/internal'
import { describe, expect, it, vi } from 'vitest'
import { createHandler, holdUntilBodyEnds } from '../handler'
import { _registerFrameworkLocal } from '../framework-locals'
import { _localsCarryVisitorData, provideRequestLocals } from '../locals'
import { useRequestLocals } from '../middleware'
import type { Middleware } from '../middleware'
import { renderPage } from '../render-page'
import { onResponse } from '../response-hooks'

/**
 * #5012: `ctx.locals` is the one channel from middleware to the page. The page
 * gets a frozen snapshot; a key set to a value marks the request per-visitor,
 * and every response of a per-visitor request leaves `private`.
 */

const App = () => h(RouterView, null)

/** Provide `locals` in a render frame of a handler scope; what the page saw and whether the request is marked. */
async function provided(locals: Record<PropertyKey, unknown>): Promise<{ view: Readonly<Record<PropertyKey, unknown>>; marked: boolean }> {
  const scope = _openHandlerScope(new Request('http://x/'))
  const view = await scope.run(() =>
    runWithRequestContext(async () => {
      provideRequestLocals(locals)

      return useRequestLocals()
    }),
  )
  const marked = scope.perVisitor
  scope.release()

  return { view, marked }
}

describe('the presence rule', () => {
  it.each([
    [{}, false],
    [{ user: undefined }, false],
    [{ user: null }, false],
    [{ cspNonce: 'n' }, false],
    [{ user: 'alice' }, true],
    [{ count: 0 }, true],
    [{ flag: false }, true],
    [{ [Symbol('k')]: 'alice' }, true],
  ] as const)('%o → per-visitor %s', async (locals, expected) => {
    expect((await provided(locals)).marked).toBe(expected)
    expect(_localsCarryVisitorData(locals)).toBe(expected)
  })

  it('a framework key with a predicate counts exactly when the predicate says so', async () => {
    _registerFrameworkLocal('test:bag', (v) => (v as { items: unknown[] }).items.length > 0)
    expect((await provided({ 'test:bag': { items: [] } })).marked).toBe(false)
    expect((await provided({ 'test:bag': { items: [1] } })).marked).toBe(true)
  })

  it('a render outside any handler scope has its own mark, read inside it; nothing leaks outside', async () => {
    const inside = await runWithRequestContext(async () => {
      provideRequestLocals({ user: 'alice' })

      return _requestPerVisitor()
    })
    expect(inside).toBe(true)
    expect(_requestPerVisitor()).toBe(false)
  })
})

describe('the snapshot', () => {
  it('copies own enumerable string and symbol keys; reads each getter once; hides non-enumerable keys', async () => {
    const sym = Symbol('s')
    let reads = 0
    const locals: Record<PropertyKey, unknown> = { a: 1, [sym]: 2 }
    Object.defineProperty(locals, 'g', { get: () => ++reads, enumerable: true })
    Object.defineProperty(locals, 'hidden', { value: 'alice', enumerable: false })
    const { view, marked } = await provided(locals)
    expect([view.a, view[sym], view.g, view.g, view.hidden]).toEqual([1, 2, 1, 1, undefined])
    expect(reads).toBe(1)
    expect(Object.isFrozen(view)).toBe(true)
    expect(marked).toBe(true)
    // Later writes to the middleware's object never reach the view.
    locals.late = 'x'
    expect(view.late).toBeUndefined()
  })

  it('a throwing getter fails the render with a [Pyreon] error naming the key', async () => {
    const locals = {}
    Object.defineProperty(locals, 'boom', { get: () => { throw new Error('nope') }, enumerable: true })
    await expect(provided(locals)).rejects.toThrow('[Pyreon] Reading ctx.locals[boom] for the page threw')
  })

  it('writes, defines and deletes throw a [Pyreon] error (dev)', async () => {
    const { view } = await provided({ a: 1 })
    const mutable = view as Record<string, unknown>
    expect(() => {
      mutable.a = 2
    }).toThrow('[Pyreon] useRequestLocals() is read-only')
    expect(() => Object.defineProperty(mutable, 'b', { value: 1 })).toThrow('[Pyreon] useRequestLocals() is read-only')
    expect(() => delete mutable.a).toThrow('[Pyreon] useRequestLocals() is read-only')
  })
})

describe('createHandler: one exit for every response of a per-visitor request', () => {
  const routes = [{ path: '/', component: () => h('p', null, String(useRequestLocals().user ?? 'guest')) }]
  const pub: Middleware = (ctx) => {
    ctx.headers.set('cache-control', 'public, s-maxage=60')
    ctx.headers.set('cdn-cache-control', 'max-age=60')
  }
  const auth: Middleware = (ctx) => {
    const user = ctx.req.headers.get('x-user')
    if (user) ctx.locals.user = user
  }

  it.each(['string', 'stream'] as const)('%s: alice private, anonymous untouched', async (mode) => {
    const handler = createHandler({ App, routes, mode, middleware: [pub, auth] })
    const alice = await handler(new Request('http://x/', { headers: { 'x-user': 'alice' } }))
    expect(await alice.text()).toContain('<p>alice</p>')
    expect([alice.headers.get('cache-control'), alice.headers.get('cdn-cache-control'), alice.headers.get('x-pyreon-per-visitor')]).toEqual(['private', null, 'locals'])
    const anon = await handler(new Request('http://x/'))
    expect(await anon.text()).toContain('<p>guest</p>')
    expect([anon.headers.get('cache-control'), anon.headers.get('cdn-cache-control')]).toEqual(['public, s-maxage=60', 'max-age=60'])
  })

  it('a middleware answer of a marked request (a page it rendered with renderPage({ locals }))', async () => {
    const handler = createHandler({
      App,
      routes,
      middleware: [pub, auth, async (ctx) => {
        const r = await renderPage(App, () => createRouter({ routes, url: '/' }), '/', { locals: ctx.locals })
        return new Response(r.kind === 'html' ? r.appHtml : '', { headers: ctx.headers })
      }],
    })
    const res = await handler(new Request('http://x/', { headers: { 'x-user': 'alice' } }))
    expect(await res.text()).toContain('<p>alice</p>')
    expect(res.headers.get('cache-control')).toBe('private')
  })

  it('a throwing handler releases its scope and rejects', async () => {
    const handler = createHandler({ App, routes, middleware: [() => { throw new Error('mw') }] })
    const res = await handler(new Request('http://x/'))
    expect(res.status).toBe(500)
  })
})

describe('holdUntilBodyEnds and the automatic SSE hold', () => {
  it('an NDJSON body keeps the request alive until it ends; an SSE answer does without asking', async () => {
    const s = signal(0)
    let runs = 0
    const bodyFor = () => {
      let sent = 0
      return new ReadableStream<Uint8Array>({
        pull(c) {
          if (sent === 0) effect(() => { s(); runs++ })
          c.enqueue(new TextEncoder().encode(`${sent++}\n`))
          if (sent === 2) c.close()
        },
      })
    }
    for (const kind of ['ndjson', 'sse'] as const) {
      runs = 0
      const mw: Middleware = (ctx) =>
        kind === 'ndjson'
          ? holdUntilBodyEnds(new Response(bodyFor(), { headers: { 'content-type': 'application/x-ndjson' } }), ctx.req)
          : new Response(bodyFor(), { headers: { 'content-type': 'text/event-stream' } })
      const handler = createHandler({ App, routes: [], middleware: [mw] })
      const res = await handler(new Request('http://x/s'))
      const reader = res.body!.getReader()
      await reader.read()
      s.set(s() + 1)
      expect(runs, kind).toBe(2)
      while (!(await reader.read()).done) {
        /* drain */
      }
      s.set(s() + 1)
      expect(runs, kind).toBe(2)
    }
  })

  it('outside a request, for HEAD, or without a body: the same response', () => {
    const res = new Response('x')
    expect(holdUntilBodyEnds(res)).toBe(res)
    expect(holdUntilBodyEnds(res, new Request('http://x/', { method: 'HEAD' }))).toBe(res)
  })

  it('a response hook that replaces a held body unread releases it', async () => {
    let cancelled = false
    const handler = createHandler({
      App,
      routes: [],
      middleware: [(ctx) => {
        onResponse(ctx, () => new Response('replaced'))
        return new Response(new ReadableStream({ cancel: () => { cancelled = true } }), { headers: { 'content-type': 'text/event-stream' } })
      }],
    })
    const res = await handler(new Request('http://x/s'))
    expect(await res.text()).toBe('replaced')
    expect(cancelled).toBe(true)
  })
})

describe('island locals: the fragment-only channel', () => {
  it('renderServerIslandFragment provides them to the island only; island data marks the fragment and answers private', async () => {
    const { serverIsland } = await import('../server-island')
    const { renderServerIslandFragment } = await import('../server-island-render')
    const { _resetServerIslands } = await import('../server-island')
    const { useIslandLocals } = await import('../middleware')
    const Badge = () => h('b', null, `${String(useIslandLocals().cart ?? 0)}|${String(useRequestLocals().user ?? '-')}`)
    serverIsland(async () => Badge, { name: 'LocalsBadge', cache: 'public, max-age=60' })
    try {
      const scope = _openHandlerScope(new Request('http://x/'))
      const mine = await scope.run(() => renderServerIslandFragment('LocalsBadge', null, {}, { cart: 3 }))
      expect([mine, scope.perVisitor]).toEqual([{ kind: 'html', html: '<b>3|-</b>', cacheControl: 'private, no-store' }, true])
      scope.release()
      const anon = _openHandlerScope(new Request('http://x/'))
      const theirs = await anon.run(() => renderServerIslandFragment('LocalsBadge', null, { user: null }, { cart: undefined }))
      // An island that reads island locals is never cacheable, even with none.
      expect([theirs, anon.perVisitor]).toEqual([{ kind: 'html', html: '<b>0|-</b>', cacheControl: 'private, no-store' }, false])
      anon.release()
    } finally {
      _resetServerIslands()
    }
  })

  it('a throwing getter on ctx.islandLocals fails the fragment with a [Pyreon] error naming the channel', async () => {
    const { serverIsland, _resetServerIslands } = await import('../server-island')
    const { renderServerIslandFragment } = await import('../server-island-render')
    serverIsland(async () => () => h('b', null, 'x'), { name: 'ThrowingLocals' })
    const islandLocals = {}
    Object.defineProperty(islandLocals, 'boom', { get: () => { throw new Error('nope') }, enumerable: true })
    try {
      await expect(renderServerIslandFragment('ThrowingLocals', null, {}, islandLocals)).rejects.toThrow(
        '[Pyreon] Reading ctx.islandLocals[boom] for the island fragment threw',
      )
    } finally {
      _resetServerIslands()
    }
  })

  it('useIslandLocals() outside a fragment render returns {} and warns (dev)', async () => {
    const { useIslandLocals } = await import('../middleware')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const seen = await runWithRequestContext(async () => useIslandLocals())
      expect(seen).toEqual({})
      expect(warn.mock.calls.some((c) => String(c[0]).includes('[Pyreon] useIslandLocals() was read outside'))).toBe(true)
    } finally {
      warn.mockRestore()
    }
  })
})
