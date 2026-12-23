// The docs' S3 example as one piece: the page's client (`reference-s3-client.ts`) against the page's routes
// (`reference-presign.ts` through the Zero route), with a bucket that refuses whatever does not match the signed URL.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUploader } from '../index'
import type { UploadFile } from '../index'
import { installFakeXhr } from './fake-xhr'
import { serve, type Served } from './fake-servers'
import { awsOps, bucket, putToBucket } from './reference-aws-ops'
import { createPresignRoutes, objectKey } from './reference-presign'
import * as route from './reference-presign-route'
import { bucket as transport } from './reference-s3-client'

const MiB = 1024 * 1024
const PART = 8 * MiB

const reset = (): void => {
  bucket.objects.clear()
  bucket.uploads.clear()
  bucket.calls.length = 0
}

/** One request to routes of their own, as `user`. */
const routesFor = (ops = awsOps) => {
  const handle = createPresignRoutes(ops, (request) => request.headers.get('x-user'))

  return async (user: string, method: string, action: string, query: Record<string, string | number> = {}, body?: string) => {
    const response = await handle(new Request(`http://x/api/s3/${action}?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))}`, { method, headers: user === '' ? {} : { 'x-user': user }, ...(body === undefined ? {} : { body }) }), action)

    return { status: response.status, body: response.status === 204 ? undefined : ((await response.json()) as Record<string, unknown>) }
  }
}

const VIDEO = { type: 'video/mp4', size: 20 * MiB, partSize: PART }

describe('the docs S3 client and routes together', () => {
  let xhr: ReturnType<typeof installFakeXhr>
  let served: Served

  beforeEach(() => {
    reset()
    xhr = installFakeXhr()
    served = serve(async (request) => {
      const url = new URL(request.url)

      if (url.host === 'bucket.test') return putToBucket(request)
      const action = /^\/api\/s3\/([^/]+)$/.exec(url.pathname)?.[1]
      const handler = (route as unknown as Record<string, typeof route.GET | undefined>)[request.method]

      return action === undefined || handler === undefined ? new Response(null, { status: 404 }) : handler({ request, params: { action } })
    })
  })

  afterEach(() => {
    xhr.restore()
    vi.unstubAllGlobals()
  })

  const run = async (file: File): Promise<UploadFile> => {
    const uploader = createUploader({ transport })
    const [added] = uploader.add([file])

    await vi.waitFor(() => expect(['done', 'failed']).toContain(added!.status()))

    return added!
  }

  it('a small file is one PUT of exactly the signed length and type', async () => {
    const file = await run(new File(['hello'], '../../evil.html', { type: 'image/png' }))
    const [[key, stored]] = [...bucket.objects] as [[string, { type: string; bytes: Uint8Array }]]

    expect(file.status()).toBe('done')
    expect(file.result()).toEqual({ url: `http://bucket.test/${key}`, size: 5 })
    expect(key).toMatch(/^uploads\/u1\/[0-9a-f-]{36}\.png$/)
    expect(stored).toEqual({ type: 'image/png', bytes: new TextEncoder().encode('hello') })
  })

  it('a big file goes up in parts, each of its signed length, and is joined from what the bucket has', async () => {
    const bytes = new Uint8Array(2 * PART + 5).map((_, i) => i % 251)
    const file = await run(new File([bytes], 'big.mp4', { type: 'video/mp4' }))
    const [[key, stored]] = [...bucket.objects] as [[string, { type: string; bytes: Uint8Array }]]

    expect(file.error()).toBeNull()
    expect(file.result()).toEqual({ url: `http://bucket.test/${key}`, size: bytes.length })
    expect(stored.type).toBe('video/mp4')
    expect(Buffer.compare(stored.bytes, bytes)).toBe(0)
    expect(served.log.filter((l) => l.startsWith('PUT'))).toHaveLength(3)
    expect(bucket.uploads.size).toBe(0)
  })

  it('a big file is done when the last answer got lost on the way: it is joined once and sent once', async () => {
    const answers = globalThis.fetch
    let lost = 0

    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const response = await answers(input, init)

      if (input.startsWith('/api/s3/complete') && lost++ === 0) throw new TypeError('network')

      return response
    })
    const uploader = createUploader({ transport, retry: { attempts: 3, backoff: () => 0 } })
    const [file] = uploader.add([new File([new Uint8Array(PART + 1)], 'big.mp4', { type: 'video/mp4' })])

    await vi.waitFor(() => expect(['done', 'failed']).toContain(file!.status()))
    expect(file!.error()).toBeNull()
    expect(file!.result()).toEqual({ url: `http://bucket.test/${[...bucket.objects.keys()][0]}`, size: PART + 1 })
    expect(lost).toBe(2)
    expect(bucket.objects.size).toBe(1)
    expect(served.log.filter((l) => l.startsWith('PUT'))).toHaveLength(2)
  })

  it('a file your server refuses fails with its status and is never sent to the bucket', async () => {
    const file = await run(new File(['<script>'], 'page.html', { type: 'text/html' }))

    expect(file.status()).toBe('failed')
    expect(file.error()).toMatchObject({ kind: 'server', status: 415, retryable: false, body: { error: 'this type is not allowed' } })
    expect(served.log).toEqual(['POST /api/s3/sign'])
  })

  it('cancelling a big file aborts it in the bucket', async () => {
    const uploader = createUploader({ transport })

    served.hold((x) => x.method === 'PUT')
    const [file] = uploader.add([new File([new Uint8Array(2 * PART)], 'big.mp4', { type: 'video/mp4' })])

    await vi.waitFor(() => expect(served.held.length).toBeGreaterThan(0))
    uploader.cancel(file!.id)
    await vi.waitFor(() => expect(bucket.uploads.size).toBe(0))
    expect(bucket.calls.at(-1)).toMatch(/^abort uploads\/u1\//)
  })
})

