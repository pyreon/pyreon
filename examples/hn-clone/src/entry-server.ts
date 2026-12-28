import { routes } from 'virtual:zero/routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { createServer } from '@pyreon/zero/server'

export default createServer({
  routes,
  routeMiddleware,
  config: {
    ssr: { mode: 'string' },
  },
  // Pages leave as `private, no-cache` (shared caching is the opt-in
  // `isr.sharedCache`); the deploy adapter caches static assets. Security
  // headers and compression are on by default.
})
