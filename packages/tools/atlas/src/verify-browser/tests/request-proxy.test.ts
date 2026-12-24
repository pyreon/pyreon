/**
 * The proxy without a browser: what it reads out of a request or a tunnel, what
 * it passes on, and that a refused one reaches nobody. What Chromium does with
 * it is in `requests.test.ts`.
 */
import { execFile } from 'node:child_process'
import http from 'node:http'
import net from 'node:net'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import { promisify } from 'node:util'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { requestRule } from '../../verify/requests'
import { type CountingServer, countingServer } from '../../verify/tests/counting-server'
import { environmentProxy, type RequestProxy, startRequestProxy } from '../request-proxy'

let server: CountingServer
let proxy: RequestProxy
let judged: string[]
/** What `judge` says to everything. */
let verdict: ReturnType<RequestProxy['judge']>

async function start(env: Record<string, string> = {}): Promise<RequestProxy> {
  const started = await startRequestProxy(requestRule(undefined), env)
  started.judge = (method, url) => {
    judged.push(`${method} ${url.href}`)
    return verdict
  }

  return started
}

beforeAll(async () => {
  server = await countingServer()
})

beforeEach(async () => {
  judged = []
  verdict = 'open'
  proxy = await start()
})

afterEach(async () => {
  await proxy.close()
  server.hits.length = 0
})

afterAll(() => server.close())

const portOf = (at: RequestProxy): number => Number(new URL(at.launch.proxy!.server).port)

