import { _awaitedRequest } from '@pyreon/runtime-server/internal'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { _copyResponse } from '@pyreon/server/internal'
import { oncePerRequest } from '@pyreon/server/internal-shared'
import {
  ALL_ENCODINGS,
  availableEncodings,
  canFlush,
  compressStream,
  negotiateEncoding,
  toBytes,
  type CompressionEncoding,
} from './compression-engine'
import { isCompressible } from './compression-filter'
import { _isConfigOwned, _markConfigOwned, _takeOver } from './config-owned'
import { onResponse } from './response-hooks'
import { _doesNotProtect } from './shared-cache-gate'

export type { CompressionEncoding } from './compression-engine'

// ─── Compression middleware ─────────────────────────────────────────────────

export interface CompressionConfig {
  /**
   * Minimum body size in bytes to compress. Default: `1024`. A body whose
   * size is not known up front (no `Content-Length`) is measured as it
   * arrives, without delaying a streamed response: once the next chunk is
   * not already available, the response is compressed whatever its size.
   */
  threshold?: number
  /**
   * Codings to offer, in server preference order (a tie in the client's
   * q-values goes to the earlier one). Default: `['br', 'zstd', 'gzip']`.
   * A coding the runtime cannot produce is skipped: `br` and `zstd` need
   * `node:zlib` (Node 22+, Bun 1.3+); without it `gzip`/`deflate` use
   * `CompressionStream`.
   */
  encodings?: CompressionEncoding[]
  /**
   * Return `false` to send a response uncompressed. Use it for answers that
   * hold a secret (a CSRF token, a session-bound value) next to text from the
   * request. Runs after the built-in skips.
   */
  filter?: (request: Request, response: Response) => boolean
}

const DEFAULT_ENCODINGS: readonly CompressionEncoding[] = ['br', 'zstd', 'gzip']

/**
 * Set by a deploy adapter's generated entry when the platform already
 * compresses responses (Vercel, Netlify, Cloudflare, Deno.serve). Compressing
 * here too would double-encode (Cloudflare re-encodes a worker body that
 * carries `Content-Encoding`) or waste CPU on a body the platform handles.
 */
const PLATFORM_COMPRESSES = Symbol.for('pyreon.zero.platformCompression')

/**
 * Response compression as a middleware, for a server that is not zero's: a
 * plain `createHandler` from `@pyreon/server`. Under `createServer` it is on
 * by default and configured with `zero({ compression })`, so listing it there
 * is an error in development.
 *
 * Compresses each response with the best coding the client accepts (`br`,
 * `zstd`, `gzip` by default) when it runs on a server that does not compress
 * for you (the node and bun adapters, or your own host). On Vercel, Netlify,
 * Cloudflare and Deno the platform compresses and it does nothing.
 *
 * Applies to every response: SSR pages (string and streamed, flushed chunk by
 * chunk), API routes, ISR hits, error pages.
 * Skipped: `HEAD`, bodiless responses (204, 304, redirects), a response that
 * already has a `Content-Encoding`, `Cache-Control: no-transform`, a `Range`
 * request and partial content (206), non-text content types, bodies under `threshold`, and
 * whatever `filter` rejects. Adds `Vary: Accept-Encoding` (merged) to every
 * response it could have compressed, drops `Content-Length` and weakens a
 * strong `ETag` when it does compress.
 *
 * Server-sent events are compressed and flushed per event; exclude them with
 * `filter` if a proxy in front buffers compressed bodies. Static files are not
 * middleware's business: the node and bun runners serve the `.br` / `.gz`
 * siblings the build writes.
 *
 * @example
 * import { compressionMiddleware } from "@pyreon/zero/compression"
 *
 * createHandler({ App, routes, middleware: [compressionMiddleware({ threshold: 512 })] })
 */
export function compressionMiddleware(config: CompressionConfig = {}): Middleware {
  const compress = compressWith(config, (ctx) => {
    _takeOver(ctx.req, 'compression', 'compressionMiddleware()')

    return () => true
  })

  return _doesNotProtect(oncePerRequest(compress))
}

