import { apiRoutes } from 'virtual:zero/api-routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { routes } from 'virtual:zero/routes'
import { createServer } from '@pyreon/zero/server'
import { sessionMiddleware } from '@pyreon/zero/session'

export default createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  middleware: [sessionMiddleware({ secret: 'a-secret-for-this-fixture-only-0123456789' })],
})