/** What Chromium sends when it was given the login of `at`. */
const loginOf = (at: RequestProxy): string => {
  const { username, password } = at.launch.proxy!

  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`
}

/** `method url` through the proxy, as a browser asks for an `http:` address. */
function ask(
  method: string,
  url: string,
  body = '',
  at = proxy,
  login = loginOf(at),
): Promise<{ status: number; type: string; body: string; lines: string[] }> {
  return new Promise((answered, lost) => {
    const headers = { 'x-mine': '1', 'proxy-connection': 'keep-alive', 'proxy-authorization': login }
    const request = http.request({ port: portOf(at), host: '127.0.0.1', method, path: url, headers, agent: false })
    request.on('response', (response) => {
      let text = ''
      const { rawHeaders } = response
      const lines = rawHeaders.flatMap((name, at) => (at % 2 === 0 ? [`${name}: ${rawHeaders[at + 1]}`] : []))
      response.on('data', (chunk) => (text += chunk))
      response.on('end', () =>
        answered({ status: response.statusCode!, type: response.headers['content-type']!, body: text, lines }),
      )
    })
    request.on('error', lost)
    request.end(body)
  })
}

/** Open a tunnel to `authority`, send `first`, and collect what comes back until it is quiet or closed. */
function tunnel(
  authority: string,
  first: string | Buffer,
  at = proxy,
  login = loginOf(at),
): Promise<string> {
  return new Promise((done) => {
    const socket = net.connect(portOf(at), '127.0.0.1')
    let heard = ''
    const end = (why: string): void => {
      socket.destroy()
      done(`${heard.split('\r\n')[0]}${why}`)
    }
    socket.write(
      `CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\nProxy-Authorization: ${login}\r\n\r\n`,
    )
    socket.once('data', (answer) => {
      if (!answer.toString().includes(' 200 ')) return end(answer.toString().split('\r\n')[0]!)
      socket.write(first)
      socket.on('data', (chunk) => {
        heard += chunk.toString('latin1')
        end('')
      })
    })
    socket.on('error', () => {})
    socket.on('close', () => end('closed'))
    setTimeout(() => end('silent'), 500)
  })
}

const handshake = (path: string): string =>
  `GET ${path} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`

/** A server that keeps the first bytes of each connection, and then does `answer`. */
async function rawServer(
  answer: (socket: net.Socket) => void,
): Promise<{ port: number; first: Buffer[]; close(): Promise<unknown> }> {
  const first: Buffer[] = []
  const listening = net.createServer((socket) => {
    socket.on('error', () => {})
    socket.once('data', (data: Buffer) => {
      first.push(data)
      answer(socket)
    })
  })
  await new Promise<void>((ready) => listening.listen(0, '127.0.0.1', ready))

  return {
    port: (listening.address() as net.AddressInfo).port,
    first,
    close: () => new Promise((closed) => listening.close(closed)),
  }
}

/** An answer in the words of a server: headers for its reader, and those of the connection to it. */
const answerWith = (...lines: string[]): string => `HTTP/1.1 200 OK\r\n${lines.join('\r\n')}\r\n\r\nok`

const TWICE = ['Content-Type: text/html', 'Set-Cookie: a=1; Path=/', 'Set-Cookie: b=2', 'Content-Length: 2']

const OF_THE_CONNECTION = [
  'Connection: X-Hop, close',
  'X-Hop: 1',
  'Keep-Alive: timeout=77',
  'Proxy-Connection: close',
  'Proxy-Authenticate: Basic',
  'TE: trailers',
  'Trailer: X-End',
  'Upgrade: h2c',
]

describe('an http: request', () => {
  it('is passed on as it is when it is open', async () => {
    const { status, type, body } = await ask('POST', `${server.origin}/save?x=1`, 'order')
    expect([status, type]).toEqual([200, 'text/html'])
    expect(body).toContain('counting')
    expect(judged).toEqual([`POST ${server.origin}/save?x=1`])
    expect(server.hits).toEqual(['POST /save?x=1'])
    expect(server.last()).toMatchObject({ body: 'order', headers: { 'x-mine': '1' } })
    expect(server.last().headers).not.toHaveProperty('proxy-connection')
    expect(server.last().headers).not.toHaveProperty('proxy-authorization')
  })

  it('ends without an answer when it is not, and reaches nobody', async () => {
    const connections = server.connections()
    verdict = 'refused'
    await expect(ask('POST', `${server.origin}/save`)).rejects.toThrow('socket hang up')
    verdict = 'held'
    const sent = ask('GET', `${server.origin}/items`).catch(() => 'closed')
    const waited = new Promise((done) => setTimeout(() => done('waiting'), 200))
    expect(await Promise.race([sent, waited])).toBe('waiting')
    expect(server.connections()).toBe(connections)
  })

  it('is answered with every header line of the server, also when a name repeats', async () => {
    const origin = await rawServer((socket) => socket.end(answerWith(...TWICE)))
    const { lines, body } = await ask('GET', `http://127.0.0.1:${origin.port}/`)
    await origin.close()
    expect(lines.slice(0, TWICE.length)).toEqual(TWICE)
    expect(body).toBe('ok')
  })

  it('is not answered with the headers of the connection to the server', async () => {
    const origin = await rawServer((socket) => socket.end(answerWith(...OF_THE_CONNECTION, ...TWICE)))
    const { lines } = await ask('GET', `http://127.0.0.1:${origin.port}/`)
    await origin.close()
    const own = lines.filter((line) => !line.startsWith('Date: '))
    expect(own, 'the last one is what the proxy says itself').toEqual([...TWICE, 'Connection: close'])
  })

  it('ends without an answer when its server is not there', async () => {
    await expect(ask('GET', 'http://127.0.0.1:1/')).rejects.toThrow('socket hang up')
  })
})

