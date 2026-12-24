import { createUniqueId, h, provide, Suspense, useContext } from '@pyreon/core'
import type { Context, VNodeChild } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { renderToStream, type RenderToStreamOptions, renderToString, runWithRequestContext } from '../index'
import {
  _awaitedRequest,
  _awaitRender,
  _noteAppMiddleware,
  _currentRequest,
  _holdEventStream,
  _holdResponseBody,
  _markPerVisitor,
  _openHandlerScope,
  _privateCacheControl,
  _privateResponse,
  _releaseResponseBody,
  _renderSignal,
  _requestPerVisitor,
  PER_VISITOR_HEADER,
  type AwaitedRender,
} from '../internal'

/**
 * The HANDLER scope of a server request (#5012): middleware, API routes and
 * actions run in it; every render API opens its own RENDER frame and never
 * inherits a handler frame, so nothing middleware put in its scope reaches a
 * render. Data reaches the page only through `ctx.locals`, which marks the
 * request (`_markPerVisitor`); every response leaves through `finish`.
 */

type Host = { __PYREON_REQUEST_REGISTRY__?: (name: string) => Map<string, unknown> | undefined }

const registry = (name: string): Map<string, unknown> | undefined =>
  (globalThis as Host).__PYREON_REQUEST_REGISTRY__?.(name)

const Who: Context<string> = { id: Symbol('who'), defaultValue: 'nobody' }

async function readStream(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  let out = ''
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out += value
  }
}

describe('handler scope: per request', () => {
  test('middleware state is per request: registries, owner, context stack', async () => {
    const seen: unknown[] = []
    for (const who of ['alice', 'bob']) {
      const scope = _openHandlerScope(new Request('http://x/'))
      await scope.run(async () => {
        seen.push(registry('store')!.get('user'))
        registry('store')!.set('user', who)
        provide(Who, who)
        seen.push(useContext(Who))
      })
      scope.release()
    }
    expect(seen).toEqual([undefined, 'alice', undefined, 'bob'])
  })

  test('the owner scope stops (effects disposed) when the last hold goes', async () => {
    const s = signal(0)
    let runs = 0
    const scope = _openHandlerScope(new Request('http://x/'))
    await scope.run(async () => {
      effect(() => {
        s()
        runs++
      })
    })
    s.set(1)
    expect(runs).toBe(2)
    scope.release()
    scope.release() // idempotent
    s.set(2)
    expect(runs).toBe(2)
  })

  test('a nested entry for the SAME Request joins; another Request gets its own scope', async () => {
    const req = new Request('http://x/')
    const outer = _openHandlerScope(req)
    await outer.run(async () => {
      registry('store')!.set('k', 'outer')
      const same = _openHandlerScope(req)
      expect(await same.run(async () => registry('store')!.get('k'))).toBe('outer')
      same.release()
      const other = _openHandlerScope(new Request('http://x/revalidate'))
      expect(await other.run(async () => registry('store')!.get('k'))).toBeUndefined()
      other.release()
      // The joined release did not end the outer scope.
      expect(registry('store')!.get('k')).toBe('outer')
    })
    outer.release()
  })
})

