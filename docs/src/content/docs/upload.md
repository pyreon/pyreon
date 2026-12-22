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
| `@pyreon/upload` | `@pyreon/reactivity` | The core, plus `createUploader` / `useUploader`, `useFilePicker` and `useFileDrop`. |
| `@pyreon/upload/transport-xhr` | nothing | `xhrTransport`: one request per file with real upload progress. |
| `@pyreon/upload/transport-chunked` | nothing | `chunkedTransport`: resumable parts with a small server contract. |
| `@pyreon/upload/transport-s3` | nothing | `s3Transport`: presigned single and multipart uploads, no SDK. |
| `@pyreon/upload/transport-tus` | nothing | `tusTransport`: the tus 1.0 protocol. |

## What exists already, and how this fits

- **`@pyreon/http`** is fetch-based: `fetch` has no upload progress event, so it cannot report bytes sent. It has a pluggable transport and a middleware chain, and a request carries a free-form `meta` object. `xhrTransport({ client })` uses exactly that: it sends through your http client with an XHR transport, so the client's base URL, headers and middleware (auth, logging, tracing) apply to the upload, while progress comes back through `meta`. `@pyreon/upload` does not import `@pyreon/http`: the client is described structurally.
- **`@pyreon/form`** already has file fields (`register(field, { type: 'file' })`, the value is a `FileList | null`). The form adapter that gives a file field validation messages from these rules comes with the components release.
- **`@pyreon/validate`** has no file schema; the rules here (`maxSize`, `accept`, dimensions, sniffing) are the file rules, and they run in the browser where the `File` is.
- **`@pyreon/dnd`** wraps a native-drag library for lists and boards. A file dropped from outside the page is a native drag event with a `DataTransfer`, so `useFileDrop` uses those events directly.
- **The private `FileUploadBase` primitive** in `@pyreon/ui-primitives` filters by `accept`, size and count. It drops files silently (no reason is reported), matches types case-sensitively, and uses `dragover` and `dragleave` without counting, so its drop state flickers over child elements. `@pyreon/upload/core` validates with reasons and counts enter and leave; the primitive can adopt `validateFile` and `useFileDrop` in a follow-up.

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
| `speed()`, `remaining()` | smoothed bytes per second and milliseconds left; `null` until measurable |
| `error()` | `{ kind, message, status?, retryable, retryAfter?, body? }` |
| `result()` | what the transport resolved with (a URL, an id) |
| `preview()` | an object URL for images and videos when `preview` is on |
| `attempt()`, `rejections()` | tries made; the reasons a file was rejected |

The queue has `add`, `remove`, `clear`, `start`, `pause`, `resume`, `cancel`, `retry`, and the aggregates `progress()`, `status()` and `isUploading()`. Options: `concurrency` (default 3, a whole number from 1), `autoStart` (default true), `retry`, `pauseWhenOffline` (default true), `meta`, `preview`, `keepRejected`, `dedupe`, and the callbacks `onDone`, `onError`, `onReject`, `onAllDone`.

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
errorFromStatus(429, { retryAfter: '3', body: { error: 'slow down' } }) // => { kind: 'server', message: 'The server answered 429.', status: 429, retryable: true, retryAfter: 3000, body: { error: 'slow down' } }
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
  timeout: 60_000,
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

A middleware in that chain sees a timeout and a cancellation the way it does with the fetch transport. The client's `timeout` (or an `AbortSignal.timeout()`) reaches it as a `TimeoutError`, and the upload fails with a retryable `timeout` error. Cancelling or removing the file reaches it as an abort (`isAbortError(e)` is true), and the upload is `aborted`, never retried and never a failure to report.

## Resumable uploads

A big file over a flaky connection should not start over. The three resumable transports send the file in parts with `Blob.slice` (never reading it whole), report real progress for each part, and save a small resume state after every part (`saveResumeState`). A retry, a pause and a page reload (with the state persisted) continue from the parts the server already has. Each transport is its own entry, so only the one you use is bundled; they do not import each other.

