import { routes } from 'virtual:zero/routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { apiRoutes } from 'virtual:zero/api-routes'
import { createServer } from '@pyreon/zero/server'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { loggerMiddleware } from '@pyreon/zero/logger'
import { onResponse } from '@pyreon/server/internal'

// What the logger saw, for dev-pipeline.test.ts (#4997): dev must log real
// statuses too, for pipeline answers and for the pages the dev render answers.
const devLog = ((globalThis as Record<string, unknown>).__PYREON_TEST_DEV_LOG__ ??= []) as Array<{ path: string; status: number }>
// Whether a response hook ran in the request scope its middleware ran in (#5012).
const hookScope = ((globalThis as Record<string, unknown>).__PYREON_TEST_HOOK_SCOPE__ ??= []) as Array<{ path: string; same: boolean }>

// The app's OWN middleware — security headers + an action gate. Dev must run
// these too (they used to exist only in production).
export default createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  middleware: [
    loggerMiddleware({ format: (e) => (devLog.push({ path: e.path, status: e.status }), null) }),
    (ctx) => {
      ctx.headers.set('x-entry-mw', '1')
      ctx.locals.user = 'alice'
      // The request scope the middleware runs in (#5012): the page compares it
      // with its own, so a dev pipeline running middleware outside it shows.
      ctx.locals.mwOwner = _requestOwner()
      const mwOwner = ctx.locals.mwOwner
      onResponse(ctx, (response) => {
        const owner = _requestOwner()
        hookScope.push({ path: ctx.path, same: owner !== null && owner === mwOwner })

        return response
      })
    },
    (ctx) => {
      if (ctx.url.pathname.startsWith('/_zero/actions/') && ctx.req.headers.get('x-block')) {
        return new Response('blocked by entry middleware', { status: 403 })
      }
    },
  ],
})
