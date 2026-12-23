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
