// Stands in for the app's AWS calls in the reference presign route: a bucket in memory that keeps what was signed into a URL
// and refuses a request that does not match it, as S3 does (a wrong length or type is `SignatureDoesNotMatch`).
import { createHash } from 'node:crypto'
import type { S3Ops, S3Part } from './reference-presign'

interface Stored extends S3Part {
  bytes: Uint8Array
}

export const bucket = { objects: new Map<string, { type: string; bytes: Uint8Array }>(), uploads: new Map<string, { key: string; type: string; parts: Map<number, Stored> }>(), calls: [] as string[] }

const sign = (key: string, query: Record<string, string | number>): string => `http://bucket.test/${key}?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))}`

const uploadOf = (key: string, uploadId: string) => {
  const upload = bucket.uploads.get(uploadId)

  if (upload?.key !== key) throw new Error('NoSuchUpload')

  return upload
}

export const awsOps: S3Ops = {
  signPutObject: async (key, type, size) => {
    bucket.calls.push(`sign ${key}`)

    return sign(key, { size, type })
  },
  createMultipartUpload: async (key, type) => {
    const id = `s3-${bucket.calls.push(`create ${key}`)}`

    bucket.uploads.set(id, { key, type, parts: new Map() })

    return id
  },
  signUploadPart: async (key, uploadId, partNumber, size) => sign(key, { uploadId, partNumber, size }),
  listParts: async (key, uploadId) => [...uploadOf(key, uploadId).parts.values()].map(({ partNumber, etag, size }) => ({ partNumber, etag, size })).sort((a, b) => a.partNumber - b.partNumber),
  completeMultipartUpload: async (key, uploadId, parts) => {
    const upload = uploadOf(key, uploadId)
    const stored = parts.map((p) => upload.parts.get(p.partNumber))

    if (stored.some((s, i) => s?.etag !== parts[i]!.etag)) throw new Error('InvalidPart')
    bucket.objects.set(key, { type: upload.type, bytes: Uint8Array.from(stored.flatMap((s) => [...s!.bytes])) })
    bucket.uploads.delete(uploadId)
  },
  abortMultipartUpload: async (key, uploadId) => {
    uploadOf(key, uploadId)
    bucket.calls.push(`abort ${key}`)
    bucket.uploads.delete(uploadId)
  },
}

/** The bucket's own door: `PUT` to a signed URL. */
export async function putToBucket(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const q = url.searchParams
  const key = url.pathname.slice(1)
  const bytes = new Uint8Array(await request.arrayBuffer())
  const type = q.get('type')

  if (request.method !== 'PUT' || bytes.length !== Number(q.get('size')) || (type !== null && request.headers.get('content-type') !== type)) return new Response('<Error><Code>SignatureDoesNotMatch</Code></Error>', { status: 403 })
  const etag = `"${createHash('md5').update(bytes).digest('hex')}"`
  const uploadId = q.get('uploadId')

  if (uploadId === null) bucket.objects.set(key, { type: type!, bytes })
  else {
    const partNumber = Number(q.get('partNumber'))

    uploadOf(key, uploadId).parts.set(partNumber, { partNumber, etag, size: bytes.length, bytes })
  }

  return new Response(null, { status: 200, headers: { etag } })
}
