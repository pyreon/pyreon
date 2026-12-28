// @vitest-environment node
/**
 * The generated NODE runner when its answer goes out before the request body
 * has arrived.
 *
 * - The client gets the whole answer, at once, also on a connection that ends
 *   with it.
 * - A body somebody still reads (a 202 with the work in the background) is
 *   left alone, however long it takes.
 * - A body nobody reads (a refusal, a body over its limit, a handler that
 *   fails) is read and dropped, so the next request on the connection is
 *   answered. After an answer below 400 a handler has 1 s to start reading; a
 *   client that goes on sending a body nobody reads is cut off 2 s later.
 * - A body that was passed on (`request.clone()`, a `fetch`) and that nothing
 *   reads is dropped when node would close the connection because nothing moves
 *   on it (5 s, on newer versions 6 s).
 *
 * It rests on how `node:http` ends a connection. It runs on the `node` on the
 * PATH, and also on the binary `PYREON_OLDEST_NODE` names, if it is set.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { Agent, request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { nodeAdapter } from '../adapters/node'
import { raw, startRunner, which } from './runner-harness'

const TMP = join(import.meta.dirname, '..', '..', '.test-node-runner-keep-alive')
const OUT = join(TMP, 'out')
const nodes = [...new Set([which('node'), process.env.PYREON_OLDEST_NODE])].filter((bin) => typeof bin === 'string' && bin !== '')

const ENTRY = (lib: string): string => `import { subscribe } from 'node:diagnostics_channel'
import { createServer as createSocketServer } from 'node:net'
import { createServer } from '${lib}/server.js'
import { webVitalsEndpoint } from '${lib}/web-vitals.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const refused = () => new Response('refused', { status: 401 })

// Through the real createServer: a middleware that refuses, an endpoint with a body limit.
const app = createServer({
  routes: [],
  middleware: [({ path }) => (path === '/app-refuse' ? refused() : undefined), webVitalsEndpoint('/vitals', () => {})],
})

// What the last reader of a body got.
let reader = 'none'
const readAll = async (request) => {
  reader = 'reading'
  reader = await request.arrayBuffer().then((b) => 'read ' + b.byteLength, () => 'read failed')
}
// One chunk every 100 ms: the end of the body waits in the runner's buffers.
const readSlowly = async (request) => {
  let bytes = 0
  reader = 'reading'
  try {
    for await (const chunk of request.body) {
      bytes += chunk.byteLength
      await sleep(100)
    }
    reader = 'read ' + bytes
  } catch {
    reader = 'read failed'
  }
}
// The connection of the request that started last.
let socket
subscribe('http.server.request.start', (message) => (socket = message.socket))

// Another server: it answers at the first bytes of a request and reads no more.
const other = createSocketServer((connection) => {
  connection.on('error', () => {})
  connection.once('data', () => {
    connection.pause()
    connection.write('HTTP/1.1 200 OK\\r\\nContent-Length: 5\\r\\n\\r\\nearly')
  })
})
await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve))
// What became of the bodies that were passed on.
const kept = {}
const outcome = (body) => new Response(body).arrayBuffer().then((b) => 'read ' + b.byteLength, (err) => 'failed: ' + err.message)

const handlers = {
  '/vitals': app,
  '/app-refuse': app,
  '/refuse': refused,
  '/refuse-later': () => sleep(200).then(refused),
  '/throw': () => { throw new Error('handler failed') },
  // Node does not send a header value with a control character.
  '/bad-head': () => new Response('page', { headers: { 'x-note': 'a\\u0001b' } }),
  '/read': async (request) => new Response('read ' + (await request.arrayBuffer()).byteLength),
  '/echo': (request) => new Response(request.body),
  '/upload': (request) => readAll(request).then(() => new Response(null)),
  '/background': (request) => {
    void readAll(request)
    return new Response(null, { status: 202 })
  },
  '/background-soon': (request) => {
    void sleep(500).then(() => readAll(request))
    return new Response(null, { status: 202 })
  },
  '/background-refuse': (request) => {
    void readAll(request)
    return refused()
  },
  '/background-slow': (request) => {
    void readSlowly(request)
    return new Response(null, { status: 202 })
  },
  // An answer that fills the connection, so its end is out only when the client reads.
  '/background-long-answer': (request) => {
    void readAll(request)
    const connection = socket
    const pull = async (answer) => {
      await new Promise(setImmediate)
      if (connection.writableLength > 0) await sleep(20)
      if (connection.writableLength > 0) answer.close()
      else answer.enqueue(new Uint8Array(16 * 1024))
    }
    return new Response(new ReadableStream({ pull }, { highWaterMark: 0 }), { status: 202 })
  },
  '/unread': () => new Response(null, { status: 202 }),
  '/give-up': (request) => {
    void request.body.cancel()
    return new Response(null, { status: 202 })
  },
  '/release': async (request) => {
    const body = request.body.getReader()
    await body.read()
    body.releaseLock()
    return refused()
  },
  '/release-later': (request) => {
    const body = request.body.getReader()
    void body.read().then(() => sleep(1200)).then(() => body.releaseLock())
    return new Response(null, { status: 202 })
  },
  '/clone': (request) => {
    kept.clone = request.clone().body
    return new Response(null, { status: 202 })
  },
  '/clone-refuse': (request) => {
    request.clone()
    return refused()
  },
  '/new-request': (request) => {
    new Request(request)
    return new Response(null, { status: 202 })
  },
  '/fetch': (request) => fetch('http://127.0.0.1:' + other.address().port, { method: 'POST', body: request.body, duplex: 'half' })
    .then(async (answer) => new Response(await answer.text())),
  '/first-chunk': async (request) => {
    kept.reader = request.body.getReader()
    await kept.reader.read()
    return new Response(null, { status: 202 })
  },
  '/pause': (request) => {
    kept.paused = 'reading'
    const pausing = async () => {
      const reader = request.body.getReader()
      let bytes = (await reader.read()).value.byteLength
      await sleep(3000)
      for (let next = await reader.read(); !next.done; next = await reader.read()) bytes += next.value.byteLength
      return 'read ' + bytes
    }
    void pausing().catch((err) => 'failed: ' + err.message).then((text) => (kept.paused = text))
    return new Response(null, { status: 202 })
  },
  '/wait': (request) => {
    kept.waited = 'reading'
    void outcome(request.body).then((text) => (kept.waited = text))
    return new Response(null, { status: 202 })
  },
  '/what-clone': async () => new Response(await outcome(kept.clone)),
  '/what-paused': () => new Response(kept.paused),
  '/what-waited': () => new Response(kept.waited),
  '/reader': () => new Response(reader),
  '/reset': () => {
    reader = 'none'
    return new Response(null)
  },
}
export default async (request) => {
  const handler = handlers[new URL(request.url).pathname]
  return handler === undefined ? new Response('next answer') : handler(request)
}
`

const KIB = 'x'.repeat(1024)
const MIB = 1024 * 1024
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const head = (method: string, path: string, headers = ''): string => `${method} ${path} HTTP/1.1\r\nHost: x\r\n${headers}\r\n`

/** A request with a declared length, in one write. A MiB is more than the runner and the sockets hold. */
const sized = (path: string, bytes: number, method = 'POST'): string[] => [
  head(method, path, `Content-Length: ${bytes}\r\n`) + 'x'.repeat(bytes),
]

