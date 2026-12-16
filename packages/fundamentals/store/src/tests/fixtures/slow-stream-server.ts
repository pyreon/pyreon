/**
 * Slow-stream fixture (#5137 review): serves the streamed page of
 * `slow-stream-app.ts` over real HTTP, under a strict CSP (nonce +
 * `strict-dynamic`), with the bundled client as an `async` module script in
 * the head: it runs as soon as it loads, while the late boundary is still
 * pending on the server. Run with bun (workspace sources); prints `{ origin }` on its first
 * line and serves until stdin closes.
 */
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { ServerPage } from './slow-stream-app'

const NONCE = 'slow-nonce'

const build = await Bun.build({
  entrypoints: [new URL('./slow-stream-client.ts', import.meta.url).pathname],
  target: 'browser',
  conditions: ['bun'],
  define: { 'process.env.NODE_ENV': '"development"' },
})

if (!build.success) throw new AggregateError(build.logs, 'client bundle failed')
const client = await build.outputs[0]!.text()

const handler = createHandler({
  App: () => h(RouterView, null),
  routes: [{ path: '/', component: ServerPage }],
  mode: 'stream',
  template:
    '<!DOCTYPE html><html><head><!--pyreon-head-->' +
    `<script type="module" async nonce="${NONCE}" src="/client.js"></script>` +
    '</head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>',
  clientEntry: false,
  middleware: [(ctx) => void (ctx.locals.cspNonce = NONCE)],
})

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(req) {
    if (new URL(req.url).pathname === '/client.js') {
      return new Response(client, { headers: { 'Content-Type': 'text/javascript' } })
    }
    const res = await handler(new Request('http://localhost/'))
    const headers = new Headers(res.headers)
    headers.set('Content-Security-Policy', `script-src 'nonce-${NONCE}' 'strict-dynamic'; object-src 'none'; base-uri 'none'`)

    return new Response(res.body, { status: res.status, headers })
  },
})

await Bun.write(Bun.stdout, `${JSON.stringify({ origin: `http://127.0.0.1:${server.port}` })}\n`)

for await (const _ of Bun.stdin.stream()) {
  // Serve until the driver closes stdin.
}

server.stop(true)
