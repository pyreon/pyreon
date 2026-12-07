// @vitest-environment node
/**
 * `compressionMiddleware` on Bun's wire (#5031 merged with #5033): through a
 * plain `createHandler`, inside the request scope, every middleware answer
 * keeps the `Content-Type` it has when nothing touches it, a compressible one
 * is gzip-encoded with the same decoded body, and server-sent events through
 * the compressing hook still arrive one by one. Reading `.body` of a string
 * response before deciding to skip it made Bun send `application/octet-stream`
 * (Bun adds a string body's `text/plain` on the wire; it is not in `headers`).
 *
 * `fixtures/compression-bun-wire-fixture.ts` runs in a `bun` subprocess
 * (vitest runs on Node, and the hazard is Bun's).
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const fixture = fileURLToPath(new URL('./fixtures/compression-bun-wire-fixture.ts', import.meta.url))

type Case = { direct: string | null; handler: string | null; encoding: string | null; sameBody: boolean }

describe('compressionMiddleware under createHandler on Bun.serve', () => {
  it('Content-Type as sent untouched, compressible bodies gzip-encoded, SSE events one by one', () => {
    const run = spawnSync('bun', [fixture], {
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'production' },
      timeout: 60_000,
    })
    expect(run.error, 'bun must be on PATH').toBeUndefined()
    expect(run.status, run.stderr).toBe(0)
    const result = JSON.parse(run.stdout.trim().split('\n').pop()!) as {
      cases: Record<string, Case>
      sse: { encoding: string | null; seen: string[] }
    }
    for (const [path, c] of Object.entries(result.cases)) {
      expect(c.handler, path).toBe(c.direct)
      expect(c.sameBody, path).toBe(true)
    }
    expect(result.cases['/string']!.handler).toBe('text/plain;charset=utf-8')
    // A string body has no `Content-Type` in `headers` on Bun: not compressed.
    expect(result.cases['/string']!.encoding).toBeNull()
    expect(result.cases['/json']!.encoding).toBe('gzip')
    expect(result.cases['/blob']!.encoding).toBe('gzip')
    expect(result.cases['/buffer']!.encoding).toBeNull()
    expect(result.sse).toEqual({ encoding: 'gzip', seen: ['data: 0', 'data: 0 data: 1', 'data: 0 data: 1 data: 2'] })
  })
})
