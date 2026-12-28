import { registerErrorHandler } from '@pyreon/core'
import { routes } from 'virtual:zero/routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { apiRoutes } from 'virtual:zero/api-routes'
import { createServer } from '@pyreon/zero/server'
import { corsMiddleware } from '@pyreon/zero/cors'
import { loggerMiddleware } from '@pyreon/zero/logger'
import { getSession, sessionMiddleware } from '@pyreon/zero/session'

// What the logger saw, for dev-pipeline.test.ts (#4997): dev must log real
// statuses too, for pipeline answers and for the pages the dev render answers.
const devLog = ((globalThis as Record<string, unknown>).__PYREON_TEST_DEV_LOG__ ??= []) as Array<{ path: string; status: number }>
// What the error handlers middleware registered heard, for dev-pipeline.test.ts (#5135).
const heard = ((globalThis as Record<string, unknown>).__PYREON_TEST_DEV_ERRORS__ ??= []) as string[]

const session = sessionMiddleware({ secret: 'dev-pipeline-fixture-session-secret-0123456789' })

const waiting: (() => void)[] = []

/** A queue of the app: the jobs of two requests, both run by the second one. */
const inPairs = (job: () => unknown) =>
  new Promise<void>((resolve, reject) => {
    waiting.push(() => void Promise.resolve().then(job).then(() => resolve(), reject))
    if (waiting.length === 2) for (const run of waiting.splice(0)) run()
  })

// The app's OWN middleware — security headers + an action gate. Dev must run
// these too (they used to exist only in production).
export default createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  middleware: [
    // #5179: CORS headers reach an API route's own answer in dev too.
    corsMiddleware({ origin: 'https://app.example' }),
    // The handlers behind it get another Request.
    (ctx) => {
      if (ctx.req.headers.get('x-replace')) ctx.req = new Request(ctx.req)
    },
    // A loader reads the session through its `request` (routes/visitor): on a
    // dev page load and a dev data request alike (#5173).
    (ctx) => (ctx.req.headers.get('x-queue') ? inPairs(() => session(ctx)) : session(ctx)),
    loggerMiddleware({ format: (e) => (devLog.push({ path: e.path, status: e.status }), null) }),
    // #5135: a handler registered here belongs to this request, the page render included.
    (ctx) => {
      const probe = ctx.req.headers.get('x-error-probe')
      if (probe) registerErrorHandler((e) => void heard.push(`${probe}:${e.error instanceof Error ? e.error.message : String(e.error)}`))
    },
    (ctx) => {
      ctx.headers.set('x-entry-mw', '1')
      ctx.headers.set('cache-control', 'public, s-maxage=60')
      // Visitor data only for a signed-in visitor: their page is per-visitor
      // in dev as in production (#5067).
      const user = ctx.req.headers.get('x-user')
      if (user) ctx.locals.user = user
    },
    // The session is read, then another middleware lets caches keep every page.
    (ctx) => {
      if (ctx.req.headers.get('x-read-session')) getSession(ctx).get('userId')
    },
    (ctx) => {
      if (ctx.req.headers.get('x-read-session')) ctx.headers.set('cache-control', 'public, max-age=60')
    },
    // #5176: middleware rotating the session; the gate's 403 below must carry it.
    async (ctx) => {
      if (ctx.req.headers.get('x-rotate')) await getSession(ctx).set('rotated', 1)
    },
    (ctx) => {
      if (ctx.url.pathname.startsWith('/_zero/actions/') && ctx.req.headers.get('x-block')) {
        return new Response('blocked by entry middleware', { status: 403 })
      }
    },
  ],
})
