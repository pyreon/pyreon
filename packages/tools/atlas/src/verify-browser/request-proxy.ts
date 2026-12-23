/**
 * The proxy Chromium sends everything through while `atlas verify-browser`
 * drives components: the one place below all of a browser's own ways out.
 *
 * Playwright's interception (`./request-guard`) sees most requests before they
 * are sent, and can fail them in a way a component understands. It is never
 * asked about some: the next address of a redirect, a WebSocket inside a worker,
 * a beacon of a page that is going away. Those arrive here, are judged by the
 * same rule and are reported like the others. What the rule opens is passed on,
 * through the proxy of the environment where there is one.
 *
 * It reads a tunnel's first bytes before it connects anywhere: a WebSocket says
 * its address there. Encrypted traffic does not, so there the host decides.
 *
 * It listens where every program of this machine can reach it, so it asks for a
 * password that only this run's Chromium has.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { unescape as percentDecoded } from 'node:querystring'
import type { Duplex } from 'node:stream'
import type { RequestRule } from '../verify/requests'

/** Judges a request that got here, and remembers it if it is not to be sent. */
export type Judge = (method: string, url: URL) => 'open' | 'held' | 'refused'

export interface RequestProxy {
  /** For `chromium.launch`. */
  launch: {
    proxy?: { server: string; bypass: string; username: string; password: string }
    args?: string[]
  }
  /** Everything is refused until a judge is there. */
  judge: Judge
  close(): Promise<void>
}

type Environment = Readonly<Record<string, string | undefined>>

