/**
 * The Node half of the request rule, against a server that counts what reaches
 * it. Every way a component can send something is one row of `WAYS`: the same
 * row must stay away from the server while verifying, and must reach it when its
 * origin is allowed or when nobody verifies. The last two are what make the first
 * one mean anything.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import http, { request as namedRequest } from 'node:http'
import * as httpNamespace from 'node:http'
import http2 from 'node:http2'
import https from 'node:https'
import Module, { createRequire } from 'node:module'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Duplex, Readable, Stream } from 'node:stream'
import type { ReadableStream as NodeWebStream } from 'node:stream/web'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureDom } from '../dom'
import { endRun, printNow } from '../end-run'
import { closedRequestOf, countingUnhandled, endWithScan, guardBuiltInPackages, guardWindow, whileVerifying } from '../request-guard'
import type { AllowRequests, RequestAnswer, SeenRequest } from '../requests'
import { type CountingServer, countingServer } from './counting-server'

// It ends the process. What it does is in `end-run.test.ts`.
vi.mock('../end-run', () => ({ printNow: vi.fn(), endRun: vi.fn() }))

interface DomWindow {
  fetch: typeof fetch
  WebSocket: typeof WebSocket
  XMLHttpRequest: typeof XMLHttpRequest
}

let server: CountingServer
let win: DomWindow

/** This runtime's own: a package that Bun has built in sends with it, past everything a project can replace. */
const native = globalThis.fetch

/** From where `ws` is installed. */
const load = createRequire(createRequire(import.meta.url).resolve('happy-dom'))

type NodeFetch = typeof fetch & { default: typeof fetch }

/** The packages Bun has built in, in their shapes. `ws` is the real one, whose behaviour Bun's copies. */
const builtIn = {
  undici: {
    fetch: ((...args) => native(...args)) as typeof fetch,
    request: async (url: string | URL, { method = 'GET', maxRedirections = 0 } = {}) => {
      const answer = await native(url, { method, redirect: maxRedirections > 0 ? 'follow' : 'manual' })
      return { statusCode: answer.status }
    },
    WebSocket: class extends globalThis.WebSocket {},
  },
  // The body of its answer is a stream of Node.
  'node-fetch': (async (...args) => {
    const answer = await native(...args)
    const body = answer.body && Readable.fromWeb(answer.body as NodeWebStream)

    return Object.defineProperty(answer, 'body', { value: body })
  }) as NodeFetch,
  '@vercel/fetch': ((send = native) => send) as {
    (send?: typeof fetch): typeof fetch
    default: (send?: typeof fetch) => typeof fetch
  },
  ws: load('ws') as typeof WebSocket & { default: typeof WebSocket },
}

const { require } = Module.prototype

beforeAll(async () => {
  guardBuiltInPackages((name) => builtIn[name as keyof typeof builtIn])
  server = await countingServer()
  const dom = await ensureDom()
  if (!dom.ok) throw new Error(dom.reason)
  win = dom.env.document.defaultView as unknown as DomWindow
  // The counting server answers another origin than the document's.
  Object.assign(
    (win as unknown as { happyDOM: { settings: { fetch: object } } }).happyDOM.settings.fetch,
    {
      disableSameOriginPolicy: true,
    },
  )
})

afterEach(() => {
  server.hits.length = 0
})

afterAll(async () => {
  Module.prototype.require = require
  await server.close()
})

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

const outcome = (sent: Promise<unknown>): Promise<string> =>
  sent.then(
    () => 'answered',
    (error: Error) => `${error.name}: ${error.message.slice(0, 14)}`,
  )

const LOST = 'TypeError: [Pyreon Atlas]'

/** What a socket or an `XMLHttpRequest` tells its owner, up to `last` (or for a moment, when it stays silent). */
function events(target: EventTarget, names: string[], last: string): Promise<string> {
  const heard: string[] = []
  return Promise.race([
    new Promise<void>((done) => {
      for (const name of names) {
        target.addEventListener(name, () => {
          heard.push(name)
          if (name === last) done()
        })
      }
    }),
    pause(400),
  ]).then(() => heard.join(' '))
}

function socketEvents(Socket: typeof WebSocket, url: string): Promise<string> {
  const socket = new Socket(url)
  if (!(socket instanceof Socket)) return Promise.resolve('not a WebSocket')
  const heard = events(socket, ['open', 'message', 'error', 'close'], 'message')

  return heard.then((names) => {
    socket.close()
    return names
  })
}

function httpOutcome(request: http.ClientRequest): Promise<string> {
  return outcome(
    new Promise((answered, lost) => {
      request.on('response', (response) => {
        response.resume()
        answered(response)
      })
      request.on('error', lost)
      request.end()
    }),
  )
}

interface Way {
  send: (origin: string) => Promise<unknown> | unknown
  /** What the server, or the list of requests, sees of it. */
  request: string
  closed: unknown
  open: unknown
  held: unknown
}

const PENDING = 'pending'
const ws = (origin: string): string => origin.replace('http', 'ws')