/** Bun has a `node:http` of its own, and `atlas` runs there as well. */
describe('under Bun', () => {
  /** What `steps` prints. In it, `ask(url, login)` gives the head of the answer, or nothing without one. */
  async function printed(steps: string): Promise<string> {
    const script = `
      import net from 'node:net'
      import { startRequestProxy } from ${JSON.stringify(join(import.meta.dirname, '../request-proxy.ts'))}
      const proxy = await startRequestProxy({ open: [] }, {})
      proxy.judge = () => 'open'
      const { server, username, password } = proxy.launch.proxy
      const ask = (url, login = username + ':' + password) => new Promise((done) => {
        let heard = ''
        const socket = net.connect(Number(new URL(server).port), '127.0.0.1')
        socket.on('data', (data) => { heard += data; if (heard.includes('\\r\\n\\r\\n')) socket.end() })
        socket.on('close', () => done(heard.split('\\r\\n\\r\\n')[0]))
        socket.write('GET ' + url + ' HTTP/1.1\\r\\nHost: x\\r\\nProxy-Authorization: Basic ' + btoa(login) + '\\r\\n\\r\\n')
      })
      ${steps}
      await proxy.close()
      process.exit(0)`
    const { stdout } = await promisify(execFile)('bun', ['-e', script], { timeout: 15_000 })

    return stdout.trim()
  }

  it('a server that is not there is no empty answer, and the password counts', async () => {
    const statuses = await printed(`
      const status = async (url, login) => (await ask(url, login)).split(' ')[1] ?? 'lost'
      console.log(await status('http://127.0.0.1:1/'), await status('${server.origin}/items'), await status('${server.origin}/items', 'a:b'))`)
    expect(statuses).toBe('lost 200 407')
    expect(server.hits).toEqual(['GET /items'])
  })

  it('an answer has the same headers', async () => {
    const origin = await rawServer((socket) => socket.end(answerWith(...OF_THE_CONNECTION, ...TWICE)))
    const head = await printed(`console.log(await ask('http://127.0.0.1:${origin.port}/'))`)
    await origin.close()
    const lines = head.split('\r\n').slice(1)
    expect(lines.slice(0, TWICE.length)).toEqual(TWICE)
    expect(lines.filter((line) => OF_THE_CONNECTION.includes(line))).toEqual([])
  })
})

describe('a tunnel', () => {
  const authority = (): string => new URL(server.origin).host

  it('is judged by the address its WebSocket names, and then passed on', async () => {
    expect(await tunnel(authority(), handshake('/live?x=1'))).toBe('HTTP/1.1 101 Switching Protocols')
    expect(judged).toEqual([`WebSocket ws://${authority()}/live?x=1`])
    expect(server.hits).toEqual(['WebSocket /live?x=1'])
  })

  it('is judged by its host when it is encrypted', async () => {
    verdict = 'refused'
    const hello = Buffer.from([0x16, 3, 1, 0, 1, 1])
    expect(await tunnel('api.example.com:443', hello)).toBe('closed')
    expect(await tunnel('api.example.com:8443', hello)).toBe('closed')
    expect(await tunnel('api.example.com:80', 'EHLO')).toBe('closed')
    expect(judged).toEqual([
      'CONNECT https://api.example.com/',
      'CONNECT https://api.example.com:8443/',
      'CONNECT http://api.example.com/',
    ])
  })

  it('reaches nobody when it is refused or held', async () => {
    const connections = server.connections()
    verdict = 'refused'
    expect(await tunnel(authority(), handshake('/live'))).toBe('closed')
    verdict = 'held'
    expect(await tunnel(authority(), handshake('/live'))).toBe('silent')
    expect(server.connections()).toBe(connections)
  })

  it('ends when its server is not there', async () => {
    expect(await tunnel('127.0.0.1:1', handshake('/live'))).toBe('closed')
  })

  it('loses nothing that its client sends without waiting for the answer', async () => {
    const socket = net.connect(portOf(proxy), '127.0.0.1')
    const heard = new Promise<string>((done) => {
      let text = ''
      socket.on('data', (chunk) => {
        text += chunk.toString('latin1')
        if (text.includes(' 101 ')) done(text.split('\r\n')[0]!)
      })
    })
    socket.write(
      `CONNECT ${authority()} HTTP/1.1\r\nHost: x\r\nProxy-Authorization: ${loginOf(proxy)}\r\n\r\n${handshake('/early')}`,
    )
    expect(await heard).toBe('HTTP/1.1 200 Connection established')
    socket.destroy()
    expect(judged).toEqual([`WebSocket ws://${authority()}/early`])
    expect(server.hits).toEqual(['WebSocket /early'])
  })
})