/**
 * @internal The pipeline's own compression step: `zero({ compression })`.
 *
 * It leaves a page alone that a `createISRHandler` outside of the app's own function waits
 * for: that page is stored, and sent to browsers with other codings.
 */
export function _createCompressionMiddleware(config: CompressionConfig): Middleware {
  return compressWith(config, (ctx) => {
    _markConfigOwned(ctx.req, 'compression')
    const isForCache = _awaitedRequest(ctx.req) !== undefined

    return () => !isForCache && _isConfigOwned(ctx.req, 'compression')
  })
}

/** `enter` runs with the middleware; what it returns decides, on the final response, whether to compress. */
function compressWith(config: CompressionConfig, enter: (ctx: MiddlewareContext) => () => boolean): Middleware {
  const threshold = config.threshold ?? 1024
  const encodings = config.encodings ?? DEFAULT_ENCODINGS
  const filter = config.filter

  return (ctx: MiddlewareContext) => {
    const applies = enter(ctx)
    if ((globalThis as Record<symbol, unknown>)[PLATFORM_COMPRESSES]) return
    onResponse(ctx, async (response, request) => {
      // A range counts the bytes of the body as it is, not of a compressed one.
      if (!applies() || request.headers.has('range')) return response
      if (request.method === 'HEAD') {
        // Same headers as the GET would carry where they do not depend on
        // the body: the variant key. No body to encode.
        return eligible(response, false) && (!filter || filter(request, response))
          ? _copyResponse(response, varyOn(response.headers))
          : response
      }
      if (!eligible(response) || (filter && !filter(request, response))) return response
      const supported = await availableEncodings(encodings)
      const choice = negotiateEncoding(request.headers.get('accept-encoding'), supported)

      return encodeEligible(response, choice.encoding, choice.identityAcceptable ? threshold : 0, request.signal)
    })
  }
}

/**
 * Compress one Response with `encoding` when it qualifies (the same skips as
 * {@link compressionMiddleware}, minus `HEAD`, which a Response does not
 * know). The body is streamed, never buffered whole. Use it in a custom
 * server that does not go through `createServer`.
 *
 * @example
 * const response = await handler(request)
 * const compressed = await compressResponse(response, 'gzip', 1024)
 */
export async function compressResponse(
  response: Response,
  encoding: CompressionEncoding,
  threshold = 1024,
): Promise<Response> {
  if (!eligible(response)) return response
  if (!ALL_ENCODINGS.includes(encoding)) return response
  return encodeEligible(response, encoding, threshold)
}

// ─── Internals ──────────────────────────────────────────────────────────────

/** Could this response be compressed at all (independent of the client)? */
function eligible(response: Response, needsBody = true): boolean {
  const status = response.status
  if (status < 200 || status === 204 || status === 206 || status === 304) return false
  if (status >= 300 && status < 400) return false
  const ce = response.headers.get('content-encoding')
  if (ce !== null && ce.trim().toLowerCase() !== 'identity') return false
  if (response.headers.has('content-range')) return false
  if (/(?:^|,)\s*no-transform\s*(?:,|$)/i.test(response.headers.get('cache-control') ?? '')) {
    return false
  }

  // The body last: under Bun, reading `response.body` drops the type of a body
  // that has none in its headers (an untyped Blob), and it is sent as a download.
  return isCompressible(response.headers.get('content-type') ?? '') && !(needsBody && response.body === null)
}

function varyOn(source: Headers): Headers {
  const headers = new Headers(source)
  const current = headers.get('vary')
  if (current === null || current.trim() === '') headers.set('Vary', 'Accept-Encoding')
  else if (
    current.trim() !== '*' &&
    !current.split(',').some((t) => t.trim().toLowerCase() === 'accept-encoding')
  ) {
    headers.set('Vary', `${current}, Accept-Encoding`)
  }

  return headers
}