const WAYS: Record<string, Way> = {
  fetch: {
    send: (o) => outcome(fetch(`${o}/pay?token=secret`, { method: 'POST', body: 'secret' })),
    request: 'POST /pay',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'fetch(Request)': {
    send: (o) => outcome(fetch(new Request(`${o}/item`, { method: 'put' }))),
    request: 'PUT /item',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'fetch(URL)': {
    send: (o) => outcome(fetch(new URL('/items', o))),
    request: 'GET /items',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'window.fetch': {
    send: (o) => outcome(win.fetch(`${o}/window`, { method: 'POST' })),
    request: 'POST /window',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'navigator.sendBeacon': {
    send: (o) => navigator.sendBeacon(`${o}/beacon?token=secret`, 'secret'),
    request: 'POST /beacon',
    closed: false,
    open: true,
    held: true,
  },
  XMLHttpRequest: {
    send: (o) => {
      const request = new win.XMLHttpRequest()
      request.open('put', `${o}/upload?token=secret`)
      request.setRequestHeader('content-type', 'application/json')
      const heard = events(request, ['load', 'error', 'loadend'], 'loadend')
      request.send('{"secret":1}')

      return heard
    },
    request: 'PUT /upload',
    closed: 'error loadend',
    open: 'load loadend',
    held: '',
  },
  WebSocket: {
    send: (o) => socketEvents(WebSocket, `${ws(o)}/live?token=secret`),
    request: 'WebSocket /live',
    closed: 'error close',
    open: 'open message',
    held: '',
  },
  'window.WebSocket': {
    send: (o) => socketEvents(win.WebSocket, `${ws(o)}/window-live`),
    request: 'WebSocket /window-live',
    closed: 'error close',
    open: 'open message',
    held: '',
  },
  'node:http request': {
    send: (o) => httpOutcome(http.request(`${o}/node?token=secret`, { method: 'POST' })),
    request: 'POST /node',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'node:http request, named import and options': {
    send: (o) => {
      const { hostname, port } = new URL(o)
      return httpOutcome(
        namedRequest({ hostname, port, path: '/options?token=secret', method: 'DELETE' }),
      )
    },
    request: 'DELETE /options',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'node:http get': {
    send: (o) => httpOutcome(http.get(new URL('/get', o))),
    request: 'GET /get',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'node:http get, from the namespace': {
    send: (o) => httpOutcome(httpNamespace.get(`${o}/namespace`)),
    request: 'GET /namespace',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'new http.ClientRequest': {
    send: (o) => httpOutcome(new http.ClientRequest(`${o}/client`)),
    request: 'GET /client',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'node:http request with options that replace the address': {
    send: (o) =>
      httpOutcome(http.request('http://127.0.0.1:9/replaced', { port: new URL(o).port, host: 'localhost', hostname: 'localhost' })),
    request: 'GET /replaced',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'undici.fetch': {
    send: (o) => outcome(builtIn.undici.fetch(`${o}/undici?token=secret`, { method: 'POST' })),
    request: 'POST /undici',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'undici.request': {
    send: (o) => outcome(builtIn.undici.request(new URL('/undici-request', o), { method: 'PUT' })),
    request: 'PUT /undici-request',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'undici.WebSocket': {
    send: (o) => socketEvents(builtIn.undici.WebSocket, `${ws(o)}/undici-live`),
    request: 'WebSocket /undici-live',
    closed: 'error close',
    // Node's own class fails to dispatch `open` once the global `Event` is the DOM's.
    open: 'message',
    held: '',
  },
  'node-fetch, imported': {
    send: (o) => outcome(builtIn['node-fetch'].default(`${o}/node-fetch`, { method: 'POST' })),
    request: 'POST /node-fetch',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  '@vercel/fetch': {
    send: (o) => outcome(builtIn['@vercel/fetch'].default()(`${o}/vercel`)),
    request: 'GET /vercel',
    closed: LOST,
    open: 'answered',
    held: PENDING,
  },
  'ws, required': {
    send: (o) => socketEvents(load('ws') as typeof WebSocket, `${ws(o)}/ws?token=secret`),
    request: 'WebSocket /ws',
    closed: 'error close',
    open: 'open message',
    held: '',
  },
  'ws, imported': {
    send: (o) => socketEvents(builtIn.ws.default, `${ws(o)}/ws-import`),
    request: 'WebSocket /ws-import',
    closed: 'error close',
    open: 'open message',
    held: '',
  },
}

/** The outcome, or `pending` when there is none after a while. */
const within = (sent: unknown): Promise<unknown> =>
  Promise.race([sent, pause(900).then(() => PENDING)])

const paths = (hits: readonly string[]): string[] => hits.map((hit) => hit.split('?')[0]!)

/** `POST /pay` as the list of requests writes it: with the origin of the counting server. */
const entry = ({ request }: Way, answer: RequestAnswer): SeenRequest => {
  const [method, path] = request.split(' ') as [string, string]
  const origin = method === 'WebSocket' ? ws(server.origin) : server.origin
  return { method, address: `${origin}${path}`, answer }
}

describe.each(Object.entries(WAYS))('%s', (_name, way) => {
  it('sends nothing while verifying, and fails like a lost connection', async () => {
    const seen: SeenRequest[] = []
    const connections = server.connections()
    const result = await whileVerifying({ seen }, () => within(way.send(server.origin)))
    expect(result).toBe(way.closed)
    expect(server.hits).toEqual([])
    expect(server.connections()).toBe(connections)
    expect(seen).toEqual([entry(way, 'closed')])
  })

  it('reaches an allowed origin', async () => {
    const seen: SeenRequest[] = []
    const result = await whileVerifying({ allowRequests: [server.origin], seen }, () =>
      within(way.send(server.origin)),
    )
    expect(result).toBe(way.open)
    await vi.waitFor(() => expect(paths(server.hits)).toEqual([way.request]))
    expect(seen).toEqual([entry(way, 'open')])
  })

  it('reaches the server when nobody verifies', async () => {
    expect(await within(way.send(server.origin))).toBe(way.open)
    await vi.waitFor(() => expect(paths(server.hits)).toEqual([way.request]))
  })

  it('can be left without an answer, or failed, by a check, also on an allowed origin', async () => {
    for (const [answer, expected] of [
      ['held', way.held],
      ['failed', way.closed],
    ] as const) {
      const seen: SeenRequest[] = []
      const scope = { allowRequests: true, seen, choose: () => answer }
      // Not awaited inside the scope: a held request would keep the scope open.
      let sent: unknown
      whileVerifying(scope, () => {
        sent = way.send(server.origin)
      })
      expect(await within(sent)).toBe(expected)
      expect(seen).toEqual([entry(way, answer)])
    }
    expect(server.hits).toEqual([])
  })
})

/** Ways that name a host and a port, and no request. */
const CONNECTIONS: Record<string, (port: number) => net.Socket | http.ClientRequest> = {
  'net.connect(port, host)': (port) => net.connect(port, 'localhost'),
  'net.connect(options)': (port) => net.connect({ port, host: 'localhost' }),
  'socket.connect': (port) => new net.Socket().connect(port, 'localhost'),
  'http.request with a connection of its own': (port) =>
    http.get(`http://localhost:${port}/`, { createConnection: () => net.connect(port, 'localhost') }),
}

describe.each(Object.entries(CONNECTIONS))('%s', (_name, connect) => {
  const port = (): number => Number(new URL(server.origin).port)
  /** What the first event says, or `pending`. */
  const connected = async (scope: Parameters<typeof whileVerifying>[0]): Promise<string> => {
    let socket: ReturnType<typeof connect> | undefined
    const heard = new Promise<string>((done) => {
      whileVerifying(scope, () => {
        socket = connect(port())
        socket.on('error', (error: Error) => done(`${error.name}: ${error.message.slice(0, 14)}`))
        socket.on('connect', () => done('connected'))
        socket.on('response', () => done('connected'))
      })
    })
    const result = await within(heard)
    socket?.destroy()

    return String(result)
  }

  it('is not made while verifying', async () => {
    // The server hears of the connections of the test before a little later.
    await pause(50)
    const seen: SeenRequest[] = []
    const connections = server.connections()
    expect(await connected({ seen })).toBe(LOST)
    expect(server.connections()).toBe(connections)
    const address = `${server.origin}/`
    expect(seen).toEqual([{ method: 'CONNECT', address, answer: 'closed' }])
    expect(await connected({ choose: () => 'held' })).toBe(PENDING)
    expect(server.connections()).toBe(connections)
  })

  it('is made to an allowed origin, and when nobody verifies', async () => {
    const seen: SeenRequest[] = []
    expect(await connected({ allowRequests: [server.origin], seen })).toBe('connected')
    expect(await connected({ allowRequests: true })).toBe('connected')
    expect(seen).toEqual([])
    const socket = connect(port())
    await new Promise((done) => socket.on(socket instanceof http.ClientRequest ? 'response' : 'connect', done))
    socket.destroy()
  })
})

describe('a connection by port or path alone', () => {
  const asked = async (connect: (socket: net.Socket) => net.Socket): Promise<[string, SeenRequest[]]> => {
    const seen: SeenRequest[] = []
    const sent = await whileVerifying({ seen }, () => {
      const socket = connect(new net.Socket())
      const connected = new Promise((done, lost) => socket.on('connect', done).on('error', lost))
      return outcome(connected).finally(() => socket.destroy())
    })

    return [sent, seen]
  }

  it('goes to this machine, and is closed', async () => {
    const port = Number(new URL(server.origin).port)
    const closed = { method: 'CONNECT', address: `${server.origin}/`, answer: 'closed' }
    expect(await asked((socket) => socket.connect(port))).toEqual([LOST, [closed]])
  })

  it('is named `https:` on the port of `https:`', async () => {
    const closed = { method: 'CONNECT', address: 'https://api.example.com/', answer: 'closed' }
    expect(await asked((socket) => socket.connect(443, 'api.example.com'))).toEqual([LOST, [closed]])
  })

  it('is no server when it is a path', async () => {
    // Nobody listens there, and that is what the component hears.
    const [sent, seen] = await asked((socket) => socket.connect(join(tmpdir(), 'atlas-nobody.sock')))
    expect(sent).toMatch(/^Error: connect ENOENT/)
    expect(seen).toEqual([])
  })
})

describe('node:http2', () => {
  it('connects to nobody while verifying', async () => {
    await pause(50)
    const seen: SeenRequest[] = []
    const connections = server.connections()
    const error = await new Promise<Error>((failed) => {
      whileVerifying({ seen }, () => http2.connect(server.origin).on('error', failed))
    })
    expect(error.message).toMatch(/^\[Pyreon Atlas\]/)
    expect(server.connections()).toBe(connections)
    expect(seen).toEqual([{ method: 'CONNECT', address: `${server.origin}/`, answer: 'closed' }])
  })
})

describe('a local socket', () => {
  it('is no server', async () => {
    const path = process.platform === 'win32' ? `\\\\.\\pipe\\atlas-${process.pid}` : join(tmpdir(), `atlas-${process.pid}.sock`)
    const local = http.createServer((_request, response) => response.end('here'))
    await new Promise<void>((ready) => local.listen(path, ready))
    const seen: SeenRequest[] = []
    await whileVerifying({ seen }, async () => {
      expect(await httpOutcome(http.get({ socketPath: path, path: '/x' }))).toBe('answered')
      const socket = net.connect(path)
      await new Promise((done) => socket.on('connect', done))
      socket.destroy()
    })
    expect(seen).toEqual([])
    await new Promise((closed) => local.close(closed))
  })
})

describe('a proxy', () => {
  it('of the environment may be reached for an allowed origin, which it is asked for', async () => {
    const seen: SeenRequest[] = []
    const { port } = new URL(server.origin)
    // How axios talks to one.
    const through = (path: string): Promise<string> =>
      httpOutcome(http.get({ host: 'localhost', port, path }))
    vi.stubEnv('HTTP_PROXY', server.origin)
    try {
      const allowRequests = ['http://api.example.com']
      await whileVerifying({ allowRequests, seen }, async () => {
        expect(await through('http://api.example.com/items')).toBe('answered')
        expect(await through('http://closed.example.com/items')).toBe(LOST)
      })
      vi.stubEnv('HTTP_PROXY', '')
      await whileVerifying({ allowRequests, seen }, async () => {
        expect(await through('http://api.example.com/no-proxy')).toBe(LOST)
      })
    } finally {
      vi.unstubAllEnvs()
    }
    expect(server.hits).toEqual(['GET http://api.example.com/items'])
    expect(seen.map(({ address, answer }) => `${address} ${answer}`)).toEqual([
      'http://api.example.com/items open',
      'http://closed.example.com/items closed',
      `${server.origin}/ closed`,
    ])
  })

  const ALLOWED = 'https://api.example.com'

  /** `run` with an allowed origin behind the proxy, and the connections the proxy got. */
  async function behindProxy(
    run: (at: { host: string; port: string }) => Promise<void>,
    allowed = ALLOWED,
  ): Promise<{ seen: string[]; connections: number }> {
    const seen: SeenRequest[] = []
    const before = server.connections()
    vi.stubEnv('HTTPS_PROXY', server.origin)
    try {
      const { port } = new URL(server.origin)
      await whileVerifying({ allowRequests: [allowed], seen }, () => run({ host: 'localhost', port }))
    } finally {
      vi.unstubAllEnvs()
    }

    return {
      seen: seen.map(({ method, address, answer }) => `${method} ${address} ${answer}`),
      connections: server.connections() - before,
    }
  }

  const connected = (socket: net.Socket): Promise<string> =>
    outcome(new Promise((done, lost) => socket.on('connect', done).on('error', lost))).finally(() => socket.destroy())

  it('is closed for a raw connection, which could ask it for any address', async () => {
    const { seen, connections } = await behindProxy(async (at) => {
      expect(await connected(net.connect({ host: at.host, port: Number(at.port) }))).toBe(LOST)
      // Not even from the answer to a request that was let through.
      const path = `${ALLOWED}/items`
      const inHandler = await new Promise<Promise<string>>((done) => {
        http.get({ ...at, path, agent: false }, (response) => {
          response.resume()
          done(connected(net.connect({ host: at.host, port: Number(at.port) })))
        })
      })
      expect(await inHandler).toBe(LOST)
    })
    expect(connections).toBe(1)
    expect(seen).toEqual([
      `CONNECT ${server.origin}/ closed`,
      `GET ${ALLOWED}/items open`,
    ])
  })

  it('is asked for a tunnel to an allowed host only', async () => {
    const tunnelTo = (at: object, path: string): Promise<string> =>
      outcome(
        new Promise((_done, lost) => {
          http.request({ ...at, method: 'CONNECT', path, agent: false }).on('error', lost).end()
        }),
      )
    const { seen, connections } = await behindProxy(async (at) => {
      // This server hangs up on a CONNECT, so an error of its own means that it was asked.
      expect(await tunnelTo(at, 'api.example.com:443')).toBe('Error: socket hang up')
      expect(await tunnelTo(at, 'other.example.com:443')).toBe(LOST)
      // A server that is not the proxy could lead it anywhere.
      expect(await tunnelTo({ host: 'api.example.com', port: 443 }, 'api.example.com:443')).toBe(LOST)
    })
    expect(connections).toBe(1)
    expect(seen).toEqual([
      `CONNECT ${ALLOWED}/ open`,
      'CONNECT https://other.example.com/ closed',
      'CONNECT http://unreadable.invalid/ closed',
    ])
  })

  /** Connects before it lets the class create the socket, and holds its place, as `https-proxy-agent` 7 does. */
  class EagerAgent extends http.Agent {
    createSocket(request: unknown, options: object, done: (error: Error) => void): void {
      const places = this.sockets as Record<string, net.Socket[]>
      const name = this.getName(options)
      const place = new net.Socket()
      places[name] = [...(places[name] ?? []), place]
      const create = Reflect.get(http.Agent.prototype, 'createSocket') as (...args: unknown[]) => void
      const { port } = new URL(server.origin)
      const socket = net.connect({ host: 'localhost', port: Number(port) })
      socket.on('error', done)
      socket.on('connect', () => {
        socket.destroy()
        places[name] = places[name]!.filter((one) => one !== place)
        Reflect.apply(create, this, [request, options, done])
      })
    }
  }

  it.each([
    ['an agent', http.Agent],
    ['an agent that connects by itself', EagerAgent],
  ])('is reached by requests that waited in the queue of %s', async (_name, Agent) => {
    // The server hangs up after each answer, so every request needs a connection of its own.
    const agent = new Agent({ maxSockets: 1 })
    const items = [1, 2, 3, 4, 5, 6].map((id) => `${ALLOWED.replace('https', 'http')}/hang-up/${id}`)
    const { seen, connections } = await behindProxy(async (at) => {
      const sent = items.map((path) => httpOutcome(http.get({ ...at, path, agent })))
      expect(await Promise.all(sent)).toEqual(items.map(() => 'answered'))
    }, ALLOWED.replace('https', 'http'))
    expect(seen).toEqual(items.map((address) => `GET ${address} open`))
    expect(connections).toBeGreaterThanOrEqual(items.length)
  })

  it('is reached by an agent that connects to it later, as the usual proxy agents do', async () => {
    class LateAgent extends http.Agent {
      override createConnection(_options: unknown, done?: (error: Error | null, socket: Duplex) => void): undefined {
        const port = Number(new URL(server.origin).port)
        void Promise.resolve().then(() => done?.(null, net.connect({ host: 'localhost', port })))
      }
    }
    const agent = Object.assign(new LateAgent(), { protocol: 'https:', defaultPort: 443 }) as never
    const { connections } = await behindProxy(async () => {
      expect(await httpOutcome(https.get(`${ALLOWED}/items`, { agent }))).toBe('answered')
      expect(await httpOutcome(https.get('https://other.example.com/', { agent }))).toBe(LOST)
    })
    expect(connections).toBe(1)
  })
})

describe('a server asked for a whole address', () => {
  it('is named with the path when it is its own, and without when it is another’s', async () => {
    const seen: SeenRequest[] = []
    const { port } = new URL(server.origin)
    const get = (path: string): Promise<string> => httpOutcome(http.get({ host: 'localhost', port, path }))
    await whileVerifying({ seen }, async () => {
      expect(await get(`${server.origin}/mine?token=secret`)).toBe(LOST)
      expect(await get('http://other.example.com/theirs')).toBe(LOST)
    })
    expect(seen.map(({ address }) => address)).toEqual([`${server.origin}/mine`, `${server.origin}/`])
  })
})

describe('what cannot be read is closed', () => {
  const closed = async (connect: () => net.Socket | http.ClientRequest): Promise<string[]> => {
    const seen: SeenRequest[] = []
    const connections = server.connections()
    const allowRequests = ['http://[::1]', server.origin]
    await whileVerifying({ allowRequests, seen }, async () => {
      const heard = await outcome(new Promise((done, lost) => connect().on('connect', done).on('response', done).on('error', lost)))
      expect(heard).toBe(LOST)
    })
    expect(server.connections()).toBe(connections)

    return seen.map(({ method, address, answer }) => `${method} ${address} ${answer}`)
  }

  it('an address that is none', async () => {
    const seen: SeenRequest[] = []
    expect(await whileVerifying({ seen }, () => outcome(fetch('http://')))).toBe(LOST)
    expect(seen).toEqual([{ method: 'GET', address: 'http://unreadable.invalid/', answer: 'closed' }])
  })

  it('a host with an IPv6 zone', async () => {
    const at = { host: '::1%lo0', port: 80 }
    expect(await closed(() => net.connect(at))).toEqual(['CONNECT http://unreadable.invalid/ closed'])
    expect(await closed(() => http.get(at))).toEqual(['GET http://unreadable.invalid/ closed'])
  })

  it('a port that only `node:net` can read, which is not a local pipe', async () => {
    const port = `0x${Number(new URL(server.origin).port).toString(16)}`
    const unreadable = ['CONNECT http://unreadable.invalid/ closed']
    expect(await closed(() => net.connect({ host: 'localhost', port: port as never }))).toEqual(unreadable)
    expect(await closed(() => net.connect(port as never, 'localhost'))).toEqual(unreadable)
  })
})

describe('a redirect of an allowed origin', () => {
  let other: CountingServer
  beforeAll(async () => {
    other = await countingServer()
  })
  afterEach(() => {
    other.hits.length = 0
  })
  afterAll(() => other.close())

  const SENDERS = {
    fetch: (url: string, init?: RequestInit) => fetch(url, init),
    'fetch(Request)': (url: string, init?: RequestInit) => fetch(new Request(url, init)),
    'window.fetch': (url: string, init?: RequestInit) => win.fetch(url, init),
    'node-fetch': (url: string, init?: RequestInit) => builtIn['node-fetch'].default(url, init),
  }

  it.each(Object.entries(SENDERS))('%s: is not followed to a closed one', async (_name, send) => {
    for (const status of [302, 307]) {
      const seen: SeenRequest[] = []
      const sent = await whileVerifying({ allowRequests: [server.origin], seen }, () =>
        outcome(send(`${server.origin}/moved-${status}?to=${other.origin}/pay`, { method: 'POST', body: 'secret' })),
      )
      expect(sent).not.toBe('answered')
      expect(server.hits).toHaveLength(1)
      expect(other.hits).toEqual([])
      expect(seen.find(({ address }) => address === `${other.origin}/pay`)?.answer).toBe('closed')
      server.hits.length = 0
    }
  })

  it('to something that is no server is an error, as in the runtime’s own `fetch`', async () => {
    await whileVerifying({ allowRequests: [server.origin] }, async () => {
      for (const to of ['data:text/plain,hi', 'file:///etc/hosts', 'blob:x']) {
        expect(await outcome(fetch(`${server.origin}/moved?to=${to}`))).toBe('TypeError: fetch failed')
      }
    })
  })

  it('leaves the type of response that the runtime’s own `fetch` gives', async () => {
    const back = `${server.origin}/items`
    const paths = ['/items', `/moved?to=${back}`, `/moved?to=${other.origin}/items`, `/moved?to=${other.origin}/moved?to=${back}`]
    const types = (): Promise<string[]> =>
      Promise.all(paths.map(async (path) => (await fetch(`${server.origin}${path}`)).type))
    const native = await types()
    expect(await whileVerifying({ allowRequests: [server.origin, other.origin] }, types)).toEqual(native)
    expect(new Set(native).size).toBe(2)
  })

  const followed = async (path: string, init?: RequestInit): Promise<Response> =>
    await whileVerifying({ allowRequests: [server.origin, other.origin] }, () =>
      fetch(`${server.origin}${path}`, init),
    )

  it('is followed to an allowed one, as the runtime itself does it', async () => {
    const init = {
      method: 'POST',
      body: 'order',
      headers: { authorization: 'Bearer secret', 'content-type': 'text/plain', 'x-mine': '1' },
    }
    const kept = await followed(`/moved-307?to=${other.origin}/pay`, init)
    expect([kept.status, kept.redirected, kept.url]).toEqual([200, true, `${other.origin}/pay`])
    expect(other.hits).toEqual(['POST /pay'])
    expect(other.last()).toMatchObject({ body: 'order', headers: { 'content-type': 'text/plain', 'x-mine': '1' } })
    // It was meant for the first server.
    expect(other.last().headers).not.toHaveProperty('authorization')

    for (const status of [302, 303]) await followed(`/moved-${status}?to=${other.origin}/done`, init)
    expect(other.hits.slice(1)).toEqual(['GET /done', 'GET /done'])
    await vi.waitFor(() => expect(other.last().body).toBe(''))
    expect(other.last().headers).not.toHaveProperty('content-type')

    // On the same server, and with an address without a host.
    await followed('/moved-308?to=/again', { ...init, method: 'PUT' })
    expect(server.hits.at(-1)).toBe('PUT /again')
    expect(server.last()).toMatchObject({ body: 'order', headers: { authorization: 'Bearer secret' } })
  })

  it('is left to a component that asked for that', async () => {
    const path = `/moved?to=${other.origin}/x`
    expect((await followed(path, { redirect: 'manual' })).status).toBe(302)
    await expect(followed(path, { redirect: 'error' })).rejects.toThrow(TypeError)
    expect(other.hits).toEqual([])
  })

  it('is not followed inside of `undici.request`, unless everything is open', async () => {
    const statuses = async (allowRequests: AllowRequests): Promise<number> =>
      await whileVerifying({ allowRequests }, async () => {
        const url = `${server.origin}/moved?to=${other.origin}/x`
        return (await builtIn.undici.request(url, { maxRedirections: 3 })).statusCode
      })
    expect(await statuses([server.origin])).toBe(302)
    expect(other.hits).toEqual([])
    expect(await statuses(true)).toBe(200)
    expect(other.hits).toEqual(['GET /x'])
  })

  it('ends when it goes round in a circle, after as many steps as the runtime’s own `fetch`', async () => {
    const circle = async (): Promise<[string, number]> => {
      server.hits.length = 0
      const sent = await outcome(fetch(`${server.origin}/circle`))
      return [sent, server.hits.length]
    }
    const failed = expect.stringMatching(/^TypeError: fetch failed/)
    const native = await circle()
    expect(native).toEqual([failed, 21])
    expect(await whileVerifying({ allowRequests: [server.origin] }, circle)).toEqual([failed, native[1]])
  })
})

describe('a fetch that is not the runtime’s own', () => {
  const real = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = real
  })
  const mock = async (): Promise<Response> => new Response('mock')
  const send = (): Promise<string> =>
    whileVerifying({}, () => fetch(`${server.origin}/x`).then((r) => r.text(), (e: Error) => e.name))

  it('answers for the component, whenever it was put there', async () => {
    globalThis.fetch = mock
    expect(await send()).toBe('mock')
    globalThis.fetch = real
    expect(await send()).toBe('TypeError')
    globalThis.fetch = mock
    expect(await send()).toBe('mock')
    expect(server.hits).toEqual([])
  })

  it('sends nothing with a real one it kept from before', async () => {
    const fresh = await countingServer()
    try {
      const seen: SeenRequest[] = []
      globalThis.fetch = (...args) => real(...args)
      const sent = await whileVerifying({ seen }, () => outcome(fetch(`${fresh.origin}/x`)))
      expect(sent).toMatch(/^TypeError/)
      expect(fresh.connections()).toBe(0)
      expect(seen).toEqual([{ method: 'CONNECT', address: `${fresh.origin}/`, answer: 'closed' }])
    } finally {
      await fresh.close()
    }
  })
})

describe('a package that Bun has built in', () => {
  it('sends a stream from before `Readable` with `node-fetch`', async () => {
    const old = Object.assign(new Stream(), { pause() {}, resume() {} })
    setTimeout(() => {
      old.emit('data', Buffer.from('old '))
      old.emit('data', Buffer.from('stream'))
      old.emit('end')
    }, 20)
    const init = { method: 'POST', body: old, duplex: 'half' } as unknown as RequestInit
    const send = builtIn['@vercel/fetch'].default(builtIn['node-fetch'].default)
    const sent = whileVerifying({ allowRequests: true }, () => outcome(send(`${server.origin}/form`, init)))
    expect(await sent).toBe('answered')
    await vi.waitFor(() => expect(server.last().body).toBe('old stream'))
  })

  /** What the class of `ws` is called with: outside, or while verifying. */
  const socketArguments = (allowed: AllowRequests | 'outside', ...args: unknown[]): unknown[] => {
    const calls: unknown[][] = []
    const packages: Record<string, unknown> = {
      ws: class {
        constructor(...given: unknown[]) {
          calls.push(given)
        }
      },
    }
    const before = Module.prototype.require
    guardBuiltInPackages((name) => packages[name])
    Module.prototype.require = before
    const Socket = (packages.ws as { default: new (...given: unknown[]) => object }).default
    const connect = (): object => new Socket(...args)
    if (allowed === 'outside') connect()
    else whileVerifying({ allowRequests: allowed }, connect)

    return calls[0]!
  }

  it('keeps the protocols and options of a `ws`, in either place', () => {
    const headers = { a: 'b' }
    const how = { headers, finishRequest: expect.any(Function) as unknown }
    for (const allowed of [true, []]) {
      expect(socketArguments(allowed, 'ws://a.test', { headers })).toMatchObject(['ws://a.test', undefined, how])
      expect(socketArguments(allowed, 'ws://a.test', ['v1'], { headers })).toMatchObject(['ws://a.test', ['v1'], how])
      expect(socketArguments(allowed, 'ws://a.test', 'v1')).toMatchObject(['ws://a.test', 'v1', {}])
    }
  })

  it('lets a `ws` finish an open request itself, but no closed one', () => {
    const finishRequest = vi.fn()
    const [, , open] = socketArguments(true, 'ws://a.test', { finishRequest })
    expect(open).toEqual({ finishRequest })
    const [, , closed] = socketArguments([], 'ws://a.test', { finishRequest })
    expect((closed as { finishRequest: unknown }).finishRequest).not.toBe(finishRequest)
  })

  it('leaves a `ws` alone when nobody verifies', () => {
    expect(socketArguments('outside', 'ws://a.test')).toEqual(['ws://a.test'])
  })
})

describe('a synchronous XMLHttpRequest', () => {
  // happy-dom sends it from a child process, where nothing of this is installed.
  it.each(['closed', 'held'] as const)('throws when it is %s', (answer) => {
    const seen: SeenRequest[] = []
    whileVerifying({ seen, ...(answer === 'held' ? { choose: () => answer } : {}) }, () => {
      const request = new win.XMLHttpRequest()
      request.open('POST', `${server.origin}/sync`, false)
      expect(() => request.send('secret')).toThrow('[Pyreon Atlas]')
    })
    expect(server.hits).toEqual([])
    expect(seen).toEqual([{ method: 'POST', address: `${server.origin}/sync`, answer }])
  })
})

describe('an XMLHttpRequest that was never opened', () => {
  it('is left to the DOM, which refuses it', () => {
    const seen: SeenRequest[] = []
    whileVerifying({ seen }, () => {
      expect(() => new win.XMLHttpRequest().send()).toThrow(
        expect.objectContaining({ name: 'InvalidStateError' }),
      )
    })
    expect(seen).toEqual([])
  })
})

describe('EventSource', () => {
  // Neither Node (without a flag) nor happy-dom has one, so a window that does stands in.
  class RealEventSource extends EventTarget {
    readonly real = true
  }
  const view = { Event, EventTarget, EventSource: RealEventSource }
  guardWindow(view)
  guardWindow(view)
  const Source = view.EventSource as unknown as typeof EventSource

  it('hears `error`, is closed and does not try again', async () => {
    const seen: SeenRequest[] = []
    const source = whileVerifying(
      { seen },
      () => new Source(`${server.origin}/events?token=secret`),
    )
    const onerror = vi.fn()
    source.onerror = onerror
    expect(source).toBeInstanceOf(Source)
    expect(source.readyState).toBe(0)
    expect(await events(source, ['open', 'error', 'close'], 'close')).toBe('error')
    expect(onerror).toHaveBeenCalledTimes(1)
    expect(source.readyState).toBe(2)
    expect(seen).toEqual([{ method: 'GET', address: `${server.origin}/events`, answer: 'closed' }])
  })

  it('is the real one outside', () => {
    expect(new Source(`${server.origin}/events`)).toHaveProperty('real', true)
  })
})

describe('another socket like this one', () => {
  const classes = {
    WebSocket: () => WebSocket,
    'window.WebSocket': () => win.WebSocket,
    'undici.WebSocket': () => builtIn.undici.WebSocket,
    ws: () => load('ws') as typeof WebSocket,
  }

  it.each(Object.entries(classes))('%s: is asked for as well', async (_name, find) => {
    const Socket = find()
    const seen: SeenRequest[] = []
    const connections = server.connections()
    await whileVerifying({ seen }, async () => {
      const first = new Socket(`${ws(server.origin)}/first`)
      expect(first.constructor).toBe(Socket)
      const again = new (first.constructor as typeof WebSocket)(`${ws(server.origin)}/again`)
      await Promise.all([first, again].map((socket) => events(socket, ['error', 'close'], 'close')))
    })
    expect(server.connections()).toBe(connections)
    expect(seen.map(({ method, address }) => `${method} ${new URL(address).pathname}`)).toEqual([
      'WebSocket /first',
      'WebSocket /again',
    ])
  })
})

describe('a closed WebSocket', () => {
  it('is one for a subclass and for `on…` handlers', async () => {
    class Reconnecting extends WebSocket {
      label = 'mine'
    }
    const socket = whileVerifying({}, () => new Reconnecting(`${ws(server.origin)}/live`, ['v1']))
    expect(socket).toBeInstanceOf(Reconnecting)
    expect(socket.label).toBe('mine')
    expect(() => socket.send('early')).toThrow('CONNECTING')
    const heard: unknown[] = []
    socket.onerror = () => heard.push('error')
    socket.onclose = (event) => heard.push(event.code, event.wasClean)
    await events(socket, ['close'], 'close')
    expect(heard).toEqual(['error', 1006, false])
    expect(socket.readyState).toBe(WebSocket.CLOSED)
    // A real one ignores this too.
    expect(() => socket.send('late')).not.toThrow()
    expect(() => socket.close()).not.toThrow()
  })

  it('keeps a handler that another one has put there', async () => {
    const socket = whileVerifying({}, () => new WebSocket(`${ws(server.origin)}/live`))
    const second = vi.fn()
    socket.onerror = () => {
      socket.onerror = second
    }
    await events(socket, ['close'], 'close')
    expect(socket.onerror).toBe(second)
    expect(second).not.toHaveBeenCalled()
  })
})

describe('who is refused', () => {
  it('a relative address is named without the host a scan would have to invent', async () => {
    const seen: SeenRequest[] = []
    await whileVerifying({ seen }, () => outcome(fetch('/api/items?token=secret')))
    await whileVerifying({ seen }, () => events(xhrTo('/api/user'), ['loadend'], 'loadend'))
    expect(seen.map(({ method, address }) => `${method} ${address}`)).toEqual([
      'GET /api/items',
      'GET /api/user',
    ])
  })

  function xhrTo(url: string): XMLHttpRequest {
    const request = new win.XMLHttpRequest()
    request.open('GET', url)
    request.send()

    return request
  }

  it('data: and blob: addresses are answered, and are nobody’s business', async () => {
    const seen: SeenRequest[] = []
    const read = await whileVerifying({ seen }, async () => {
      const data = await fetch('data:text/plain,secret').then((r) => r.text())
      const { Blob, URL } = await import('node:buffer').then((m) => ({
        Blob: m.Blob,
        URL: globalThis.URL,
      }))
      const address = URL.createObjectURL(new Blob(['blob']) as unknown as globalThis.Blob)
      const blob = await fetch(address).then((r) => r.text())

      return [data, blob]
    })
    expect(read).toEqual(['secret', 'blob'])
    expect(seen).toEqual([])
  })

  it('an address of any other kind is closed and named: Bun also sends to `s3:`', async () => {
    const seen: SeenRequest[] = []
    const sent = await whileVerifying({ allowRequests: [server.origin], seen }, () =>
      outcome(fetch('s3://bucket/key?token=secret', { method: 'PUT', body: 'secret' })),
    )
    expect(sent).toBe(LOST)
    expect(seen).toEqual([{ method: 'PUT', address: 's3://bucket/key', answer: 'closed' }])
  })

  it('a timer that fires after the scope has ended is still refused, the rest of the process is not', async () => {
    const seen: SeenRequest[] = []
    let late: Promise<string> | undefined
    whileVerifying({ seen }, () => {
      setTimeout(() => {
        late = outcome(fetch(`${server.origin}/late`))
      }, 20)
    })
    expect(await outcome(fetch(`${server.origin}/mine`))).toBe('answered')
    await vi.waitFor(() => expect(late).toBeDefined())
    expect(await late).toBe(LOST)
    expect(server.hits).toEqual(['GET /mine'])
    expect(seen).toHaveLength(1)
  })

  it('the inner of two scopes decides, and the outer one again after it', async () => {
    const outer: SeenRequest[] = []
    const inner: SeenRequest[] = []
    await whileVerifying({ seen: outer }, async () => {
      await whileVerifying({ allowRequests: true, seen: inner }, () =>
        outcome(fetch(`${server.origin}/inner`)),
      )
      await outcome(fetch(`${server.origin}/outer`))
    })
    expect(server.hits).toEqual(['GET /inner'])
    expect(inner.map(({ answer }) => answer)).toEqual(['open'])
    expect(outer.map(({ answer }) => answer)).toEqual(['closed'])
  })

  it('a scope that throws ends', async () => {
    expect(() =>
      whileVerifying({}, () => {
        throw new Error('mount failed')
      }),
    ).toThrow('mount failed')
    await expect(
      whileVerifying({}, () => Promise.reject(new Error('play failed'))),
    ).rejects.toThrow('play failed')
    expect(await outcome(fetch(`${server.origin}/after`))).toBe('answered')
  })
})

describe('node:http addresses', () => {
  it('are read from any form of the options', async () => {
    const seen: SeenRequest[] = []
    await whileVerifying({ seen }, async () => {
      await httpOutcome(https.request({ host: 'api.example.com', path: '/a' }))
      await httpOutcome(http.request({ host: '::1', port: 8080, method: 'post' }))
      await httpOutcome(http.request({}))
      // How the `ws` package opens a socket.
      await httpOutcome(http.request({ host: 'live.example.com', headers: { upgrade: 'websocket' } }))
      // Not an address `URL` can read, and still not sent.
      await httpOutcome(http.request({ host: 'fe80::1%lo0' }))
    })
    expect(seen.map(({ method, address }) => `${method} ${address}`)).toEqual([
      'GET https://api.example.com/a',
      'POST http://[::1]:8080/',
      'GET http://localhost/',
      'WebSocket http://live.example.com/',
      'GET http://unreadable.invalid/',
    ])
  })
})

/**
 * A component that never handles the failure of its request must not end the
 * scan. What a real process does with it is in `scan-requests.test.ts`; vitest
 * listens for such rejections itself, so here the listener is called directly.
 */
describe('a failure nobody handled', () => {
  // The guard forgets the last scan a moment after it.
  beforeEach(() => new Promise<void>((done) => void setImmediate(done)))

  const listener = (
    event: 'unhandledRejection' | 'uncaughtException' = 'unhandledRejection',
  ): ((reason: unknown) => void) => {
    whileVerifying({}, () => {})
    const names = ['onUnhandledRejection', 'onUncaughtException']
    return process
      .listeners(event as 'unhandledRejection')
      .find((one) => names.includes(one.name)) as (reason: unknown) => void
  }
  const alone = (run: () => void): void => {
    const spy = vi.spyOn(process, 'listenerCount').mockReturnValue(1)
    try {
      run()
    } finally {
      spy.mockRestore()
    }
  }

  /** Nothing is written and nothing ends, but both are seen. */
  const quiet = () => ({ write: vi.mocked(printNow).mockClear(), exit: vi.mocked(endRun).mockClear() })
  afterEach(() => {
    vi.restoreAllMocks()
    endWithScan(false)
  })

  it('is dropped as a rejection when a closed request caused it, also as the `cause` of another error', async () => {
    const lost = await whileVerifying({}, () => fetch(server.origin).catch((error: Error) => error))
    alone(() => {
      expect(() => listener()(lost)).not.toThrow()
      expect(() => listener()(new Error('Could not load', { cause: lost }))).not.toThrow()
    })
  })

  it('is dropped when every error in it is one of a closed request, as with `Promise.any`', async () => {
    const ask = (path: string): Promise<Response> => fetch(server.origin + path)
    const [any, mixed] = await whileVerifying({}, async () => [
      await Promise.any([ask('/a'), ask('/b')]).catch((error: Error) => error),
      await Promise.any([ask('/a'), Promise.reject(new Error('a bug'))]).catch((error: Error) => error),
    ])
    const { write } = quiet()
    alone(() => listener()(any))
    expect(write).not.toHaveBeenCalled()
    expect(closedRequestOf(any)).toBe(`GET ${server.origin}/a`)
    expect(closedRequestOf(new Error('Could not load', { cause: any }))).toBe(`GET ${server.origin}/a`)

    // One of them has another reason, and it may be the one that counts.
    alone(() => listener()(mixed))
    expect(write).toHaveBeenCalledOnce()
    expect(String(write.mock.lastCall![0])).toContain('One of its errors: Error: a bug')
    const lost = (any as AggregateError).errors[0]
    for (const other of [new AggregateError([]), new AggregateError([lost], '', { cause: new Error('a bug') })]) {
      expect(closedRequestOf(other)).toBeUndefined()
    }
    const circle = new AggregateError([lost])
    circle.errors.push(circle)
    expect(closedRequestOf(circle)).toBeUndefined()
  })

  it('is dropped as an exception, when an `error` event has no listener', async () => {
    const lost = await whileVerifying({}, () => fetch(server.origin).catch((error: Error) => error))
    const { exit } = quiet()
    alone(() => listener('uncaughtException')(lost))
    expect(exit).not.toHaveBeenCalled()
  })

  it.each(['closed', 'failed'] as const)('is shown once with its scenario, when a request was %s before', async (answer) => {
    const unhandled = listener()
    const { write, exit } = quiet()
    const bug = new TypeError('data is undefined')
    const { unhandledErrors } = await countingUnhandled([], () =>
      whileVerifying({}, async () => {
        for (const name of ['pay--default', 'pay--default', 'pay--large', undefined]) {
          await whileVerifying({ choose: () => answer, ...(name ? { name } : {}) }, async () => {
            await outcome(fetch(server.origin))
            alone(() => unhandled(bug))
            // Somebody else listens, and says it.
            unhandled(new Error('heard by another listener'))
          })
        }
      }),
    )
    const said = 'atlas: a component left this error unhandled after a request was closed'
    expect(write.mock.calls).toEqual(
      ['pay--default', 'pay--large'].map((name) => [`${said}, in ${name}:\n${bug.stack}\n`]),
    )
    expect(unhandledErrors).toEqual(
      ['pay--default', 'pay--large'].map((scenario) => ({ scenario, error: bug.stack })),
    )
    expect(exit).not.toHaveBeenCalled()
  })

  it('is shown once for each place in the project it comes from, however the component was mounted', async () => {
    const unhandled = listener()
    const { write } = quiet()
    const failure = (component: string, mounted: string, toPath: (path: string) => string): Error => {
      const frames = [
        ...['parse', 'read', 'ask'].map((helper) => `${helper} (${toPath('/app/src/api.ts')}:1:1)`),
        `load (${toPath(`/app/src/${component}.ts`)}:1:1)`,
        `${mounted} (${toPath('/app/node_modules/@pyreon/runtime-dom/lib/index.js')}:1:1)`,
        `${mounted} (${toPath('/atlas/lib/index.js')}:1:1)`,
        `${mounted} (node:internal/timers:1:1)`,
      ]
      const stack = `Error: no data${frames.map((frame) => `\n    at ${frame}`).join('')}`
      return Object.assign(new Error('no data'), { stack })
    }
    // As under Bun, which does not say whose it is.
    const shownIn = async (folders: string[], toPath = (path: string) => path): Promise<(string | undefined)[]> => {
      write.mockClear()
      await countingUnhandled(folders, () =>
        whileVerifying({}, async () => {
          await outcome(fetch(server.origin))
          for (const [component, mounted] of [['Card', 'mount'], ['Card', 'hydrate'], ['List', 'mount']] as const) {
            alone(() => unhandled(failure(component, mounted, toPath)))
          }
        }),
      )

      return write.mock.calls.map(([text]) => /src.(Card|List)/.exec(String(text))?.[1])
    }
    expect(await shownIn(['/app'])).toEqual(['Card', 'List'])
    expect(await shownIn(['/elsewhere', '/app/src'])).toEqual(['Card', 'List'])
    // None of its frames is known as the project's: rather twice than not at all.
    expect(await shownIn(['/elsewhere'])).toEqual(['Card', 'Card', 'List'])

    const onWindows = (path: string): string => `C:${path.replaceAll('/', '\\')}`
    expect(await shownIn(['C:\\app'], onWindows)).toEqual(['Card', 'List'])
    expect(await shownIn(['C:\\app'], (path) => `C:${path}`)).toEqual(['Card', 'List'])
  })

  it.each(['unhandledRejection', 'uncaughtException'] as const)('ends the process with its own stack when it has another cause (%s)', (event) => {
    const heard = listener(event)
    const { write, exit } = quiet()
    const request = { headers: { authorization: 'secret' } }
    const cause = Object.assign(new Error('the reason'), { request })
    const bug = Object.assign(new Error('a bug', { cause }), { request })
    // Somebody else listens, and decides.
    heard(bug)
    expect(exit).not.toHaveBeenCalled()

    whileVerifying({ name: 'pay--default' }, () => alone(() => heard(bug)))
    expect(exit).toHaveBeenCalledOnce()
    expect(write.mock.calls).toEqual([
      [`atlas: nobody handled this error, so the run ends, in pay--default:\n${bug.stack}\nCaused by: ${cause.stack}\n`],
    ])

    // Not everything that is thrown is an error. Of an object, only its class is told.
    for (const thrown of ['Could not load', undefined, null, request]) alone(() => heard(thrown))
    const said = 'atlas: nobody handled this error, so the run ends:\n'
    expect(write.mock.calls.slice(1)).toEqual(
      ['Could not load', 'undefined', 'null', '[Object]'].map((text) => [`${said}${text}\n`]),
    )
  })

  it('ends a command that has printed its report, unless a closed request is all that caused it', async () => {
    const unhandled = listener()
    const { write, exit } = quiet()
    // As a timer of the component: it keeps the scope of its scenario.
    const { result: late } = await countingUnhandled([], async () =>
      whileVerifying({ name: 'pay--default' }, async () => {
        const lost = await fetch(server.origin).catch((error: Error) => error)
        return { lost, throws: AsyncLocalStorage.bind((error: unknown) => alone(() => unhandled(error))) }
      }),
    )
    // `atlas dev` goes on after its scan.
    late.throws(new Error('data is undefined'))
    expect(write).toHaveBeenCalledOnce()
    expect(exit).not.toHaveBeenCalled()

    endWithScan(true)
    late.throws(late.lost)
    late.throws(new Error('Could not load', { cause: late.lost }))
    expect(write).toHaveBeenCalledOnce()
    expect(exit).not.toHaveBeenCalled()
    late.throws(new Error('data is undefined'))
    expect(String(write.mock.lastCall![0])).toMatch(/nobody handled this error.*, in pay--default:\nError: data is undefined/)
    expect(exit).toHaveBeenCalledOnce()
  })

  it('goes to whoever listens for exceptions only', () => {
    const { exit } = quiet()
    const bug = new Error('a bug')
    const count = vi.spyOn(process, 'listenerCount')
    count.mockImplementation((event) => (event === 'uncaughtException' ? 2 : 1))
    expect(() => listener()(bug)).toThrow(bug)
    expect(exit).not.toHaveBeenCalled()
  })

  it('says what happened when the runtime left it out of the stack', () => {
    const { write } = quiet()
    const told = (error: unknown): string => {
      alone(() => listener()(error))
      return String(write.mock.lastCall![0]).split(':\n').slice(1).join(':\n').trimEnd()
    }
    // Bun has errors without a stack, and with one that starts at the first frame.
    const lost = Object.assign(new TypeError('Unable to connect'), { stack: undefined, headers: 'secret' })
    expect(told(lost)).toBe('TypeError: Unable to connect')
    const aborted = Object.assign(new Error('was aborted'), { name: 'AbortError', stack: 'fetch@[native code]' })
    expect(told(aborted)).toBe('AbortError: was aborted\nfetch@[native code]')
    expect(told({ message: 'no error of any class' })).toBe('Error: no error of any class')
    expect(told(Object.assign(new RangeError(), { stack: undefined }))).toBe('RangeError')

    // Node tries every address of a host, and says only here what it tried.
    const addresses = ['::1', '127.0.0.1'].map((address) => {
      const error = new Error(`connect ECONNREFUSED ${address}`)
      return Object.assign(error, { stack: `Error: ${error.message}` })
    })
    const all = Object.assign(new AggregateError(addresses), { stack: 'AggregateError [ECONNREFUSED]: ' })
    const failed = Object.assign(new TypeError('fetch failed', { cause: all }), { stack: 'TypeError: fetch failed' })
    expect(told(failed).split('\n')).toEqual([
      'TypeError: fetch failed',
      'Caused by: AggregateError [ECONNREFUSED]: ',
      'One of its errors: Error: connect ECONNREFUSED ::1',
      'One of its errors: Error: connect ECONNREFUSED 127.0.0.1',
    ])
  })

  it('tells the cause of an error right after it, each one once, and how many are left out', () => {
    const { write, exit } = quiet()
    const told = (error: unknown): string[] => {
      alone(() => listener()(error))
      return String(write.mock.lastCall![0]).trimEnd().split('\n').slice(1)
    }
    const plain = <T extends Error>(error: T): T =>
      Object.assign(error, { stack: `${error.name}: ${error.message}` })
    const refused = plain(new Error('refused'))
    const first = plain(new TypeError('first failed', { cause: refused }))
    const second = plain(new TypeError('second failed', { cause: plain(new Error('timed out')) }))
    const any = plain(new AggregateError([first, second, first], 'all failed'))
    // Each of them leads back to the first.
    refused.cause = any
    expect(told(any)).toEqual([
      'AggregateError: all failed',
      'One of its errors: TypeError: first failed',
      'Caused by: Error: refused',
      'One of its errors: TypeError: second failed',
      'Caused by: Error: timed out',
    ])

    const servers = Array.from({ length: 30 }, (_, index) => plain(new Error(`server ${index}`)))
    const lines = told(plain(new AggregateError(servers, 'all failed')))
    expect(lines).toHaveLength(21)
    expect(lines.slice(-2)).toEqual(['One of its errors: Error: server 18', '… and at least 11 more'])
    // Nothing is left out here, so nothing is said.
    expect(told(plain(new AggregateError(servers.slice(0, 19), 'all failed'))).at(-1)).toBe(
      'One of its errors: Error: server 18',
    )
    expect(exit).toHaveBeenCalledTimes(3)
  })

  it('is shown when the runtime does not say whose it is', async () => {
    const unhandled = listener()
    const { write: shown, exit } = quiet()
    let finish = (): void => {}
    let closed: Promise<string> | undefined
    const scope = whileVerifying({}, () => {
      closed = outcome(fetch(server.origin))
      return new Promise<void>((done) => {
        finish = done
      })
    })
    await closed
    alone(() => unhandled('Could not load'))
    const said = 'atlas: a component left this error unhandled after a request was closed:\n'
    expect(shown).toHaveBeenCalledWith(`${said}Could not load\n`)
    const bug = new Error('a bug')
    alone(() => unhandled(bug))
    expect(shown).toHaveBeenLastCalledWith(`${said}${bug.stack}\n`)
    finish()
    await scope
    // Bun tells only now, and the same failure is not shown twice.
    alone(() => unhandled(bug))
    expect(shown).toHaveBeenCalledTimes(2)
    expect(exit).not.toHaveBeenCalled()
    await new Promise((done) => setImmediate(done))
    alone(() => unhandled(bug))
    expect(exit).toHaveBeenCalledOnce()
  })
})