/** As `sized`, to a host no address can be formed from. */
const badHost = (bytes: number): string[] => sized('/', bytes).map((part) => part.replace('Host: x', 'Host: a/b'))

/** A chunked POST, one write per KiB. */
const chunked = (path: string, kib: number): string[] => [
  head('POST', path, 'Transfer-Encoding: chunked\r\n'),
  ...Array.from({ length: kib }, () => `400\r\n${KIB}\r\n`),
  '0\r\n\r\n',
]

beforeAll(async () => {
  await rm(TMP, { recursive: true, force: true })
  const client = join(TMP, 'client-src')
  const server = join(TMP, 'server-src')
  await mkdir(client, { recursive: true })
  await mkdir(server, { recursive: true })
  await writeFile(join(client, 'index.html'), '<html></html>')
  const lib = pathToFileURL(join(import.meta.dirname, '..', '..', 'lib')).href
  await writeFile(join(server, 'entry-server.js'), ENTRY(lib))
  await nodeAdapter().build({
    kind: 'ssr',
    serverEntry: join(server, 'entry-server.js'),
    clientOutDir: client,
    outDir: OUT,
    config: {},
  })
})

afterAll(() => rm(TMP, { recursive: true, force: true }))

describe.each(nodes)('node runner on %s: an answer before the end of the body', (node) => {
  let port = 0
  let stop: (() => Promise<void>) | undefined

  beforeAll(async () => {
    const runner = await startRunner(node as string, [join(OUT, 'index.js')])
    port = runner.port
    stop = runner.stop
  }, 20_000)

  afterAll(() => stop?.())

  // What a test reads is its own reader's, not the one of the test before.
  beforeEach(() => raw(port, '/reset'))

  /** What the last reader of a body got, once `wanted` or after `ms`. */
  const readerState = async (wanted: (state: string) => boolean, ms = 3000): Promise<string> => {
    const deadline = Date.now() + ms
    for (;;) {
      const state = (await raw(port, '/reader')).body.toString()
      if (wanted(state) || Date.now() > deadline) return state
      await sleep(10)
    }
  }

  /** Send `first`, wait for its answer, then send a GET on the same connection. */
  async function exchange(first: string[], ms = 5000): Promise<{ status: number; body: string; second: string }> {
    const socket = connect(port, '127.0.0.1')
    let received = ''
    let closed = false
    socket.setNoDelay(true)
    socket.on('data', (data) => (received += data.toString('latin1')))
    // Writing to a connection the runner closed is an error here, not in the test.
    socket.on('error', () => {})
    socket.on('close', () => (closed = true))
    const until = async (done: () => boolean, ms = 3000): Promise<void> => {
      const deadline = Date.now() + ms
      while (!done() && Date.now() < deadline) await sleep(5)
    }
    try {
      // To the end, even past the answer: a client that reuses the connection
      // finishes its request first.
      for (const part of first) {
        if (closed) break
        socket.write(part)
        await sleep(10)
      }
      await until(() => received.includes('0\r\n\r\n') || closed)
      // Long enough for a close that follows the answer.
      await until(() => closed, 50)
      const answer = received
      if (!closed) socket.write(head('GET', '/next'))
      const answered = (): boolean => received.slice(answer.length).includes('next answer')
      await until(() => answered() || closed, ms)

      return {
        status: Number(/^HTTP\/1\.1 (\d+)/.exec(answer)?.[1]),
        body: [...answer.slice(answer.indexOf('\r\n\r\n')).matchAll(/\r\n[\da-f]+\r\n([^\r]+)/g)].map((m) => m[1]).join(''),
        second: answered() ? 'answered' : closed ? 'closed' : `nothing for ${ms / 1000} s`,
      }
    } finally {
      socket.destroy()
    }
  }

  it.each([
    ['a GET', 200, 'next answer', [head('GET', '/')]],
    ['a GET with a body', 200, 'next answer', sized('/', 100, 'GET')],
    ['a DELETE without a body', 200, 'next answer', [head('DELETE', '/')]],
    ['a POST with an empty body nobody read', 401, 'refused', sized('/refuse', 0)],
    ['a POST read to its end', 200, 'read 204800', sized('/read', 200 * 1024)],
    ['a body nobody read that has arrived in full', 401, 'refused', sized('/refuse-later', 1024)],
    ['a body refused at the limit', 413, '', chunked('/vitals', 6)],
    ['a body refused for its declared length', 413, '', sized('/vitals', MIB)],
    ['a refusal by a middleware', 401, 'refused', sized('/app-refuse', MIB)],
    ['a refusal that does not read the body', 401, 'refused', sized('/refuse', MIB)],
    ['an answer that is no refusal and leaves the body unread', 202, '', sized('/unread', MIB)],
    ['a handler that fails before reading the body', 500, 'Internal Server Error', sized('/throw', MIB)],
    ['an answer Node does not send', 500, 'Internal Server Error', sized('/bad-head', MIB)],
    ['the same while the body arrives in small parts', 500, 'Internal Server Error', chunked('/bad-head', 20)],
    ['a method no handler gets', 501, 'Not Implemented', sized('/', MIB, 'TRACE')],
    ['a host that gives no address', 400, 'Bad Request', badHost(MIB)],
    ['a reader released before the end', 401, 'refused', sized('/release', MIB)],
    ['a reader released after the answer', 202, '', sized('/release-later', MIB)],
    ['a body echoed while it arrives', 200, 'x'.repeat(20 * 1024), chunked('/echo', 20)],
  ])('%s: the next request on the connection is answered', async (_name, status, body, first) => {
    expect(await exchange(first)).toEqual({ status, body, second: 'answered' })
  }, 10_000)

  // Side by side: each takes as long as node keeps a connection on which nothing moves.
  describe.concurrent('a body that was passed on', () => {
    it.each([
      ['a clone nobody reads', 202, '', '/clone'],
      ['a clone nobody reads, and a refusal', 401, 'refused', '/clone-refuse'],
      ['a request made from the request', 202, '', '/new-request'],
      ['a fetch to a server that answers early', 200, 'early', '/fetch'],
      ['a reader that stops after the first chunk', 202, '', '/first-chunk'],
      ['a reader that pauses for 3 s', 202, '', '/pause'],
    ])('%s: the next request on the connection is answered', async (_name, status, body, path) => {
      // More than a second connection holds: `fetch` passes the body on to one.
      expect(await exchange(sized(path, 16 * MIB), 12_000)).toEqual({ status, body, second: 'answered' })
      const what = async (name: string): Promise<string> => (await raw(port, `/what-${name}`)).body.toString()
      // Who reads a dropped body after all does not take it for a whole one.
      if (path === '/clone') expect(await what('clone')).toMatch(/^failed: .*not read for too long/)
      if (path === '/pause') await vi.waitFor(async () => expect(await what('paused')).toBe(`read ${16 * MIB}`), 5000)
    }, 20_000)

    it('a client that stops sending while its body is read is cut off', async () => {
      const socket = connect(port, '127.0.0.1')
      socket.on('error', () => {})
      socket.resume()
      const closed = new Promise<string>((resolve) => {
        socket.on('close', () => resolve('closed'))
        setTimeout(() => resolve('open'), 12_000).unref()
      })
      socket.write(head('POST', '/wait', 'Content-Length: 100000\r\n') + KIB)
      expect(await closed).toBe('closed')
      expect((await raw(port, '/what-waited')).body.toString()).toMatch(/^failed: .*Client disconnected/)
    }, 20_000)
  })

  // As browsers do: the answer is read once the whole body is out.
  it.each([
    ['a refusal', 401, '/refuse', 200],
    ['a refusal', 401, '/refuse', 1024],
    ['a refusal', 401, '/refuse', 8 * 1024],
    ['a body over its limit', 413, '/vitals', 8 * 1024],
    ['a body given up', 202, '/give-up', 8 * 1024],
  ])('%s (%i, %s, %i KiB): no wait for a client that sends everything before it reads', async (_name, status, path, kib) => {
    const socket = connect(port, '127.0.0.1')
    const started = performance.now()
    let received = ''
    socket.on('error', () => {})
    try {
      await new Promise<void>((resolve) => socket.write(sized(path, kib * 1024)[0] as string, () => resolve()))
      socket.write(head('GET', '/next', 'Connection: close\r\n'))
      socket.on('data', (data) => (received += data.toString('latin1')))
      await new Promise<void>((resolve) => socket.on('close', () => resolve()))
      expect(received.startsWith(`HTTP/1.1 ${status} `), received.slice(0, 80)).toBe(true)
      expect(received).toContain('next answer')
      expect(performance.now() - started).toBeLessThan(1000)
    } finally {
      socket.destroy()
    }
  }, 10_000)

  /** A POST of `bytes`; resolves with what the client got. */
  const post = (path: string, bytes: number, agent: Agent | false): Promise<string> =>
    new Promise((resolve) => {
      const req = httpRequest(
        { host: '127.0.0.1', port, path, method: 'POST', agent, headers: { 'Content-Length': bytes } },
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

  // `agent: false` sends `Connection: close`, as a reverse proxy does by default.
  it('reaches a client that is still sending when the connection ends with it', async () => {
    const answers = new Map<string, number>()
    for (let n = 0; n < 60; n++) {
      const answer = await post('/refuse', 8 * MIB, false)
      answers.set(answer, (answers.get(answer) ?? 0) + 1)
    }
    expect(answers).toEqual(new Map([['401 refused', 60]]))
  }, 30_000)

  it.each(['/background', '/background-soon'])('%s: a body read after a 202 arrives in full', async (path) => {
    const agent = new Agent({ keepAlive: true, maxSockets: 1 })
    try {
      expect(await post(path, 8 * MIB, agent)).toBe('202 ')
      expect(await readerState((state) => state.startsWith('read '))).toBe(`read ${8 * MIB}`)
    } finally {
      agent.destroy()
    }
  })

  it('a body that is read while the refusal goes out arrives in full', async () => {
    const agent = new Agent({ keepAlive: true, maxSockets: 1 })
    try {
      expect(await post('/background-refuse', 8 * MIB, agent)).toBe('401 refused')
      expect(await readerState((state) => state.startsWith('read '))).toBe(`read ${8 * MIB}`)
    } finally {
      agent.destroy()
    }
  })

  it('a client that has sent the whole body may leave before it is read', async () => {
    const socket = connect(port, '127.0.0.1')
    socket.on('error', () => {})
    socket.resume()
    for (const part of sized('/background-slow', MIB / 2)) socket.end(part)
    expect(await readerState((state) => state === 'reading')).toBe('reading')
    expect(await readerState((state) => state !== 'reading')).toBe(`read ${MIB / 2}`)
  })

  it('two POSTs in a row: the end of the first does not cut off the second', async () => {
    const socket = connect({ port, host: '127.0.0.1', allowHalfOpen: true })
    socket.on('error', () => {})
    try {
      socket.write(sized('/background-slow', MIB / 2)[0] as string)
      socket.write(head('POST', '/background-long-answer', `Connection: close\r\nContent-Length: ${20 * 1024}\r\n`))
      // The first body is read to its end while the client does not read the
      // second answer. Then it does, and goes on sending the second body.
      expect(await readerState((state) => state === `read ${MIB / 2}`)).toBe(`read ${MIB / 2}`)
      socket.resume()
      for (let n = 0; n < 20; n++) {
        await sleep(20)
        socket.write(KIB)
      }
      const second = (state: string): boolean => state.startsWith('read ') && state !== `read ${MIB / 2}`
      expect(await readerState(second)).toBe(`read ${20 * 1024}`)
    } finally {
      socket.destroy()
    }
  }, 10_000)

  it.each([
    ['a kept connection', ''],
    ['a connection that ends with the answer', 'Connection: close\r\n'],
  ])('a background reader may take longer than the limit for a body nobody reads: %s', async (_name, header) => {
    // Half-open: the end of the runner's side does not end the client's.
    const socket = connect({ port, host: '127.0.0.1', allowHalfOpen: true })
    let received = ''
    socket.on('error', () => {})
    socket.on('data', (data) => (received += data.toString('latin1')))
    try {
      socket.write(head('POST', '/background', `${header}Content-Length: ${30 * 1024}\r\n`))
      for (let n = 0; n < 30; n++) {
        await sleep(100)
        if (n === 5) expect(received).toContain('202 Accepted')
        socket.write(KIB)
      }
      expect(await readerState((state) => state !== 'reading')).toBe(`read ${30 * 1024}`)
    } finally {
      socket.destroy()
    }
  }, 10_000)

  it.each(['/upload', '/background'])('%s: a client that leaves ends the read', async (path) => {
    const socket = connect(port, '127.0.0.1')
    socket.on('error', () => {})
    socket.write(head('POST', path, 'Content-Length: 100000\r\n') + KIB)
    expect(await readerState((state) => state === 'reading')).toBe('reading')
    socket.destroy()
    expect(await readerState((state) => state !== 'reading')).toBe('read failed')
  })

  it.each([
    ['a refusal on a kept connection', '/refuse', '', 401, 2000],
    ['a refusal on a connection that ends with it', '/refuse', 'Connection: close\r\n', 401, 2000],
    // 1 s for a reader first.
    ['any other answer', '/unread', '', 202, 3000],
  ])('is there at once, and a client that never stops sending is cut off: %s', async (_name, path, header, status, limit) => {
    const socket = connect({ port, host: '127.0.0.1', allowHalfOpen: true })
    const started = performance.now()
    let answered = 0
    let received = ''
    socket.on('error', () => {})
    socket.on('data', (data) => {
      received += data.toString('latin1')
      // The last chunk of the answer, so the client has all of it.
      if (answered === 0 && received.endsWith('0\r\n\r\n')) answered = performance.now() - started
    })
    socket.write(head('POST', path, `${header}Content-Length: 1000000000000\r\n`))
    const sending = setInterval(() => socket.write(KIB), 10)
    await new Promise<void>((resolve) => {
      socket.on('close', () => resolve())
      setTimeout(resolve, 7000)
    })
    const closed = performance.now() - started
    clearInterval(sending)
    socket.destroy()
    expect(received.startsWith(`HTTP/1.1 ${status} `), received.slice(0, 80)).toBe(true)
    expect(answered).toBeGreaterThan(0)
    expect(answered).toBeLessThan(1500)
    expect(closed).toBeGreaterThan(limit - 100)
    expect(closed).toBeLessThan(limit + 2500)
  }, 10_000)
})
