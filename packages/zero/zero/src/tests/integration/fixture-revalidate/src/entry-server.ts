// The documented setup: the entry exports the server, so that an API route can purge its pages.
import { createServer } from '@pyreon/zero/server'
import { apiRoutes } from 'virtual:zero/api-routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { routes } from 'virtual:zero/routes'

export const server = createServer({ routes, routeMiddleware, apiRoutes, config: { ssr: { mode: 'string' } } })

export default server
