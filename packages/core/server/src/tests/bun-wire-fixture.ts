/**
 * Run by `handler-bun-wire.test.ts` in a real `bun` process (#5031 review):
 * every body type a middleware (an API route) can answer with, served once by
 * `Bun.serve` returning the response object directly (what reaches the wire
 * when nothing touches it, as on main) and once through `createHandler`,
 * requested over a raw socket. Prints one JSON object: `{ direct, handler }`,
 * each a map from case to its normalised status line and headers.
 */
import { connect } from 'node:net'
import { h } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import { createHandler } from '../index'

const file = import.meta.path
const form = new FormData()
form.set('a', '1')
const tick = signal(0)

const answers: Record<string, () => Response> = {
  '/string': () => new Response('hello'),
  '/json': () => Response.json({ a: 1 }),
  '/blob': () => new Response(new Blob(['blobby'], { type: 'application/x-blob' })),
  '/buffer': () => new Response(new TextEncoder().encode('bytes').buffer),
  '/form': () => new Response(form),
  '/params': () => new Response(new URLSearchParams('a=1')),
  '/file': () => new Response(Bun.file(file)),
  '/stream': () =>
    new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('chunk'))
          c.close()
        },
      }),
    ),
  '/204': () => new Response(null, { status: 204 }),
  '/redirect': () => Response.redirect('http://x/elsewhere', 302),
  '/empty': () => new Response(''),
  // Server-sent events: the one body the framework holds (its effect pushes
  // after the handler returned).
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
  middleware: [(ctx) => answers[ctx.url.pathname]?.()],
})

const viaHandler = Bun.serve({ port: 0, fetch: (req) => handler(req) })

function raw(port: number, path: string, method = 'GET', extra = ''): Promise<string> {
  return new Promise((resolve) => {
    const s = connect(port, '127.0.0.1')
    let buf = ''
    s.on('data', (d) => (buf += d.toString('latin1')))
    s.on('end', () => resolve(buf))
    s.on('error', (e) => resolve(`ERR ${String(e)}`))
    s.write(`${method} ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n${extra}\r\n`)
  })
}

/** Status line + headers, names lower-cased and sorted, date and multipart boundary normalised. */
function head(response: string): string {
  const [top = ''] = response.split('\r\n\r\n')
  const [status = '', ...lines] = top.split('\r\n')
  const headers = lines
    .map((l) => {
      const at = l.indexOf(':')
      return `${l.slice(0, at).toLowerCase()}: ${l.slice(at + 1).trim()}`
    })
    .filter((l) => !l.startsWith('date:'))
    .map((l) => l.replace(/boundary=\S+/, 'boundary=B'))
    .sort()

  return [status, ...headers].join(' | ')
}

async function sample(port: number): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const path of Object.keys(answers)) {
    if (path === '/sse') continue
    out[`GET ${path}`] = head(await raw(port, path))
    out[`HEAD ${path}`] = head(await raw(port, path, 'HEAD'))
  }
  out['RANGE /file'] = head(await raw(port, '/file', 'GET', 'Range: bytes=0-9\r\n'))
  // Body bytes of the file (sendfile path) must arrive whole.
  out['BODY /file'] = String((await raw(port, '/file')).split('\r\n\r\n').slice(1).join('\r\n\r\n').length)

  return out
}

const sse = await (async () => {
  const res = await fetch(`http://127.0.0.1:${viaHandler.port}/sse`)
  const reader = res.body!.getReader()
  let text = ''
  const decoder = new TextDecoder()
  const first = await reader.read()
  text += decoder.decode(first.value)
  tick.set(1)
  tick.set(2)
  for (;;) {
    const r = await reader.read()
    if (r.done) break
    text += decoder.decode(r.value)
  }

  return { type: res.headers.get('content-type'), text: text.replace(/\n\n/g, ' ').trim() }
})()

const result = { direct: await sample(direct.port!), handler: await sample(viaHandler.port!), sse }
direct.stop(true)
viaHandler.stop(true)
process.stdout.write(`${JSON.stringify(result)}\n`)