describe('the reference presign routes', () => {
  beforeEach(reset)

  it('the bucket takes only the signed length and type', async () => {
    const as = routesFor()
    const { body } = await as('ada', 'POST', 'sign', { type: 'image/png', size: 3 })
    const put = async (bytes: string, type: string): Promise<number> => (await putToBucket(new Request(body!.url as string, { method: 'PUT', body: bytes, headers: { 'content-type': type } }))).status

    expect(await put('xxxx', 'image/png')).toBe(403)
    expect(await put('xx', 'image/png')).toBe(403)
    expect(await put('xxx', 'text/html')).toBe(403)
    expect(await put('xxx', 'image/png')).toBe(200)
  })

  it('refuses a type that is not on the list, a file that is too large and a size that is no whole number, before anything is signed', async () => {
    const as = routesFor()

    for (const action of ['sign', 'create']) {
      for (const type of ['', 'text/html', 'image/svg+xml', 'constructor']) expect((await as('ada', 'POST', action, { ...VIDEO, type })).status, type).toBe(415)
      expect((await as('ada', 'POST', action, { ...VIDEO, size: 500 * MiB + 1 })).status).toBe(413)
      for (const size of ['', '-1', '1.5', '1e3', '0x10', 'NaN', ' 1']) expect((await as('ada', 'POST', action, { ...VIDEO, size })).status, `size ${size}`).toBe(400)
    }
    for (const partSize of ['', 0, 5 * MiB - 1]) expect((await as('ada', 'POST', 'create', { ...VIDEO, partSize })).status, `partSize ${partSize}`).toBe(400)
    expect(bucket.calls).toEqual([])
  })

  it('signs only the parts the file has, the last one with the rest', async () => {
    const as = routesFor()
    const { uploadId } = (await as('ada', 'POST', 'create', VIDEO)).body!
    const part = async (partNumber: string | number) => as('ada', 'POST', 'sign-part', { uploadId: uploadId as string, partNumber })

    expect(new URL((await part(1)).body!.url as string).searchParams.get('size')).toBe(String(PART))
    expect(new URL((await part(3)).body!.url as string).searchParams.get('size')).toBe(String(4 * MiB))
    for (const n of [0, 4, 10_001, '1.5', 'x', '-1', '']) expect((await part(n)).status, `part ${n}`).toBe(400)
  })

  it('completes only when all bytes are there, whatever the client sends as its list', async () => {
    const as = routesFor()
    const { uploadId } = (await as('ada', 'POST', 'create', { ...VIDEO, size: PART + 1 })).body! as { uploadId: string }
    const send = async (partNumber: number, size: number) => putToBucket(new Request((await as('ada', 'POST', 'sign-part', { uploadId, partNumber })).body!.url as string, { method: 'PUT', body: new Uint8Array(size) }))

    await send(1, PART)
    for (const body of [undefined, 'null', '{"parts":[{"partNumber":1},{"partNumber":2}]}']) expect((await as('ada', 'POST', 'complete', { uploadId }, body)).status).toBe(409)
    expect(bucket.objects.size).toBe(0)
    await send(2, 1)
    expect((await as('ada', 'GET', 'list', { uploadId })).body).toMatchObject([{ partNumber: 1, size: PART }, { partNumber: 2, size: 1 }])
    const parts = (await as('ada', 'GET', 'list', { uploadId })).body
    const done = await as('ada', 'POST', 'complete', { uploadId })

    expect(done).toMatchObject({ status: 200, body: { size: PART + 1 } })
    // A repeated request gets the same answers, although the upload no longer exists in the bucket.
    expect(bucket.uploads.size).toBe(0)
    expect((await as('ada', 'GET', 'list', { uploadId })).body).toEqual(parts)
    expect(await as('ada', 'POST', 'complete', { uploadId })).toEqual(done)
    expect((await as('eve', 'POST', 'complete', { uploadId })).status).toBe(404)
  })

  it('only the user who started an upload can sign, list, complete or abort it; anybody else gets the answer of an unknown upload', async () => {
    const as = routesFor()
    const { uploadId } = (await as('ada', 'POST', 'create', VIDEO)).body! as { uploadId: string }
    const steps = [['POST', 'sign-part'], ['GET', 'list'], ['POST', 'complete'], ['DELETE', 'abort']] as const
    const unknown = await as('ada', 'GET', 'list', { uploadId: 'nope' })

    expect(unknown.status).toBe(404)
    bucket.calls.length = 0
    for (const [method, action] of steps) expect(await as('eve', method, action, { uploadId, partNumber: 1 }), action).toEqual(unknown)
    expect(bucket.calls).toEqual([])
    expect((await as('ada', 'DELETE', 'abort', { uploadId })).status).toBe(204)
    expect(await as('ada', 'DELETE', 'abort', { uploadId })).toEqual(unknown)
  })

  it('answers 401 without a user, and 404 for an unknown action or another method', async () => {
    const as = routesFor()
    const { uploadId } = (await as('ada', 'POST', 'create', VIDEO)).body! as { uploadId: string }

    for (const [method, action] of [['POST', 'sign'], ['POST', 'create'], ['POST', 'sign-part'], ['GET', 'list'], ['POST', 'complete'], ['DELETE', 'abort'], ['GET', 'toString']] as const) expect((await as('', method, action, { ...VIDEO, uploadId })).status, action).toBe(401)
    for (const [method, action] of [['GET', 'sign'], ['GET', 'create'], ['GET', 'sign-part'], ['GET', 'complete'], ['GET', 'abort'], ['POST', 'toString'], ['GET', '__proto__'], ['POST', '']] as const) expect((await as('ada', method, action, { ...VIDEO, uploadId })).status, `${method} ${action}`).toBe(404)
  })

  it('counts the open uploads of one user, also when the requests arrive together or S3 fails', async () => {
    const as = routesFor()
    const together = await Promise.all(Array.from({ length: 15 }, () => as('ada', 'POST', 'create', VIDEO)))

    expect(together.map((r) => r.status).sort()).toEqual([...Array.from({ length: 10 }, () => 201), ...Array.from({ length: 5 }, () => 429)])
    expect((await as('eve', 'POST', 'create', VIDEO)).status).toBe(201)
    await as('ada', 'DELETE', 'abort', { uploadId: together[0]!.body!.uploadId as string })
    expect((await as('ada', 'POST', 'create', VIDEO)).status).toBe(201)

    const failing = routesFor({ ...awsOps, createMultipartUpload: () => Promise.reject(new Error('S3 is down')) })

    for (let i = 0; i < 12; i++) await expect(failing('ada', 'POST', 'create', VIDEO)).rejects.toThrow('S3 is down')

    const noAbort = routesFor({ ...awsOps, abortMultipartUpload: () => Promise.reject(new Error('NoSuchUpload')) })

    for (let i = 0; i < 12; i++) {
      const { uploadId } = (await noAbort('ada', 'POST', 'create', VIDEO)).body! as { uploadId: string }

      await expect(noAbort('ada', 'DELETE', 'abort', { uploadId })).rejects.toThrow('NoSuchUpload')
    }
  })

  it('a finished upload no longer counts as open', async () => {
    const as = routesFor()

    for (let i = 0; i < 12; i++) {
      const { uploadId } = (await as('ada', 'POST', 'create', { ...VIDEO, size: 1 })).body! as { uploadId: string }

      await putToBucket(new Request((await as('ada', 'POST', 'sign-part', { uploadId, partNumber: 1 })).body!.url as string, { method: 'PUT', body: 'x' }))
      expect((await as('ada', 'POST', 'complete', { uploadId })).status).toBe(200)
    }
  })

  it('forgets an upload after a day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const as = routesFor()
      const { uploadId } = (await as('ada', 'POST', 'create', VIDEO)).body! as { uploadId: string }

      vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000 - 1)
      expect((await as('ada', 'GET', 'list', { uploadId })).status).toBe(200)
      vi.setSystemTime(Date.now() + 1)
      expect((await as('ada', 'GET', 'list', { uploadId })).status).toBe(404)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a key never repeats', () => {
    expect(objectKey('u1', '.png')).toMatch(/^uploads\/u1\/[0-9a-f-]{36}\.png$/)
    expect(objectKey('u1', '.png')).not.toBe(objectKey('u1', '.png'))
  })
})