describe('_awaitRender: what a cache hears of a render', () => {
  const heard = vi.fn()
  beforeEach(() => void heard.mockClear())
  const marked = ({ marks }: AwaitedRender) => [...marks].map((mark) => mark.perVisitor)
  /** A handler that renders a page which reads the visitor when `reads`. */
  const answer = async (req: Request, reads: boolean) => {
    const scope = _openHandlerScope(req)
    await scope.run(async () => runWithRequestContext(async () => void (reads && _currentRequest())))
    scope.release()
  }

  test('hears the handler of the same request and, when it may be copied, of a copy, in any context', async () => {
    for (const mayBeCopied of [false, true]) {
      const awaited = _awaitRender(new Request('http://x/'), mayBeCopied, heard)
      const other = _openHandlerScope(new Request('http://x/other'))
      await other.run(() => answer(awaited.request, false))
      expect(marked(awaited)).toEqual([false])
      await answer(new Request(new Request(awaited.request)), true)
      expect(marked(awaited)).toEqual(mayBeCopied ? [false, true] : [false])
      awaited.end()
      other.release()
    }
  })

  test('says which request a copy was made of, until the end', () => {
    const [req, plain] = [new Request('http://x/'), new Request('http://x/')]
    const awaited = _awaitRender(req, true, heard)
    const copied = new Request('http://x/other', new Request(awaited.request))
    expect([req, copied, plain].map((request) => _awaitedRequest(request))).toEqual([req, req, undefined])
    awaited.end()
    expect([req, copied].map((request) => _awaitedRequest(request))).toEqual([undefined, undefined])
  })

  test('hears nothing of a request that is not its own, nor of a copy after the end', async () => {
    const awaited = _awaitRender(new Request('http://x/'), true, heard)
    const copied = new Request(awaited.request)
    await answer(new Request('http://x/'), true)
    await answer(new Request('http://x/', { headers: { 'x-pyreon-render': 'guess' } }), true)
    awaited.end()
    awaited.end()
    await answer(copied, true)
    await answer(awaited.request, true)
    expect(marked(awaited)).toEqual([])
    expect(awaited.request.headers.has('x-pyreon-render')).toBe(false)
  })

  test('hears that its code called a handler with a request nobody waits for', async () => {
    const req = new Request('http://x/')
    const scope = _openHandlerScope(req)
    const awaited = _awaitRender(req, true, heard)
    await scope.run(() => answer(req, false))
    expect([awaited.calledOther, marked(awaited), heard.mock.calls.length]).toEqual([false, [false], 1])
    await scope.run(() => answer(new Request('http://x/own'), false))
    expect([awaited.calledOther, marked(awaited), heard.mock.calls.length]).toEqual([true, [false], 2])
    awaited.end()
    scope.release()
  })

  test('hears code that renders for the request itself, and nothing of a render without one', async () => {
    const awaited = _awaitRender(new Request('http://x/'), true, heard)
    await runWithRequestContext(async () => {})
    await runWithRequestContext(async () => {}, { request: new Request('http://x/') })
    expect([marked(awaited), heard.mock.calls.length]).toEqual([[], 0])
    await runWithRequestContext(async () => void _currentRequest(), { request: new Request(awaited.request) })
    expect([marked(awaited), awaited.calledOther, heard.mock.calls.length]).toEqual([[true], false, 1])
    awaited.end()
  })

  test('gives the render the signal of the cache, of the inner one first', () => {
    const [visitor, outer, inner] = [new AbortController(), new AbortController(), new AbortController()]
    const req = new Request('http://x/', { signal: visitor.signal })
    expect(_renderSignal(req)).toBe(req.signal)
    const first = _awaitRender(req, true, heard, outer.signal)
    expect(_renderSignal(new Request(first.request))).toBe(outer.signal)
    const second = _awaitRender(first.request, true, heard)
    expect(_renderSignal(second.request)).toBe(outer.signal)
    second.end()
    const third = _awaitRender(first.request, true, heard, inner.signal)
    expect(_renderSignal(new Request(third.request))).toBe(inner.signal)
    third.end()
    first.end()
    expect(_renderSignal(req)).toBe(req.signal)
  })

  test('hears it through a cache inside this one', async () => {
    const outer = _awaitRender(new Request('http://x/'), true, heard)
    const inner = _awaitRender(outer.request, true, heard)
    const scope = _openHandlerScope(inner.request)
    await scope.run(async () => _noteAppMiddleware())
    scope.release()
    expect([outer.ranMiddleware, inner.ranMiddleware]).toEqual([true, true])
    inner.end()
    outer.end()
  })

  test('hears that middleware of the app ran in the render, of a copy too, and not before or after it', async () => {
    /** A handler with middleware. */
    const guarded = async (req: Request) => {
      const scope = _openHandlerScope(req)
      await scope.run(async () => _noteAppMiddleware())
      scope.release()
    }
    _noteAppMiddleware()
    for (const copy of [(req: Request) => req, (req: Request) => new Request(req)]) {
      const req = new Request('http://x/')
      const outer = _awaitRender(req, true, heard)
      // What the inner cache runs in front of itself: only the outer one is asked for the page behind it.
      await guarded(copy(outer.request))
      const inner = _awaitRender(outer.request, true, heard)
      await answer(copy(inner.request), false)
      await guarded(new Request('http://x/'))
      expect([outer.ranMiddleware, inner.ranMiddleware]).toEqual([true, false])
      await guarded(copy(inner.request))
      expect([outer.ranMiddleware, inner.ranMiddleware]).toEqual([true, true])
      inner.end()
      outer.end()

      const next = _awaitRender(req, true, heard)
      next.end()
      await guarded(req)
      expect(next.ranMiddleware).toBe(false)
    }
  })

  test('a cache inside another one: both hear the handler', async () => {
    const outer = _awaitRender(new Request('http://x/'), true, heard)
    const inner = _awaitRender(new Request(outer.request), true, heard)
    await answer(new Request(inner.request), true)
    expect([marked(outer), marked(inner)]).toEqual([[true], [true]])
    inner.end()
    // A copy made now is the outer one's again.
    await answer(new Request(inner.request), false)
    expect([marked(outer), marked(inner)]).toEqual([[true, false], [true]])

    outer.end()

    // Known by the request alone: the outer one still waits when the inner one, for the very same request, ends.
    const req = new Request('http://x/')
    const [first, second] = [_awaitRender(req, false, heard), _awaitRender(req, false, heard)]
    second.end()
    await answer(req, true)
    expect([marked(first), marked(second)]).toEqual([[true], []])
    first.end()
  })
})

