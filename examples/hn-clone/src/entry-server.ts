import { routes } from 'virtual:zero/routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { createServer } from '@pyreon/zero/server'
import { securityHeaders, varyEncoding } from '@pyreon/zero/cache'

export default createServer({
  routes,
  routeMiddleware,
  config: {
    ssr: { mode: 'string' },
  },
  // Pages leave as `private, no-cache` (shared caching is the opt-in
  // `isr.sharedCache`); the deploy adapter caches static assets.
  middleware: [securityHeaders(), varyEncoding()],
})
