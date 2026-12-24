import { chunkCount, chunkRange, suggestChunkSize } from './chunks'
import { uploadError } from './errors'
import { partsOf, resumable } from './resumable'
import { isOk, pool, sendPart, type PartResponse } from './xhr-part'
import type { Transport, TransportFile } from './types'

type HeaderMap = Record<string, string>

/** A URL to send to, with the headers that were signed into it. */
export interface Presigned {
  url: string
  method?: 'PUT' | 'POST'
  headers?: HeaderMap
}

/** What `file.result()` is once the file is stored: the same for a small file (one `PUT`) and a big one (parts). */
export interface S3Result {
  /**
   * The object's key: what you save. It comes from your server but returns through the browser, so your server checks that it
   * belongs to the signed-in user before it stores or uses it.
   */
  key: string
  /** Bytes. */
  size: number
}

export interface S3MultipartOptions {
  /** Start a multipart upload: your server calls `CreateMultipartUpload` and answers its upload id. */
  create(file: TransportFile): Promise<{ uploadId: string }>
  /**
   * A presigned URL for one part (`partNumber` counts from 1): your server signs `UploadPart`. Asked for right before the part is
   * sent, and once more when the store answers 403 (the URL expired), so sign a new one on every call.
   */
  signPart(file: TransportFile, part: { uploadId: string; partNumber: number }): Promise<Presigned>
  /**
   * Join the parts: your server calls `CompleteMultipartUpload` with the part numbers and ETags. Its answer becomes
   * `file.result()`: the `key` and the `size`, as for a small file, and more fields if you like.
   * When that answer is lost on the way, `complete` is called again for the same upload: answer the finished result again, not an
   * error, or the whole file is sent a second time. For an upload your server does not know, reject with the status 404 (or
   * another 4xx).
   */
  complete(file: TransportFile, parts: { uploadId: string; parts: { partNumber: number; etag: string }[] }): Promise<S3Result>
  /** Throw the upload away: your server calls `AbortMultipartUpload`. Sent when the file is cancelled or removed. */
  abort?(file: TransportFile, upload: { uploadId: string }): Promise<void>
  /**
   * Parts the server already has, for resuming: your server calls `ListParts`. Without it, a resumed upload trusts the part list saved
   * in the resume state. When one of the part numbers is no part of this file, the list is not used and every part is sent again.
   */
  list?(file: TransportFile, upload: { uploadId: string }): Promise<{ partNumber: number; etag: string }[]>
}

export interface S3TransportOptions {
  /**
   * A presigned URL for a single-request upload of the whole file (`PutObject`), and the `key` it is signed for: `file.result()`
   * is that key and the size. Without a key the file fails before anything is sent.
   */
  presign(file: TransportFile): Promise<Presigned & { key: string }>
  /** Multipart upload for big files. Used when the file is larger than `partSize`; smaller files use `presign`. */
  multipart?: S3MultipartOptions
  /** Part size in bytes. Default 8 MiB, raised so that a file never needs more than 10,000 parts (S3's limit); never below 5 MiB (S3's minimum). */
  partSize?: number
  /** Parts of one file sent at the same time. Default 3. */
  parallel?: number
  withCredentials?: boolean
}

interface State {
  uploadId: string
  partSize: number
  parts: { partNumber: number; etag: string }[]
}

const asState = (v: unknown): State | null => {
  const s = v as Partial<State> | null | undefined

  return s !== null && s !== undefined && typeof s.uploadId === 'string' && typeof s.partSize === 'number' && Array.isArray(s.parts) ? { uploadId: s.uploadId, partSize: s.partSize, parts: s.parts } : null
}

/** The ETag of a part response; S3 sends it as a header the bucket's CORS rule must expose. */
function etagOf(headers: Headers): string {
  const etag = headers.get('etag')

  if (etag === null) throw uploadError('server', '[Pyreon] s3Transport: the part response has no ETag header. Add "ETag" to ExposeHeaders in the bucket CORS configuration.', { retryable: false })

  return etag
}

/**
 * Upload straight to S3 (or any store with presigned URLs: R2, MinIO, GCS XML API) with no SDK. A file up to `partSize` is one
 * `PUT` to the URL `presign` returns. A bigger file uses multipart if you give `multipart`: your server creates the upload and
 * signs each part, the browser sends the parts directly (with progress) and your server completes it. Either way `file.result()`
 * is an `S3Result`: `{ key, size }`. Every URL must be scoped by your server: one key, one method, a short expiry, and for single
 * uploads a content-length range. After each part the state (upload id and the parts with their ETags) is saved with
 * `saveResumeState`, so a retry or a reload (with the state persisted) continues with the missing parts; `list` lets the server
 * confirm which parts exist. When a saved upload is gone (your function rejects with an error whose `status` is 404 or 410, see
 * `errorFromStatus`, or the store answers a part so), a new one starts.
 *
 * @example typeof s3Transport({ presign: async () => ({ url: 'https://example.invalid/key', key: 'key' }) }).upload // => 'function'
 */