describe('render APIs never inherit a handler frame', () => {
  test('renderToString in a handler frame: fresh registries, context, owner and ids (G8, G4)', async () => {
    const scope = _openHandlerScope(new Request('http://x/'))
    const html = await scope.run(async () => {
      registry('store')!.set('user', 'admin')
      provide(Who, 'admin')
      createUniqueId()
      createUniqueId()
      const handlerOwner = _requestOwner()
      const Mail = (): ReturnType<typeof h> =>
        h(
          'p',
          null,
          `user=${String(registry('store')!.get('user'))};who=${useContext(Who)};id=${createUniqueId()};own=${
            _requestOwner() === handlerOwner
          }`,
        )
      // Two mails in one request (bulk mail): each its own request frame.
      return [await renderToString(h(Mail, null)), await renderToString(h(Mail, null))]
    })
    scope.release()
    expect(html).toEqual([
      '<p>user=undefined;who=nobody;id=pyreon-1;own=false</p>',
      '<p>user=undefined;who=nobody;id=pyreon-1;own=false</p>',
    ])
  })

  test('renderToStream in a handler frame: fresh', async () => {
    const scope = _openHandlerScope(new Request('http://x/'))
    const html = await scope.run(async () => {
      registry('store')!.set('user', 'admin')
      provide(Who, 'admin')
      return readStream(renderToStream(h(() => h('p', null, `${String(registry('store')!.get('user'))}/${useContext(Who)}`), null)))
    })
    scope.release()
    expect(html).toBe('<p>undefined/nobody</p>')
  })

  test('runWithRequestContext in a handler frame: fresh (renderPage, islands, the data endpoint)', async () => {
    const scope = _openHandlerScope(new Request('http://x/'))
    const seen = await scope.run(async () => {
      registry('store')!.set('user', 'admin')
      return runWithRequestContext(async () => registry('store')!.get('user'))
    })
    scope.release()
    expect(seen).toBeUndefined()
  })

  test('styler bag: the handler has its own (never the process buffer); a page render never sees it (B5, round-4 #5)', async () => {
    const bag = (): Record<string, unknown> | undefined =>
      (globalThis as { __PYREON_STYLER_REQUEST_STATE__?: () => Record<string, unknown> | undefined }).__PYREON_STYLER_REQUEST_STATE__?.()
    expect(bag()).toBeUndefined()
    const scope = _openHandlerScope(new Request('http://x/'))
    await scope.run(async () => {
      const own = bag()
      expect(own).toBeDefined()
      own!.rules = 'alice-css'
      // A bare renderToString (an email) shares the handler's bag, so the
      // caller's getStyleTag() after it returns reads what it rendered.
      await renderToString(h(() => {
        expect(bag()).toBe(own)
        return h('i', null)
      }, null))
      // A page render gets a fresh one.
      await runWithRequestContext(async () => {
        expect(bag()).not.toBe(own)
        expect(bag()!.rules).toBeUndefined()
      })
      await readStream(renderToStream(h(() => {
        expect(bag()!.rules).toBeUndefined()
        return h('i', null)
      }, null)))
    })
    scope.release()
  })

  test('inside a render frame they still inherit it (runWithRequestContext + renderToString recipe)', async () => {
    const html = await runWithRequestContext(async () => {
      registry('store')!.set('user', 'carol')
      provide(Who, 'carol')
      return renderToString(h(() => h('p', null, `${String(registry('store')!.get('user'))}/${useContext(Who)}`), null))
    })
    expect(html).toBe('<p>carol/carol</p>')
  })

  test('a continuation of the handler that runs after a render began sees only the handler (S4, F2a, G2)', async () => {
    let late!: () => void
    const lateGate = new Promise<void>((r) => (late = r))
    const scope = _openHandlerScope(new Request('http://x/'))
    let lateSaw: unknown
    let renderSaw: unknown
    await scope.run(async () => {
      // An un-awaited middleware continuation.
      void lateGate.then(() => {
        registry('store')!.set('user', 'alice')
        lateSaw = registry('store')!.get('user')
      })
      await runWithRequestContext(async () => {
        late()
        await Promise.resolve()
        await Promise.resolve()
        renderSaw = registry('store')!.get('user')
      })
    })
    scope.release()
    expect(lateSaw).toBe('alice')
    expect(renderSaw).toBeUndefined()
  })
})

