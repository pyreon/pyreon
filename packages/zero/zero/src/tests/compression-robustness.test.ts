// @vitest-environment node
/**
 * #4992 review findings: the compression hook must never hand back a body it
 * already locked (a source error used to leave the ORIGINAL, locked response,
 * and the node runner crashed on it), must honour backpressure and cancel,
 * must not hold a stream back where it cannot flush (`CompressionStream`
 * fallback, edge `node:zlib` stub), and must deliver server-sent events as
 * they happen.
 */
import { constants, gunzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import type { ApiRouteEntry } from '../api-routes'
import { compressionMiddleware } from '../compression'
import { createServer } from '../entry-server'
import { _setZlibLoaderForTests, applyResponseHooks, compressStream } from '../internal-server'
import { onResponse } from '../response-hooks'

afterEach(() => _setZlibLoaderForTests())

const TEXT = 'compressible text body. '.repeat(400) // ~9.6 KB
const enc = new TextEncoder()

function api(pattern: string, GET: () => Response): ApiRouteEntry {
  return { pattern, module: { GET: () => GET() } as never }
}

function erroring(prefix: Uint8Array[], delayMs = 0): ReadableStream<Uint8Array> {
  let i = 0
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (i < prefix.length) {
        if (delayMs && i > 0) await new Promise((r) => setTimeout(r, delayMs))
        controller.enqueue(prefix[i++] as Uint8Array)
        return
      }
      controller.error(new Error('source broke'))
    },
  })
}

function server(GET: () => Response, middleware = [compressionMiddleware()]) {
  return createServer({ routes: [], apiRoutes: [api('/x', GET)], middleware })
}

const req = (accept = 'gzip') => new Request('http://h/x', { headers: { 'Accept-Encoding': accept } })

async function drain(res: Response): Promise<{ bytes: Uint8Array; error: unknown }> {
  const reader = (res.body as ReadableStream<Uint8Array>).getReader()
  const parts: Uint8Array[] = []
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
    }
  } catch (error) {
    return { bytes: Buffer.concat(parts), error }
  }

  return { bytes: Buffer.concat(parts), error: null }
}

const textStream = (prefix: Uint8Array[], delayMs?: number) => () =>
  new Response(erroring(prefix, delayMs), { headers: { 'Content-Type': 'text/plain' } })

describe('a body that errors never leaves a locked response behind', () => {
  it.each([
    ['before the first byte', [] as Uint8Array[]],
    ['before the threshold', [enc.encode('a'.repeat(300))]],
    ['after the threshold', [enc.encode(TEXT)]],
  ])('%s: the response is readable and ends with the source error', async (_name, prefix) => {
    const res = await server(textStream(prefix))(req())
    expect(res.status).toBe(200)
    expect(res.body?.locked).toBe(false)
    const { error } = await drain(res)
    expect(String(error)).toContain('source broke')
  })

  it('mid-stream (a later, slower chunk): compressed bytes, then the error', async () => {
    const res = await server(textStream([enc.encode(TEXT), enc.encode(TEXT)], 20))(req())
    expect(res.headers.get('content-encoding')).toBe('gzip')
    const { bytes, error } = await drain(res)
    expect(String(error)).toContain('source broke')
    expect(bytes.byteLength).toBeGreaterThan(0)
  })

  it('applyResponseHooks answers 500 instead of returning a body a hook locked and then threw on', async () => {
    const request = new Request('http://h/')
    onResponse({ req: request } as never, async (res) => {
      res.body?.getReader()
      throw new Error('hook gave up after locking')
    })
    const out = await applyResponseHooks(request, new Response('x'))
    expect(out.status).toBe(500)
    expect(out.body?.locked).toBe(false)
  })

  it('a hook that throws before touching the body is skipped', async () => {
    const request = new Request('http://h/')
    onResponse({ req: request } as never, () => {
      throw new Error('early')
    })
    const out = await applyResponseHooks(request, new Response('kept'))
    expect(await out.text()).toBe('kept')
  })
})

