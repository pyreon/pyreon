// src/upload/bucket.ts
import { errorFromStatus, uploadError } from '../core'
import { s3Transport } from '../transport-s3'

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
