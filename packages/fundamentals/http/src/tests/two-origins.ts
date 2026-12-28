import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * Two real servers, so two origins. `/echo` answers with the credentials the
 * request carried, `/to-self` redirects to this server's `/echo` and `/to-other`
 * to the other server's. CORS is open, so a browser page can use both.
 */
export interface TwoOrigins {
  home: string
  other: string
  close(): Promise<void>
}

export async function startTwoOrigins(): Promise<TwoOrigins> {
  const origins: string[] = []
  const servers = await Promise.all([0, 1].map((index) => listen(index, origins)))
  servers.forEach((server, index) => {
    origins[index] = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  return {
    home: origins[0] as string,
    other: origins[1] as string,
    close: async () => {
      await Promise.all(
        servers.map((server) => {
          server.closeAllConnections()

          return new Promise((resolve) => server.close(resolve))
        }),
      )
    },
  }
}

function listen(index: number, origins: string[]): Promise<Server> {
  const server = createServer((req, res) => {
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, *',
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors).end()

      return
    }
    if (req.url === '/to-self' || req.url === '/to-other') {
      const target = req.url === '/to-self' ? origins[index] : origins[1 - index]
      res.writeHead(302, { ...cors, location: `${target}/echo` }).end()

      return
    }
    res.writeHead(200, { ...cors, 'content-type': 'application/json' }).end(
      JSON.stringify({
        host: req.headers.host,
        authorization: req.headers.authorization ?? null,
        cookie: req.headers.cookie ?? null,
      }),
    )
  })

  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}
