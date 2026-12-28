// ─── read-body.ts ──────────────────────────────────────────────────────────
//
// Internal: the one place zero reads a request body into memory. No imports,
// so `web-vitals.ts` (whose other half runs in the browser) can use it.

/**
 * The request's body, or `null` when it is larger than `limit` bytes.
 *
 * The limit holds twice: `Content-Length` refuses early without reading, and
 * the stream is counted while it is read, because the header is optional
 * (chunked uploads) and written by the client. Reading stops at the chunk that
 * passes the limit, so at most `limit` bytes plus one chunk are ever held.
 *
 * @internal
 */
export async function readBodyWithin(req: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = req.headers.get('content-length')
  if (declared !== null && Number(declared) > limit) return null
  if (!req.body) return new Uint8Array(0)

  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > limit) {
        // Not awaited: the answer does not depend on it, and a source may take
        // forever to settle its cancel.
        reader.cancel().catch(() => {})

        return null
      }
      chunks.push(value)
    }
  } finally {
    // Also after a failed read: nobody else could touch the body otherwise.
    reader.releaseLock()
  }

  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }

  return bytes
}
