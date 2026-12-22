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
