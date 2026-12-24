// <ErrorBoundary> during a server render (#5185), the request half: what a
// caught error tells the request's handler (status, the caught-error listener,
// "already reported"), a boundary rendered outside any request, the server's
// no-op `reset`, an async fallback, a stream boundary released by a full flush
// batch, and the server side of the fallback marker (`serverFallback`).
import { ErrorBoundary, h, registerErrorHandler } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { createErrorBoundary, SERVER_RENDER_ERROR_MESSAGE } from '@pyreon/core/internal'
import { _markFlowControl } from '@pyreon/reactivity/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _ssrNode, renderToStream, renderToString } from '../index'
import {
  _onRequestCaughtError,
  _openHandlerScope,
  _privateHeaders,
  _requestCaughtError,
  _requestFallbackStatus,
  _requestReportedError,
  _setStreamFlushBytes,
} from '../internal'
import { serverFallback } from '../server-fallback'

async function collect(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
  let out = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    out += value
  }

  return out
}

const fallback = (err: unknown): VNodeChild => h('p', null, `fallback: ${(err as Error).message}`)

const thrower =
  (err: unknown): ComponentFn =>
  () => {
    throw err
  }

const Status500 = createErrorBoundary({ status: 500 })
const Status404 = createErrorBoundary({ status: 404 })

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

function quiet(): void {
  vi.spyOn(console, 'error').mockImplementation(() => {})
}

/** Renders `node` in a fresh handler scope; returns what the scope saw. */
async function inScope<T>(node: VNodeChild, read: () => T): Promise<{ html: string; seen: T }> {
  const scope = _openHandlerScope(new Request('http://localhost/'))
  try {
    return await scope.run(async () => ({ html: await renderToString(node as never), seen: read() }))
  } finally {
    scope.release()
  }
}

describe('what a caught error tells the request', () => {
  it('the status: a 500 boundary over a 404 one answers 500; a plain boundary leaves it alone', async () => {
    quiet()
    const both = h(
      'div',
      null,
      h(Status404, { fallback }, h(thrower(new Error('nf')), null)),
      h(Status500, { fallback }, h(thrower(new Error('route')), null)),
    )
    expect((await inScope(both, _requestFallbackStatus)).seen).toBe(500)
    expect((await inScope(h(Status404, { fallback }, h(thrower(new Error('nf')), null)), _requestFallbackStatus)).seen).toBe(404)
    expect((await inScope(h(ErrorBoundary, { fallback }, h(thrower(new Error('x')), null)), _requestFallbackStatus)).seen).toBeUndefined()
    expect(_requestFallbackStatus()).toBeUndefined()
  })

  it('the first real error a boundary caught; none for an answer like notFound(), whatever the status', async () => {
    quiet()
    const answer = new Error('Not Found')
    _markFlowControl(answer)
    const answered = h(createErrorBoundary({ status: 404, accepts: (err) => err === answer }), { fallback }, h(thrower(answer), null))
    const crashed = h(ErrorBoundary, { fallback: () => 'crashed' }, h(thrower(undefined), null))
    const seen = async (node: VNodeChild): Promise<unknown> =>
      (await inScope(node, () => [_requestFallbackStatus(), _requestCaughtError()])).seen

    expect(await seen(answered)).toEqual([404, undefined])
    // Any value can be thrown, so the error is boxed.
    expect(await seen(h('div', null, answered, crashed))).toEqual([404, { error: undefined }])
    expect(_requestCaughtError()).toBeUndefined()
  })

  it("a status boundary inside a part an enclosing boundary dropped does not count", async () => {
    quiet()
    const Rethrows: ComponentFn = () => {
      throw new Error('after the inner one')
    }
    const node = h(
      ErrorBoundary,
      { fallback },
      h('section', null, h(Status500, { fallback }, h(thrower(new Error('inner')), null)), h(Rethrows, null)),
    )
    const { html, seen } = await inScope(node, _requestFallbackStatus)
    expect(html).toContain('fallback: after the inner one')
    expect(html).not.toContain('fallback: inner')
    expect(seen).toBeUndefined()
  })

  it('the caught-error listener hears each error once; the first listener of the request wins; a rethrown error counts as reported', async () => {
    quiet()
    const err = new Error('shared')
    const first: unknown[] = []
    const second: unknown[] = []
    // A fallback that rethrows hands the same error to the outer boundary.
    const node = h(
      ErrorBoundary,
      { fallback },
      h(ErrorBoundary, { fallback: (e: unknown) => { throw e } }, h(thrower(err), null)),
    )
    const scope = _openHandlerScope(new Request('http://localhost/'))
    const { html, reported, other } = await scope.run(async () => {
      _onRequestCaughtError((e) => first.push(e))
      _onRequestCaughtError((e) => second.push(e))
      const html = await renderToString(node as never)

      return { html, reported: _requestReportedError(err), other: _requestReportedError(new Error('other')) }
    })
    scope.release()
    expect(html).toContain('fallback: shared')
    expect(first).toEqual([err])
    expect(second).toEqual([])
    expect([reported, other]).toEqual([true, false])
    // Outside a request: nothing to listen to, nothing reported.
    expect(() => _onRequestCaughtError(() => {})).not.toThrow()
    expect(_requestReportedError(err)).toBe(false)
  })
})