export function s3Transport(options: S3TransportOptions): Transport {
  if (typeof options !== 'object' || options === null || typeof options.presign !== 'function') throw new TypeError('[Pyreon] s3Transport: expected { presign: (file) => Promise<{ url, key, headers? }> }.')
  const parallel = options.parallel ?? 3

  if (!Number.isInteger(parallel) || parallel < 1) throw new RangeError(`[Pyreon] s3Transport: parallel must be a whole number from 1, got ${String(options.parallel)}.`)
  if (options.partSize !== undefined && (!Number.isInteger(options.partSize) || options.partSize < 1)) throw new RangeError(`[Pyreon] s3Transport: partSize must be a whole number of bytes, got ${String(options.partSize)}.`)

  return {
    async upload(file, ctx) {
      const common = { withCredentials: options.withCredentials === true, signal: ctx.signal }
      const partSize = Math.max(options.partSize ?? 8 * 1024 * 1024, suggestChunkSize(file.size, { minSize: 5 * 1024 * 1024 }))
      const multipart = options.multipart

      if (multipart === undefined || file.size <= partSize) {
        const target = await options.presign(file)

        if (typeof target?.key !== 'string' || !target.key) throw uploadError('server', '[Pyreon] s3Transport: presign must answer { url, key }. The key is what file.result() gives you.', { retryable: false })
        await sendPart({ url: target.url, method: target.method ?? 'PUT', headers: target.headers ?? {}, body: file.file, size: file.size, onProgress: ctx.onProgress, ...common })

        return { key: target.key, size: file.size } satisfies S3Result
      }

      return resumable<State>(ctx, asState(ctx.resumeState), {
        create: async () => ({ uploadId: (await multipart.create(file)).uploadId, partSize, parts: [] }),
        async send(state, saved) {
          const { uploadId } = state

          const total = chunkCount(file.size, state.partSize)

          const listed = async (): Promise<State['parts']> => {
            const parts = await multipart.list!(file, { uploadId })

            if (!Array.isArray(parts)) throw uploadError('server', '[Pyreon] s3Transport: list must return an array, and throw when your server answers an error.', { retryable: false, body: parts })

            return parts
          }

          if (saved && multipart.list !== undefined) state.parts = await partsOf(saved, { ask: listed, sent: state.parts, total, first: 1, numberOf: (part) => part.partNumber })
          const sent = new Map<number, number>()
          const report = (): void => {
            let bytes = 0

            for (const p of state.parts) bytes += chunkRange(file.size, state.partSize, p.partNumber - 1).end - chunkRange(file.size, state.partSize, p.partNumber - 1).start
            for (const v of sent.values()) bytes += v
            ctx.onProgress(bytes)
          }
          const save = (): void => {
            ctx.saveResumeState({ ...state, parts: [...state.parts] })
            report()
          }

          save()
          const todo = Array.from({ length: total }, (_, i) => i + 1).filter((n) => !state.parts.some((p) => p.partNumber === n))

          await pool(todo, parallel, async (partNumber) => {
            const range = chunkRange(file.size, state.partSize, partNumber - 1)
            const put = async (accept?: (status: number) => boolean): Promise<PartResponse> => {
              const target = await multipart.signPart(file, { uploadId, partNumber })

              return sendPart({ url: target.url, method: target.method ?? 'PUT', headers: target.headers ?? {}, body: file.file.slice(range.start, range.end), size: range.end - range.start, onProgress: (n) => {
                sent.set(partNumber, n)
                report()
              }, ...common }, accept)
            }
            let response = await put((s) => isOk(s) || s === 403)

            // The signature expired before the part was sent (a short expiry, a laptop that slept): sign it again, once.
            if (response.status === 403) response = await put()
            sent.delete(partNumber)
            state.parts.push({ partNumber, etag: etagOf(response.headers) })
            save()
          })

          const result = await multipart.complete(file, { uploadId, parts: [...state.parts].sort((a, b) => a.partNumber - b.partNumber) })

          // The file is stored, so this is no reason to fail it.
          if (process.env.NODE_ENV !== 'production' && !result?.key) {
            // oxlint-disable-next-line no-console
            console.warn('[Pyreon] s3Transport: complete answered without a key, so file.result() does not say where the file is. Answer { key, size }, as for a small file.')
          }

          return result
        },
        forget: ({ uploadId }) => multipart.abort?.(file, { uploadId }),
      })
    },
  }
}
