/**
 * Run by `compression-bun-wire.test.ts` in a real `bun` process (#5031 merged
 * with #5033): every body type a middleware (an API route) can answer with,
 * served once by `Bun.serve` returning the response directly and once through
 * `createHandler` with `compressionMiddleware` (which now runs under a plain
 * `createHandler`, inside the request scope), requested with
 * `Accept-Encoding: gzip`. A compressing hook reads the body, which is where
 * Bun's implicit `Content-Type` of a string / Blob / FormData body used to be
 * lost. Prints one JSON object per case: the direct and the handler's
 * `content-type`, the handler's `content-encoding`, and whether the decoded
 * bodies are equal; plus a server-sent-events stream through compression.
 */
import { connect } from 'node:net'
import { gunzipSync, constants } from 'node:zlib'
import { h } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { compressionMiddleware } from '../../compression'

const form = new FormData()
form.set('a', '1')
const tick = signal(0)

const answers: Record<string, () => Response> = {
  '/string': () => new Response('hello'),
  '/json': () => Response.json({ a: 1 }),
  '/blob': () => new Response(new Blob(['blobby'], { type: 'text/x-blob' })),
  '/buffer': () => new Response(new TextEncoder().encode('bytes').buffer),
  '/form': () => new Response(form),
  '/params': () => new Response(new URLSearchParams('a=1')),
  '/sse': () => {
    let stop = (): void => {}
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        const e = effect(() => {
          const n = tick()
          c.enqueue(new TextEncoder().encode(`data: ${n}\n\n`))
          if (n >= 2) c.close()
        })
        stop = () => e.dispose()
      },
      cancel: () => stop(),
    })

    return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
  },
}

const direct = Bun.serve({ port: 0, fetch: (req) => answers[new URL(req.url).pathname]!() })
const handler = createHandler({
  App: () => h(RouterView, null),
  routes: [{ path: '/', component: () => h('p', null, 'x') }],
  middleware: [compressionMiddleware({ threshold: 0, encodings: ['gzip'] }), (ctx) => answers[ctx.url.pathname]?.()],
})
const viaHandler = Bun.serve({ port: 0, fetch: (req) => handler(req) })

/** Lower-cased response headers from a raw socket request. */
function rawHeaders(port: number, path: string): Promise<Record<string, string>> {
  return new Promise((resolve) => {
    const s = connect(port, '127.0.0.1')
    let buf = ''
    s.on('data', (d) => (buf += d.toString('latin1')))
    s.on('end', () => {
      const [top = ''] = buf.split('\r\n\r\n')
      const out: Record<string, string> = {}
      for (const line of top.split('\r\n').slice(1)) {
        const at = line.indexOf(':')
        out[line.slice(0, at).toLowerCase()] = line.slice(at + 1).trim().replace(/boundary=\S+/, 'boundary=B')
      }
      resolve(out)
    })
    s.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nAccept-Encoding: gzip\r\nConnection: close\r\n\r\n`)
  })
}

const bodyText = async (port: number, path: string) =>
  (await (await fetch(`http://127.0.0.1:${port}${path}`, { headers: { 'accept-encoding': 'gzip' } })).text()).replace(
    /-{2,}[^\r\n]*/g,
    '--B',
  )

const cases: Record<string, unknown> = {}
for (const path of Object.keys(answers)) {
  if (path === '/sse') continue
  const d = await rawHeaders(direct.port!, path)
  const v = await rawHeaders(viaHandler.port!, path)
  cases[path] = {
    direct: d['content-type'] ?? null,
    handler: v['content-type'] ?? null,
    encoding: v['content-encoding'] ?? null,
    sameBody: (await bodyText(direct.port!, path)) === (await bodyText(viaHandler.port!, path)),
  }
}

// Server-sent events through compression: each event decodes before the next exists.
const sse = await (async () => {
  const res = await fetch(`http://127.0.0.1:${viaHandler.port}/sse`, {
    headers: { 'accept-encoding': 'gzip' },
    decompress: false,
  } as RequestInit)
  const reader = res.body!.getReader()
  const parts: Uint8Array[] = []
  const decoded = () => gunzipSync(Buffer.concat(parts), { finishFlush: constants.Z_SYNC_FLUSH }).toString()
  const seen: string[] = []
  for (let n = 0; n <= 2; n++) {
    while (!decoded().includes(`data: ${n}`)) {
      const r = await reader.read()
      if (r.done) break
      parts.push(r.value)
    }
    seen.push(decoded().replace(/\n\n/g, ' ').trim())
    if (n < 2) tick.set(n + 1)
  }
  for (;;) {
    const r = await reader.read()
    if (r.done) break
    parts.push(r.value)
  }

  return { encoding: res.headers.get('content-encoding'), seen }
})()

direct.stop(true)
viaHandler.stop(true)
process.stdout.write(`${JSON.stringify({ cases, sse })}\n`)
