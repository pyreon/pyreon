// ─── compression-engine.ts ──────────────────────────────────────────────────
//
// Internal, server-only: content-coding negotiation and the streaming
// compressor behind `compressionMiddleware` / `compressResponse`. Split out
// of the public `compression.ts` so these helpers are not public API; their
// unit tests reach them through `@pyreon/zero/internal-server`.
//
// `node:zlib` is imported lazily and each coding is PROBED by constructing
// a compressor once: it is the only API that can FLUSH (a streamed SSR
// response must reach the browser boundary by boundary; `CompressionStream`
// has no flush), and the only one with brotli and zstd (Node 22+, Bun 1.3+).
// A `typeof === 'function'` check is not enough: zero's edge bundle resolves
// `node:zlib` to a stub whose every export is a function that throws
// (`edgeNodeBuiltinsPlugin`). Without a working zlib, gzip/deflate fall back
// to `CompressionStream`, which cannot flush, so the caller only uses it for
// bodies of known length; br/zstd are not offered.

import type * as Zlib from 'node:zlib'

export type CompressionEncoding = 'br' | 'zstd' | 'gzip' | 'deflate'

/** The codings this module can produce, in the default server preference. */
export const ALL_ENCODINGS: readonly CompressionEncoding[] = ['br', 'zstd', 'gzip', 'deflate']

// ─── Negotiation (RFC 9110 §12.5.3) ─────────────────────────────────────────

export interface EncodingChoice {
  /** The coding to apply, or `null` to send the representation as is. */
  encoding: CompressionEncoding | null
  /** `false` when the client excluded `identity` (`identity;q=0`, or `*;q=0` without identity). */
  identityAcceptable: boolean
}

/**
 * Pick a content coding for an `Accept-Encoding` header value.
 *
 * - No header → no coding (a client that can decode says so).
 * - The highest q-value wins; a tie goes to the earlier entry of `supported`
 *   (the server's preference). `q=0` means "not acceptable".
 * - `*` gives its q-value to every coding not listed by name; `x-gzip` is an
 *   alias of `gzip`. Names are case-insensitive.
 * - A malformed q-value counts as `0`: the client did not clearly accept it.
 */
export function negotiateEncoding(
  header: string | null | undefined,
  supported: readonly CompressionEncoding[],
): EncodingChoice {
  if (header === null || header === undefined) return { encoding: null, identityAcceptable: true }
  const q = new Map<string, number>()
  for (const part of header.split(',')) {
    const segments = part.split(';')
    const name = (segments[0] ?? '').trim().toLowerCase()
    if (name === '') continue
    let value = 1
    for (let i = 1; i < segments.length; i++) {
      const param = segments[i] ?? ''
      const eq = param.indexOf('=')
      if (eq === -1 || param.slice(0, eq).trim().toLowerCase() !== 'q') continue
      const raw = param.slice(eq + 1).trim()
      const n = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(raw) ? Number(raw) : 0
      value = n
    }
    const key = name === 'x-gzip' ? 'gzip' : name
    q.set(key, Math.max(q.get(key) ?? 0, value))
  }
  const star = q.get('*')
  let encoding: CompressionEncoding | null = null
  let bestQ = 0
  for (const enc of supported) {
    const v = q.get(enc) ?? star ?? 0
    if (v > bestQ) {
      encoding = enc
      bestQ = v
    }
  }
  const identity = q.get('identity')
  const identityAcceptable = identity !== undefined ? identity > 0 : star !== 0

  return { encoding, identityAcceptable }
}

// ─── Runtime support ────────────────────────────────────────────────────────

type ZlibModule = typeof Zlib

interface Runtime {
  /** A `node:zlib` that really compresses, or `null`. */
  zlib: ZlibModule | null
  /** The codings `zlib` produced when probed. */
  codings: ReadonlySet<CompressionEncoding>
}

let runtimePromise: Promise<Runtime> | undefined
let zlibLoader: (() => Promise<unknown>) | undefined

/**
 * Test seam: load `node:zlib` through `loader` instead (an edge stub, a
 * rejecting import), or restore the real import with no argument.
 * @internal
 */
export function _setZlibLoaderForTests(loader?: () => Promise<unknown>): void {
  zlibLoader = loader
  runtimePromise = undefined
}

function probe(z: ZlibModule, encoding: CompressionEncoding): boolean {
  try {
    const { engine, flushKind } = createEngine(z, encoding)
    engine.destroy()
    return typeof flushKind === 'number'
  } catch {
    return false
  }
}

/** What this process can compress with (probed once). */
function loadRuntime(): Promise<Runtime> {
  runtimePromise ??= (zlibLoader ?? (() => import('node:zlib')))().then(
    (mod) => {
      const z = ((mod as { default?: ZlibModule }).default ?? mod) as ZlibModule
      const codings = new Set(ALL_ENCODINGS.filter((enc) => probe(z, enc)))
      return { zlib: codings.size > 0 ? z : null, codings }
    },
    () => ({ zlib: null, codings: new Set<CompressionEncoding>() }),
  )

  return runtimePromise
}