describe('another program on this machine', () => {
  const wrong = (): string[] => [
    '',
    'Basic',
    `Basic ${Buffer.from('atlas:atlas').toString('base64')}`,
    // One character off, and as long as the right one.
    `${loginOf(proxy).slice(0, -1)}${loginOf(proxy).endsWith('A') ? 'B' : 'A'}`,
    `${loginOf(proxy)}A`,
  ]

  it('is asked for a password and gets nothing else', async () => {
    const connections = server.connections()
    const { host } = new URL(server.origin)
    for (const login of wrong()) {
      const answer = await ask('POST', `${server.origin}/save`, 'order', proxy, login)
      expect(answer).toMatchObject({ status: 407, body: '' })
      expect(await tunnel(host, handshake('/live'), proxy, login)).toBe(
        'HTTP/1.1 407 Proxy Authentication Required',
      )
    }
    expect(judged).toEqual([])
    expect(server.connections()).toBe(connections)
  })

  it('cannot use the password of another run', async () => {
    const other = await start()
    const { status } = await ask('GET', `${server.origin}/items`, '', proxy, loginOf(other))
    await other.close()
    expect(status).toBe(407)
    expect(loginOf(other)).not.toBe(loginOf(proxy))
  })
})

describe('an address nobody can read', () => {
  it.each(['http://a b/', 'http://[::1/', 'http://a:99999/', 'http://%/'])('%s ends the request', async (url) => {
    // Written by hand: `http.request` would not send it.
    const socket = net.connect(portOf(proxy), '127.0.0.1')
    const closed = new Promise((done) => socket.on('close', () => done('closed')))
    socket.on('error', () => {})
    socket.resume()
    socket.write(
      `GET ${url} HTTP/1.1\r\nHost: x\r\nProxy-Authorization: ${loginOf(proxy)}\r\n\r\n`,
    )
    expect(await closed).toBe('closed')
    expect(judged).toEqual([])
  })

  it.each(['[::1:443', 'a:99999', '%:443'])('%s ends the tunnel', async (authority) => {
    expect(await tunnel(authority, Buffer.from([0x16, 3, 1]))).toBe('closed')
    expect(await tunnel(authority, handshake('/live'))).toBe('closed')
    expect(judged).toEqual([])
  })

  it('and the proxy goes on', async () => {
    await tunnel('a:99999', handshake('/live'))
    expect((await ask('GET', `${server.origin}/items`)).status).toBe(200)
  })
})

describe('before there is a judge', () => {
  it('nothing gets out', async () => {
    const early = await startRequestProxy(requestRule(undefined), {})
    await expect(ask('GET', `${server.origin}/early`, '', early)).rejects.toThrow('socket hang up')
    await early.close()
    expect(server.hits).toEqual([])
  })

  it('and with every request allowed there is no proxy', async () => {
    const none = await startRequestProxy(requestRule(true))
    expect(none.launch).toEqual({})
    expect(none.judge('POST', new URL(server.origin))).toBe('open')
    await none.close()
  })
})

