/**
 * Shared fixture of the #5084 tests (`data-request-gate.test.ts`, the wire;
 * `data-request-gate-client.test.ts`, client navigations): `createServer` with
 * the documented gates, wired the way fs-router wires a `_layout` gate (the
 * layout record carries the gate tag, the middleware entry the same id).
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { redirect, RouterView, serverData } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { createServer } from '../entry-server'
import { ROUTE_GATE_TAG } from '../route-gate'
import { requireUser, sessionMiddleware } from '../session'
import type { RouteMiddlewareEntry } from '../types'

const TAG = Symbol.for(ROUTE_GATE_TAG)
const Layout = () => h('section', null, h(RouterView, null))
const Page = () => h('p', null, 'page')
export const ORIGIN = 'http://localhost'

/** Server and client route trees: the same shape, the server's with the loaders. */
export function trees(): { server: RouteRecord[]; client: RouteRecord[] } {
  const build = (server: boolean): RouteRecord[] => {
    const loader = (fn: () => unknown) => (server ? { serverLoader: async () => fn() } : { hasServerLoader: true, serverData: serverData() })
    const gated = (path: string, gate: string): RouteRecord =>
      ({
        path,
        component: Layout,
        [TAG]: gate,
        children: [{ path, component: Page, ...loader(() => ({ secret: `SECRET_${gate}` })) }],
      }) as RouteRecord

    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: an unmatched URL must stay unmatched
    return [
      { path: '/', component: Page },
      { path: '/login', component: Page },
      gated('/dash', 'gdash'),
      gated('/locked', 'glocked'),
      gated('/forbidden', 'gforbidden'),
      gated('/sso', 'gsso'),
      gated('/cookie', 'gcookie'),
      { path: '/moved', component: Page, ...loader(() => redirect('/login')) },
      { path: '/open', component: Page, ...loader(() => ({ ok: 'OPEN' })) },
      { path: '/admin/report', component: Page, ...loader(() => ({ admin: 'ADMIN_SECRET' })) },
    ]
  }

  return { server: build(true), client: build(false) }
}

const routeMiddleware = (): RouteMiddlewareEntry[] => [
  { pattern: '/dash', patterns: ['/dash'], gate: 'gdash', middleware: requireUser({ redirectTo: '/login' }) },
  // No redirectTo: requireUser answers 401.
  { pattern: '/locked', patterns: ['/locked'], gate: 'glocked', middleware: requireUser() },
  {
    pattern: '/forbidden',
    patterns: ['/forbidden'],
    gate: 'gforbidden',
    middleware: () => new Response('Forbidden', { status: 403, headers: { 'cache-control': 'public, max-age=600' } }),
  },
  {
    pattern: '/sso',
    patterns: ['/sso'],
    gate: 'gsso',
    middleware: (ctx) =>
      Response.redirect(`https://auth.example.com/login?return=${encodeURIComponent(ctx.url.href)}`, 302),
  },
  {
    pattern: '/cookie',
    patterns: ['/cookie'],
    gate: 'gcookie',
    middleware: () =>
      new Response(null, {
        status: 302,
        headers: { location: '/login', 'set-cookie': 'flash=please-sign-in; Path=/; HttpOnly', vary: 'Cookie' },
      }),
  },
]

export function makeServer(appMiddleware: Middleware[] = [], base?: string) {
  return createServer({
    routes: trees().server,
    routeMiddleware: routeMiddleware(),
    config: { mode: 'ssr', ssr: { mode: 'string' }, ...(base ? { base } : {}) },
    middleware: [sessionMiddleware({ secret: 's'.repeat(32) }), ...appMiddleware],
  })
}

export const get = (handler: (req: Request) => Promise<Response>, path: string, init?: RequestInit) =>
  handler(new Request(`${ORIGIN}${path}`, init))

export const dataUrl = (page: string, base = '') => `${base}/_pyreon/data?path=${encodeURIComponent(page)}`

