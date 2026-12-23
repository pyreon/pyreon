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

    // The same result as for a small file: the address in the bucket, which is a signed URL without its signature.
    return json({ url: (await ops.signUploadPart(key, uploadId, 1, size)).split('?')[0], size })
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

      return json({ url: await ops.signPutObject(objectKey(user, extension), type, size), headers: { 'content-type': type } })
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
