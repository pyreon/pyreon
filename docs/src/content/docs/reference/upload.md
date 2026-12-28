---
title: "@pyreon/upload — API Reference"
description: "File selection, validation, preview and upload with progress as signals: a queue with retry, pause and concurrency, real XHR progress, drop and picker state"
---

> **Generated** from `upload`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [upload](/docs/upload).

A reactive upload queue. `createUploader({ transport })` validates files (size, type, image dimensions, magic-number sniffing, your own rule), uploads them with a concurrency limit, retries only failures a retry can fix (network, 408, 429 with Retry-After honoured, 5xx; never a 4xx), pauses, resumes, cancels and reports progress, speed and time left as signals that never go backwards and are written once per animation frame. `xhrTransport` sends with XMLHttpRequest because fetch has no upload progress; pass an `@pyreon/http` client and its base URL, headers and middleware apply. Headless `<FileDrop>` and `<FilePicker>` (keyboard operable, labelled, with a live region for refusals; SSR-safe), a form adapter and a query mutation adapter are separate entries. `chunkedTransport`, `s3Transport` (presigned single and multipart, no SDK) and `tusTransport` (tus 1.0) resume after a failure, a pause or a page reload (`createResumeStore` persists the state). `useFilePicker` and `useFileDrop` are the state of a picker and a drop zone: the drag state does not flicker over children, files are judged while dragging, folders are read, paste is an option, and picking the same file twice works. `@pyreon/upload/core` has the pure parts (validation, `sniffType`, chunk planning, progress math, the error taxonomy) with no dependencies. Dispose aborts in-flight requests and removes timers, listeners and object URLs; creating anything on the server is inert. Client validation is UX: the server must check type, size and content.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

not lowered by PMTC: it is built on the browser File, Blob, XMLHttpRequest, DataTransfer and object URL APIs, which have no Swift or Kotlin counterpart in the compiler yet; native apps pick files with the platform pickers and upload with their own networking

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- A reactive queue: concurrency limit, fair order, pause, resume, cancel, retry, aggregate progress, status and speed as signals
- Progress that never goes backwards (also across retries) and is written to signals once per animation frame, however often a transport reports
- Retry only what a retry can fix: network errors, timeouts, 408, 425, 429 (Retry-After in seconds or as a date) and 5xx; backoff with jitter; never a 4xx
- Validation: size ("10 MB"), accept (MIME, wildcards, extensions), image dimensions, magic-number sniffing, custom; plain-English messages with params for i18n
- XHR transport with real upload progress and an optional @pyreon/http client (base URL, auth headers, middleware)
- useFilePicker (same file twice works, cancel detected) and useFileDrop (no flicker over children, folders, paste, judged while dragging)
- Dispose leaves nothing: aborts requests, clears timers and listeners, revokes object URLs; inert on the server
- resetScope('user') cancels every upload and forgets the files and resume entries

## Complete example

A full, end-to-end usage of the package:

```tsx
import { createUploader } from '@pyreon/upload'
import { xhrTransport } from '@pyreon/upload/transport-xhr'

const uploader = createUploader({ transport: xhrTransport({ url: '/api/upload' }), rules: { maxSize: '10 MB', accept: ['image/*'], maxFiles: 5 } })

typeof uploader.add   // => 'function'
uploader.status()   // => 'idle'
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`createUploader`](#createuploader-function-experimental) | function | A reactive upload queue. |
| [`useUploader`](#useuploader-function-experimental) | function | The same queue, for a component: disposed when the component unmounts. |
| [`xhrTransport`](#xhrtransport-function-experimental) | function | Upload each file as one request with XMLHttpRequest and report real upload progress. |
| [`xhrHttpTransport`](#xhrhttptransport-function-experimental) | function | The XHR transport as an `@pyreon/http` transport: it reports upload progress through `request.meta.onUploadProgress`. |
| [`useFilePicker`](#usefilepicker-function-experimental) | function | State for a file picker: `open()`, the picked `files()` and `inputProps` for a hidden input. |
| [`useFileDrop`](#usefiledrop-function-experimental) | function | State and handlers for a drop zone: `isOver()` (it follows the element entered last, so children, also replaced ones, do… |
| [`validateFile`](#validatefile-function-experimental) | function | Check one file against `maxSize`, `minSize`, `accept`, and (asynchronously) `image` dimensions, `sniff` and `custom`. |
| [`validateFileAsync`](#validatefileasync-function-experimental) | function | `validateFile` as a Promise, whichever way it answers. |
| [`validateFiles`](#validatefiles-function-experimental) | function | Check a batch, one array of rejections per file, with `maxFiles` counted across the batch (and the `existing` files… |
| [`sniffType`](#snifftype-function-experimental) | function | The real type of a file by its first bytes, so `accept: image/*` is not fooled by a renamed .exe. |
| [`sniffBytes`](#sniffbytes-function-experimental) | function | `sniffType` on bytes you already have. |
| [`matchesAccept`](#matchesaccept-function-experimental) | function | Does a file match one of the `accept` patterns: MIME types, wildcards and extensions, ignoring case, as the `accept`… |
| [`parseSize`](#parsesize-function-experimental) | function | A size in bytes from a number or text: `"10 MB"` is 10,000,000 (KB, MB, GB, TB are decimal), `"10 MiB"` is 10,485,760… |
| [`formatSize`](#formatsize-function-experimental) | function | A size for a message, in decimal units: `1.5 MB`. |
| [`chunkCount`](#chunkcount-function-experimental) | function | How many parts a file has (an empty file has one empty part). |
| [`chunkRange`](#chunkrange-function-experimental) | function | The byte range of one part; slice the file with `Blob.slice(start, end)`. |
| [`planChunks`](#planchunks-function-experimental) | function | The parts of a file, lazily: a 1 TB file in 5 MB parts is 200,000 parts and is never held as an array. |
| [`suggestChunkSize`](#suggestchunksize-function-experimental) | function | A part size that keeps a file within `maxParts` parts (default 10,000, S3's limit) and not below `minSize` (default 5… |
| [`progressOf`](#progressof-function-experimental) | function | Bytes as a `Progress`, clamped; the ratio of an empty file is 0 until `complete`. |
| [`sumProgress`](#sumprogress-function-experimental) | function | The progress of several files, by bytes: a big file weighs more. |
| [`monotonic`](#monotonic-function-experimental) | function | The larger of what was shown and what is reported: progress never goes back. |
| [`remainingMs`](#remainingms-function-experimental) | function | Time left in ms from a speed in bytes per second; `null` while the speed is unknown. |
| [`createSpeedMeter`](#createspeedmeter-function-experimental) | function | A smoothed speed (exponential moving average): `record(loaded, now)`, `speed()` (null until two samples 250 ms apart),… |
| [`uploadError`](#uploaderror-function-experimental) | function | Build an `UploadError`. |
| [`isUploadError`](#isuploaderror-function-experimental) | function | Whether a value has the shape of an `UploadError`. |
| [`isRetryableStatus`](#isretryablestatus-function-experimental) | function | Is this HTTP status worth another attempt? 408, 425, 429 and 5xx are; other 4xx (validation, auth, size) never are. |
| [`parseRetryAfter`](#parseretryafter-function-experimental) | function | `Retry-After` as milliseconds: whole seconds or an HTTP date; a date in the past is 0; anything else is `undefined`. |
| [`errorFromStatus`](#errorfromstatus-function-experimental) | function | The error for a failed HTTP response: retryable by `isRetryableStatus`, with `retryAfterMs` and the parsed `body`. |
| [`toUploadError`](#touploaderror-function-experimental) | function | Any thrown value as an `UploadError`: an `AbortError` is `aborted`; a `TimeoutError` (`@pyreon/http`'s, or… |
| [`defaultBackoff`](#defaultbackoff-function-experimental) | function | The delay before the next try: 500 ms doubling to a minute, with jitter between half and all of it. |
| [`collectDropped`](#collectdropped-function-experimental) | function | The files of a drop, with folders read and flattened when the browser supports `webkitGetAsEntry`. |
| [`collectPasted`](#collectpasted-function-experimental) | function | The files on the clipboard (a pasted image); text is not touched. |
| [`chunkedTransport`](#chunkedtransport-function-experimental) | function | A generic resumable upload in parts with a small server contract: `POST BASE` (JSON… |
| [`s3Transport`](#s3transport-function-experimental) | function | Upload straight to S3 (or R2, MinIO, anything with presigned URLs) with no SDK. |
| [`tusTransport`](#tustransport-function-experimental) | function | The tus 1.0 resumable upload protocol with the creation and termination extensions: `POST` to create (with… |
| [`createResumeStore`](#createresumestore-function-experimental) | function | Persist resume state in `localStorage` (or an `@pyreon/storage` adapter) so an upload continues after a page reload:… |
| [`fingerprint`](#fingerprint-function-experimental) | function | What identifies a file across page loads: name, size, type and last-modified time. |
| [`FileDrop`](#filedrop-function-experimental) | function | A headless drop zone: a `role="button"` element (focusable, `aria-label`, `aria-busy`, `aria-disabled`, out of the tab… |
| [`FilePicker`](#filepicker-function-experimental) | function | A headless picker button: a native `<button type="button">` (so Enter and Space work as on any button) that opens the… |
| [`bindFileField`](#bindfilefield-function-experimental) | function | Make an uploader's files the value of an `@pyreon/form` field (`bindFileField(uploader, form, 'avatar')`): the value is… |
| [`fileValidator`](#filevalidator-function-experimental) | function | A validator for `useForm({ validators: { avatar: fileValidator({ required: "Choose a photo", rules }) } })`: the… |
| [`uploadMutation`](#uploadmutation-function-experimental) | function | An upload as an `@pyreon/query` mutation: `useMutation(uploadMutation(uploader))`. |
| [`UploadFile`](#uploadfile-type-experimental) | type | One item of a queue: plain data and functions that read signals. |
| [`Uploader`](#uploader-type-experimental) | type | The queue returned by `createUploader`. |
| [`Transport`](#transport-type-experimental) | type | Sends one file. |
| [`FileRule`](#filerule-type-experimental) | type | What a file is checked against. |
| [`UploadError`](#uploaderror-type-experimental) | type | Why an upload did not work, and whether a retry can help. |

## API

### `createUploader` `function` — **experimental**

```ts
(options: UploaderOptions) => Uploader
```

A reactive upload queue. Files are validated, then sent by the transport with `concurrency` at a time (default 3, a whole number from 1). Failures that a retry can fix are retried up to `retry.attempts` tries in total (default 3) after a delay with jitter (a `Retry-After` is honoured); 4xx answers and unknown errors are never retried. Progress is written to signals once per animation frame and never decreases. Rejected files stay in the list with their reasons unless `keepRejected: false`. Created in a component or effect scope it is disposed with it; otherwise call `dispose()`. Creating one touches no browser API.

**Example**

```tsx
typeof createUploader({ transport: { upload: async () => 'ok' } }).add   // => 'function'
createUploader({ transport: { upload: async () => 'ok' } }).status()   // => 'idle'
```

**Common mistakes**

- Reading a whole file with `FileReader` to upload it: it holds the file in memory and has no upload progress. Pass the `File` to a transport, which slices it
- Never revoking preview object URLs: `preview: true` revokes them on remove, clear and dispose
- Trusting `file.type` or the extension: it is what the user's machine said. Use `rules.sniff` for the UI and check the content on the server
- Using `fetch` for a large upload and wishing for a progress bar: `fetch` has no upload progress. Use `xhrTransport`

**See also:** `xhrTransport` · `validateFile` · `useFileDrop`

---

### `useUploader` `function` — **experimental**

```ts
(options: UploaderOptions) => Uploader
```

The same queue, for a component: disposed when the component unmounts.

**Example**

```tsx
typeof useUploader({ transport: { upload: async () => 'ok' } }).files   // => 'function'
```

---

### `xhrTransport` `function` — **experimental**

```ts
(options: { url, method?, field?, headers?, withCredentials?, body?, timeout?, sendMeta?, client? }) => Transport
```

Upload each file as one request with XMLHttpRequest and report real upload progress. The file goes in a multipart field (default `file`) with the file meta as text fields, unless you build the body. A 2xx answer resolves with the parsed body (JSON when the server says so); 408, 425, 429 and 5xx are retryable (`Retry-After` honoured), other statuses are not; network failures and timeouts are retryable. With `client`, the request goes through an `@pyreon/http` client so its base URL, headers and middleware apply.

**Example**

```tsx
typeof xhrTransport({ url: '/upload' }).upload   // => 'function'
```

---

### `xhrHttpTransport` `function` — **experimental**

```ts
() => (request) => Promise<response>
```

The XHR transport as an `@pyreon/http` transport: it reports upload progress through `request.meta.onUploadProgress`. `xhrTransport({ client })` uses it; use it directly to send your own requests with progress. An abort rejects the way `@pyreon/http`'s fetch transport classifies it: a timeout (a signal reason named `TimeoutError`: the client's own `TimeoutError`, or `AbortSignal.timeout()`) rejects with that reason, so a middleware above sees a timeout as a timeout; any other reason (the upload queue's cancel included) rejects with a `DOMException` named `AbortError`, so `isAbortError(e)` holds. The reason stays on `signal.reason`.

**Example**

```tsx
typeof xhrHttpTransport()   // => 'function'
```

---

### `useFilePicker` `function` — **experimental**

```ts
(options?: { multiple?, accept?, directory?, capture?, onPick?, onCancel? }) => FilePicker
```

State for a file picker: `open()`, the picked `files()` and `inputProps` for a hidden input. The input is emptied after each pick (after the files are copied out), so choosing the same file twice works; a cancelled dialog is reported. With no input rendered, `open()` makes a detached one. Nothing touches the DOM until `open()`.

**Example**

```tsx
typeof useFilePicker({ accept: ['image/*'] }).open   // => 'function'
useFilePicker({ multiple: true }).inputProps.multiple   // => true
```

---

### `useFileDrop` `function` — **experimental**

```ts
(options?: { accept?, multiple?, disabled?, directories?, paste?, onDrop?, onReject? }) => FileDrop
```

State and handlers for a drop zone: `isOver()` (it follows the element entered last, so children, also replaced ones, do not make it flicker), `isValid()` (the dragged types judged against `accept` while dragging) and `dropProps` to spread. Folders are read and flattened when the browser can; `paste: true` also takes pasted files. Accepted files go to `onDrop`, the others to `onReject`.

**Example**

```tsx
useFileDrop().isOver()   // => false
useFileDrop().isValid()   // => null
```

---

### `validateFile` `function` — **experimental**

```ts
(file: File | Blob, rules: FileRule) => FileRejection[] | Promise<FileRejection[]>
```

Check one file against `maxSize`, `minSize`, `accept`, and (asynchronously) `image` dimensions, `sniff` and `custom`. An empty array means accepted. Each rejection has a `code` (`too-large`, `too-small`, `type`, `dimensions`, `custom`), a plain English `message` and `params` for translation. The answer is synchronous unless a rule has to look inside the file.

**Example**

```tsx
validateFile(new File(['x'], 'a.png', { type: 'image/png' }), { maxSize: 10 })   // => []
validateFile(new File(['x'], 'a.png', { type: 'image/png' }), { accept: ['.pdf'] })[0].code   // => 'type'
```

---

### `validateFileAsync` `function` — **experimental**

```ts
(file, rules) => Promise<FileRejection[]>
```

`validateFile` as a Promise, whichever way it answers.

**Example**

```tsx
typeof validateFileAsync   // => 'function'
```

---

### `validateFiles` `function` — **experimental**

```ts
(files, rules, existing?) => Promise<FileRejection[][]>
```

Check a batch, one array of rejections per file, with `maxFiles` counted across the batch (and the `existing` files already accepted): files past the limit are `too-many`.

**Example**

```tsx
typeof validateFiles   // => 'function'
```

---

### `sniffType` `function` — **experimental**

```ts
(file: Blob) => Promise<string | null>
```

The real type of a file by its first bytes, so `accept: image/*` is not fooled by a renamed .exe. Reads 264 bytes with `Blob.slice`. Known: PNG, JPEG, GIF, WebP, BMP, ICO, TIFF, AVIF, HEIC, PDF, ZIP (also DOCX, XLSX), GZIP, 7z, RAR, MP4, WebM, MP3, OGG, WAV, FLAC, Windows executables, ELF and SVG. `null` means "cannot tell", not "safe". Never the only check: the server must check the content.

**Example**

```tsx
sniffBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))   // => 'image/png'
sniffBytes(new Uint8Array([0x4d, 0x5a, 0, 0]))   // => 'application/x-msdownload'
sniffBytes(new TextEncoder().encode('hello'))   // => null
```

**Common mistakes**

- Treating a sniffed type as proof of safety: a polyglot file can start with a PNG header and be something else

---

### `sniffBytes` `function` — **experimental**

```ts
(head: Uint8Array) => string | null
```

`sniffType` on bytes you already have.

**Example**

```tsx
sniffBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))   // => 'image/jpeg'
```

---

### `matchesAccept` `function` — **experimental**

```ts
(file: { name?, type }, accept: readonly string[]) => boolean
```

Does a file match one of the `accept` patterns: MIME types, wildcards and extensions, ignoring case, as the `accept` attribute does. An empty list accepts everything.

**Example**

```tsx
matchesAccept({ name: 'a.PNG', type: 'image/png' }, ['image/*'])   // => true
matchesAccept({ name: 'a.exe', type: '' }, ['.png', 'image/*'])   // => false
```

---

### `parseSize` `function` — **experimental**

```ts
(value: number | string) => number
```

A size in bytes from a number or text: `"10 MB"` is 10,000,000 (KB, MB, GB, TB are decimal), `"10 MiB"` is 10,485,760 (KiB, MiB, GiB, TiB are binary). Anything else throws.

**Example**

```tsx
parseSize('10 MB')   // => 10000000
parseSize('1.5 MiB')   // => 1572864
parseSize(512)   // => 512
```

---

### `formatSize` `function` — **experimental**

```ts
(bytes: number) => string
```

A size for a message, in decimal units: `1.5 MB`.

**Example**

```tsx
formatSize(1500)   // => '1.5 KB'
formatSize(10000000)   // => '10 MB'
```

---

### `chunkCount` `function` — **experimental**

```ts
(size: number, chunkSize: number) => number
```

How many parts a file has (an empty file has one empty part).

**Example**

```tsx
chunkCount(10, 4)   // => 3
chunkCount(0, 4)   // => 1
```

---

### `chunkRange` `function` — **experimental**

```ts
(size, chunkSize, index) => { index, start, end }
```

The byte range of one part; slice the file with `Blob.slice(start, end)`.

**Example**

```tsx
chunkRange(10, 4, 2)   // => { index: 2, start: 8, end: 10 }
```

---

### `planChunks` `function` — **experimental**

```ts
(size, chunkSize) => Generator<Chunk>
```

The parts of a file, lazily: a 1 TB file in 5 MB parts is 200,000 parts and is never held as an array. The file is never read.

**Example**

```tsx
[...planChunks(10, 4)].map((c) => [c.start, c.end])   // => [[0, 4], [4, 8], [8, 10]]
```

---

### `suggestChunkSize` `function` — **experimental**

```ts
(size, options?: { minSize?, maxParts? }) => number
```

A part size that keeps a file within `maxParts` parts (default 10,000, S3's limit) and not below `minSize` (default 5 MiB).

**Example**

```tsx
suggestChunkSize(10)   // => 5242880
```

---

### `progressOf` `function` — **experimental**

```ts
(loaded, total, complete?) => Progress
```

Bytes as a `Progress`, clamped; the ratio of an empty file is 0 until `complete`.

**Example**

```tsx
progressOf(50, 200)   // => { loaded: 50, total: 200, ratio: 0.25 }
```

---

### `sumProgress` `function` — **experimental**

```ts
(list: Progress[]) => Progress
```

The progress of several files, by bytes: a big file weighs more.

**Example**

```tsx
sumProgress([progressOf(50, 100), progressOf(0, 100)]).ratio   // => 0.25
```

---

### `monotonic` `function` — **experimental**

```ts
(shown, reported) => number
```

The larger of what was shown and what is reported: progress never goes back.

**Example**

```tsx
monotonic(70, 30)   // => 70
```

---

### `remainingMs` `function` — **experimental**

```ts
(loaded, total, speed) => number | null
```

Time left in ms from a speed in bytes per second; `null` while the speed is unknown.

**Example**

```tsx
remainingMs(1500, 3000, 750)   // => 2000
remainingMs(0, 10, null)   // => null
```

---

### `createSpeedMeter` `function` — **experimental**

```ts
(alpha?) => SpeedMeter
```

A smoothed speed (exponential moving average): `record(loaded, now)`, `speed()` (null until two samples 250 ms apart), `reset()`.

**Example**

```tsx
createSpeedMeter().speed()   // => null
```

---

### `uploadError` `function` — **experimental**

```ts
(kind, message, extra?) => UploadError
```

Build an `UploadError`. A transport rejects with these so the queue knows whether to retry: `network` and `timeout` default to retryable, the others not.

**Example**

```tsx
uploadError('network', 'down').retryable   // => true
uploadError('server', 'bad', { status: 422 }).retryable   // => false
```

---

### `isUploadError` `function` — **experimental**

```ts
(x: unknown) => x is UploadError
```

Whether a value has the shape of an `UploadError`.

**Example**

```tsx
isUploadError(uploadError('aborted', 'x'))   // => true
isUploadError(new Error('x'))   // => false
```

---

### `isRetryableStatus` `function` — **experimental**

```ts
(status: number) => boolean
```

Is this HTTP status worth another attempt? 408, 425, 429 and 5xx are; other 4xx (validation, auth, size) never are.

**Example**

```tsx
isRetryableStatus(503)   // => true
isRetryableStatus(422)   // => false
```

---

### `parseRetryAfter` `function` — **experimental**

```ts
(value, now?) => number | undefined
```

`Retry-After` as milliseconds: whole seconds or an HTTP date; a date in the past is 0; anything else is `undefined`.

**Example**

```tsx
parseRetryAfter('120')   // => 120000
parseRetryAfter('soon')   // => undefined
```

---

### `errorFromStatus` `function` — **experimental**

```ts
(status, options?: { retryAfter?, body? }) => UploadError
```

The error for a failed HTTP response: retryable by `isRetryableStatus`, with `retryAfterMs` and the parsed `body`.

**Example**

```tsx
errorFromStatus(429, { retryAfter: '3' }).retryAfterMs   // => 3000
errorFromStatus(422).retryable   // => false
```

---

### `toUploadError` `function` — **experimental**

```ts
(error: unknown) => UploadError
```

Any thrown value as an `UploadError`: an `AbortError` is `aborted`; a `TimeoutError` (`@pyreon/http`'s, or `AbortSignal.timeout()`'s) is a retryable `timeout`; an object with an HTTP `status` is a server error; an unknown error is not retried (a bug is not weather).

**Example**

```tsx
toUploadError(new Error('bug')).retryable   // => false
```

---

### `defaultBackoff` `function` — **experimental**

```ts
(attempt, random?) => number
```

The delay before the next try: 500 ms doubling to a minute, with jitter between half and all of it.

**Example**

```tsx
defaultBackoff(1, () => 1)   // => 500
```

---

### `collectDropped` `function` — **experimental**

```ts
(data: DataTransfer, options?) => Promise<File[]>
```

The files of a drop, with folders read and flattened when the browser supports `webkitGetAsEntry`. Call it from the drop handler: the items are only valid during the event.

**Example**

```tsx
typeof collectDropped   // => 'function'
```

---

### `collectPasted` `function` — **experimental**

```ts
(data: DataTransfer) => File[]
```

The files on the clipboard (a pasted image); text is not touched.

**Example**

```tsx
collectPasted(null)   // => []
```

---

### `chunkedTransport` `function` — **experimental**

```ts
(options: { url, chunkSize?, parallel?, checksum?, headers?, withCredentials?, timeout? }) => Transport
```

A generic resumable upload in parts with a small server contract: `POST BASE` (JSON `{ name, size, type, chunkSize, meta }`, answers `{ uploadId }`), `GET BASE/:id` (`{ received: number[] }`; with an index that is no part of this file the list is not used and every part is sent), `PUT BASE/:id/parts/:n` (raw bytes, optional `x-part-sha256`), `POST BASE/:id/complete` (answers the result, also when it is asked twice; 404 or another 4xx for an upload the server does not know; or 409 with `{ missing: number[] }`: the transport sends exactly those parts and asks once more; a second 409 in the same attempt, or one without a valid list, fails the file), `DELETE BASE/:id`. The file is sliced with `Blob.slice`, `parallel` parts at a time (default 3), each with real progress; after every part the state is saved so a retry, a pause or a reload continues from the parts the server has (its list of parts wins over the saved state); a 404 or 410 for a saved upload starts a new one. A reference handler for the contract is on the docs page.

**Example**

```tsx
typeof chunkedTransport({ url: '/api/uploads' }).upload   // => 'function'
```

**See also:** `createResumeStore` · `s3Transport` · `tusTransport`

---

### `s3Transport` `function` — **experimental**

```ts
(options: { presign, multipart?, partSize?, parallel?, withCredentials? }) => Transport
```

Upload straight to S3 (or R2, MinIO, anything with presigned URLs) with no SDK. `file.result()` is `{ key, size }` (`S3Result`), for a small file and for a big one. A file up to `partSize` is one presigned `PUT`: `presign` answers the `url` and the `key` it is signed for, and without a key the file fails before anything is sent; a bigger one is multipart if you give `multipart: { create, signPart, complete, abort?, list? }`: your server creates the upload and signs each part, the browser sends the parts with progress and collects the ETags, your server completes it and answers `{ key, size }`, with more fields if you like. The part size is at least 5 MiB and never needs more than 10,000 parts. Resumable: the upload id and the parts with their ETags are saved after each part, and `list` (your `ListParts`) confirms which exist (with a part number that is no part of this file it is not used, and every part is sent). When a saved upload is gone, a new one starts: your functions tell the transport by rejecting with an error whose `status` is 404 or 410 (`errorFromStatus(response.status)`). A part the store answers 403 (the URL expired) is signed and sent once more. Cancelling calls `abort`. The bucket CORS rule must expose the `ETag` header.

**Example**

```tsx
typeof s3Transport({ presign: async () => ({ url: 'https://bucket.invalid/key', key: 'key' }) }).upload   // => 'function'
```

**Common mistakes**

- Saving the key from `file.result()` as it is: it returned through the browser, so your server must check that it belongs to the signed-in user
- Presigned URLs that are not scoped: one key, one method, a short expiry, a content-length range for single uploads
- Functions that return the JSON of an error answer: check `response.ok` and throw `errorFromStatus(response.status)`, or a failed `complete` is taken as the result
- A `complete` that answers an error when it is asked twice: it is asked again when its first answer was lost, so answer the finished result, or the whole file is sent a second time
- A `complete` that answers 500 for an upload your server does not know: the transport takes that for a busy server and never starts a new upload. Answer 404 or another 4xx

---

### `tusTransport` `function` — **experimental**

```ts
(options: { endpoint, chunkSize?, metadata?, headers?, withCredentials?, timeout? }) => Transport
```

The tus 1.0 resumable upload protocol with the creation and termination extensions: `POST` to create (with `Upload-Length` and `Upload-Metadata`), `PATCH` at the right `Upload-Offset`, `HEAD` to ask the offset on a resume, `DELETE` when the file is cancelled or removed. The upload URL is saved after creation, so a retry, a pause or a reload continues where the server is; a 404 or 410 for a saved URL, or a different length, starts a new upload. A `PATCH` answered 409 (offset conflict) re-reads the offset with `HEAD` and continues from it, up to three conflicts in a row. Retries are the queue's, not the transport's.

**Example**

```tsx
typeof tusTransport({ endpoint: '/files' }).upload   // => 'function'
```

---

### `createResumeStore` `function` — **experimental**

```ts
(storage: { getItem, setItem, removeItem }, options?: { prefix?, maxAgeMs?, now? }) => ResumeStore
```

Persist resume state in `localStorage` (or an `@pyreon/storage` adapter) so an upload continues after a page reload: pass the store as `createUploader({ resume })`. The state is saved by file fingerprint, loaded when a file is added, and cleared when the upload finishes, fails for good, or is cancelled or removed. Entries expire after `maxAgeMs` (default 7 days); a corrupt entry is removed; a storage that throws makes saving a no-op.

**Example**

```tsx
createResumeStore({ getItem: () => null, setItem: () => {}, removeItem: () => {} }).load({ name: 'a', size: 1, type: '', file: new Blob(['a']) })   // => undefined
```

---

### `fingerprint` `function` — **experimental**

```ts
(file) => string
```

What identifies a file across page loads: name, size, type and last-modified time.

**Example**

```tsx
fingerprint({ name: 'a.mp4', size: 10, type: 'video/mp4', file: new File([], 'a.mp4', { lastModified: 5 }) })   // => 'a.mp4|10|video/mp4|5'
```

---

### `FileDrop` `function` — **experimental**

```ts
(props: FileIntakeProps) => VNode
```

A headless drop zone: a `role="button"` element (focusable, `aria-label`, `aria-busy`, `aria-disabled`, out of the tab order when disabled) that opens the file dialog on click, Enter and Space, takes dropped files (and pasted ones with `paste`), judges the drag (`data-drag-over`, `data-drop-valid`), and applies the `rules` and `accept` (case-insensitive) with reasons: accepted files go to `onFiles`, refused ones to `onReject` and to the `rejected` slot, and a visually hidden `<output>` live region announces what happened. Focus returns to the zone after every drop, pick or refusal. The children can be a function of the state (`isOver`, `isValid`, `rejections`, `open`, `liveRegionProps`). Unstyled: style it with `class` and the `data-` attributes. The server renders the static markup; hydration adds the behaviour. From `@pyreon/upload/components` (needs `@pyreon/core`).

**Example**

```tsx
typeof FileDrop   // => 'function'
```

**Common mistakes**

- A label that differs from the visible text (WCAG 2.5.3, flagged by axe): make `label` contain the visible words, or name the zone with `labelledby`
- Placing the live region where it is removed and re-added: it must stay in the page for announcements to be read; use `live={false}` and `state.liveRegionProps` to place it yourself

**See also:** `FilePicker` · `useFileDrop`

---

### `FilePicker` `function` — **experimental**

```ts
(props: FileIntakeProps) => VNode
```

A headless picker button: a native `<button type="button">` (so Enter and Space work as on any button) that opens the file dialog, with the same rules, refusal reasons, live region and focus handling as `FileDrop`. The same file can be picked twice. `children` is the label, or a function of the state. From `@pyreon/upload/components`.

**Example**

```tsx
typeof FilePicker   // => 'function'
```

---

### `bindFileField` `function` — **experimental**

```ts
(uploader, form, name, options?) => () => void
```

Make an uploader's files the value of an `@pyreon/form` field (`bindFileField(uploader, form, 'avatar')`): the value is the list of accepted `File`s; adding touches the field; the reason a file was rejected is the field's error; and resetting the form (the value goes back to empty) clears the queue. Structural: neither package imports the other. From `@pyreon/upload/form`.

**Example**

```tsx
typeof bindFileField   // => 'function'
```

**See also:** `fileValidator`

---

### `fileValidator` `function` — **experimental**

```ts
(options?: { required?: boolean | string, rules?: FileRule }) => ValidateFn
```

A validator for `useForm({ validators: { avatar: fileValidator({ required: "Choose a photo", rules }) } })`: the required-file rule, `maxFiles`, then each file against the rules; the first reason is the error. It answers a Promise only when a rule has to look inside the file. From `@pyreon/upload/form`.

**Example**

```tsx
fileValidator({ required: 'Choose a file' })([])   // => 'Choose a file'
fileValidator({ rules: { maxFiles: 1 } })([new File([], 'a'), new File([], 'b')])   // => 'At most 1 file is allowed.'
```

---

### `uploadMutation` `function` — **experimental**

```ts
(uploader) => { mutationFn }
```

An upload as an `@pyreon/query` mutation: `useMutation(uploadMutation(uploader))`. `mutationFn(files)` adds the files and resolves with their `UploadFile`s when all are done, or rejects with an error that carries the typed `uploadError` and the `file` of the first that failed or was rejected. Progress is not mutation state: read `uploader.progress()`. From `@pyreon/upload/query`.

**Example**

```tsx
typeof uploadMutation({ add: () => [] } as never).mutationFn   // => 'function'
```

---

### `UploadFile` `type` — **experimental**

```ts
interface UploadFile { id; file; name; size; type; meta; status(); progress(); speed(); remainingMs(); error(); result(); preview(); attempt(); rejections() }
```

One item of a queue: plain data and functions that read signals.

**Example**

```tsx
const f = null as unknown as UploadFile
```

---

### `Uploader` `type` — **experimental**

```ts
interface Uploader { files(); add(); remove(); clear(); start(); pause(); resume(); cancel(); retry(); progress(); status(); pending(); dispose() }
```

The queue returned by `createUploader`.

**Example**

```tsx
const u = null as unknown as Uploader
```

---

### `Transport` `type` — **experimental**

```ts
interface Transport { upload(file, ctx: { signal, onProgress, resumeState?, saveResumeState }): Promise<unknown> }
```

Sends one file. Resolve with what the server returned; reject with an `UploadError`. `ctx.saveResumeState(state)` keeps what the next attempt needs (it gets it as `ctx.resumeState`); `ctx.saveResumeState(undefined)` drops it, for an upload the server no longer has.

**Example**

```tsx
const t: Transport = { upload: async () => 'ok' }
```

---

### `FileRule` `type` — **experimental**

```ts
interface FileRule { maxSize?; minSize?; accept?; maxFiles?; image?; sniff?; custom? }
```

What a file is checked against.

**Example**

```tsx
const rule: FileRule = { maxSize: '10 MB', accept: ['image/*'] }
```

---

### `UploadError` `type` — **experimental**

```ts
interface UploadError { kind: "rejected" | "network" | "server" | "aborted" | "timeout"; message; status?; retryable; retryAfterMs?; body?; cause? }
```

Why an upload did not work, and whether a retry can help.

**Example**

```tsx
const e: UploadError = { kind: 'network', message: 'down', retryable: true }
```

---

## Package-level notes

> **Client validation is UX:** Size, type and sniffing checks make the interface friendly; they do not protect the server, because a client can send anything. The server must check type, size and content itself, and must never trust the file name or the declared type.

> **Progress is monotonic:** Progress never decreases. After a retry the transport restarts from zero on the wire, but the number you see holds at its high-water mark until the new attempt passes it. A `cancel` followed by `retry` is a new upload and starts at zero.

> **Why XHR:** XMLHttpRequest reports upload progress in every browser. `fetch` has no upload progress event, and streaming request bodies need HTTP/2 and are not available everywhere, so `xhrTransport` is the reliable baseline.

> **Retry rules:** Retried: network errors, timeouts, 408, 425, 429 and 5xx, after a backoff with jitter (a `Retry-After` header, in seconds or as a date, is honoured when longer). Never retried: other 4xx, errors a transport marks non-retryable, unknown thrown errors and aborts. `attempts` counts tries in total, the first included.

> **Previews and object URLs:** `preview: true` creates an object URL for images and videos; it is revoked when the file is removed, on `clear()` and on `dispose()`. Creating your own with `URL.createObjectURL` is yours to revoke.

> **Offline:** While `navigator.onLine` is false the queue pauses uploads and resumes them when it is back (`pauseWhenOffline: false` turns this off). It listens to `online` and `offline` on `window` from the first `add()` and removes the listeners on `dispose()`.

> **Server and SSR:** Creating an uploader, a picker or a drop zone on the server touches no browser API and starts no timer. Files only exist in the browser; `xhrTransport` fails with a clear error if it is ever called where there is no XMLHttpRequest.

> **Folders and DataTransfer:** `uploader.add(dataTransfer)` takes the top-level files. To read dropped folders use `collectDropped` (what `useFileDrop` does) from the drop handler: the items are only valid while the event runs.

> **Sign-out:** `resetScope('user')` (from `@pyreon/reactivity`) cancels the uploads in flight, empties every queue without starting the files that waited, and forgets the resume entries of tus uploads. What the server has received already is the server's to clean up.