describe('a stream says whether the page is whole (`_requestShowedFallback`)', () => {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  const after = (ms: number, text: string) => h((async () => (await wait(ms), h('p', null, text))) as never, null)
  const part = (ms: number, fallback: VNodeChild = 'wait') => h(Suspense, { fallback }, after(ms, 'part'))
  const whole = async (page: VNodeChild, options: RenderToStreamOptions = {}) => {
    const scope = _openHandlerScope(new Request('http://x/'))
    let html = ''
    try {
      html = await scope.run(() => readStream(renderToStream(h('main', null, page), options)))
    } catch {
      html = 'failed'
    }
    scope.release()

    return { html, whole: !scope.showedFallback }
  }

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  test('a page that was rendered to its end is', async () => {
    expect(await whole(part(5))).toMatchObject({ html: expect.stringContaining('part'), whole: true })
    // The part that never came stood in a fallback, and the page no longer shows it.
    expect(await whole(h(Suspense, { fallback: part(60) }, after(5, 'content')), { suspenseTimeoutMs: 30 })).toMatchObject({
      html: expect.stringContaining('content'),
      whole: true,
    })
  })

  test('one with a part that was not ready in time is not', async () => {
    expect(await whole(part(60), { suspenseTimeoutMs: 10 })).toMatchObject({ html: expect.not.stringContaining('part'), whole: false })
  })

  test.each([
    ['in the shell', () => [after(30, 'shell'), part(1)]],
    ['while a part is not ready', () => part(60)],
  ])('one whose render was aborted %s is not', async (_when, page) => {
    const leaving = new AbortController()
    setTimeout(() => leaving.abort(), 10)
    expect((await whole(page() as VNodeChild, { signal: leaving.signal, suspenseTimeoutMs: Infinity })).whole).toBe(false)
  })

  test('one whose stream failed, or lacks what a hook writes, is not', async () => {
    const fail = () => {
      throw new Error('failed')
    }
    expect(await whole(fail)).toEqual({ html: 'failed', whole: false })
    expect((await whole(part(1), { interleave: fail })).whole).toBe(false)
  })
})

describe('the per-visitor mark', () => {
  test('a render opened in a handler frame marks the handler (one mark per request)', async () => {
    const scope = _openHandlerScope(new Request('http://x/'))
    await scope.run(async () => {
      expect(_requestPerVisitor()).toBe(false)
      await runWithRequestContext(async () => _markPerVisitor())
      expect(_requestPerVisitor()).toBe(true)
    })
    expect(scope.perVisitor).toBe(true)
    scope.release()
  })

  test('another request is never marked by it', async () => {
    const a = _openHandlerScope(new Request('http://x/a'))
    const b = _openHandlerScope(new Request('http://x/b'))
    await a.run(async () => _markPerVisitor())
    expect(await b.run(async () => _requestPerVisitor())).toBe(false)
    a.release()
    b.release()
  })

  test('finish: unmarked → the same response, headers untouched and never read', async () => {
    const scope = _openHandlerScope(new Request('http://x/'))
    const res = new Response('ok', { headers: { 'cache-control': 'public, s-maxage=60' } })
    const get = vi.spyOn(res.headers, 'get')
    const out = scope.run(() => scope.finish(res))
    expect(out).toBe(res)
    expect(get).not.toHaveBeenCalled()
    expect(out.headers.get('cache-control')).toBe('public, s-maxage=60')
  })

  test('finish: marked → private, every shared-cache header removed', async () => {
    const scope = _openHandlerScope(new Request('http://x/'))
    await scope.run(async () => _markPerVisitor())
    const out = scope.run(() =>
      scope.finish(
        new Response('ok', {
          headers: {
            'Cache-Control': 'public, max-age=60, s-maxage=600',
            'CDN-Cache-Control': 'max-age=60',
            'Vercel-CDN-Cache-Control': 'max-age=60',
            'Akamai-Cache-Control': 'max-age=60',
            'Surrogate-Control': 'max-age=60',
            'Edge-Control': 'cache-maxage=60',
            'X-Accel-Expires': '60',
            ETag: '"v1"',
          },
        }),
      ),
    )
    expect(Object.fromEntries(out.headers)).toEqual({
      'cache-control': 'private, max-age=60',
      'content-type': 'text/plain;charset=UTF-8',
      etag: '"v1"',
      [PER_VISITOR_HEADER]: 'locals',
    })
  })
})