function withHeaders(
  response: Response,
  headers: Headers,
  body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer> | null,
): Response {
  return new Response(body, { status: response.status, statusText: response.statusText, headers })
}

/** Resolves to the read, or to `PENDING` if it has not settled by the next macrotask. */
const PENDING = Symbol('pending')

async function readIfReady<T>(read: Promise<T>): Promise<T | typeof PENDING> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      read,
      new Promise<typeof PENDING>((resolve) => {
        timer = setTimeout(() => resolve(PENDING), 0)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function joined(chunks: readonly Uint8Array[], size: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }

  return out
}

/**
 * The client already left (the render outlived it): no work for nobody.
 * Cancel the source directly and hand back an empty body.
 */
function abandon(response: Response, headers: Headers, reason: unknown): Response {
  if (response.body && !response.body.locked) void response.body.cancel(reason).catch(() => {})

  return withHeaders(response, headers, null)
}

/**
 * Encode an eligible response. Contract (see `response-hooks.ts`): this
 * never throws once it has touched the body. A source error while
 * measuring becomes an error of the returned body, after the bytes already
 * read, so the transport sees what the uncompressed path would have seen.
 */
async function encodeEligible(
  response: Response,
  encoding: CompressionEncoding | null,
  threshold: number,
  signal?: AbortSignal,
): Promise<Response> {
  const headers = varyOn(response.headers)
  if (signal?.aborted) return abandon(response, headers, signal.reason)
  const length = response.headers.get('content-length')
  if (encoding === null || (length !== null && Number(length) < threshold)) {
    return _copyResponse(response, headers)
  }
  // A body of unknown length may be a stream (a streamed render, server-sent
  // events). Only a flushing compressor may touch it; `CompressionStream`
  // would hold every byte back until the end.
  if (length === null && !(await canFlush())) return _copyResponse(response, headers)

  const reader = (response.body as ReadableStream<Uint8Array | string>).getReader()
  // Measure a body of unknown size, but only from chunks that are already
  // there: waiting for a streamed render's next boundary to decide would
  // hold back the shell the stream exists to send early.
  const head: Uint8Array[] = []
  let size = 0
  let pending: ReturnType<typeof reader.read> | null = null
  let ended = false
  let failure: { error: unknown } | null = null
  if (length === null) {
    try {
      while (size < threshold) {
        const read = reader.read()
        const result = await readIfReady(read)
        if (result === PENDING) {
          pending = read
          break
        }
        if (result.done) {
          ended = true
          break
        }
        const bytes = toBytes(result.value)
        head.push(bytes)
        size += bytes.byteLength
      }
    } catch (error) {
      failure = { error }
    }
  }

  // Too small, and all of it is here: a body of known size, so the server can
  // still say how long it is.
  if (ended && size < threshold) return withHeaders(response, headers, joined(head, size))

  const replay = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = head.shift()
      if (next) return controller.enqueue(next)
      if (failure) return controller.error(failure.error)
      if (ended) return controller.close()
      const result = await (pending ?? reader.read())
      pending = null
      if (result.done) controller.close()
      else controller.enqueue(toBytes(result.value))
    },
    cancel(reason) {
      return reader.cancel(reason)
    },
  })

  if (failure) return withHeaders(response, headers, replay)

  let compressed: ReadableStream<Uint8Array> | null = null
  try {
    compressed = await compressStream(replay, encoding, signal)
  } catch {
    compressed = null
  }
  if (!compressed) return withHeaders(response, headers, replay)

  headers.set('Content-Encoding', encoding)
  headers.delete('Content-Length')
  // The coded bytes differ from the identity bytes, so a strong validator
  // would claim byte equality that no longer holds (RFC 9110 §8.8.1).
  const etag = headers.get('etag')
  if (etag !== null && !etag.startsWith('W/')) headers.set('ETag', `W/${etag}`)
  // Byte ranges would address the identity bytes.
  headers.delete('Accept-Ranges')

  return withHeaders(response, headers, compressed)
}