describe('backpressure and cancel', () => {
  function counted(): { stream: ReadableStream<Uint8Array>; pulls: () => number; cancelled: () => boolean } {
    let pulls = 0
    let cancelled = false
    // Incompressible-ish text so the compressor produces output steadily.
    const chunk = () => enc.encode(Array.from({ length: 2048 }, () => Math.random().toString(36).slice(2, 10)).join(''))

    return {
      stream: new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls++
          controller.enqueue(chunk())
        },
        cancel() {
          cancelled = true
        },
      }),
      pulls: () => pulls,
      cancelled: () => cancelled,
    }
  }

  it('an unread output stops pulling the source', async () => {
    const src = counted()
    const out = (await compressStream(src.stream, 'gzip')) as ReadableStream<Uint8Array>
    await new Promise((r) => setTimeout(r, 300))
    const idle = src.pulls()
    // Bounded by the stream/zlib buffers, not by time: a push-based compressor
    // pulled thousands of chunks (tens of MiB) here.
    expect(idle).toBeLessThan(40)
    await new Promise((r) => setTimeout(r, 200))
    expect(src.pulls()).toBe(idle)
    // Reading resumes the flow, once the output that was waiting is read.
    const reader = out.getReader()
    let ended = false
    while (src.pulls() === idle && !ended) ended = (await reader.read()).done
    expect(src.pulls()).toBeGreaterThan(idle)
    await reader.cancel()
  })

  it('cancelling the output (client disconnect) cancels the source and stops pulling', async () => {
    const src = counted()
    const out = (await compressStream(src.stream, 'br')) as ReadableStream<Uint8Array>
    const reader = out.getReader()
    await reader.read()
    await reader.cancel('client gone')
    expect(src.cancelled()).toBe(true)
    const after = src.pulls()
    await new Promise((r) => setTimeout(r, 100))
    expect(src.pulls()).toBe(after)
  })
})

describe('server-sent events', () => {
  function sse(): Response {
    let n = 0
    return new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (n > 0) await new Promise((r) => setTimeout(r, 80))
          n++
          if (n > 3) return controller.close()
          controller.enqueue(enc.encode(`data: event-${n} ${'x'.repeat(600)}\n\n`))
        },
      }),
      { headers: { 'Content-Type': 'text/event-stream' } },
    )
  }

  it('are compressed and flushed per event: event 1 decodes before event 2 exists', async () => {
    const res = await server(sse)(req())
    expect(res.headers.get('content-encoding')).toBe('gzip')
    const reader = (res.body as ReadableStream<Uint8Array>).getReader()
    const parts: Buffer[] = []
    let atFirst = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(Buffer.from(value))
      const text = gunzipSync(Buffer.concat(parts), { finishFlush: constants.Z_SYNC_FLUSH }).toString()
      if (!atFirst && text.includes('event-1')) atFirst = text
    }
    expect(atFirst).toContain('event-1')
    expect(atFirst).not.toContain('event-2')
    expect(gunzipSync(Buffer.concat(parts)).toString()).toContain('event-3')
  })

  it('`filter` can exclude them', async () => {
    const res = await server(sse, [
      compressionMiddleware({ filter: (_q, r) => !r.headers.get('content-type')?.startsWith('text/event-stream') }),
    ])(req())
    expect(res.headers.get('content-encoding')).toBeNull()
    expect(new TextDecoder().decode((await drain(res)).bytes)).toContain('event-3')
  })
})

