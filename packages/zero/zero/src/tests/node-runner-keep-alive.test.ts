// @vitest-environment node
/**
 * The generated NODE runner when it answers before the request body has
 * arrived (a refusal, a body over its limit, a handler that fails). The rest
 * of the body is read and dropped:
 *
 * - the client gets the whole answer, at once, also on a connection that ends
 *   with it;
 * - the next request on the connection is answered;
 * - a client that goes on sending is cut off after 2 s.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { nodeAdapter } from '../adapters/node'
import { raw, startRunner, which } from './runner-harness'

const TMP = join(import.meta.dirname, '..', '..', '.test-node-runner-keep-alive')
const node = which('node')

const ENTRY = (lib: string): string => `import { createServer } from '${lib}/server.js'
import { webVitalsEndpoint } from '${lib}/web-vitals.js'

// Through the real createServer: an endpoint with a body limit.
const app = createServer({ routes: [], middleware: [webVitalsEndpoint('/vitals', () => {})] })
let upload = 'none'
export default async (request) => {
  const { pathname } = new URL(request.url)
  if (pathname === '/vitals') return app(request)
  if (pathname === '/refuse') return new Response('refused', { status: 401 })
  if (pathname === '/refuse-later') {
    await new Promise((r) => setTimeout(r, 200))
    return new Response('refused', { status: 401 })
  }
  if (pathname === '/throw') throw new Error('handler failed')
  if (pathname === '/read') return new Response('read ' + (await request.arrayBuffer()).byteLength)
  if (pathname === '/upload') {
    upload = 'reading'
    upload = await request.arrayBuffer().then(() => 'read', () => 'read failed')
    if (request.signal.aborted) upload += ', signal aborted'
  }
  if (pathname === '/upload-state') return new Response(upload)
  return new Response('next answer')
}
`

const KIB = 'x'.repeat(1024)
const head = (method: string, path: string, headers = ''): string => `${method} ${path} HTTP/1.1\r\nHost: x\r\n${headers}\r\n`
/** A request with a declared length, in one write. */
const sized = (path: string, bytes: number, method = 'POST'): string[] => [
  head(method, path, `Content-Length: ${bytes}\r\n`) + 'x'.repeat(bytes),
]
/** A chunked POST, one write per KiB. */
const chunked = (path: string, kib: number): string[] => [
  head('POST', path, 'Transfer-Encoding: chunked\r\n'),
  ...Array.from({ length: kib }, () => `400\r\n${KIB}\r\n`),
  '0\r\n\r\n',
]

let port = 0
let stop: (() => Promise<void>) | undefined

interface Exchange {
  status: number
  /** What became of a second request on the same connection. */
  second: 'answered' | 'closed' | 'nothing for 3 s'
}

/** Send `first`, wait for its answer, then send a GET on the same connection. */
async function exchange(first: string[]): Promise<Exchange> {
  const socket = connect(port, '127.0.0.1')
  let received = ''
  let closed = false
  socket.setNoDelay(true)
  socket.on('data', (data) => (received += data.toString('latin1')))
  // Writing to a connection the runner closed is an error here, not in the test.
  socket.on('error', () => {})
  socket.on('close', () => (closed = true))
  const until = async (done: () => boolean, ms = 3000): Promise<boolean> => {
    const deadline = Date.now() + ms
    while (!done() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5))

    return done()
  }
  try {
    // To the end, even past the answer: a client that reuses the connection
    // finishes its request first.
    for (const part of first) {
      if (closed) break
      socket.write(part)
      await new Promise((r) => setTimeout(r, 10))
    }
    await until(() => received.includes('\r\n\r\n') || closed)
    const [answer] = received.split('\r\n\r\n')
    // Long enough for a close that follows the answer.
    await until(() => closed, 50)
    const before = received.length
    if (!closed) socket.write(head('GET', '/next'))
    const answered = (): boolean => received.slice(before).includes('next answer')
    await until(() => answered() || closed)

    return {
      status: Number(/^HTTP\/1\.1 (\d+)/.exec(answer as string)?.[1]),
      second: answered() ? 'answered' : closed ? 'closed' : 'nothing for 3 s',
    }
  } finally {
    socket.destroy()
  }
}

beforeAll(async () => {
  if (node === null) return
  await rm(TMP, { recursive: true, force: true })
  const client = join(TMP, 'client-src')
  const server = join(TMP, 'server-src')
  await mkdir(client, { recursive: true })
  await mkdir(server, { recursive: true })
  await writeFile(join(client, 'index.html'), '<html></html>')
  const lib = pathToFileURL(join(import.meta.dirname, '..', '..', 'lib')).href
  await writeFile(join(server, 'entry-server.js'), ENTRY(lib))
  const outDir = join(TMP, 'out')
  await nodeAdapter().build({
    kind: 'ssr',
    serverEntry: join(server, 'entry-server.js'),
    clientOutDir: client,
    outDir,
    config: {},
  })
  const runner = await startRunner(node, [join(outDir, 'index.js')])
  port = runner.port
  stop = runner.stop
}, 20000)