describe('a boundary rendered outside any request (a compiled helper called bare)', () => {
  it('renders its fallback and reports the error every time (no request to deduplicate in)', async () => {
    quiet()
    const reports: unknown[] = []
    const off = registerErrorHandler((ctx) => void reports.push(ctx.error))
    try {
      const err = new Error('bare')
      const node = h(Status500, { fallback }, h(thrower(err), null))
      // A boundary created without `read` gets no marker (it does not adopt a server fallback).
      expect(await _ssrNode(node)).toBe('<!--$--><p>fallback: bare</p><!--/$-->')
      await _ssrNode(node)
      expect(reports).toEqual([err, err])
      expect(_requestFallbackStatus()).toBeUndefined()
    } finally {
      off()
    }
  })
})

describe('the fallback on the server', () => {
  it('gets a reset that does nothing (a server render runs no effects)', async () => {
    quiet()
    const html = await renderToString(
      h(ErrorBoundary, {
        fallback: (err: unknown, reset: () => void) => {
          reset()
          return h('p', null, `after reset: ${(err as Error).message}`)
        },
      }, h(thrower(new Error('x')), null)) as never,
    )
    expect(html).toContain('after reset: x')
  })

  it('an async fallback renders in place; one that rejects fails the render', async () => {
    quiet()
    const Late: ComponentFn = (async () => h('p', null, 'late fallback')) as unknown as ComponentFn
    const ok = await renderToString(h(ErrorBoundary, { fallback: () => h(Late, null) }, h(thrower(new Error('x')), null)) as never)
    expect(ok).toContain('<p>late fallback</p>')
    const LateFail: ComponentFn = (async () => {
      throw new Error('fallback rejected')
    }) as unknown as ComponentFn
    await expect(
      renderToString(h(ErrorBoundary, { fallback: () => h(LateFail, null) }, h(thrower(new Error('x')), null)) as never),
    ).rejects.toThrow('fallback rejected')
  })
})

describe('a stream boundary that holds a full flush batch', () => {
  it('is released (its bytes stream as on a page without one); a failure after that is swapped for the fallback (#5185)', async () => {
    quiet()
    _setStreamFlushBytes(16)
    try {
      const Big: ComponentFn = () => h('p', null, 'x'.repeat(64))
      const html = await collect(
        renderToStream(h('main', null, h(ErrorBoundary, { fallback }, h(Big, null), h(thrower(new Error('late')), null))) as never),
      )
      // The released bytes went out; the fallback follows the range in a
      // template, with the script that swaps it in.
      expect(html).toContain('x'.repeat(64))
      expect(html).toContain('<!--pyreon-error--><!--/$--><!--pyreon-l:0--><template><!--$--><!--pyreon-eb:Error:late--><p>fallback: late</p><!--/$--></template><script>')
      expect(html).toMatch(/\}\)\(0,0,document\.currentScript\)<\/script><\/main>$/)
    } finally {
      _setStreamFlushBytes(4096)
    }
  })
})

describe('serverFallback (the marker hydration reads)', () => {
  it('development: the Error name and message, or the value of a non-Error, encoded so a comment never holds `--`', () => {
    const err = new TypeError('a -- b')
    expect(serverFallback(err)).toEqual({ shown: err, marker: 'pyreon-eb:TypeError:a%20%2D%2D%20b' })
    expect(serverFallback('plain')).toEqual({ shown: 'plain', marker: 'pyreon-eb:~:plain' })
  })

  it('production: a generic error and the bare marker, nothing of the thrown one', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { shown, marker } = serverFallback(new Error('secret'))
    expect(marker).toBe('pyreon-eb')
    expect((shown as Error).message).toBe(SERVER_RENDER_ERROR_MESSAGE)
  })
})

describe('_privateHeaders', () => {
  it('noStore: no-store whatever the response said; reason null sets no per-visitor header', () => {
    const headers = new Headers({ 'cache-control': 'public, max-age=60', 'cdn-cache-control': 'max-age=60' })
    _privateHeaders(headers, null, true)
    expect(headers.get('cache-control')).toBe('no-store')
    expect(headers.get('cdn-cache-control')).toBeNull()
    expect([...headers.keys()].some((k) => k.startsWith('x-pyreon'))).toBe(false)
  })
})