describe('the header rule (F3 A–E, G5)', () => {
  test.each([
    [null, 'private, no-cache'],
    ['private', 'private'],
    ['public, max-age=60', 'private, max-age=60'],
    ['PUBLIC, S-MAXAGE=600, max-age=0', 'private, max-age=0'],
    ['private="set-cookie", public', 'private'],
    ['no-store', 'private, no-store'],
    ['public, proxy-revalidate, must-revalidate', 'private, must-revalidate'],
  ])('%s → %s', (input, expected) => {
    expect(_privateCacheControl(input)).toBe(expected)
  })

  test('immutable headers (a redirect) are copied onto a new response, body untouched', () => {
    const res = Response.redirect('http://x/login', 302)
    const out = _privateResponse(res)
    expect(out).not.toBe(res)
    expect(out.status).toBe(302)
    expect(out.headers.get('location')).toBe('http://x/login')
    expect(out.headers.get('cache-control')).toBe('private, no-cache')
  })
})

describe('holding a streamed body', () => {
  test('an effect created while a held body is read keeps running; the scope ends when the body ends', async () => {
    const s = signal(0)
    const req = new Request('http://x/')
    const scope = _openHandlerScope(req)
    let runs = 0
    const res = await scope.run(async () => {
      const body = new ReadableStream<Uint8Array>({
        pull(c) {
          if (runs === 0) {
            effect(() => {
              s()
              runs++
            })
          }
          c.enqueue(new Uint8Array([1]))
          if (runs >= 1) c.close()
        },
      })

      return _holdResponseBody(new Response(body), req)
    })
    const out = scope.run(() => scope.finish(res))
    const reader = out.body!.getReader()
    await reader.read()
    s.set(1)
    expect(runs).toBe(2) // alive while the body is open
    while (!(await reader.read()).done) {
      /* drain */
    }
    s.set(2)
    expect(runs).toBe(2) // disposed with the request
  })

  test('without the hold an effect created after the handler returned dies at once, and dev warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = signal(0)
    const scope = _openHandlerScope(new Request('http://x/'))
    let runs = 0
    let later!: () => void
    const gate = new Promise<void>((r) => (later = r))
    const done = scope.run(async () => {
      await gate
      effect(() => {
        s()
        runs++
      })
    })
    scope.release()
    later()
    await done
    s.set(1)
    expect(runs).toBe(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[Pyreon] An effect() or computed() was created after its server request ended'))
    warn.mockRestore()
  })

  test('only text/event-stream is held automatically; any other answer is the same object', async () => {
    const req = new Request('http://x/')
    const scope = _openHandlerScope(req)
    await scope.run(async () => {
      const json = Response.json({ a: 1 })
      expect(_holdEventStream(json, req)).toBe(json)
      const sse = new Response('data: 1\n\n', { headers: { 'content-type': 'text/event-stream' } })
      const held = _holdEventStream(sse, req)
      expect(held).not.toBe(sse)
      // Replaced unread (a hook answering with another response): released.
      _releaseResponseBody(held)
      expect(held.body!.locked).toBe(false)
    })
    scope.release()
  })

  test('outside a handler scope, or for HEAD, nothing is held', () => {
    const res = new Response('x')
    expect(_holdResponseBody(res, new Request('http://x/'))).toBe(res)
    expect(_holdResponseBody(res, new Request('http://x/', { method: 'HEAD' }))).toBe(res)
  })
})