describe('the proxy of the environment', () => {
  it('carries what is open', async () => {
    const asked: string[] = []
    const upstream = http.createServer((request, response) => {
      asked.push(`${request.method} ${request.url} ${request.headers['proxy-authorization']}`)
      response.end('from upstream')
    })
    const tunnels: Duplex[] = []
    upstream.on('connect', (request, socket) => {
      tunnels.push(socket)
      asked.push(`CONNECT ${request.url} ${request.headers['proxy-authorization']}`)
      if (request.url!.startsWith('denied')) {
        socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
        return
      }
      // In two parts, as a slow network delivers it.
      socket.write('HTTP/1.1 200 OK\r\nVia: corp')
      setTimeout(() => socket.write('\r\n\r\n'), 30)
      socket.once('data', (first: Buffer) => socket.write(`heard ${first}\r\n`))
    })
    await new Promise<void>((ready) => upstream.listen(0, '127.0.0.1', ready))
    const { port } = upstream.address() as net.AddressInfo
    // The second `%` is one somebody forgot to encode.
    const address = `http://me:p%40s%s@127.0.0.1:${port}`
    const chained = await start({ HTTP_PROXY: address, HTTPS_PROXY: address })
    try {
      const { body } = await ask('GET', 'http://api.example.com/items?x=1', '', chained)
      expect(body).toBe('from upstream')
      const hello = Buffer.concat([Buffer.from([0x16]), Buffer.from('hello')])
      expect(await tunnel('api.example.com:443', hello, chained)).toBe('heard \u0016hello')
      expect(await tunnel('denied.example.com:443', hello, chained)).toBe('closed')
      expect(await tunnel('[2001:db8::7]:443', hello, chained)).toBe('heard \u0016hello')
    } finally {
      await chained.close()
      upstream.closeAllConnections()
      for (const socket of tunnels) socket.destroy()
      await new Promise((closed) => upstream.close(closed))
    }
    const login = `Basic ${Buffer.from('me:p@s%s').toString('base64')}`
    expect(asked).toEqual([
      `GET http://api.example.com/items?x=1 ${login}`,
      `CONNECT api.example.com:443 ${login}`,
      `CONNECT denied.example.com:443 ${login}`,
      `CONNECT [2001:db8::7]:443 ${login}`,
    ])
  })

  it('hands over what the server says together with the answer of the proxy', async () => {
    const upstream = await rawServer((socket) => socket.end('HTTP/1.1 200 OK\r\n\r\nwelcome'))
    const chained = await start({ HTTPS_PROXY: `http://127.0.0.1:${upstream.port}` })
    const hello = Buffer.from([0x16, 3, 1])
    expect(await tunnel('api.example.com:443', hello, chained)).toBe('welcome')
    await chained.close()
    await upstream.close()
  })

  it('is spoken to encrypted when its address says `https:`', async () => {
    const upstream = await rawServer((socket) => socket.destroy())
    const address = `https://127.0.0.1:${upstream.port}`
    const chained = await start({ HTTP_PROXY: address, HTTPS_PROXY: address })
    // It hangs up on the handshake, so nothing else, the request above all, was sent to it.
    await expect(ask('GET', 'http://api.example.com/items', '', chained)).rejects.toThrow('socket hang up')
    expect(await tunnel('api.example.com:443', Buffer.from([0x16, 3, 1]), chained)).toBe('closed')
    await chained.close()
    await upstream.close()
    // The first byte of a TLS handshake.
    expect(upstream.first.map((data) => data[0])).toEqual([0x16, 0x16])
    expect(Buffer.concat(upstream.first).toString('latin1')).not.toMatch(/items|CONNECT/)
  })

  it.each([
    ['http://api.example.com/', { HTTP_PROXY: 'http://corp:3128' }, 'corp:3128'],
    ['https://api.example.com/', { HTTP_PROXY: 'http://corp:3128' }, undefined],
    ['https://api.example.com/', { https_proxy: 'corp:3128' }, 'corp:3128'],
    ['ws://api.example.com/', { ALL_PROXY: 'http://corp:3128' }, 'corp:3128'],
    ['https://api.example.com/', { ALL_PROXY: 'socks5://corp:1080' }, undefined],
    ['https://api.example.com/', { HTTPS_PROXY: 'not a proxy' }, undefined],
    ['http://localhost:3000/', { HTTP_PROXY: 'http://corp:3128' }, undefined],
    ['http://127.0.0.1:3000/', { HTTP_PROXY: 'http://corp:3128' }, undefined],
    ['http://[::1]:3000/', { HTTP_PROXY: 'http://corp:3128' }, undefined],
    ['http://api.example.com/', { HTTP_PROXY: 'http://corp:3128', NO_PROXY: '*' }, undefined],
    ['http://api.example.com/', { HTTP_PROXY: 'http://corp:3128', NO_PROXY: 'x.org, .example.com' }, undefined],
    ['http://api.example.com/', { HTTP_PROXY: 'http://corp:3128', no_proxy: 'api.example.com:80' }, undefined],
    ['http://api.example.com/', { HTTP_PROXY: 'http://corp:3128', NO_PROXY: 'API.Example.com' }, undefined],
    ['http://myexample.com/', { HTTP_PROXY: 'http://corp:3128', NO_PROXY: 'example.com' }, 'corp:3128'],
  ])('%s with %j', (url, env, host) => {
    expect(environmentProxy(new URL(url), env)?.host).toBe(host)
  })
})
