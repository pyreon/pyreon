/**
 * Serves `transfer-app.ts` over real HTTP under a strict CSP: the page a real
 * `createHandler` renders (`?mode=stream` or string), the bundled client (with
 * the `browser` build of `@pyreon/query`, as a production bundle gets), and
 * `/api/post`, which counts the fetches the browser makes. Run with bun;
 * prints `{ origin }` on its first line and serves until stdin closes.
 */
import { createHandler } from '@pyreon/server'
import { App, routes } from './transfer-app'

const NONCE = 'transfer-nonce'

const build = await Bun.build({
  entrypoints: [new URL('./transfer-client.ts', import.meta.url).pathname],
  target: 'browser',
  conditions: ['bun'],
  define: { 'process.env.NODE_ENV': '"development"' },
  plugins: [
    {
      name: 'browser-entry',
      setup(b) {
        // The workspace's `bun` condition is the server entry; a browser bundle resolves this one.
        const browser = new URL('../../browser.ts', import.meta.url).pathname
        b.onResolve({ filter: /^@pyreon\/query$/ }, () => ({ path: browser }))
      },
    },
  ],
})
if (!build.success) throw new AggregateError(build.logs, 'client bundle failed')
const client = await build.outputs[0]!.text()
if (client.includes('installRequestScoping')) throw new Error('the client bundle carries the server entry')

const handlerFor = (mode: 'string' | 'stream') =>
  createHandler({
    App,
    routes,
    mode,
    template:
      '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
      '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts-->' +
      `<script type="module" nonce="${NONCE}" src="/client.js"></script></body></html>`,
    clientEntry: false,
    middleware: [(ctx) => void (ctx.locals.cspNonce = NONCE)],
  })
const handlers = { string: handlerFor('string'), stream: handlerFor('stream') }

let fetches = 0
const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(req) {
    const url = new URL(req.url)
    if (url.pathname === '/client.js') return new Response(client, { headers: { 'Content-Type': 'text/javascript' } })
    if (url.pathname === '/api/post') {
      fetches++

      return Response.json({ title: 'Hello', servedBy: 'browser' })
    }
    if (url.pathname === '/api/fetches') return Response.json(fetches)
    const mode = url.searchParams.get('mode') === 'stream' ? 'stream' : 'string'
    const res = await handlers[mode](new Request(`http://localhost${url.pathname}`))
    const headers = new Headers(res.headers)
    headers.set('Content-Security-Policy', `script-src 'nonce-${NONCE}'; object-src 'none'; base-uri 'none'`)

    return new Response(res.body, { status: res.status, headers })
  },
})

await Bun.write(Bun.stdout, `${JSON.stringify({ origin: `http://127.0.0.1:${server.port}` })}\n`)

for await (const _ of Bun.stdin.stream()) {
  // Serve until the driver closes stdin.
}

server.stop(true)