/** With every request allowed there is nothing to judge, and Chromium goes its own way. */
export async function startRequestProxy(
  rule: RequestRule,
  env: Environment = process.env,
): Promise<RequestProxy> {
  if (rule.open === true) return { launch: {}, judge: () => 'open', close: async () => {} }

  const login = { username: randomSecret(), password: randomSecret() }
  const isOurs = sameSecret(basicAuth(login))
  const sockets = new Set<Duplex>()
  const server = http.createServer((request, response) => {
    if (!isOurs(request)) return void response.writeHead(407, ASK_FOR_LOGIN).end()
    const url = httpAddress(request.url)
    if (!url) return void request.socket.destroy()
    const answer = proxy.judge(request.method ?? 'GET', url)
    if (answer === 'refused') request.socket.destroy()
    if (answer === 'open') forward(request, response, url, environmentProxy(url, env))
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  server.on('connect', (request, socket, early) => {
    socket.on('error', () => {})
    if (!isOurs(request)) return void socket.end(LOGIN_NEEDED)
    if (early.length > 0) socket.unshift(early)
    socket.write('HTTP/1.1 200 Connection established\r\n\r\n')
    socket.once('data', (first: Buffer) => {
      socket.pause()
      const url = tunnelTarget(request.url ?? '', first)
      if (!url) return void socket.destroy()
      const answer = proxy.judge(url.protocol === 'ws:' ? 'WebSocket' : 'CONNECT', url)
      if (answer === 'refused') socket.destroy()
      if (answer === 'open') tunnel(socket, first, url, environmentProxy(url, env))
    })
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  // A run that fails before it can close this must still end.
  server.unref()
  const { port } = server.address() as net.AddressInfo

  const proxy: RequestProxy = {
    launch: {
      // Without this entry Chromium never asks a proxy for `localhost`.
      proxy: { server: `http://127.0.0.1:${port}`, bypass: '<-loopback>', ...login },
      // WebRTC is UDP, which no HTTP proxy carries.
      args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
    },
    judge: () => 'refused',
    close: async () => {
      for (const socket of sockets) socket.destroy()
      await new Promise((closed) => server.close(closed))
    },
  }

  return proxy
}

const ASK_FOR_LOGIN = { 'proxy-authenticate': 'Basic realm="atlas"' }

const LOGIN_NEEDED = `HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: ${ASK_FOR_LOGIN['proxy-authenticate']}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`

const randomSecret = (): string => randomBytes(24).toString('base64url')

function basicAuth({ username, password }: { username: string; password: string }): string {
  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`
}

/** Compared in constant time, so its duration tells nothing about the secret. */
function sameSecret(secret: string): (request: http.IncomingMessage) => boolean {
  const expected = Buffer.from(secret)

  return ({ headers }) => {
    const given = Buffer.from(headers['proxy-authorization'] ?? '')
    return given.length === expected.length && timingSafeEqual(given, expected)
  }
}

/** What a proxy is asked for: a whole `http:` address. Anything else is not from a browser. */
function httpAddress(text = ''): URL | undefined {
  return /^http:\/\//i.test(text) && URL.canParse(text) ? new URL(text) : undefined
}

/** `api.example.com:443` and what is sent there first: TLS, or the handshake of a WebSocket. */
function tunnelTarget(authority: string, first: Buffer): URL | undefined {
  const isEncrypted = first[0] === 0x16
  const path = isEncrypted ? undefined : /^GET (\/\S*) HTTP/.exec(first.toString('latin1'))?.[1]
  const scheme = isEncrypted ? 'https' : path ? 'ws' : 'http'
  const address = `${scheme}://${authority}${path ?? '/'}`

  return URL.canParse(address) ? new URL(address) : undefined
}

function forward(
  request: http.IncomingMessage,
  response: http.ServerResponse,
  url: URL,
  via: URL | undefined,
): void {
  // Between Chromium and this proxy, the login above all.
  const { 'proxy-connection': _hop, 'proxy-authorization': _login, ...headers } = request.headers
  const sent = (via?.protocol === 'https:' ? https : http).request({
    ...hostOf(via ?? url),
    method: request.method,
    path: via ? url.href : `${url.pathname}${url.search}`,
    headers: { ...headers, ...credentials(via) },
  })
  sent.on('response', (answer) => {
    response.statusCode = answer.statusCode ?? 502
    response.statusMessage = answer.statusMessage ?? ''
    for (const [name, value] of headersToPassOn(answer)) response.appendHeader(name, value)
    // An event stream has nothing else to send for a while.
    response.flushHeaders()
    answer.pipe(response)
    answer.on('error', () => request.socket.destroy())
  })
  // Not `response.destroy()`: before its first line, Bun would send an empty 200.
  sent.on('error', () => request.socket.destroy())
  response.on('close', () => sent.destroy())
  request.pipe(sent)
}

/** What a server says about the connection to it. Chromium has another one, to this proxy. */
const OF_ONE_CONNECTION = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]

/** Every other header line as the server sent it: two cookies stay two `set-cookie` headers. */
function headersToPassOn({ headers, rawHeaders }: http.IncomingMessage): [name: string, value: string][] {
  const named = (headers.connection ?? '').toLowerCase().split(',').map((name) => name.trim())
  const left = new Set([...OF_ONE_CONNECTION, ...named])

  return rawHeaders.flatMap((name, at): [string, string][] =>
    at % 2 === 0 && !left.has(name.toLowerCase()) ? [[name, rawHeaders[at + 1]!]] : [],
  )
}

function tunnel(socket: Duplex, first: Buffer, url: URL, via: URL | undefined): void {
  const join = (server: Duplex): void => {
    server.on('error', () => socket.destroy())
    server.on('close', () => socket.destroy())
    socket.on('close', () => server.destroy())
    server.write(first)
    server.pipe(socket)
    socket.pipe(server)
  }
  if (!via) return join(net.connect(hostOf(url)))

  const authority = `${url.hostname}:${hostOf(url).port}`
  const asked = (via.protocol === 'https:' ? https : http).request({
    ...hostOf(via),
    method: 'CONNECT',
    path: authority,
    headers: { host: authority, ...credentials(via) },
  })
  asked.on('connect', (answer, server: Duplex, early: Buffer) => {
    if (early.length > 0) server.unshift(early)
    if (answer.statusCode === 200) return join(server)
    server.destroy()
    socket.destroy()
  })
  asked.on('error', () => socket.destroy())
  socket.on('close', () => asked.destroy())
  asked.end()
}

const isSecure = ({ protocol }: URL): boolean => protocol === 'https:' || protocol === 'wss:'

function hostOf(url: URL): { host: string; port: number } {
  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port || (isSecure(url) ? 443 : 80)),
  }
}

function credentials(via: URL | undefined): Record<string, string> {
  if (!via?.username) return {}
  // Unlike `decodeURIComponent` it accepts a `%` that somebody forgot to encode.
  const login = { username: percentDecoded(via.username), password: percentDecoded(via.password) }

  return { 'proxy-authorization': basicAuth(login) }
}

/** The proxy this machine reaches `url` through. Never for this machine itself. */
export function environmentProxy(url: URL, env: Environment): URL | undefined {
  const read = (name: string): string | undefined => env[name.toLowerCase()] || env[name]
  const { host, port } = hostOf(url)
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return undefined
  if (host.startsWith('127.')) return undefined
  const direct = (read('NO_PROXY') ?? '').toLowerCase().split(',').map((entry) => entry.trim())
  const isDirect = direct.some((entry) => {
    const name = entry.replace(/^\*?\./, '')
    return entry === '*' || [host, `${host}:${port}`].some((at) => at === name || at.endsWith(`.${name}`))
  })
  const value = read(isSecure(url) ? 'HTTPS_PROXY' : 'HTTP_PROXY') ?? read('ALL_PROXY')
  if (!value || isDirect) return undefined
  const proxy = value.includes('://') ? value : `http://${value}`

  // Not a SOCKS proxy, which needs another protocol.
  return /^https?:/i.test(proxy) && URL.canParse(proxy) ? new URL(proxy) : undefined
}
