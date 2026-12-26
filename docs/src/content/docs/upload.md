---
title: Upload
description: File selection, validation, preview and upload with progress as signals for Pyreon — a queue with retry, pause and concurrency, real XHR progress, drop and picker state
---

<PackageBadge name="@pyreon/upload" href="/docs/upload" />

`@pyreon/upload` is the part of a file upload that is the same in every app: choosing files, checking them, uploading them with real progress, retrying what a retry can fix, and cleaning up after itself. The state is signals (status, progress, speed, time left, error, preview) so a progress bar or a file list is a few lines of JSX. It has no UI: you bring the markup.

> **Experimental.** This page covers the core, the queue, the transports (XHR, chunked, S3, tus), resume state, the picker and the drop zone. Headless components, the form and query adapters and the recipes are below.

## Installation

:::code-group

```bash [npm]
npm install @pyreon/upload @pyreon/reactivity
```

```bash [bun]
bun add @pyreon/upload @pyreon/reactivity
```

```bash [pnpm]
pnpm add @pyreon/upload @pyreon/reactivity
```

```bash [yarn]
yarn add @pyreon/upload @pyreon/reactivity
```

:::

| Entry | Depends on | What |
| --- | --- | --- |
| `@pyreon/upload/core` | nothing | Validation, `sniffType`, chunk planning, progress math, the error taxonomy. Pure functions. |
| `@pyreon/upload` | `@pyreon/reactivity` | The core, plus `createUploader` / `useUploader`, `createResumeStore`, `useFilePicker` and `useFileDrop`. |
| `@pyreon/upload/transport-xhr` | nothing | `xhrTransport`: one request per file with real upload progress. |
| `@pyreon/upload/transport-chunked` | nothing | `chunkedTransport`: resumable parts with a small server contract. |
| `@pyreon/upload/transport-s3` | nothing | `s3Transport`: presigned single and multipart uploads, no SDK. |
| `@pyreon/upload/transport-tus` | nothing | `tusTransport`: the tus 1.0 protocol. |

## What exists already, and how this fits

