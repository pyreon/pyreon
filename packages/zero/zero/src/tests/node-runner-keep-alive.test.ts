// @vitest-environment node
/**
 * The generated NODE runner over one raw socket: after a request, the next one
 * on the same connection is answered, or the runner said `connection: close`
 * and closed. A connection that stays open and never answers is neither.
 *
 * The body decides. While a handler leaves it unread node keeps the socket
 * paused, so a request behind it is never seen; a body that has arrived in
 * full blocks nothing, read or not.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { nodeAdapter } from '../adapters/node'
import { startRunner, which } from './runner-harness'

const TMP = join(import.meta.dirname, '..', '..', '.test-node-runner-keep-alive')
const node = which('node')

const ENTRY = (lib: string): string => `import { createServer } from '${lib}/server.js'
import { webVitalsEndpoint } from '${lib}/web-vitals.js'

// Through the real createServer: an endpoint with a body limit.
const app = createServer({ routes: [], middleware: [webVitalsEndpoint('/vitals', () => {})] })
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
  /** The first answer's `Connection` header. */
  connection: string | undefined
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
    // To the end, even past the answer: a client that means to reuse the
    // connection finishes its request first.
    for (const part of first) {
      if (closed) break
      socket.write(part)
      await new Promise((r) => setTimeout(r, 10))
    }
    await until(() => received.includes('\r\n\r\n') || closed)
    const [answer] = received.split('\r\n\r\n')
    // Let the connection settle: a close follows the answer.
    await until(() => closed, 100)
    const before = received.length
    if (!closed) socket.write(head('GET', '/next'))
    const answered = (): boolean => received.slice(before).includes('next answer')
    await until(() => answered() || closed)

    return {
      status: Number(/^HTTP\/1\.1 (\d+)/.exec(answer as string)?.[1]),
      connection: /^connection: (.*)$/im.exec(answer as string)?.[1]?.trim(),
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
  ])('%s keeps the connection', async (_name, status, first) => {
    expect(await exchange(first)).toEqual({ status, connection: 'keep-alive', second: 'answered' })
  })

  it.each([
    ['a chunked body refused at the limit', 413, chunked('/vitals', 6)],
    ['a body refused for its declared length', 413, sized('/vitals', 200 * 1024)],
    ['a refusal that does not read the body', 401, sized('/refuse', 200 * 1024)],
    ['a handler that fails before reading the body', 500, sized('/throw', 200 * 1024)],
  ])('%s ends it', async (_name, status, first) => {
    expect(await exchange(first)).toEqual({ status, connection: 'close', second: 'closed' })
  })
})