### The chunked contract and a reference handler

`chunkedTransport({ url, chunkSize, parallel, checksum })` speaks a small contract (`BASE` is `url`):

| Request | Body | Answer |
| --- | --- | --- |
| `POST BASE` | JSON `{ name, size, type, chunkSize, meta }` | `{ uploadId }` (200 or 201); may add `chunkSize`; 413 if the file is too large |
| `GET BASE/:uploadId` | | `{ received: number[] }`: the parts it has (used to resume; the server's list wins over the saved state) |
| `PUT BASE/:uploadId/parts/:n` | the raw bytes of part `n` (from 0); with `checksum: 'sha-256'` the header `x-part-sha256` is the part's hex digest | 2xx; putting a part twice is harmless |
| `POST BASE/:uploadId/complete` | `{ parts }` | the result (JSON), which becomes `file.result()`; 409 `{ missing }` if parts are missing |
| `DELETE BASE/:uploadId` | | 204; sent when the file is cancelled or removed |

Retries are the queue's: 408, 429 and 5xx are retried, other 4xx (a 422 for a bad checksum, say) are not. This is a complete handler for it, written against the standard `Request` and `Response` so it runs in any server or edge runtime and as a `@pyreon/zero` server route.

It decides three things on the server, whatever the client says:

- **Who.** `userIdOf` is your own check: it gets the request and returns the id of the signed-in user, or `undefined` for a 401. Only the user who started an upload can continue, finish or delete it. Everybody else gets the same 404 as for an upload that does not exist.
- **How much.** The size is checked when the upload is created (`MAX_SIZE`), and a part can never be longer than the bytes it stands for.
- **How long.** An upload that receives nothing for an hour is dropped (`KEEP_FOR`).

It keeps parts in memory to stay short: store them on disk or in object storage in a real server, limit how much one user can have open, and check type and content on `complete`. The package's tests run exactly this file as the server of the Chromium tests (a test checks that the code on this page is that file).

```ts
// The reference handler of the chunked contract, as shown in the docs (the docs test checks this file is the code on the page).
// It keeps parts in memory to stay short: store them on disk or in object storage in a real server.

/** Your own check: the id of the signed-in user, or `undefined`. */
export type UserIdOf = (request: Request) => string | undefined | Promise<string | undefined>

interface Upload {
  owner: string
  name: string
  size: number
  chunkSize: number
  parts: Map<number, Uint8Array>
  expires: number
}

const MAX_SIZE = 100 * 1024 * 1024
const MAX_PARTS = 10_000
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
  const uploadId = crypto.randomUUID()

  uploads.set(uploadId, { owner, name: info.name, size: info.size, chunkSize: info.chunkSize, parts: new Map(), expires: Date.now() + KEEP_FOR })

  return json({ uploadId }, 201)
}

async function putPart(request: Request, upload: Upload, n: string): Promise<Response> {
  const index = /^\d+$/.test(n) ? Number(n) : -1

  if (!whole(index, 0, partCount(upload) - 1)) return json({ error: 'unknown part' }, 400)
  const bytes = await readUpTo(request, Math.min(upload.chunkSize, upload.size - index * upload.chunkSize))

  if (bytes === undefined) return json({ error: 'part too large' }, 413)
  const expected = request.headers.get('x-part-sha256')

  if (expected !== null) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))

    if ([...digest].map((b) => b.toString(16).padStart(2, '0')).join('') !== expected) return json({ error: 'checksum mismatch' }, 422)
  }
  upload.parts.set(index, bytes)
  upload.expires = Date.now() + KEEP_FOR

  return new Response(null, { status: 204 })
}

function complete(id: string, upload: Upload): Response {
  const missing = Array.from({ length: partCount(upload) }, (_, i) => i).filter((i) => !upload.parts.has(i))

  if (missing.length > 0) return json({ missing }, 409)
  const size = [...upload.parts.values()].reduce((sum, p) => sum + p.length, 0)

  if (size !== upload.size) return json({ error: 'size mismatch', size }, 422)
  uploads.delete(id)

  return json({ name: upload.name, size })
}

const partCount = (upload: Upload): number => Math.max(1, Math.ceil(upload.size / upload.chunkSize))

/** Handle `POST /`, `GET /:id`, `PUT /:id/parts/:n`, `POST /:id/complete` and `DELETE /:id` under `base`. */
export async function chunkedHandler(request: Request, userIdOf: UserIdOf, base = '/api/uploads'): Promise<Response> {
  const user = await userIdOf(request)

  if (user === undefined) return json({ error: 'sign in first' }, 401)
  for (const [key, u] of uploads) if (u.expires <= Date.now()) uploads.delete(key)

  const [id, kind, n] = new URL(request.url).pathname.slice(base.length).split('/').filter(Boolean)

  if (id === undefined) return request.method === 'POST' ? create(request, user) : json({ error: 'not found' }, 404)
  const upload = uploads.get(id)

  // An upload of another user answers exactly like one that does not exist.
  if (upload?.owner !== user) return json({ error: 'unknown upload' }, 404)
  if (request.method === 'GET' && kind === undefined) return json({ received: [...upload.parts.keys()] })
  if (request.method === 'PUT' && kind === 'parts') return putPart(request, upload, n ?? '')
  if (request.method === 'POST' && kind === 'complete') return complete(id, upload)
  if (request.method === 'DELETE' && kind === undefined) {
    uploads.delete(id)

    return new Response(null, { status: 204 })
  }

  return json({ error: 'not found' }, 404)
}

/** For the tests: how many uploads are still open. */
export const openUploads = (): number => uploads.size
```

For a `@pyreon/zero` app, the route file is under [Reference server routes for Zero](#reference-server-routes-for-zero).

```ts
// @check
import { chunkedTransport } from '@pyreon/upload/transport-chunked'

const transport = chunkedTransport({ url: '/api/uploads', chunkSize: 5 * 1024 * 1024, parallel: 3, checksum: 'sha-256' })

typeof transport.upload // => 'function'
```

### Direct to S3 with presigned URLs

`s3Transport` needs no AWS SDK in the browser. You give it functions that call your server; your server signs. A file up to `partSize` (8 MiB by default, at least 5 MiB, never more than 10,000 parts) is one presigned `PUT`; a bigger one is a multipart upload.

```ts
// @check
import { s3Transport } from '@pyreon/upload/transport-s3'

const post = async (path: string, body?: unknown): Promise<any> => (await fetch(`/api/s3${path}`, { method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).json()

const transport = s3Transport({
  presign: (file) => post(`/sign?key=${encodeURIComponent(file.name)}`),
  multipart: {
    create: (file) => post(`/create?key=${encodeURIComponent(file.name)}`),
    signPart: (_file, part) => post(`/sign-part?uploadId=${part.uploadId}&partNumber=${part.partNumber}`),
    complete: (_file, upload) => post(`/complete?uploadId=${upload.uploadId}`, { parts: upload.parts }),
    abort: async (_file, upload) => void (await fetch(`/api/s3/abort?uploadId=${upload.uploadId}`, { method: 'DELETE' })),
    list: async (_file, upload) => (await fetch(`/api/s3/list?uploadId=${upload.uploadId}`)).json(),
  },
})

typeof transport.upload // => 'function'
```

On the server (the AWS SDK v3, shown for orientation; the package's tests run a server that mimics this contract, not AWS itself):

```ts
import { CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand, AbortMultipartUploadCommand, ListPartsCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

const s3 = new S3Client({})

// POST /sign?key=...  and  POST /sign-part?uploadId=...&partNumber=...
await getSignedUrl(s3, new PutObjectCommand({ Bucket, Key: key }), { expiresIn: 300 })
await getSignedUrl(s3, new UploadPartCommand({ Bucket, Key: key, UploadId: uploadId, PartNumber: partNumber }), { expiresIn: 300 })
// POST /create, /complete and DELETE /abort call CreateMultipartUpload, CompleteMultipartUpload (Parts: [{ PartNumber, ETag }]) and AbortMultipartUpload.
```

Things that must be true: the key is chosen by your server (never by the client's file name), each URL is one key and one method with a short expiry, and the bucket's CORS rule lists `ETag` in `ExposeHeaders` (the transport reads each part's ETag and says so if it is missing). Cancelling a file calls `abort`; `list` lets a resumed upload ask S3 which parts exist.

### tus

`tusTransport({ endpoint })` implements the tus 1.0 protocol with the creation and termination extensions, so any tus server (tusd, the Node and Go servers, Cloudflare Stream, Vimeo) works: `POST` creates the upload with its length and metadata, `PATCH` sends each part at the right offset, `HEAD` asks where the server is when resuming, `DELETE` terminates a cancelled upload. A saved URL that the server has forgotten (404 or 410) or that has another length starts a new upload.

```ts
// @check
import { tusTransport } from '@pyreon/upload/transport-tus'

const transport = tusTransport({ endpoint: 'https://tus.example.com/files', chunkSize: 5 * 1024 * 1024, metadata: (file) => ({ filename: file.name, filetype: file.type }) })

typeof transport.upload // => 'function'
```

### Continuing after a page reload

Pass a resume store to the queue. It saves the transport's state by file fingerprint (name, size, type, last modified), loads it when the same file is added again, and clears it when the upload finishes, fails for good, or is cancelled or removed. Entries expire after seven days by default. The store takes anything with `getItem`, `setItem` and `removeItem`: `localStorage`, or an `@pyreon/storage` adapter.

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

- Enter and leave are counted, so moving over the zone's children does not make it flicker.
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
| `disabled`, `busy` | `aria-disabled` and the tab order, `aria-busy` |
| `paste`, `directories` | also take pasted files; read dropped folders |
| `class`, `liveClass`, `live` | styling hooks; restyle or drop the default live region |

State for the render function and the data attributes: `isOver()` / `data-drag-over`, `isValid()` / `data-drop-valid`, `data-disabled`, `data-has-rejections`, `rejections()`, `open()`, `announcement()` and `liveRegionProps`.

### The accessibility contract

- The zone is a `role="button"` element in the tab order (`tabindex="-1"` and `aria-disabled` when disabled). **Enter and Space open the file dialog** (Space does not scroll the page; a held key opens it once). Click opens it too.
- The name is `aria-label` (default "Upload files"). When the zone shows text, **make the label contain it** (WCAG 2.5.3 "label in name"; the automated check flags a mismatch), or name the zone by another element with `labelledby`.
- A visually hidden `role="status"` region announces the outcome after every drop, pick or paste: "1 file added. 2 files were not accepted. doc.pdf: Files of this type are not accepted (allowed: image/*). ..." Place it yourself with `live={false}` and `{...state.liveRegionProps}` on an element of your own.
- After a drop, a pick or a refusal **focus returns to the zone** (or the button), so a keyboard user stays where they were.
- The drag state counts enter and leave, so it does not flicker while the pointer crosses children, and `data-drop-valid` says whether the dragged types fit before the drop.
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

`@pyreon/upload/form` makes files a normal `@pyreon/form` field without either package importing the other: the adapter reads the field's public state (`value`, `setValue`, `setTouched`, `error`). `fileValidator` is the form's validator for the required-file rule and the file rules; `bindFileField` keeps the field value and the queue in step, and resetting the form clears the queue.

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

  bindFileField(uploader, form.fields.avatar as never)

  return (
    <form onSubmit={form.handleSubmit}>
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
    <FileDrop label="Drop files here or press Enter to choose" onFiles={(files) => uploader.add(files)} busy={uploader.isUploading()}>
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

**Direct to S3 with presigned multipart**: the browser side is the `s3Transport` block above; the server side is the presign routes below.

```tsx
// @check
import { createUploader } from '@pyreon/upload'
import { FileDrop } from '@pyreon/upload/components'
import { s3Transport } from '@pyreon/upload/transport-s3'

const api = async (path: string, init?: RequestInit): Promise<any> => (await fetch(`/api/s3/${path}`, init)).json()

export function BucketUpload() {
  const uploader = createUploader({
    transport: s3Transport({
      presign: (file) => api(`sign?name=${encodeURIComponent(file.name)}`),
      multipart: {
        create: (file) => api(`create?name=${encodeURIComponent(file.name)}`),
        signPart: (_file, p) => api(`sign-part?uploadId=${p.uploadId}&partNumber=${p.partNumber}`),
        complete: (_file, u) => api(`complete?uploadId=${u.uploadId}`, { method: 'POST', body: JSON.stringify({ parts: u.parts }) }),
        abort: async (_file, u) => void (await fetch(`/api/s3/abort?uploadId=${u.uploadId}`, { method: 'DELETE' })),
        list: (_file, u) => api(`list?uploadId=${u.uploadId}`),
      },
    }),
  })

  return <FileDrop label="Drop large files here" onFiles={(files) => uploader.add(files)}>Drop large files here</FileDrop>
}
```

## Reference server routes for Zero

Reference code, not a product: starting points for your own server. In a `@pyreon/zero` app, API routes are `.ts` files in `src/routes/api/` that export `GET`, `POST`, `PUT` and `DELETE` handlers of `({ request }) => Response`, and `[...path]` is a catch-all. The chunked handler above becomes one route file (the package's Chromium tests call exactly this module the way Zero does, and the page is checked to show it):

```ts
// The Zero route for the chunked contract, as shown in the docs (the docs test checks the page shows this code).
// In an app this file is `src/routes/api/uploads/[...path].ts` and imports the handler from your own server code.
import { chunkedHandler } from '~/server/chunked-handler'
import { currentUserId } from '~/server/session'

interface ApiContext {
  request: Request
}

const handle = ({ request }: ApiContext): Promise<Response> => chunkedHandler(request, currentUserId, '/api/uploads')

export const GET = handle
export const POST = handle
export const PUT = handle
export const DELETE = handle
```

`currentUserId(request)` is your own function: read the session from the request and return the user's id, or `undefined` when nobody is signed in.

The presign routes decide the object key, check who owns the upload, validate the input and shape the answers; the AWS SDK sits behind `ops`. They are tested with a fake `ops` (key safety, two users, answer shapes, bad input); the real calls are the commands shown earlier.

```ts
// The presign routes for `s3Transport`, as shown in the docs (the docs test checks the page shows this code).
// `ops` is where the AWS SDK goes (see the docs); the routes only decide the object key, validate the input and shape the answers.

export interface S3Ops {
  createMultipartUpload(key: string): Promise<string>
  signPutObject(key: string): Promise<string>
  signUploadPart(key: string, uploadId: string, partNumber: number): Promise<string>
  completeMultipartUpload(key: string, uploadId: string, parts: { partNumber: number; etag: string }[]): Promise<{ size: number }>
  abortMultipartUpload(key: string, uploadId: string): Promise<void>
  listParts(key: string, uploadId: string): Promise<{ partNumber: number; etag: string }[]>
}

/** Your own check: the id of the signed-in user, or `undefined`. */
export type UserIdOf = (request: Request) => string | undefined | Promise<string | undefined>

interface ApiContext {
  request: Request
  url: URL
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/**
 * The server chooses the key: never the file name from the client (it may hold `../`, control characters or a name that
 * overwrites another user's file). Keep the extension only when it is plain.
 */
export function objectKey(userId: string, fileName: string): string {
  const ext = /\.[a-z0-9]{1,8}$/i.exec(fileName)?.[0]?.toLowerCase() ?? ''

  return `uploads/${userId}/${crypto.randomUUID()}${ext}`
}

/**
 * `POST /api/s3/create?name=` and the routes that follow it. The map remembers who started an upload and the key it was
 * created with. It lives in this process: with more than one server, or a serverless one, keep it in your database.
 */
export function createPresignRoutes(ops: S3Ops, userIdOf: UserIdOf): Record<string, (ctx: ApiContext) => Promise<Response>> {
  const uploads = new Map<string, { key: string; owner: string }>()

  /** 401 without a user. */
  const signedIn = (route: (ctx: ApiContext, user: string) => Promise<Response>) => async (ctx: ApiContext): Promise<Response> => {
    const user = await userIdOf(ctx.request)

    return user === undefined ? json({ error: 'sign in first' }, 401) : route(ctx, user)
  }

  /** 404 unless the current user started the upload: another user's upload answers exactly like one that does not exist. */
  const ownUpload = (route: (ctx: ApiContext, id: string, key: string) => Promise<Response>) =>
    signedIn(async (ctx, user) => {
      const id = ctx.url.searchParams.get('uploadId') ?? ''
      const upload = uploads.get(id)

      return upload?.owner === user ? route(ctx, id, upload.key) : json({ error: 'unknown upload' }, 404)
    })

  return {
    sign: signedIn(async ({ url }, user) => {
      const key = objectKey(user, url.searchParams.get('name') ?? '')

      return json({ url: await ops.signPutObject(key), method: 'PUT' })
    }),
    create: signedIn(async ({ url }, user) => {
      const key = objectKey(user, url.searchParams.get('name') ?? '')
      const uploadId = await ops.createMultipartUpload(key)

      uploads.set(uploadId, { key, owner: user })

      return json({ uploadId })
    }),
    signPart: ownUpload(async ({ url }, id, key) => {
      const partNumber = Number(url.searchParams.get('partNumber'))

      if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) return json({ error: 'bad request' }, 400)

      return json({ url: await ops.signUploadPart(key, id, partNumber) })
    }),
    complete: ownUpload(async ({ request }, id, key) => {
      const body = (await request.json()) as { parts?: { partNumber: number; etag: string }[] }

      if (!Array.isArray(body.parts) || body.parts.length === 0) return json({ error: 'bad request' }, 400)
      const result = await ops.completeMultipartUpload(key, id, body.parts)

      uploads.delete(id)

      return json({ key, ...result })
    }),
    abort: ownUpload(async (_ctx, id, key) => {
      await ops.abortMultipartUpload(key, id)
      uploads.delete(id)

      return new Response(null, { status: 204 })
    }),
    list: ownUpload(async (_ctx, id, key) => json(await ops.listParts(key, id))),
  }
}
```

Wire it in `src/routes/api/s3/[action].ts`: `const routes = createPresignRoutes(awsOps, currentUserId)`, then `export const POST = (ctx) => routes[ctx.params.action!]!(ctx)` and the same for `GET` and `DELETE`, with `awsOps` built from `CreateMultipartUploadCommand`, `UploadPartCommand` and the other commands through `getSignedUrl`. Check the user and the file's size and type before you sign, and add `Content-Length` limits and a short expiry to the signed command.

## Security notes

- **Client validation is user experience, not security.** A client can send anything. The server must check the type, the size and the content of every upload, and enforce its own limits.
- **Never trust `file.type` or the extension.** They are what the sender's machine claims. `sniff: true` helps the interface; the server should check the content too.
- **Filenames are untrusted.** Show them as text (`{file.name}` in JSX, never `innerHTML`), and on the server do not use them as paths: generate your own storage key. Names can contain path separators, control characters and right-to-left marks.
- **Scope presigned URLs** to one key, one method, a short expiry and a content-length range.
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
| Uppy AwsS3 plugin (`getUploadParameters`, `createMultipartUpload`, `signPart`, `completeMultipartUpload`) | `s3Transport({ presign, multipart: { create, signPart, complete, abort, list } })`: the same questions, as plain functions |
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