- **`@pyreon/http`** is fetch-based: `fetch` has no upload progress event, so it cannot report bytes sent. It has a pluggable transport and a middleware chain, and a request carries a free-form `meta` object. `xhrTransport({ client })` uses exactly that: it sends through your http client with an XHR transport, so the client's base URL, headers and middleware (auth, logging, tracing) apply to the upload, while progress comes back through `meta`. `@pyreon/upload` does not import `@pyreon/http`: the client is described structurally.
- **`@pyreon/form`** already has file fields (`register(field, { type: 'file' })`, the value is a `FileList | null`). `fileValidator` and `bindFileField` from `@pyreon/upload/form` give a file field these rules and their messages: see [Forms](#forms).
- **`@pyreon/validate`** has no file schema; the rules here (`maxSize`, `accept`, dimensions, sniffing) are the file rules, and they run in the browser where the `File` is.
- **`@pyreon/dnd`** wraps a native-drag library for lists and boards. A file dropped from outside the page is a native drag event with a `DataTransfer`, so `useFileDrop` uses those events directly.
- **The private `FileUploadBase` primitive** in `@pyreon/ui-primitives` filters by `accept`, size and count. It drops files silently (no reason is reported), matches types case-sensitively, and uses `dragover` and `dragleave` without counting, so its drop state flickers over child elements. `@pyreon/upload/core` validates with reasons and follows the element entered last; the primitive can adopt `validateFile` and `useFileDrop` in a follow-up.

## Quick start

```ts
// @check
import { createUploader } from '@pyreon/upload'
import { xhrTransport } from '@pyreon/upload/transport-xhr'

const uploader = createUploader({
  transport: xhrTransport({ url: '/api/upload' }),
  rules: { maxSize: '10 MB', accept: ['image/*'], maxFiles: 5 },
})

uploader.status() // => 'idle'
uploader.files() // => []
```

Add files from an `<input>`, a drop or a paste; the queue validates them and starts uploading:

```tsx
// @check
import { createUploader, useFileDrop, useFilePicker } from '@pyreon/upload'
import { xhrTransport } from '@pyreon/upload/transport-xhr'

const uploader = createUploader({ transport: xhrTransport({ url: '/api/upload' }), rules: { maxSize: '10 MB', accept: ['image/*'] } })
const picker = useFilePicker({ accept: ['image/*'], multiple: true, onPick: (files) => uploader.add(files) })
const drop = useFileDrop({ accept: ['image/*'], onDrop: (files) => uploader.add(files) })

export function Uploads() {
  return (
    <div {...drop.dropProps} class={() => (drop.isOver() ? 'zone over' : 'zone')}>
      <input {...picker.inputProps} />
      <button type="button" onClick={() => picker.open()}>
        Choose files
      </button>
      <ul>
        {() =>
          uploader.files().map((f) => (
            <li>
              {f.name} {() => `${Math.round(f.progress().ratio * 100)}%`} {() => f.status()}
              <button type="button" onClick={() => uploader.cancel(f.id)}>Cancel</button>
            </li>
          ))
        }
      </ul>
    </div>
  )
}
```

## Validation

`validateFile(file, rules)` returns an array of rejections (empty means accepted), synchronously unless a rule has to look inside the file. Every rejection has a `code`, a plain English `message` and `params` (sizes, limits, names) so an app can translate with its own i18n.

```ts
// @check
import { validateFile } from '@pyreon/upload/core'

const photo = new File([new Uint8Array(5000)], 'cat.png', { type: 'image/png' })

validateFile(photo, { maxSize: '10 KB', accept: ['image/*'] }) // => []
validateFile(photo, { maxSize: '1 KB' })[0].code // => 'too-large'
validateFile(photo, { maxSize: '1 KB' })[0].message // => 'The file is 5 KB; the limit is 1 KB.'
validateFile(photo, { maxSize: '1 KB' })[0].params // => { size: 5000, max: 1000, name: 'cat.png' }
validateFile(photo, { accept: ['.pdf'] })[0].code // => 'type'
```

Sizes are bytes or text: `"10 MB"` is 10,000,000 (KB, MB, GB, TB are decimal) and `"10 MiB"` is 10,485,760 (KiB, MiB, GiB, TiB are binary). `accept` takes what the HTML attribute takes: MIME types, wildcards such as `image/*` and extensions such as `.csv`, compared without regard to case; a file with no type matches only an extension. `maxFiles` counts across the queue (`validateFiles` for a batch). `image` (`maxWidth`, `minHeight`, `aspect`) decodes the image, `custom` runs your own check; both make the answer a Promise.

### Sniffing the real type

A file's `type` and its extension are what the user's machine claims. `sniffType` reads the first bytes (never the whole file) and recognises the common types by magic number, so `accept: ['image/*']` is not fooled by a renamed executable. Set `sniff: true` in the rules to apply it:

```ts
// @check
import { sniffBytes } from '@pyreon/upload/core'

sniffBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) // => 'image/png'
sniffBytes(new Uint8Array([0x4d, 0x5a, 0x90, 0x00])) // => 'application/x-msdownload'
sniffBytes(new TextEncoder().encode('just text')) // => null
```

Known: PNG, JPEG, GIF, WebP, BMP, ICO, TIFF, AVIF, HEIC, PDF, ZIP (also DOCX, XLSX, PPTX), GZIP, 7z, RAR, MP4, WebM, MP3, OGG, WAV, FLAC, Windows executables, ELF and SVG. `null` means "cannot tell", not "safe": a polyglot file can start like a PNG and be something else. It is a convenience for the interface and never the only check.

## The queue

`createUploader(options)` returns a queue. Files are `UploadFile` items: plain data (`id`, `file`, `name`, `size`, `type`, `meta`) and functions that read signals.

| Read | What it is |
| --- | --- |
| `status()` | `queued`, `validating`, `rejected`, `uploading`, `paused`, `done`, `failed` or `cancelled` |
| `progress()` | `{ loaded, total, ratio }` in bytes; never goes backwards |
| `speed()`, `remainingMs()` | smoothed bytes per second and milliseconds left; `null` until measurable |
| `error()` | `{ kind, message, status?, retryable, retryAfterMs?, body? }` |
| `result()` | what the transport resolved with (a URL, an id) |
| `preview()` | an object URL for images and videos when `preview` is on |
| `attempt()`, `rejections()` | tries made; the reasons a file was rejected |

The queue has `add`, `remove`, `clear`, `start`, `pause`, `resume`, `cancel`, `retry`, and the aggregates `progress()`, `status()` and `pending()`. Options: `concurrency` (default 3, a whole number from 1), `autoStart` (default true), `retry`, `pauseWhenOffline` (default true), `meta`, `preview`, `keepRejected`, `dedupe`, and the callbacks `onDone`, `onError`, `onReject`, `onAllDone`.

```ts
// @check
import { createUploader } from '@pyreon/upload'
import type { Transport } from '@pyreon/upload'

const fake: Transport = { upload: async (file) => `/files/${file.name}` }
const uploader = createUploader({ transport: fake, rules: { maxSize: 100 }, preview: false })
const [ok, tooBig] = uploader.add([new File(['hello'], 'a.txt'), new File([new Uint8Array(500)], 'big.bin')])

tooBig.status() // => 'rejected'
tooBig.rejections()[0].code // => 'too-large'
tooBig.error().kind // => 'rejected'
uploader.files().length // => 2
ok.status() // => 'uploading'
uploader.dispose()
```

Rejected files stay in the list with their reasons (set `keepRejected: false` to drop them; `onReject` still fires). Created inside a component the queue is disposed with it; otherwise call `dispose()`.

### Progress that never goes back

`progress()` never decreases. After a retry the transport restarts from zero on the wire, but the number you see holds at its high-water mark until the new attempt passes it. Cancelling and then calling `retry` is a new upload and starts at zero. Progress is written to the signals once per animation frame (or every 100 ms when frames are not running), however often a transport reports: a transport that reports ten thousand events costs a handful of signal writes. Speed is smoothed and appears once two measurements 250 ms apart exist.

### Retry, back-off and offline

The queue retries only failures a retry can fix: network errors, timeouts, 408, 425, 429 and 5xx. It never retries another 4xx (a validation, auth or size problem will not go away), an error a transport marks non-retryable, an unknown thrown error or an abort. `retry: { attempts, backoff }` sets the tries in total, the first included (default 3), and the delay after attempt `n` (default 500 ms doubling to a minute, with jitter). A `Retry-After` header, in seconds or as an HTTP date, is honoured when it asks for longer. A retrying file goes to the back of the line, so a file that keeps failing cannot starve the others. `retry: false` never retries.

```ts
// @check
import { errorFromStatus, isRetryableStatus, parseRetryAfter } from '@pyreon/upload/core'

isRetryableStatus(503) // => true
isRetryableStatus(422) // => false
parseRetryAfter('120') // => 120000
parseRetryAfter('Wed, 18 Nov 2026 10:00:30 GMT', Date.parse('2026-11-18T10:00:00Z')) // => 30000
errorFromStatus(429, { retryAfter: '3', body: { error: 'slow down' } }) // => { kind: 'server', message: 'The server answered 429.', status: 429, retryable: true, retryAfterMs: 3000, body: { error: 'slow down' } }
```

While the browser reports itself offline the queue pauses uploads and resumes them when it is back. `pause()`, `resume()` and `cancel()` use an `AbortSignal` per attempt: the transport gets `ctx.signal` and must stop when it aborts. A transport that never settles cannot block the queue: the queue moves on when you pause, cancel or remove the file, and ignores a late answer.

### Cleaning up

`dispose()` aborts every request in flight, clears the retry and frame timers, removes the `online` and `offline` listeners and revokes every preview URL. It runs by itself when the queue was created in a component. The real-Chromium tests of the package check this with instrumented timers, listeners, `URL.createObjectURL` and a server that counts open requests.

## The XHR transport

`xhrTransport({ url })` sends each file as one multipart request (the file in the `file` field, the `meta` as text fields) with `XMLHttpRequest`, reporting bytes sent. Why XHR: `fetch` has no upload progress event, and streaming request bodies need HTTP/2 and are not available everywhere, so XHR is the reliable baseline.

```ts
// @check
import { xhrTransport } from '@pyreon/upload/transport-xhr'

const transport = xhrTransport({
  url: (file) => `/api/albums/${String(file.meta.album)}/photos`,
  field: 'photo',
  headers: async () => ({ authorization: `Bearer ${await getToken()}` }),
  withCredentials: true,
  timeoutMs: 60_000,
})

async function getToken(): Promise<string> {
  return 'token'
}

typeof transport.upload // => 'function'
```

A 2xx answer resolves with the parsed body (JSON when the server says so). Other statuses become typed errors with the parsed body, so a 422 that says which field was wrong reaches `file.error().body`. `body: (file) => FormData | Blob` builds the body yourself (a `Blob` for a raw upload, as a presigned URL expects).

### Through an `@pyreon/http` client

Pass `client` and the upload goes through the client's chain: base URL, headers, middleware.

```ts
// @check
import { createHttp } from '@pyreon/http'
import { xhrTransport } from '@pyreon/upload/transport-xhr'

const api = createHttp({ baseUrl: 'https://api.example.com', headers: () => ({ authorization: 'Bearer token' }) })
const transport = xhrTransport({ client: api, url: '/photos' })

typeof transport.upload // => 'function'
```

A middleware in that chain sees a timeout and a cancellation the way it does with the fetch transport. The client's `timeoutMs` (or an `AbortSignal.timeout()`) reaches it as a `TimeoutError`, and the upload fails with a retryable `timeout` error. Cancelling or removing the file reaches it as an abort (`isAbortError(e)` is true), and the upload is `aborted`, never retried and never a failure to report.

## Resumable uploads

A big file over a flaky connection should not start over. The three resumable transports send the file in parts with `Blob.slice` (never reading it whole), report real progress for each part, and save a small resume state after every part (`saveResumeState`). A retry, a pause and a page reload (with the state persisted) continue from the parts the server already has. Each transport is its own entry, so only the one you use is bundled; they do not import each other.

### The chunked contract and a reference handler

`chunkedTransport({ url, chunkSize, parallel, checksum })` speaks a small contract (`BASE` is `url`):

| Request | Body | Answer |
| --- | --- | --- |
| `POST BASE` | JSON `{ name, size, type, chunkSize, meta }` | `{ uploadId }` (200 or 201); may add `chunkSize`; 413 if the file is too large |
| `GET BASE/:uploadId` | | `{ received: number[] }`: the parts it has (used to resume; the server's list wins over the saved state) |
| `PUT BASE/:uploadId/parts/:n` | the raw bytes of part `n` (from 0); with `checksum: 'sha-256'` the header `x-part-sha256` is the part's hex digest | 2xx; putting a part twice is harmless |
| `POST BASE/:uploadId/complete` | `{ parts }` | the result (JSON), which becomes `file.result()`; 409 `{ missing }` if parts are missing, and the browser sends those parts and asks once more; the same result again if the browser repeats the request |
| `DELETE BASE/:uploadId` | | 204; sent when the file is cancelled or removed |

Retries are the queue's: 408, 429 and 5xx are retried, other 4xx (a 422 for a bad checksum, say) are not. This is a complete handler for it, written against the standard `Request` and `Response` so it runs in any server or edge runtime and as a `@pyreon/zero` server route.

It decides three things on the server, whatever the client says:

- **Who.** `userIdOf` is your own check: it gets the request and returns the id of the signed-in user, or nothing for a 401. Only the user who started an upload can continue, finish or delete it. Everybody else gets the same 404 as for an upload that does not exist.
- **How much.** The size is checked when the upload is created (`MAX_SIZE`), a part must have exactly the bytes it stands for, and one user has at most ten unfinished uploads (`MAX_OPEN`).
- **How long.** An upload that receives nothing for an hour is dropped (`KEEP_FOR`). A finished one is remembered for an hour too: when the last answer gets lost on the way, the browser asks again and the upload still counts as done.

It keeps parts in memory to stay short: store them on disk or in object storage in a real server, and check the content on `complete`. The package's browser tests run exactly this file as their server.

```ts
// src/server/chunked-handler.ts
// It keeps parts in memory to stay short: store them on disk or in object storage in a real server.

/** Your own check: the id of the signed-in user, or nothing. */
export type UserIdOf = (request: Request) => string | null | undefined | Promise<string | null | undefined>

interface Upload {
  owner: string
  name: string
  size: number
  chunkSize: number
  parts: Map<number, Uint8Array>
  done: boolean
  expires: number
}

const MAX_SIZE = 100 * 1024 * 1024
const MAX_PARTS = 10_000
const MAX_OPEN = 10 // unfinished uploads of one user
const KEEP_FOR = 60 * 60 * 1000 // an upload that receives nothing for an hour is dropped

const uploads = new Map<string, Upload>()
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const whole = (n: unknown, min: number, max: number): n is number => Number.isInteger(n) && (n as number) >= min && (n as number) <= max

/** The body, or `undefined` as soon as it is longer than `limit`: the rest of a body that is too long is never read. */
async function readUpTo(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const chunks: Uint8Array<ArrayBuffer>[] = []
  const reader = request.body?.getReader()
  let size = 0

  for (let next = await reader?.read(); next !== undefined && !next.done; next = await reader?.read()) {
    size += next.value.length
    if (size > limit) {
      void reader?.cancel().catch(() => {})

      return undefined
    }
    chunks.push(next.value)
  }

  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}

async function create(request: Request, owner: string): Promise<Response> {
  const body = await readUpTo(request, 64 * 1024)
  const info = (body === undefined ? {} : await new Response(body).json().catch(() => ({}))) as { name?: unknown; size?: unknown; chunkSize?: unknown } | null

  if (typeof info?.name !== 'string' || !whole(info.size, 0, Number.MAX_SAFE_INTEGER) || !whole(info.chunkSize, 1, Number.MAX_SAFE_INTEGER)) return json({ error: 'bad request' }, 400)
  if (info.size > MAX_SIZE) return json({ error: 'file too large', maxSize: MAX_SIZE }, 413)
  if (info.size / info.chunkSize > MAX_PARTS) return json({ error: 'too many parts' }, 400)
  if ([...uploads.values()].filter((u) => u.owner === owner && !u.done).length >= MAX_OPEN) return json({ error: 'too many open uploads' }, 429)
  const uploadId = crypto.randomUUID()

  uploads.set(uploadId, { owner, name: info.name, size: info.size, chunkSize: info.chunkSize, parts: new Map(), done: false, expires: Date.now() + KEEP_FOR })

  return json({ uploadId }, 201)
}

async function putPart(request: Request, upload: Upload, n: string): Promise<Response> {
  const index = /^\d+$/.test(n) ? Number(n) : -1

  if (!whole(index, 0, partCount(upload) - 1)) return json({ error: 'unknown part' }, 400)
  const length = Math.min(upload.chunkSize, upload.size - index * upload.chunkSize)
  const bytes = await readUpTo(request, length)

  if (bytes === undefined) return json({ error: 'part too large' }, 413)
  if (bytes.length < length) return json({ error: 'part too short' }, 400)
  const expected = request.headers.get('x-part-sha256')

  if (expected !== null) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))

    if ([...digest].map((b) => b.toString(16).padStart(2, '0')).join('') !== expected) return json({ error: 'checksum mismatch' }, 422)
  }
  upload.parts.set(index, bytes)
  upload.expires = Date.now() + KEEP_FOR

  return new Response(null, { status: 204 })
}

function complete(upload: Upload): Response {
  const missing = Array.from({ length: partCount(upload) }, (_, i) => i).filter((i) => !upload.parts.has(i))

  if (missing.length > 0) return json({ missing }, 409)
  if (!upload.done) {
    // Check the content here and save the parts under a key of your own: the next line drops the only copy.
    for (const n of upload.parts.keys()) upload.parts.set(n, new Uint8Array())
    // The upload stays in the list, so a browser that did not get this answer can ask again and gets the same one.
    upload.done = true
    upload.expires = Date.now() + KEEP_FOR
  }

  return json({ name: upload.name, size: upload.size })
}

const partCount = (upload: Upload): number => Math.max(1, Math.ceil(upload.size / upload.chunkSize))

/** Handle `POST /`, `GET /:id`, `PUT /:id/parts/:n`, `POST /:id/complete` and `DELETE /:id` under `base`. */
export async function chunkedHandler(request: Request, userIdOf: UserIdOf, base = '/api/uploads'): Promise<Response> {
  const user = await userIdOf(request)

  if (!user) return json({ error: 'sign in first' }, 401)
  for (const [key, u] of uploads) if (u.expires <= Date.now()) uploads.delete(key)

  const [id, kind, n] = new URL(request.url).pathname.slice(base.length).split('/').filter(Boolean)

  if (id === undefined) return request.method === 'POST' ? create(request, user) : json({ error: 'not found' }, 404)
  const upload = uploads.get(id)

  // An upload of another user answers exactly like one that does not exist.
  if (upload?.owner !== user) return json({ error: 'unknown upload' }, 404)
  if (request.method === 'GET' && kind === undefined) return json({ received: [...upload.parts.keys()] })
  if (request.method === 'PUT' && kind === 'parts' && !upload.done) return putPart(request, upload, n ?? '')
  if (request.method === 'POST' && kind === 'complete') return complete(upload)
  if (request.method === 'DELETE' && kind === undefined) {
    uploads.delete(id)

    return new Response(null, { status: 204 })
  }

  return json({ error: 'not found' }, 404)
}

/** For the tests: how many uploads are still open. */
export const openUploads = (): number => [...uploads.values()].filter((u) => !u.done).length
```

In a [`@pyreon/zero`](/docs/zero) app, one catch-all API route passes every request to it:

```ts
// src/routes/api/uploads/[...path].ts
import { chunkedHandler } from '../../../server/chunked-handler'
import { currentUserId } from '../../../server/session'

interface ApiContext {
  request: Request
}

const handle = ({ request }: ApiContext): Promise<Response> => chunkedHandler(request, currentUserId, '/api/uploads')

export const GET = handle
export const POST = handle
export const PUT = handle
export const DELETE = handle
```

`currentUserId(request)` in `src/server/session.ts` is your own function: read the session from the request and return the user's id, or nothing when nobody is signed in.

In the browser:

```ts
// @check
import { chunkedTransport } from '@pyreon/upload/transport-chunked'

const transport = chunkedTransport({ url: '/api/uploads', chunkSize: 5 * 1024 * 1024, parallel: 3, checksum: 'sha-256' })

typeof transport.upload // => 'function'
```

### Direct to S3 with presigned URLs

The file goes from the browser straight to your bucket, and your server only signs. A signed URL is a small permission: one key, one method, one exact length, for a few minutes. `s3Transport` needs no AWS SDK in the browser and works with any store that has presigned URLs (S3, R2, MinIO).

A file up to `partSize` (8 MiB by default, at least 5 MiB) is one signed `PUT`. A bigger one is a multipart upload: your server starts it, signs each part and joins the parts at the end. It takes four files.

**1. The browser** asks your server for URLs. `api` turns every answer that is not a 2xx into an error with `errorFromStatus`, so an upload your server refused shows up as failed, with the reason in `file.error().body`. A lost connection becomes a `network` error, which the queue tries again:

```ts
// src/upload/bucket.ts
import { errorFromStatus, uploadError } from '@pyreon/upload/core'
import { s3Transport } from '@pyreon/upload/transport-s3'

const partSize = 8 * 1024 * 1024

/** Ask your server. Any answer but a 2xx is an error, so an upload your server refused never counts as done. */
async function api<T>(method: string, action: string, values: Record<string, string>): Promise<T> {
  // The queue tries again only after an error that says it can help, and a lost connection is one.
  const response = await fetch(`/api/s3/${action}?${new URLSearchParams(values)}`, { method }).catch((cause: unknown) => {
    throw uploadError('network', 'The server could not be reached.', { cause })
  })
  const body = await response.json().catch(() => undefined)

  if (!response.ok) throw errorFromStatus(response.status, { retryAfter: response.headers.get('retry-after'), body })

  return body as T
}

export const bucket = s3Transport({
  partSize,
  presign: (file) => api('POST', 'sign', { type: file.type, size: String(file.size) }),
  multipart: {
    create: (file) => api('POST', 'create', { type: file.type, size: String(file.size), partSize: String(partSize) }),
    signPart: (_file, { uploadId, partNumber }) => api('POST', 'sign-part', { uploadId, partNumber: String(partNumber) }),
    list: (_file, { uploadId }) => api('GET', 'list', { uploadId }),
    complete: (_file, { uploadId }) => api('POST', 'complete', { uploadId }),
    abort: (_file, { uploadId }) => api('DELETE', 'abort', { uploadId }),
  },
})
```

Use it like any other transport. The rules repeat your server's limits so that people hear about them before anything is sent:

```tsx
import { createUploader } from '@pyreon/upload'
import { FileDrop } from '@pyreon/upload/components'
import { bucket } from './upload/bucket'

export function BucketUpload() {
  const uploader = createUploader({ transport: bucket, rules: { maxSize: '500 MiB', accept: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime'] } })

  return (
    <FileDrop label="Drop photos and videos here" onFiles={(files) => uploader.add(files)}>
      Drop photos and videos here
    </FileDrop>
  )
}
```

When a file is done, `file.result()` is `{ key, size }` (the type `S3Result`), for a small file and for a big one. So `presign` answers the `key` next to the `url`, and `complete` answers `{ key, size }`; without a key from `presign` the file fails before anything is sent. The key, `uploads/<user id>/<file>`, is what you save. When the browser sends it to your server, accept only a key that starts with the folder of the signed-in user.

**2. Your server decides**: who may upload (401), which types (415), how much (413 for one file, 429 for more than ten unfinished uploads of one user) and under which key. The file name from the client is never part of the key, and the extension comes from the type. An upload belongs to the user who started it; everybody else gets the 404 of an upload that does not exist.

```ts
// src/server/presign-routes.ts

export interface S3Part {
  partNumber: number
  etag: string
  size: number
}

/** The calls to S3. A signed URL is good for one key, one method and exactly `size` bytes. */
export interface S3Ops {
  signPutObject(key: string, type: string, size: number): Promise<string>
  createMultipartUpload(key: string, type: string): Promise<string>
  signUploadPart(key: string, uploadId: string, partNumber: number, size: number): Promise<string>
  listParts(key: string, uploadId: string): Promise<S3Part[]>
  completeMultipartUpload(key: string, uploadId: string, parts: S3Part[]): Promise<void>
  abortMultipartUpload(key: string, uploadId: string): Promise<void>
}

/** Your own check: the id of the signed-in user, or nothing. */
export type UserIdOf = (request: Request) => string | null | undefined | Promise<string | null | undefined>

interface Upload {
  owner: string
  key: string
  uploadId: string
  size: number
  partSize: number
  /** The parts that were joined, once the file is complete. */
  done?: S3Part[]
  expires: number
}

/** The types you are ready to serve, and the extension a file of that type gets. */
const TYPES = new Map([['image/jpeg', '.jpg'], ['image/png', '.png'], ['image/webp', '.webp'], ['video/mp4', '.mp4'], ['video/quicktime', '.mov']])
const MAX_SIZE = 500 * 1024 * 1024
const MIN_PART = 5 * 1024 * 1024 // S3 takes no smaller part, except the last one
const MAX_PARTS = 10_000
const MAX_OPEN = 10 // unfinished uploads of one user
const KEEP_FOR = 24 * 60 * 60 * 1000

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Your server chooses the key. Nothing in it comes from the client, so nobody can overwrite another user's file. */
export const objectKey = (userId: string, extension: string): string => `uploads/${userId}/${crypto.randomUUID()}${extension}`

/**
 * `POST sign` for a small file; `POST create`, `POST sign-part`, `GET list`, `POST complete` and `DELETE abort` for a big one.
 * The map lives in this process: with more than one server, or a serverless one, keep it in your database.
 */
export function createPresignRoutes(ops: S3Ops, userIdOf: UserIdOf): (request: Request, action: string) => Promise<Response> {
  const uploads = new Map<string, Upload>()

  async function create(user: string, type: string, extension: string, size: number, partSize: number): Promise<Response> {
    if (partSize < MIN_PART || size / partSize > MAX_PARTS) return json({ error: 'bad part size' }, 400)
    if ([...uploads.values()].filter((u) => u.owner === user && !u.done).length >= MAX_OPEN) return json({ error: 'too many open uploads' }, 429)
    const id = crypto.randomUUID()
    const upload: Upload = { owner: user, key: objectKey(user, extension), uploadId: '', size, partSize, expires: Date.now() + KEEP_FOR }

    uploads.set(id, upload) // before the first await, so requests that arrive together are all counted
    try {
      upload.uploadId = await ops.createMultipartUpload(upload.key, type)
    } catch (error) {
      uploads.delete(id)
      throw error
    }

    return json({ uploadId: id }, 201)
  }

  /** The length is part of the signature: S3 refuses a part that is longer or shorter. */
  async function signPart({ key, uploadId, size, partSize }: Upload, partNumber: number): Promise<Response> {
    if (partNumber < 1 || partNumber > Math.ceil(size / partSize)) return json({ error: 'unknown part' }, 400)

    return json({ url: await ops.signUploadPart(key, uploadId, partNumber, Math.min(partSize, size - (partNumber - 1) * partSize)) })
  }

  /** Joins what S3 really has. The list of parts the client sends is not needed. */
  async function complete(upload: Upload): Promise<Response> {
    const { key, uploadId, size } = upload

    // A browser that did not get this answer asks again. The file is joined once, and the answer is the same.
    if (!upload.done) {
      const parts = await ops.listParts(key, uploadId)

      if (parts.reduce((sum, part) => sum + part.size, 0) !== size) return json({ error: 'parts are missing' }, 409)
      await ops.completeMultipartUpload(key, uploadId, parts)
      upload.done = parts
    }

    return json({ key, size })
  }

  return async (request, action) => {
    const user = await userIdOf(request)

    if (!user) return json({ error: 'sign in first' }, 401)
    for (const [id, u] of uploads) if (u.expires <= Date.now()) uploads.delete(id)

    const query = new URL(request.url).searchParams
    const text = (name: string): string => query.get(name) ?? ''
    const number = (name: string): number => (/^\d{1,15}$/.test(text(name)) ? Number(text(name)) : -1)
    const route = `${request.method} ${action}`

    if (route === 'POST sign' || route === 'POST create') {
      const type = text('type')
      const extension = TYPES.get(type)
      const size = number('size')

      if (extension === undefined) return json({ error: 'this type is not allowed' }, 415)
      if (size < 0) return json({ error: 'bad request' }, 400)
      if (size > MAX_SIZE) return json({ error: 'file too large', maxSize: MAX_SIZE }, 413)
      if (route === 'POST create') return create(user, type, extension, size, number('partSize'))

      const key = objectKey(user, extension)

      return json({ url: await ops.signPutObject(key, type, size), key, headers: { 'content-type': type } })
    }
    const id = text('uploadId')
    const upload = uploads.get(id)

    // An upload of another user answers exactly like one that does not exist.
    if (upload?.owner !== user) return json({ error: 'unknown upload' }, 404)
    if (route === 'POST sign-part') return signPart(upload, number('partNumber'))
    if (route === 'GET list') return json(upload.done ?? (await ops.listParts(upload.key, upload.uploadId)))
    if (route === 'POST complete') return complete(upload)
    if (route === 'DELETE abort') {
      uploads.delete(id) // first, so the user's place is free again even when S3 does not answer
      await ops.abortMultipartUpload(upload.key, upload.uploadId)

      return new Response(null, { status: 204 })
    }

    return json({ error: 'not found' }, 404)
  }
}
```

**3. The calls to S3** use the AWS SDK v3 (`@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`). `ContentLength` becomes part of the signature, so S3 refuses a body that is longer or shorter:

```ts
// src/server/aws-ops.ts
import { AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand, ListPartsCommand, PutObjectCommand, S3Client, UploadPartCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { S3Ops, S3Part } from './presign-routes'

// Without this setting the SDK signs the checksum of an empty file into every URL.
const client = new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED' })
const Bucket = process.env.UPLOAD_BUCKET
const expiresIn = 300 // seconds

export const awsOps: S3Ops = {
  signPutObject: (Key, ContentType, ContentLength) =>
    getSignedUrl(client, new PutObjectCommand({ Bucket, Key, ContentType, ContentLength }), { expiresIn, signableHeaders: new Set(['content-type']) }),

  createMultipartUpload: async (Key, ContentType) => {
    const { UploadId } = await client.send(new CreateMultipartUploadCommand({ Bucket, Key, ContentType }))

    return UploadId!
  },

  signUploadPart: (Key, UploadId, PartNumber, ContentLength) =>
    getSignedUrl(client, new UploadPartCommand({ Bucket, Key, UploadId, PartNumber, ContentLength }), { expiresIn }),

  listParts: async (Key, UploadId) => {
    const parts: S3Part[] = []
    let PartNumberMarker: string | undefined

    // One answer holds up to 1,000 parts.
    do {
      const page = await client.send(new ListPartsCommand({ Bucket, Key, UploadId, PartNumberMarker }))

      for (const part of page.Parts ?? []) parts.push({ partNumber: part.PartNumber!, etag: part.ETag!, size: part.Size! })
      PartNumberMarker = page.IsTruncated ? page.NextPartNumberMarker : undefined
    } while (PartNumberMarker !== undefined)

    return parts
  },

  completeMultipartUpload: async (Key, UploadId, parts) => {
    await client.send(new CompleteMultipartUploadCommand({ Bucket, Key, UploadId, MultipartUpload: { Parts: parts.map((part) => ({ PartNumber: part.partNumber, ETag: part.etag })) } }))
  },

  abortMultipartUpload: async (Key, UploadId) => {
    await client.send(new AbortMultipartUploadCommand({ Bucket, Key, UploadId }))
  },
}
```

**4. The route** connects them. In a [`@pyreon/zero`](/docs/zero) app, `[action]` is the last part of the address:

```ts
// src/routes/api/s3/[action].ts
import { createPresignRoutes } from '../../../server/presign-routes'
import { awsOps } from '../../../server/aws-ops'
import { currentUserId } from '../../../server/session'

interface ApiContext {
  request: Request
  params: Record<string, string>
}

const s3 = createPresignRoutes(awsOps, currentUserId)
const handle = ({ request, params }: ApiContext): Promise<Response> => s3(request, params.action ?? '')

export const GET = handle
export const POST = handle
export const DELETE = handle
```

`currentUserId(request)` is the function from the chunked example: the id of the signed-in user, or nothing.

Set up the bucket once:

- **Keep it private.** See [Security notes](#security-notes) for how people get to the files.
- **CORS**: allow `PUT` from your site with the `content-type` header, and list `ETag` in `ExposeHeaders`. The transport reads the ETag of every part and says so when it is missing. When the URL of a part has expired (403), it asks `signPart` once more, so sign a new URL on every call.
- **A lifecycle rule** that deletes incomplete multipart uploads after a day or two. It clears up what a closed tab or a restart of your server leaves behind.

A signed URL limits what can be sent, not what is inside. Treat `uploads/` as an inbox: copy the file to its final place first, then check the copy and use only that one. The signed URL works until it expires, so the file in the inbox can still change after you looked at it. And limit how often one user can call `sign`, as you would for any route that costs you storage.

### tus

`tusTransport({ endpoint })` implements the tus 1.0 protocol with the creation and termination extensions, so any tus server (tusd, the Node and Go servers, Cloudflare Stream, Vimeo) works: `POST` creates the upload with its length and metadata, `PATCH` sends each part at the right offset, `HEAD` asks where the server is when resuming, `DELETE` terminates a cancelled upload. A saved URL that the server has forgotten (404 or 410) or that has another length starts a new upload.

```ts
// @check
import { tusTransport } from '@pyreon/upload/transport-tus'

const transport = tusTransport({ endpoint: 'https://tus.example.com/files', chunkSize: 5 * 1024 * 1024, metadata: (file) => ({ filename: file.name, filetype: file.type }) })

typeof transport.upload // => 'function'
```

### Continuing after a page reload

Pass a resume store to the queue. It saves the transport's state by file fingerprint (name, size, type, last modified), loads it when the same file is added again, and clears it when the upload finishes, fails for good, or is cancelled or removed. Entries expire after seven days by default (`maxAgeMs`). Set it to the time your server keeps an unfinished upload: one hour in the chunked example above, a day in the S3 one. When the server has already forgotten an upload (404 or 410), all three transports start again from the beginning. For `s3Transport`, let your functions report it with `errorFromStatus(response.status)`, as `api` does above. The store takes anything with `getItem`, `setItem` and `removeItem`: `localStorage`, or an `@pyreon/storage` adapter.

```ts
// @check
import { createResumeStore, createUploader } from '@pyreon/upload'
import { tusTransport } from '@pyreon/upload/transport-tus'

const memory = new Map<string, string>()
const store = createResumeStore({ getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v), removeItem: (k) => void memory.delete(k) })
const video = new File([new Uint8Array(10)], 'holiday.mp4', { type: 'video/mp4', lastModified: 1 })

store.save({ name: video.name, size: video.size, type: video.type, file: video }, { url: 'https://tus.example.com/files/abc' })
store.load({ name: video.name, size: video.size, type: video.type, file: video }) // => { url: 'https://tus.example.com/files/abc' }

const uploader = createUploader({ transport: tusTransport({ endpoint: 'https://tus.example.com/files' }), resume: store, autoStart: false })
const [added] = uploader.add([video])

added.status() // => 'queued'
uploader.dispose()
```

A resumable video upload that survives a reload is therefore: `createUploader({ transport: tusTransport(...) or chunkedTransport(...), resume: createResumeStore(localStorage) })`, the same `add` call after the reload (the browser asks the user to choose the file again, and the fingerprint finds the saved state), and nothing else. The real-Chromium tests of the package do exactly this against the in-test servers: they upload part of a file, dispose the queue, create a new one with the same store, and check that the finished parts are not sent again.

## The file picker

`useFilePicker({ multiple, accept, directory, capture, onPick, onCancel })` is the state of a picker. `open()` opens the system dialog (call it from a click or key handler); spread `inputProps` on an `<input>` you render, or render none and `open()` makes a detached one. The input is emptied after each pick, after the files are copied out, so choosing the same file twice works (a browser does not fire `change` when the same path is chosen again, unless the value was cleared). A cancelled dialog is reported through `onCancel`.

## The drop zone

`useFileDrop({ accept, multiple, disabled, directories, paste, onDrop, onReject })` returns `dropProps` to spread on the zone, `isOver()` and `isValid()`.

- The zone follows the element entered last, so moving over its children does not make it flicker, also when the content changes under the pointer.
- While dragging, `isValid()` judges the dragged types against `accept` (a browser tells only the MIME type during a drag, not the name; an item with no type passes) and the count against `multiple`.
- Dropped folders are read and flattened when the browser supports `webkitGetAsEntry`.
- `paste: true` also takes files pasted onto the element (it must be focusable to receive paste) and leaves pasted text alone.
- Accepted files go to `onDrop`, the others to `onReject` with a code.

A drag that ends outside the zone resets it. `dropProps` carries `data-drag-over` and `data-drop-valid` for styling.

Why not `@pyreon/dnd`: a file dragged in from the desktop is a native drag event carrying a `DataTransfer`, not an item of your page, so the native events are the right tool.

## Headless components

`@pyreon/upload/components` has two unstyled components over the same intake: `<FileDrop>` (a drop zone that is also a button) and `<FilePicker>` (a native button). They need `@pyreon/core`. They own no look: style them with `class` and the `data-` attributes, and put your own content inside.

```tsx
// @check
import { FileDrop } from '@pyreon/upload/components'

export function Zone(props: { onFiles: (files: File[]) => void }) {
  return (
    <FileDrop
      label="Drop photos here or press Enter to choose"
      class="zone"
      accept={['image/*']}
      rules={{ maxSize: '5 MB' }}
      onFiles={props.onFiles}
      rejected={(list) => (
        <ul class="problems">
          {list.map((r) => (
            <li>
              {r.file.name}: {r.rejections.map((x) => x.message).join(' ')}
            </li>
          ))}
        </ul>
      )}
    >
      {(state) => <p>{() => (state.isOver() ? 'Release to add' : 'Drop photos here or press Enter to choose')}</p>}
    </FileDrop>
  )
}
```

| Prop | What |
| --- | --- |
| `onFiles(files)` | the accepted files |
| `onReject(rejected)`, `rejected(list)` | the refused files with every reason (`code`, `message`, `params`): a callback, and a render slot for a list under the zone |
| `accept`, `multiple`, `rules` | `accept` ignores case; `rules` are the `validateFile` rules (`maxSize`, `minSize`, `maxFiles`, `image`, `sniff`, `custom`); `multiple={false}` keeps one file |
| `label`, `labelledby` | the accessible name (`aria-label`, or `aria-labelledby`) |
| `disabled`, `pending` | `aria-disabled` and the tab order, `aria-busy` |
| `paste`, `directories` | also take pasted files; read dropped folders |
| `class`, `liveClass`, `live` | styling hooks; restyle or drop the default live region |

State for the render function and the data attributes: `isOver()` / `data-drag-over`, `isValid()` / `data-drop-valid`, `data-disabled`, `data-has-rejections`, `rejections()`, `open()`, `announcement()` and `liveRegionProps`.

### The accessibility contract

- The zone is a `role="button"` element in the tab order (`tabindex="-1"` and `aria-disabled` when disabled). **Enter and Space open the file dialog** (Space does not scroll the page; a held key opens it once). Click opens it too.
- The name is `aria-label` (default "Upload files"). When the zone shows text, **make the label contain it** (WCAG 2.5.3 "label in name"; the automated check flags a mismatch), or name the zone by another element with `labelledby`.
- A visually hidden `role="status"` region announces the outcome after every drop, pick or paste: "1 file added. 2 files were not accepted. doc.pdf: Files of this type are not accepted (allowed: image/*). ..." Place it yourself with `live={false}` and `{...state.liveRegionProps}` on an element of your own.
- After a drop, a pick or a refusal **focus returns to the zone** (or the button), so a keyboard user stays where they were.
- The drag state follows the element entered last, so it does not flicker while the pointer crosses children, and `data-drop-valid` says whether the dragged types fit before the drop.
- Server rendering gives the static markup: the labelled button, the hidden input and an empty live region. Hydration adopts it without a mismatch and adds the behaviour. The Chromium tests of the package check all of the above in a real browser, including right-to-left pages, hydration and an automated axe-core run.

`<FilePicker>` is the same intake on a native `<button>`:

```tsx
// @check
import { FilePicker } from '@pyreon/upload/components'

export const Choose = (props: { onFiles: (files: File[]) => void }) => (
  <FilePicker accept={['.csv']} multiple={false} onFiles={props.onFiles}>
    Choose a CSV file
  </FilePicker>
)
```

## Forms

`@pyreon/upload/form` makes files a normal `@pyreon/form` field without either package importing the other: the adapter reads the field's public state (`value`, `setValue`, `setTouched`) and writes a rejected file's reason through `form.setFieldError`. `fileValidator` is the form's validator for the required-file rule and the file rules; `bindFileField` keeps the field value and the queue in step, and resetting the form clears the queue.

```tsx
// @check
import { useForm } from '@pyreon/form'
import { createUploader } from '@pyreon/upload'
import { bindFileField, fileValidator } from '@pyreon/upload/form'
import { FileDrop } from '@pyreon/upload/components'
import { xhrTransport } from '@pyreon/upload/transport-xhr'

export function AvatarForm() {
  const rules = { maxSize: '2 MB', accept: ['image/*'], maxFiles: 1 }
  const uploader = createUploader({ transport: xhrTransport({ url: '/api/avatar' }), rules, autoStart: false })
  const form = useForm<{ avatar: File[]; name: string }>({
    initialValues: { avatar: [], name: '' },
    validators: { avatar: fileValidator({ required: 'Choose a photo', rules }) },
    onSubmit: () => uploader.start(),
  })

  bindFileField(uploader, form, 'avatar')

  return (
    <form method="post" onSubmit={form.handleSubmit}>
      <FileDrop label="Choose a photo" accept={rules.accept} rules={rules} multiple={false} onFiles={(files) => uploader.add(files)}>
        Choose a photo
      </FileDrop>
      <p role="alert">{() => form.fields.avatar.error()}</p>
      <button type="submit">Save</button>
      <button type="reset" onClick={() => form.reset()}>Reset</button>
    </form>
  )
}
```

## As a query mutation

`@pyreon/upload/query` is a thin wrapper: `useMutation(uploadMutation(uploader))`. The mutation's `mutationFn` adds the files and resolves with their `UploadFile`s when all are done, or rejects with an error that carries the typed `uploadError` and the `file`. A mutation has no progress, so read it from the uploader, which is a signal.

```tsx
// @check
import { useMutation } from '@pyreon/query'
import { createUploader } from '@pyreon/upload'
import { uploadMutation } from '@pyreon/upload/query'
import { xhrTransport } from '@pyreon/upload/transport-xhr'

export function Importer() {
  const uploader = createUploader({ transport: xhrTransport({ url: '/api/import' }) })
  const save = useMutation(uploadMutation(uploader))

  return (
    <div>
      <input type="file" onChange={(e) => save.mutate(Array.from((e.target as HTMLInputElement).files ?? []))} />
      <progress max={1} value={() => uploader.progress().ratio} />
      <p>{() => (save.isPending() ? 'Uploading' : save.isSuccess() ? 'Imported' : '')}</p>
    </div>
  )
}
```

## Recipes

Every block below is type-checked by the docs gate and imports what it uses.

**Avatar upload with a preview and a size limit.** `preview: true` makes an object URL that the queue revokes; the rules refuse a big or non-image file with a reason:

```tsx
// @check
import { createUploader } from '@pyreon/upload'
import { FilePicker } from '@pyreon/upload/components'
import { xhrTransport } from '@pyreon/upload/transport-xhr'

export function AvatarUpload() {
  const uploader = createUploader({ transport: xhrTransport({ url: '/api/avatar' }), rules: { maxSize: '2 MB', accept: ['image/*'], maxFiles: 1 }, preview: true })

  return (
    <div>
      <FilePicker accept={['image/*']} multiple={false} rules={{ maxSize: '2 MB' }} onFiles={(files) => {
        uploader.clear()
        uploader.add(files)
      }}>
        Choose a photo
      </FilePicker>
      {() => uploader.files().map((f) => <img alt={f.name} src={() => f.preview() ?? ''} width={96} height={96} />)}
      <p>{() => uploader.files().map((f) => f.status()).join(', ')}</p>
    </div>
  )
}
```

**Paste an image into a comment box.** `paste` takes files from the clipboard and leaves pasted text alone; the element must be focusable to receive paste events:

```tsx
// @check
import { useFileDrop } from '@pyreon/upload'

export function CommentBox(props: { onImage: (file: File) => void }) {
  const zone = useFileDrop({ paste: true, accept: ['image/*'], onDrop: (files) => files.forEach(props.onImage) })

  return <textarea placeholder="Write a comment, paste an image" {...(zone.dropProps as Record<string, unknown>)} />
}
```

**A form with a required file field**: see [Forms](#forms).

**A multi-file drop zone with per-file progress and retry:**

```tsx
// @check
import { createUploader } from '@pyreon/upload'
import { FileDrop } from '@pyreon/upload/components'
import { xhrTransport } from '@pyreon/upload/transport-xhr'

export function Files() {
  const uploader = createUploader({ transport: xhrTransport({ url: '/api/upload' }), rules: { maxSize: '20 MB' }, concurrency: 2 })

  return (
    <FileDrop label="Drop files here or press Enter to choose" onFiles={(files) => uploader.add(files)} pending={uploader.pending()}>
      Drop files here or press Enter to choose
      {() => (
        <ul>
          {uploader.files().map((f) => (
            <li>
              {f.name} <progress max={1} value={() => f.progress().ratio} /> {() => f.status()}
              {() => (f.status() === 'failed' ? <button type="button" onClick={() => uploader.retry(f.id)}>Retry</button> : null)}
              <button type="button" onClick={() => uploader.cancel(f.id)}>Cancel</button>
            </li>
          ))}
        </ul>
      )}
    </FileDrop>
  )
}
```

**A resumable large video upload that survives a reload.** The resume store saves the transport's state; after a reload the user chooses the same file again and the upload continues:

```tsx
// @check
import { createResumeStore, createUploader } from '@pyreon/upload'
import { FilePicker } from '@pyreon/upload/components'
import { tusTransport } from '@pyreon/upload/transport-tus'

export function VideoUpload() {
  const uploader = createUploader({ transport: tusTransport({ endpoint: 'https://tus.example.com/files' }), resume: createResumeStore(localStorage), concurrency: 1 })

  return (
    <div>
      <FilePicker accept={['video/*']} onFiles={(files) => uploader.add(files)}>Choose a video</FilePicker>
      <p>{() => `${Math.round(uploader.progress().ratio * 100)}%`}</p>
      <button type="button" onClick={() => uploader.pause()}>Pause</button>
      <button type="button" onClick={() => uploader.resume()}>Resume</button>
    </div>
  )
}
```

**Direct to S3**: the whole example, browser and server, is under [Direct to S3 with presigned URLs](#direct-to-s3-with-presigned-urls).

## Security notes

- **Client validation is user experience, not security.** A client can send anything. The server must check the type, the size and the content of every upload, and enforce its own limits.
- **Never trust `file.type` or the extension.** They are what the sender's machine claims. `sniff: true` helps the interface; the server should check the content too.
- **Filenames are untrusted.** Show them as text (`{file.name}` in JSX, never `innerHTML`), and on the server do not use them as paths: generate your own storage key. Names can contain path separators, control characters and right-to-left marks.
- **Scope presigned URLs** to one key, one method, one exact length and a short expiry.
- **Decide who can read a file.** Keep the store private and check the owner on every download. Answer with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`, or serve uploads from a domain of their own: an HTML or SVG file that opens on your site can run scripts there.
- **Revoke object URLs.** `preview: true` does it for you; your own `URL.createObjectURL` calls are yours to revoke.
- **Do not read a whole file into memory** (`FileReader`, `arrayBuffer()`) to upload it: pass the `File` to a transport, which sends it from disk. Chunking uses `Blob.slice`.

## Formatting numbers for display

`file.size` and `progress()` are numbers. For text use `Intl` (or `@pyreon/format` when you have it):

```ts
// @check
import { formatSize } from '@pyreon/upload/core'

formatSize(1_500_000) // => '1.5 MB'
new Intl.NumberFormat('en', { style: 'percent' }).format(0.42) // => '42%'
```

## Coming from

| You use | Here |
| --- | --- |
| Uppy `new Uppy({ restrictions: { maxFileSize, allowedFileTypes, maxNumberOfFiles } })` | `rules: { maxSize, accept, maxFiles }` on `createUploader` |
| Uppy XHRUpload plugin | `xhrTransport({ url })` |
| Uppy AwsS3 plugin (`getUploadParameters`, `createMultipartUpload`, `signPart`, `completeMultipartUpload`) | `s3Transport({ presign, multipart: { create, signPart, complete, abort, list } })`: the same questions, as plain functions. `presign` answers `{ url, key }` and `complete` answers `{ key, size }` |
| Uppy Tus plugin | `tusTransport({ endpoint, chunkSize, metadata })` |
| Uppy `uppy.on('upload-progress')`, `uppy.on('upload-error')` | `file.progress()` and `file.error()` in an effect or JSX; no event to subscribe to or unsubscribe from |
| Uppy Dashboard or DragDrop | `<FileDrop>` and your markup |
| Uppy `uppy.pauseResume`, `retryUpload`, `cancelAll` | `uploader.pause()` / `resume()`, `retry(id)`, `cancel()` |
| FilePond `FilePond.create()` and its plugins | `createUploader()` plus your own markup; image checks are `rules.image`, type checks `rules.accept` and `rules.sniff` |
| FilePond `server.process` with `onprogress` | the transport reports bytes; progress is a signal |
| react-dropzone `useDropzone({ accept, maxFiles, onDrop })` | `useFileDrop({ accept, multiple, onDrop })`, or `<FileDrop>`; `isDragActive` is `isOver()`, `isDragReject` is `isValid() === false` |
| react-dropzone `fileRejections` | `onReject` and `file.rejections()` with `code`, `message` and `params` |
| react-dropzone `getRootProps()` and `getInputProps()` | `dropProps` and `inputProps` |
| tus-js-client `new tus.Upload(file, { endpoint, chunkSize, metadata, retryDelays })` | `tusTransport({ endpoint, chunkSize, metadata })`; retries are the queue's `retry` option; `upload.start()` is `uploader.add`, `abort` is `pause`, `terminate` is `cancel` |
| tus-js-client `findPreviousUploads()` and `resumeFromPreviousUpload()` | `createResumeStore(localStorage)` passed as `resume`: the previous state is found when the same file is added |
| `fetch` with a `FormData` body | `xhrTransport` when you need progress, retries and cancel |