const hasCompressionStream = (): boolean => typeof CompressionStream !== 'undefined'

/** The subset of `wanted` this runtime can produce, order kept. */
export async function availableEncodings(
  wanted: readonly CompressionEncoding[],
): Promise<CompressionEncoding[]> {
  const rt = await loadRuntime()
  if (rt.zlib) return wanted.filter((enc) => rt.codings.has(enc))

  return wanted.filter((enc) => (enc === 'gzip' || enc === 'deflate') && hasCompressionStream())
}

/**
 * Whether this runtime can compress a STREAM without holding it back (a
 * flushing zlib). Without it, only bodies of known length are compressed:
 * `CompressionStream` emits nothing but a header until its input ends, which
 * would turn a streamed shell or server-sent events into one late chunk.
 */
export async function canFlush(): Promise<boolean> {
  return (await loadRuntime()).zlib !== null
}

// ─── Streaming compressor ───────────────────────────────────────────────────

/** Dynamic-response levels: fast enough per request, far smaller than identity. */
const BROTLI_QUALITY = 4
const GZIP_LEVEL = 6
const ZSTD_LEVEL = 3

type Engine = Zlib.Gzip & { flush(kind: number, callback: () => void): void }

function createEngine(z: ZlibModule, encoding: CompressionEncoding): { engine: Engine; flushKind: number } {
  const c = z.constants as Record<string, number>
  switch (encoding) {
    case 'br':
      return {
        engine: z.createBrotliCompress({
          params: { [c.BROTLI_PARAM_QUALITY as number]: BROTLI_QUALITY },
        }) as unknown as Engine,
        flushKind: c.BROTLI_OPERATION_FLUSH as number,
      }
    case 'zstd': {
      const create = (z as unknown as { createZstdCompress: (o: object) => Engine }).createZstdCompress
      return {
        engine: create({ params: { [c.ZSTD_c_compressionLevel as number]: ZSTD_LEVEL } }),
        flushKind: c.ZSTD_e_flush as number,
      }
    }
    case 'gzip':
      return { engine: z.createGzip({ level: GZIP_LEVEL }) as Engine, flushKind: c.Z_SYNC_FLUSH as number }
    case 'deflate':
      return { engine: z.createDeflate({ level: GZIP_LEVEL }) as unknown as Engine, flushKind: c.Z_SYNC_FLUSH as number }
  }
}

const encoder = new TextEncoder()

/** A body chunk as bytes: a streamed render enqueues strings. */
export function toBytes(chunk: Uint8Array | string): Uint8Array {
  return typeof chunk === 'string' ? encoder.encode(chunk) : chunk
}

const schedule: (fn: () => void) => () => void =
  typeof setImmediate === 'function'
    ? (fn) => {
        const id = setImmediate(fn)

        return () => clearImmediate(id)
      }
    : (fn) => {
        const id = setTimeout(fn, 0)

        return () => clearTimeout(id)
      }

/**
 * Compress a byte stream with `encoding`, without buffering it.
 *
 * - Flush: chunks that are already available are compressed together, and
 *   the compressor is flushed whenever the source has nothing more right now
 *   (a macrotask after the last write), so a streamed response reaches the
 *   client at each boundary and thousands of tiny strings do not each pay a
 *   flush.
 * - Backpressure: the output is pull-based. While the consumer does not
 *   read, the compressor is paused, its buffer fills, its writes stop
 *   draining, and the source is not read any further.
 * - Errors: a source error errors the output stream; it never throws here.
 * - Cancel (client disconnect): destroys the compressor, clears the flush
 *   timer and cancels the source, so the render stops too.
 *
 * Without a working zlib, gzip/deflate go through `CompressionStream` (no
 * flush: see `canFlush`). `null` when this runtime cannot produce `encoding`.
 */
