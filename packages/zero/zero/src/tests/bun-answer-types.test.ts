/**
 * #5229: under Bun, an API answer whose body carries an implicit type (a
 * string, an untyped Blob) keeps that type on the wire when the server adds
 * headers to it (CORS, security headers, rate limit, a cookie the request
 * set). Bun keeps such a type outside `response.headers` and adds it when it
 * sends the answer; a copy built on `response.body` lost it, and Bun sent
 * `application/octet-stream`, which a browser with `nosniff` downloads. Runs
 * the real `createServer` behind `Bun.serve` in a `bun` child process.
 */
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

interface Wire {
  status: number
  type: string | null
  length: string | null
  cors: string | null
  cookie: string | null
  bytes: number
}

function runUnderBun(): Record<string, Wire> {
  const out = execFileSync('bun', [join(__dirname, 'fixtures', 'bun-answer-types.ts')], {
    cwd: join(__dirname, '..', '..'),
    encoding: 'utf-8',
    timeout: 60_000,
  })
  const last = out.trim().split('\n').pop() ?? '{}'

  return JSON.parse(last) as Record<string, Wire>
}

describe('API answers keep their type under Bun when headers are added (#5229)', () => {
  it('string, Blob, FormData, URLSearchParams and Bun.file bodies, with and without a cookie', () => {
    const wire = runUnderBun()
    for (const prefix of ['api', 'cookie']) {
      expect(wire[`${prefix}/string`]?.type).toBe('text/plain;charset=utf-8')
      expect(wire[`${prefix}/blob`]?.type).toBe('text/plain;charset=utf-8')
      expect(wire[`${prefix}/form`]?.type).toMatch(/^multipart\/form-data; boundary=/)
      expect(wire[`${prefix}/params`]?.type).toBe('application/x-www-form-urlencoded;charset=UTF-8')
      // A file keeps its type, its length and Bun's range support.
      expect(wire[`${prefix}/file`]).toMatchObject({ status: 206, type: 'application/json;charset=utf-8', length: '10', bytes: 10 })
      for (const name of ['string', 'blob', 'form', 'params', 'file']) {
        expect(wire[`${prefix}/${name}`]?.cors).toBe('https://app.example')
      }
    }
    expect(wire['cookie/string']?.cookie).toBe('visit=1; Path=/')
    expect(wire['api/string']).toMatchObject({ length: '5', bytes: 5 })
  }, 90_000)
})
