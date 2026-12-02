// @vitest-environment node
/**
 * Every settle path of the streaming compressor, on both engines (`node:zlib`
 * and the `CompressionStream` fallback): what reaches the consumer and what
 * happens to the source when the request is already gone, when the output is
 * cancelled while the source is idle, when the source errors, sends empty
 * chunks or finishes before anyone reads, and which codings a runtime offers.
 */
import * as zlib from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { _setZlibLoaderForTests, compressStream, negotiateEncoding } from '../internal-server'
import { onResponse, applyResponseHooks } from '../response-hooks'
import { precompressStaticFiles } from '../adapters/precompress'

afterEach(() => _setZlibLoaderForTests())

const TEXT = 'compressible text body. '.repeat(200)
const enc = new TextEncoder()
const NO_ZLIB = (): Promise<unknown> => Promise.reject(new Error('no zlib'))

interface Probe {
  stream: ReadableStream<Uint8Array | string>
  pulls: () => number
  cancelled: () => number
}

/** A source scripted chunk by chunk: a value, `'error'`, `'idle'` (never answers) or the end. */
function scripted(steps: (Uint8Array | string | 'error' | 'idle')[]): Probe {
  let pulls = 0
  let cancelled = 0
  let i = 0

  return {
    stream: new ReadableStream<Uint8Array | string>(
      {
        pull(controller) {
          pulls++
          const step = steps[i++]
          if (step === undefined) return controller.close()
          if (step === 'error') return controller.error(new Error('source broke'))
          if (step === 'idle') return new Promise<void>(() => {})
          controller.enqueue(step)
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

async function readAll(out: ReadableStream<Uint8Array>): Promise<Buffer> {
  const parts: Uint8Array[] = []
  const reader = out.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return Buffer.concat(parts)
    parts.push(value)
  }
}

const tick = (ms = 20): Promise<void> => new Promise((r) => setTimeout(r, ms))

describe.each([
  ['node:zlib', undefined],
  ['CompressionStream', NO_ZLIB],
])('%s engine', (_name, loader) => {
  const compress = async (
    src: Probe,
    signal?: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>> => {
    if (loader) _setZlibLoaderForTests(loader)
    const out = await compressStream(src.stream, 'gzip', signal)
    expect(out).not.toBeNull()

    return out as ReadableStream<Uint8Array>
  }

  it('string chunks and empty chunks: the output decodes to exactly the text', async () => {
    const src = scripted([TEXT.slice(0, 100), new Uint8Array(0), '', enc.encode(TEXT.slice(100))])
    const out = await compress(src)
    expect(zlib.gunzipSync(await readAll(out)).toString()).toBe(TEXT)
    expect(src.cancelled()).toBe(0)
  })

  it('a request already gone: the output errors with its reason, the source is cancelled unread', async () => {
    const src = scripted([TEXT])
    const gone = new AbortController()
    gone.abort(new Error('client left'))
    const out = await compress(src, gone.signal)
    await expect(out.getReader().read()).rejects.toThrow('client left')
    await tick()
    expect(src.cancelled()).toBe(1)
    expect(src.pulls()).toBe(0)
  })

  it('cancel while the source is idle: the pending read ends, the source is cancelled once', async () => {
    const src = scripted([TEXT, 'idle'])
    const out = await compress(src)
    const reader = out.getReader()
    const first = reader.read()
    await tick()
    await reader.cancel('client gone')
    await first
    await tick()
    expect(src.cancelled()).toBe(1)
    const pulls = src.pulls()
    await tick(50)
    expect(src.pulls()).toBe(pulls)
  })

  it('a source error after some bytes errors the output (never a clean end)', async () => {
    const src = scripted([TEXT, 'error'])
    const out = await compress(src)
    await expect(readAll(out)).rejects.toThrow()
  })

  it('an abort after the end leaves no listener and changes nothing', async () => {
    const src = scripted([TEXT])
    const signal = new AbortController()
    const out = await compress(src, signal.signal)
    expect(zlib.gunzipSync(await readAll(out)).toString()).toBe(TEXT)
    signal.abort(new Error('late'))
    await tick()
    expect(src.cancelled()).toBe(0)
  })
})

describe('node:zlib engine: cancel after the compressor finished', () => {
  it('an unread output that already ended: cancelling it does not touch the finished source', async () => {
    const src = scripted([TEXT])
    const out = (await compressStream(src.stream, 'br')) as ReadableStream<Uint8Array>
    // Let the engine read the short source, compress and end, with nobody reading.
    await tick(50)
    await out.getReader().cancel('client gone')
    expect(src.cancelled()).toBe(0)
    expect(src.pulls()).toBe(2)
  })
})

describe('which codings a runtime offers', () => {
  it('without zlib, br is not produced (null), gzip is', async () => {
    _setZlibLoaderForTests(NO_ZLIB)
    expect(await compressStream(scripted([TEXT]).stream, 'br')).toBeNull()
    expect(await compressStream(scripted([TEXT]).stream, 'gzip')).not.toBeNull()
  })

  it('a zlib without zstd: zstd is not produced (null), gzip still is', async () => {
    const {
      createZstdCompress: _omit,
      default: _default,
      ...withoutZstd
    } = zlib as unknown as Record<string, unknown>
    _setZlibLoaderForTests(async () => withoutZstd)
    expect(await compressStream(scripted([TEXT]).stream, 'zstd')).toBeNull()
    const out = (await compressStream(
      scripted([TEXT]).stream,
      'gzip',
    )) as ReadableStream<Uint8Array>
    expect(zlib.gunzipSync(await readAll(out)).toString()).toBe(TEXT)
  })

  it('an Accept-Encoding parameter that is not q (or has no value) does not change the weight', () => {
    expect(negotiateEncoding('gzip;level, br;q=0', ['br', 'gzip']).encoding).toBe('gzip')
    expect(negotiateEncoding('br;foo=1;q=0.5, gzip;q=0.4', ['br', 'gzip']).encoding).toBe('br')
  })
})

describe('response hooks', () => {
  it('two hooks for one request run in registration order', async () => {
    const req = new Request('http://h/x')
    onResponse({ req } as never, async (res) => new Response(`${await res.text()}+a`))
    onResponse({ req } as never, async (res) => new Response(`${await res.text()}+b`))
    expect(await (await applyResponseHooks(req, new Response('body'))).text()).toBe('body+a+b')
  })
})

describe('precompressStaticFiles', () => {
  it('a client dir that does not exist compresses nothing', async () => {
    expect(await precompressStaticFiles('/nonexistent-pyreon-precompress-dir')).toBe(0)
  })
})