describe('runtimes without a flushing zlib', () => {
  const sized = () => new Response(TEXT, { headers: { 'Content-Type': 'text/plain', 'Content-Length': String(TEXT.length) } })
  const streamed = () =>
    new Response(new Blob([TEXT]).stream(), { headers: { 'Content-Type': 'text/plain' } })

  // zero's edge bundle: every export of a Node builtin is a function that throws.
  const thrower = () => {
    throw new Error('[Pyreon] A Node builtin is not available on the edge runtime.')
  }
  const edgeStub = async () => ({
    createGzip: thrower,
    createBrotliCompress: thrower,
    createZstdCompress: thrower,
    createDeflate: thrower,
    constants: thrower,
    default: new Proxy({}, { get: (_t, k) => (typeof k === 'string' ? thrower : undefined) }),
  })

  it.each([
    ['no node:zlib', () => Promise.reject(new Error('no zlib'))],
    ['the edge node:zlib stub', edgeStub],
  ])('%s: br is not offered; a known-length body is gzip-compressed via CompressionStream', async (_n, loader) => {
    _setZlibLoaderForTests(loader as () => Promise<unknown>)
    const res = await server(sized)(req('br, gzip'))
    expect(res.headers.get('content-encoding')).toBe('gzip')
    expect(gunzipSync(Buffer.from(await res.arrayBuffer())).toString()).toBe(TEXT)
  })

  it.each([
    ['no node:zlib', () => Promise.reject(new Error('no zlib'))],
    ['the edge node:zlib stub', edgeStub],
  ])('%s: a body of unknown length (a stream) is sent as is, not held back', async (_n, loader) => {
    _setZlibLoaderForTests(loader as () => Promise<unknown>)
    const res = await server(streamed)(req('gzip'))
    expect(res.headers.get('content-encoding')).toBeNull()
    expect(res.headers.get('vary')).toBe('Accept-Encoding')
    expect(await res.text()).toBe(TEXT)
  })
})

// #4995 CI (ubuntu, Node 26.13): with compression attached, a client that left
// during the render left the source uncancelled (the engine had already read a
// short body to its end; whether a cancel reached it depended on timing and on
// how the platform propagates cancel through a transform). The middleware now
// wires the request's signal itself: an already-gone request gets no work, and
// an abort while compressing cancels the SOURCE directly, whether or not
// anyone cancels the output.
describe('the request signal reaches the source directly', () => {
  function endless(): { stream: ReadableStream<Uint8Array>; pulls: () => number; cancelled: () => number } {
    let pulls = 0
    let cancelled = 0
    return {
      stream: new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            pulls++
            controller.enqueue(enc.encode(TEXT))
          },
          cancel() {
            cancelled++
          },
        },
        { highWaterMark: 0 },
      ),
      pulls: () => pulls,
      cancelled: () => cancelled,
    }
  }

  it('a request whose signal already aborted: the source is cancelled unread, no compression', async () => {
    const src = endless()
    const gone = new AbortController()
    gone.abort(new Error('client left'))
    const request = new Request('http://h/x', { headers: { 'Accept-Encoding': 'gzip' }, signal: gone.signal })
    const res = await server(() => new Response(src.stream, { headers: { 'Content-Type': 'text/plain' } }))(request)
    expect(res.headers.get('content-encoding')).toBeNull()
    await new Promise((r) => setTimeout(r, 20))
    expect(src.cancelled()).toBe(1)
    expect(src.pulls()).toBe(0)
  })

  it.each([
    ['node:zlib', undefined],
    ['CompressionStream', () => Promise.reject(new Error('no zlib'))],
  ])('%s: an abort mid-stream cancels the source once, with nobody cancelling the output', async (_n, loader) => {
    if (loader) _setZlibLoaderForTests(loader as () => Promise<unknown>)
    const src = endless()
    const signal = new AbortController()
    const out = (await compressStream(src.stream, 'gzip', signal.signal)) as ReadableStream<Uint8Array>
    const reader = out.getReader()
    await reader.read()
    signal.abort(new Error('client left'))
    await expect(reader.read()).rejects.toThrow('client left')
    await new Promise((r) => setTimeout(r, 20))
    expect(src.cancelled()).toBe(1)
    const after = src.pulls()
    await new Promise((r) => setTimeout(r, 50))
    expect(src.pulls()).toBe(after)
  })
})
