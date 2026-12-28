/**
 * A real server that remembers what reached it: the only witness of whether a
 * request was sent.
 */
import { createHash } from 'node:crypto'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'

export interface CountingServer {
  origin: string
  /**
   * `POST /pay?x=1`, `WebSocket /live`. Not a preflight, which only asks whether
   * a request may follow. `/moved?to=<url>` redirects with a 302, `/moved-307?to=`
   * with that status, `/circle` to itself, `/hang-up/…` closes the connection
   * after its answer.
   */
  hits: string[]
  /** What came with the last request that had a body read to its end. */
  last: () => { headers: IncomingHttpHeaders; body: string }
  /** Connections, with and without a request on them. */
  connections: () => number
  close(): Promise<void>
}

export async function countingServer(): Promise<CountingServer> {
  const hits: string[] = []
  const sockets = new Set<Socket>()
  let connections = 0
  let last = { headers: {} as IncomingHttpHeaders, body: '' }
  const server = createServer((request, response) => {
    if (request.method !== 'OPTIONS') {
      hits.push(`${request.method} ${request.url}`)
      let body = ''
      request.on('data', (chunk) => (body += chunk))
      request.on('end', () => (last = { headers: request.headers, body }))
    }
    const address = request.url === '/circle' ? '/moved?to=/circle' : request.url
    const [, status, moved] = /^\/moved(?:-(\d+))?\?to=(.*)/.exec(address ?? '') ?? []
    if (moved && request.method !== 'OPTIONS') {
      response.statusCode = Number(status ?? 302)
      response.setHeader('location', moved)
    }
    if (request.url?.includes('/hang-up/')) response.setHeader('connection', 'close')
    response.setHeader('access-control-allow-origin', '*')
    response.setHeader('access-control-allow-headers', '*')
    response.setHeader('access-control-allow-methods', '*')
    response.setHeader('content-type', 'text/html')
    response.end('<!doctype html><title>counting</title>')
  })
  server.on('connection', (socket: Socket) => {
    connections += 1
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  server.on('upgrade', (request, socket) => {
    hits.push(`WebSocket ${request.url}`)
    const accept = createHash('sha1')
      .update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64')
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    )
    // One text frame, so a page can tell that messages arrive.
    socket.write(Buffer.from([0x81, 2, ...Buffer.from('hi')]))
    socket.on('error', () => {})
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))

  return {
    origin: `http://localhost:${(server.address() as AddressInfo).port}`,
    hits,
    last: () => last,
    connections: () => connections,
    close: () => {
      for (const socket of sockets) socket.destroy()
      return new Promise((closed) => server.close(() => closed()))
    },
  }
}
