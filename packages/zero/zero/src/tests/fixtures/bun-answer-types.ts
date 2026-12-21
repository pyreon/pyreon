/**
 * Run by `bun` (see `bun-answer-types.test.ts`): a real `createServer` behind
 * `Bun.serve`, whose API routes answer bodies that carry an IMPLICIT type (a
 * string, an untyped Blob, FormData, URLSearchParams) or a file, with every
 * header middleware that adds to an API answer and a cookie the request set.
 * Prints what arrives on the wire, one JSON object per route.
 */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { h } from '@pyreon/core'
import type { Middleware } from '@pyreon/server'
import { securityHeaders } from '../../cache'
import { corsMiddleware } from '../../cors'
import { createServer } from '../../entry-server'
import { rateLimitMiddleware } from '../../rate-limit'

interface BunFile {
  readonly size: number
}

interface BunRuntime {
  serve(options: { port: number; fetch(req: Request): Response | Promise<Response> }): { port: number; stop(): void }
  file(path: string): BunFile
}

const bun = (globalThis as unknown as { Bun: BunRuntime }).Bun
const dir = mkdtempSync(join(tmpdir(), 'pyreon-bun-answer-'))
const filePath = join(dir, 'data.json')
writeFileSync(filePath, JSON.stringify({ pad: 'x'.repeat(2000) }))

const form = (): FormData => {
  const f = new FormData()
  f.set('a', '1')

  return f
}

const bodies: Record<string, () => Response> = {
  string: () => new Response('hello'),
  blob: () => new Response(new Blob(['hi'])),
  form: () => new Response(form()),
  params: () => new Response(new URLSearchParams('a=1')),
  file: () => new Response(bun.file(filePath) as unknown as BodyInit),
}

const setsCookie: Middleware = (ctx) => {
  if (ctx.path.startsWith('/cookie/')) ctx.headers.append('Set-Cookie', 'visit=1; Path=/')
}

const apiRoutes = Object.entries(bodies).flatMap(([name, make]) => [
  { pattern: `/api/${name}`, module: { GET: make } },
  { pattern: `/cookie/${name}`, module: { GET: make } },
])

const handler = createServer({
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the API routes are under test
  routes: [{ path: '/', component: () => h('p', null, 'page') }],
  apiRoutes,
  config: { mode: 'ssr', ssr: { mode: 'string' } },
  middleware: [setsCookie, corsMiddleware({ origin: 'https://app.example' }), securityHeaders(), rateLimitMiddleware({ max: 1000, keyFn: () => 'wire-test' })],
})

const server = bun.serve({ port: 0, fetch: (req) => handler(req) })
const out: Record<string, unknown> = {}
for (const prefix of ['api', 'cookie']) {
  for (const name of Object.keys(bodies)) {
    const res = await fetch(`http://localhost:${server.port}/${prefix}/${name}`, {
      headers: { Origin: 'https://app.example', ...(name === 'file' ? { Range: 'bytes=0-9' } : {}) },
    })
    const text = await res.text()
    out[`${prefix}/${name}`] = {
      status: res.status,
      type: res.headers.get('content-type'),
      length: res.headers.get('content-length'),
      cors: res.headers.get('access-control-allow-origin'),
      cookie: res.headers.get('set-cookie'),
      bytes: text.length,
    }
  }
}
server.stop()
process.stdout.write(`${JSON.stringify(out)}\n`)