afterAll(async () => {
  await stop?.()
  await rm(TMP, { recursive: true, force: true })
})

describe.skipIf(node === null)('node runner: two requests on one connection', () => {
  it.each([
    ['a GET', 200, [head('GET', '/')]],
    ['a GET with a body', 200, sized('/', 100, 'GET')],
    ['a DELETE without a body', 200, [head('DELETE', '/')]],
    ['a POST with an empty body nobody read', 401, sized('/refuse', 0)],
    ['a POST read to its end', 200, sized('/read', 200 * 1024)],
    ['a chunked POST read to its end', 200, chunked('/read', 6)],
    ['a body under the limit', 400, sized('/vitals', 1024)],
    ['a body nobody read that has arrived in full', 401, sized('/refuse-later', 1024)],
    ['a chunked body refused at the limit', 413, chunked('/vitals', 6)],
    ['a body refused for its declared length', 413, sized('/vitals', 200 * 1024)],
    ['a refusal that does not read the body', 401, sized('/refuse', 200 * 1024)],
    ['a handler that fails before reading the body', 500, sized('/throw', 200 * 1024)],
  ])('%s', async (_name, status, first) => {
    expect(await exchange(first)).toEqual({ status, second: 'answered' })
  })
})

describe.skipIf(node === null)('node runner: an answer before the end of the body', () => {
  /** A POST on a connection that ends with the answer. */
  const upload = (path: string, bytes: number): Promise<string> =>
    new Promise((resolve) => {
      const req = httpRequest(
        { host: '127.0.0.1', port, path, method: 'POST', agent: false, headers: { 'Content-Length': bytes } },
        (res) => {
          let body = ''
          res.on('data', (data) => (body += String(data)))
          res.on('error', (err: NodeJS.ErrnoException) => resolve(`answer cut: ${err.code}`))
          res.on('end', () => resolve(`${res.statusCode} ${body}`))
        },
      )
      req.on('error', (err: NodeJS.ErrnoException) => resolve(`no answer: ${err.code}`))
      req.end(Buffer.alloc(bytes, 120))
    })

  it('reaches a client that is still sending when the connection ends with it', async () => {
    const answers = new Map<string, number>()
    for (let n = 0; n < 60; n++) {
      const answer = await upload('/refuse', 8 * 1024 * 1024)
      answers.set(answer, (answers.get(answer) ?? 0) + 1)
    }
    expect(answers).toEqual(new Map([['401 refused', 60]]))
  }, 30_000)

  it('a client that leaves during its upload ends the read in the handler', async () => {
    const state = async (wanted: (state: string) => boolean): Promise<string> => {
      const deadline = Date.now() + 3000
      let last = ''
      do last = (await raw(port, '/upload-state')).body.toString()
      while (!wanted(last) && Date.now() < deadline)

      return last
    }
    const socket = connect(port, '127.0.0.1')
    socket.on('error', () => {})
    socket.write(head('POST', '/upload', 'Content-Length: 100000\r\n') + KIB)
    expect(await state((now) => now === 'reading')).toBe('reading')
    socket.destroy()
    expect(await state((now) => now !== 'reading')).toBe('read failed, signal aborted')
  })

  it.each([
    ['a kept connection', ''],
    ['a connection that ends with the answer', 'Connection: close\r\n'],
  ])('is there at once, and a client that never stops sending is cut off: %s', async (_name, header) => {
    // Half-open: the end of our side does not end the client's.
    const socket = connect({ port, host: '127.0.0.1', allowHalfOpen: true })
    const started = performance.now()
    const at = { answer: 0, closed: 0 }
    let received = ''
    socket.on('error', () => {})
    socket.on('data', (data) => {
      received += data.toString('latin1')
      // The last chunk of the answer, so the client has all of it.
      if (at.answer === 0 && received.endsWith('0\r\n\r\n')) at.answer = performance.now() - started
    })
    socket.write(head('POST', '/refuse', `${header}Content-Length: 1000000000000\r\n`))
    const sending = setInterval(() => socket.write(KIB), 10)
    await new Promise<void>((resolve) => {
      socket.on('close', () => resolve())
      setTimeout(resolve, 6000)
    })
    at.closed = performance.now() - started
    clearInterval(sending)
    socket.destroy()
    expect(received).toContain('401 Unauthorized')
    expect(at.answer).toBeGreaterThan(0)
    expect(at.answer).toBeLessThan(1500)
    expect(at.closed).toBeGreaterThan(1900)
    expect(at.closed).toBeLessThan(4000)
  }, 10_000)
})
