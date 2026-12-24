import { routes } from 'virtual:zero/routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { apiRoutes } from 'virtual:zero/api-routes'
import { createServer } from '@pyreon/zero/server'
import { sessionMiddleware } from '@pyreon/zero/session'

/**
 * App-wide auth gate for server actions (production e2e probe). App
 * middleware runs BEFORE the action endpoint, so a POST without the header
 * never reaches the handler.
 */
const requireAuthForActions = (ctx: { url: URL; req: Request }): Response | undefined => {
  if (ctx.url.pathname.startsWith('/_zero/actions/') && ctx.req.headers.get('x-demo-auth') !== 'let-me-in') {
    return new Response('Unauthorized', { status: 401 })
  }
  return undefined
}

/**
 * A rule on a PAGE's path, switched on by a header (production e2e probe):
 * it holds for the page and for the action that page declares.
 */
const pageRule = (ctx: { url: URL; req: Request }): Response | undefined => {
  if (ctx.req.headers.get('x-page-rule') === 'deny' && ctx.url.pathname.startsWith('/action-probe')) {
    return new Response('Refused by the page rule', { status: 403 })
  }
  return undefined
}

/**
 * Two cookies on one answer (#5176 review): a session and a locale cookie,
 * as a session store and a locale negotiator set them. The node server must
 * send both, on a rendered page and on a middleware's own answer.
 */
const twoCookies = (ctx: { req: Request; headers: Headers; url: URL }): Response | undefined => {
  if (ctx.req.headers.get('x-two-cookies') === null) return undefined
  ctx.headers.append('Set-Cookie', 'probe_session=s1; Path=/; HttpOnly')
  ctx.headers.append('Set-Cookie', 'probe_locale=en; Path=/')
  if (ctx.url.searchParams.has('answer')) return new Response('answered by middleware', { status: 403 })
  return undefined
}

/** For the gates of `members/_layout.tsx` and `account.tsx`. An app reads its secret from the environment. */
const session = sessionMiddleware({ secret: 'the secret of a fixture, never of an app' })

/**
 * A cookie the app sets in front of a gate (production e2e probe): it goes out
 * with the gate's redirect, on a page load and on a client navigation.
 */
const membersCookie = (ctx: { headers: Headers; url: URL }): undefined => {
  if (ctx.url.pathname === '/members') ctx.headers.append('Set-Cookie', 'members_gate=seen; Path=/')
}

export default createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  middleware: [session, membersCookie, requireAuthForActions, pageRule, twoCookies],
})
