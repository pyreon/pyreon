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
  // Pages leave as `private, no-cache` (ISR still caches them in process;
  // letting a CDN keep them is the opt-in `isr.sharedCache`); the deploy
  // adapter caches static assets. Both middleware only add headers.
  middleware: [securityHeaders(), varyEncoding()],
})