describe('request-scope helpers', () => {
  it('_withHandlerScope: finishes a marked response private; a rejection releases the scope and rethrows', async () => {
    const { _withHandlerScope } = await import('../internal')
    const s = signal(0)
    let runs = 0
    const ok = _withHandlerScope(async () => {
      effect(() => {
        s()
        runs++
      })
      await runWithRequestContext(async () => _markPerVisitor())
      return new Response('x', { headers: { 'cache-control': 'public' } })
    })
    const res = await ok(new Request('http://x/'))
    expect(res.headers.get('cache-control')).toBe('private')
    s.set(1)
    expect(runs).toBe(1) // released
    const failing = _withHandlerScope(async () => {
      effect(() => {
        s()
        runs++
      })
      throw new Error('boom')
    })
    await expect(failing(new Request('http://x/'))).rejects.toThrow('boom')
    s.set(2)
    expect(runs).toBe(2) // released too
  })

  it('outside a handler scope: no mark, nothing to hold', () => {
    expect(_requestPerVisitor()).toBe(false)
    expect(() => _markPerVisitor()).not.toThrow()
    expect(_requestPerVisitor()).toBe(false)
  })

  it('_detachedRunner runs in the context it was taken in, not the caller’s', async () => {
    const { _detachedRunner } = await import('../internal')
    const { AsyncLocalStorage } = await import('node:async_hooks')
    const als = new AsyncLocalStorage<string>()
    const run = _detachedRunner()
    expect(als.run('caller', () => run(() => als.getStore()))).toBeUndefined()
  })

  it('_detachedRunner without AsyncLocalStorage.snapshot (an edge runtime): the work runs outside the visitor’s request scope', async () => {
    const { _detachedRunner } = await import('../internal')
    const { AsyncLocalStorage } = await import('node:async_hooks')
    const host = AsyncLocalStorage as unknown as { snapshot: unknown }
    const original = host.snapshot
    host.snapshot = undefined
    try {
      const run = _detachedRunner()
      const req = new Request('http://x/')
      const scope = _openHandlerScope(req)
      const seen = await scope.run(async () => {
        _markPerVisitor()
        registry('detached')!.set('who', 'alice')
        provide(Who, 'alice')

        return run(() => ({ mark: _requestPerVisitor(), registry: registry('detached'), who: useContext(Who) }))
      })
      scope.release()
      expect(seen).toEqual({ mark: false, registry: undefined, who: 'nobody' })
    } finally {
      host.snapshot = original
    }
  })

  it('a held body without a Content-Type warns once in dev (Bun drops a string body’s implicit type when it is re-wrapped)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      // A fresh copy of the module: its once-flag is unset whatever ran before.
      vi.resetModules()
      const fresh = await import('../request-scope')
      const req = new Request('http://x/')
      const scope = fresh._openHandlerScope(req)
      const hold = (init?: ResponseInit) => scope.run(() => fresh._holdResponseBody(new Response(new ReadableStream(), init), req))
      hold({ headers: { 'content-type': 'text/plain' } })
      const said = () => warn.mock.calls.filter((c) => String(c[0]).includes('holdUntilBodyEnds: the held response has no Content-Type')).length
      expect(said()).toBe(0)
      hold()
      hold()
      scope.release()
      expect(said()).toBe(1)
    } finally {
      warn.mockRestore()
    }
  })

  it('a held body: an aborted request releases at once; abort later releases; cancel releases; a failing body errors and releases', async () => {
    const make = (body: ReadableStream<Uint8Array>, signal?: AbortSignal) => {
      const req = new Request('http://x/', signal ? { signal } : {})
      const scope = _openHandlerScope(req)
      const held = scope.run(() => _holdResponseBody(new Response(body), req))
      scope.release()

      return { held, scope }
    }
    const pre = new AbortController()
    pre.abort()
    const a = make(new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array([1])) }), pre.signal)
    expect(a.held.body).not.toBeNull()

    const later = new AbortController()
    const b = make(new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array([1])) }), later.signal)
    later.abort()
    expect(b.held.body).not.toBeNull()

    let cancelled = false
    const c = make(new ReadableStream({ pull: (ctl) => ctl.enqueue(new Uint8Array([1])), cancel: () => { cancelled = true } }))
    await c.held.body!.cancel('bye')
    expect(cancelled).toBe(true)

    const d = make(new ReadableStream({ pull: () => { throw new Error('body failed') } }))
    await expect(d.held.text()).rejects.toThrow('body failed')
  })

  it('_releaseResponseBody leaves a response it did not hold, or one already being read, alone', async () => {
    const plain = new Response('x')
    _releaseResponseBody(plain)
    expect(await plain.text()).toBe('x')
    const req = new Request('http://x/')
    const scope = _openHandlerScope(req)
    const held = scope.run(() => _holdResponseBody(new Response(new ReadableStream({ pull: (c) => { c.enqueue(new Uint8Array([7])); c.close() } })), req))
    scope.release()
    const reader = held.body!.getReader()
    _releaseResponseBody(held) // locked: left to its reader
    expect((await reader.read()).value).toEqual(new Uint8Array([7]))
  })
})
