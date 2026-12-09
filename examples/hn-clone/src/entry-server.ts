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
  // A page's Cache-Control comes from its render mode; the deploy adapter
  // caches static assets.
  middleware: [securityHeaders(), varyEncoding()],
})
