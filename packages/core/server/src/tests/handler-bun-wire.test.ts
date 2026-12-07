// @vitest-environment node
/**
 * #5031 review, on the wire in a real Bun server: a response a middleware (an
 * API route) answers with reaches the socket exactly as it does when nothing
 * touches it. Re-wrapping every body (or reading `.body` first) made Bun drop
 * the implicit `Content-Type` of string / Blob / ArrayBuffer / FormData
 * bodies, send `Bun.file` chunked with no length, ignore `Range` (206 → 200),
 * and send HEAD responses chunked. Only server-sent events are held (their
 * effect pushes after the handler returned), and they still push.
 *
 * `bun-wire-fixture.ts` runs in a `bun` subprocess (vitest runs on Node, and
 * the hazard is Bun's). The Node adapter reads `response.body` itself for
 * every response, so there the same identity contract is locked in-process
 * by `request-scope.test.ts` (runtime-server).
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const fixture = fileURLToPath(new URL('./bun-wire-fixture.ts', import.meta.url))

describe('createHandler on Bun.serve: middleware answers on the wire', () => {
  it('every body type: status and headers equal the untouched response; Range and HEAD intact; SSE pushes', () => {
    const run = spawnSync('bun', [fixture], {
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'production' },
      timeout: 60_000,
    })
    expect(run.error, 'bun must be on PATH').toBeUndefined()
    expect(run.status, run.stderr).toBe(0)
    const result = JSON.parse(run.stdout.trim().split('\n').pop()!) as {
      direct: Record<string, string>
      handler: Record<string, string>
      sse: { type: string; text: string }
    }
    expect(result.handler).toEqual(result.direct)
    // The cases the review measured, spelled out.
    expect(result.handler['GET /string']).toContain('content-type: text/plain;charset=utf-8')
    expect(result.handler['GET /blob']).toContain('content-type: application/x-blob')
    expect(result.handler['GET /buffer']).toContain('content-type: application/octet-stream')
    expect(result.handler['GET /form']).toContain('content-type: multipart/form-data')
    expect(result.handler['GET /file']).toMatch(/content-length: \d+/)
    expect(result.handler['RANGE /file']).toMatch(/^HTTP\/1\.1 206 .*content-range: bytes 0-9\//)
    expect(result.handler['HEAD /string']).toContain('content-length: 5')
    expect(result.handler['HEAD /string']).not.toContain('transfer-encoding')
    expect(result.sse).toEqual({ type: 'text/event-stream', text: 'data: 0 data: 1 data: 2' })
  })
})
