import { securityHeaders, varyEncoding } from '@pyreon/zero/cache'
import { createServer } from '@pyreon/zero/server'
import { apiRoutes } from 'virtual:zero/api-routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { routes } from 'virtual:zero/routes'

export default createServer({
  routes,
  routeMiddleware,
  // Without this, src/routes/api/* answered in dev and returned an empty
  // HTML page in production.
  apiRoutes,
  config: {
    ssr: { mode: '{{ssrMode}}' },
  },
  // A page's Cache-Control comes from its render mode (ISR pages are
  // shared-cacheable for the revalidation window, others private); the deploy
  // adapter caches static assets.
  middleware: [securityHeaders(), varyEncoding()],
})
