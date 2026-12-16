/**
 * Cross-origin sign-in fixture (#5136 review): an app whose app-wide gate
 * redirects every signed-out request to an identity provider on ANOTHER
 * origin, as Auth0 or Okta do. Run with bun (workspace sources); prints
 * `{ app, idp }` (origins) on its first line and serves until stdin closes.
 *
 * - `GET /dashboard` — a page that loads the bundled client
 *   (`action-sign-in-client.ts`);
 * - `GET /ran` — how many times the action ran (it must not: the gate refuses);
 * - everything else — a real `createServer` pipeline.
 */
import { h } from '@pyreon/core'
import { createServer } from '../../entry-server'
import { _defineActionWithId, _registerActionRoutes } from '../../internal'

const idp = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: () => new Response('<p id="idp">Identity provider</p>', { headers: { 'Content-Type': 'text/html' } }),
})

const idpOrigin = `http://127.0.0.1:${idp.port}`

let ran = 0

_defineActionWithId('save', () => {
  ran++
  return { saved: true }
})

_registerActionRoutes({ save: '/dashboard' })

const zero = createServer({
  routes: [{ path: '/dashboard', component: () => h('p', null, 'dashboard') }],
  config: { mode: 'ssr', ssr: { mode: 'string' } },
  middleware: [
    (ctx) =>
      Response.redirect(`${idpOrigin}/authorize?next=${encodeURIComponent(ctx.url.pathname + ctx.url.search)}`, 302),
  ],
})

const build = await Bun.build({
  entrypoints: [new URL('./action-sign-in-client.ts', import.meta.url).pathname],
  target: 'browser',
  conditions: ['bun'],
  define: { 'process.env.NODE_ENV': '"development"' },
})

if (!build.success) throw new AggregateError(build.logs, 'client bundle failed')
const client = await build.outputs[0]!.text()

const app = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch(req) {
    const { pathname } = new URL(req.url)
    if (req.method === 'GET' && pathname === '/dashboard') {
      return new Response('<!doctype html><p>dashboard</p><script type="module" src="/client.js"></script>', {
        headers: { 'Content-Type': 'text/html' },
      })
    }
    if (pathname === '/client.js') return new Response(client, { headers: { 'Content-Type': 'text/javascript' } })
    if (pathname === '/ran') return new Response(String(ran))

    return zero(req)
  },
})

process.stdout.write(`${JSON.stringify({ app: `http://127.0.0.1:${app.port}`, idp: idpOrigin })}\n`)

for await (const _ of Bun.stdin.stream()) {
  // Serve until the driver closes stdin.
}

app.stop(true)
idp.stop(true)