export async function compressStream(
  source: ReadableStream<Uint8Array | string>,
  encoding: CompressionEncoding,
  signal?: AbortSignal,
): Promise<ReadableStream<Uint8Array> | null> {
  const rt = await loadRuntime()
  if (!rt.zlib) {
    if ((encoding === 'gzip' || encoding === 'deflate') && hasCompressionStream()) {
      return compressWithCompressionStream(source, encoding, signal)
    }

    return null
  }
  if (!rt.codings.has(encoding)) return null

  const { engine, flushKind } = createEngine(rt.zlib, encoding)
  const reader = source.getReader()
  let finished = false
  let cancelFlush: (() => void) | null = null

  const stopFlush = (): void => {
    cancelFlush?.()
    cancelFlush = null
  }
  const scheduleFlush = (): void => {
    if (cancelFlush) return
    cancelFlush = schedule(() => {
      cancelFlush = null
      if (!finished) engine.flush(flushKind, () => {})
    })
  }
  const drained = (): Promise<void> => drainedOrClosed(engine)

  // Stop everything once: the engine, the flush timer and the SOURCE, cancelled
  // directly (never left to a transform to propagate).
  let unlinkAbort: () => void = () => {}
  const stop = (reason: unknown): Promise<void> => {
    unlinkAbort()
    if (finished) return Promise.resolve()
    finished = true
    stopFlush()
    engine.destroy()

    return reader.cancel(reason).catch(() => {})
  }

  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        // The request went away (its signal aborted): stop even if nobody
        // cancels this output (a runtime that drops an unread body).
        unlinkAbort = onAbort(signal, (reason) => {
          void stop(reason)
          controller.error(reason)
        })
        engine.pause()
        engine.on('data', (data: Uint8Array) => {
          if (finished) return
          controller.enqueue(new Uint8Array(data))
          if ((controller.desiredSize ?? 0) <= 0) engine.pause()
        })
        engine.on('end', () => {
          stopFlush()
          unlinkAbort()
          if (finished) return
          finished = true
          controller.close()
        })
        engine.on('error', (err) => {
          stopFlush()
          unlinkAbort()
          if (finished) return
          finished = true
          controller.error(err)
          void reader.cancel(err).catch(() => {})
        })
        void (async () => {
          try {
            for (;;) {
              const { done, value } = await reader.read()
              if (finished) return
              if (done) break
              const bytes = toBytes(value)
              if (bytes.byteLength === 0) continue
              if (!engine.write(bytes)) await drained()
              if (finished) return
              scheduleFlush()
            }
            stopFlush()
            engine.end()
          } catch (err) {
            stopFlush()
            // The source failed: error the output with it (`destroy(err)`
            // emits 'error'), so the transport sees a broken body, not a
            // truncated one that looks complete.
            engine.destroy(err instanceof Error ? err : new Error(String(err)))
          }
        })()
      },
      pull() {
        if (!finished) engine.resume()
      },
      cancel(reason) {
        return stop(reason)
      },
    },
    { highWaterMark: 1 },
  )
}

/** Resolves on `drain`, or when the engine is gone (never hangs past a cancel). */
function drainedOrClosed(engine: { once(e: string, f: () => void): unknown; off(e: string, f: () => void): unknown }): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      engine.off('drain', done)
      engine.off('close', done)
      resolve()
    }
    engine.once('drain', done)
    engine.once('close', done)
  })
}

/**
 * Run `fn` once when `signal` aborts (synchronously, if it already has: callers
 * subscribe before they start reading, so a gone request reads nothing). Returns the
 * unsubscribe, which every path that settles the stream calls, so a
 * long-lived signal keeps no listener.
 */
function onAbort(signal: AbortSignal | undefined, fn: (reason: unknown) => void): () => void {
  if (!signal) return () => {}
  if (signal.aborted) {
    fn(signal.reason)
    return () => {}
  }
  const listener = (): void => fn(signal.reason)
  signal.addEventListener('abort', listener, { once: true })

  return () => signal.removeEventListener('abort', listener)
}

/**
 * gzip/deflate through `CompressionStream` (no zlib). The source is NOT piped
 * into the transform: this function holds the source's reader itself, so a
 * cancel of the output, or the request's signal aborting, cancels the SOURCE
 * directly. (A pipe's own abort waits for its pending write, which a
 * compressor with an unread output never finishes, so the source behind a
 * pipe could stay open; nothing here relies on how a runtime propagates
 * cancel through a transform.) Writes wait on the writer's `ready`, so an
 * unread output stops the source being read.
 */
function compressWithCompressionStream(
  source: ReadableStream<Uint8Array | string>,
  encoding: 'gzip' | 'deflate',
  signal?: AbortSignal,
): ReadableStream<Uint8Array> {
  const transform = new CompressionStream(encoding) as unknown as TransformStream<Uint8Array, Uint8Array>
  const writer = transform.writable.getWriter()
  const output = transform.readable.getReader()
  const input = source.getReader()
  let stopped = false
  let unlinkAbort: () => void = () => {}
  // Reached once: the abort listener is unlinked here, and a stream that
  // was cancelled or errored never calls `cancel` again.
  const stop = (reason: unknown): Promise<void> => {
    unlinkAbort()
    stopped = true
    void writer.abort(reason).catch(() => {})
    void output.cancel(reason).catch(() => {})

    return input.cancel(reason).catch(() => {})
  }

  return new ReadableStream<Uint8Array>({
    start(controller) {
      unlinkAbort = onAbort(signal, (reason) => {
        void stop(reason)
        controller.error(reason)
      })
      void (async () => {
        try {
          for (;;) {
            await writer.ready
            // A stop cancels `input`: this read then resolves done.
            const { done, value } = await input.read()
            if (stopped) return
            if (done) {
              await writer.close()
              return
            }
            void writer.write(toBytes(value)).catch(() => {})
          }
        } catch (err) {
          // A source error errors the compressed output (never a clean end).
          if (!stopped) void writer.abort(err).catch(() => {})
        }
      })()
    },
    async pull(controller) {
      try {
        const { done, value } = await output.read()
        if (stopped) return
        if (done) {
          unlinkAbort()
          controller.close()
        } else controller.enqueue(value)
      } catch (err) {
        unlinkAbort()
        if (!stopped) controller.error(err)
      }
    },
    cancel(reason) {
      return stop(reason)
    },
  })
}
