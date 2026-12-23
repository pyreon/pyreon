// @vitest-environment node
/**
 * The generated NODE runner (`nodeAdapter`'s `index.js`, which every app on
 * the node adapter runs, compression or not) over real sockets:
 *
 * 1. A client that disconnects at ANY point — during the render, between the
 *    head and the first body chunk, mid-body, or while it has stopped reading
 *    (backpressure) — settles the request: the handler's `request.signal`
 *    aborts, the body source is cancelled exactly once, and no `close` /
 *    `drain` listener or timer is left behind. The runner used to subscribe to
 *    `close` only after awaiting the handler, so a client that left during the
 *    render left the request waiting forever on a `drain` that never came.
 * 2. A body that errors after the head was sent ends the response as ABORTED
 *    (no terminating chunk, short of its Content-Length), for identity and for
 *    every coding, instead of a normal end that made a truncated body look
 *    complete. A normal end still ends normally; the 500 before the head
 *    carries no internal error text.
 * 3. A request lives until its answer is out, and no longer.
 *
 * 4. A redirect whose target needs encoding is a redirect, not a failed write.
 * 5. A visitor who leaves while an ISR page renders takes it from nobody.
 *
 * The entry module wraps `http.createServer` (before the runner calls it) to
 * see when the runner's per-request callback settles and which listeners it
 * left on `res`.
 */
import { Agent, request as httpRequest } from 'node:http'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as zlib from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { nodeAdapter } from '../adapters/node'
import { observe, raw, startRunner, which } from './runner-harness'

const TMP = join(import.meta.dirname, '..', '..', '.test-node-runner-lifecycle')
const node = which('node')

interface SourceState {
  pulls: number
  cancelled: number
  abortSeen: boolean
}

interface RunnerState {
  /** URLs whose runner callback has not settled yet. */
  open: string[]
  settled: number
  leaked: { url: string; close: number; drain: number }[]
  sources: Record<string, SourceState>
  timers: number
}

const ENTRY = (lib: string): string => `import http from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import { h, Suspense } from '@pyreon/core'
import { redirect } from '@pyreon/router'
import { createServer } from '${lib}/server.js'
import { compressionMiddleware } from '${lib}/compression.js'

const state = { open: [], settled: 0, leaked: [], sources: {} }
const createHttp = http.createServer
http.createServer = (listener) => createHttp.call(http, (req, res) => {
  const base = { close: res.listenerCount('close'), drain: res.listenerCount('drain') }
  state.open.push(req.url)
  Promise.resolve(listener(req, res)).finally(() => {
    state.open.splice(state.open.indexOf(req.url), 1)
    state.settled++
    const close = res.listenerCount('close') - base.close
    const drain = res.listenerCount('drain') - base.drain
    if (close !== 0 || drain !== 0) state.leaked.push({ url: req.url, close, drain })
  })
})
syncBuiltinESMExports()

const enc = new TextEncoder()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function source(key, { chunk = 'x'.repeat(2000), delay = 0, firstDelay = 0, count = Infinity, failAfter = Infinity } = {}) {
  const s = (state.sources[key] = { pulls: 0, cancelled: 0, abortSeen: false })
  let i = 0
  return new ReadableStream({
    async pull(c) {
      s.pulls++
      const d = i === 0 ? firstDelay : delay
      if (d) await sleep(d)
      if (s.cancelled) return
      if (i >= failAfter) { c.error(new Error('secret source detail')); return }
      if (i++ >= count) { c.close(); return }
      c.enqueue(enc.encode(chunk))
    },
    cancel() { s.cancelled++ },
  }, { highWaterMark: 0 })
}
// Every request the app got, to see which are still alive.
const requests = []
const collect = async () => {
  for (let i = 0; i < 3; i++) {
    await sleep(5)
    globalThis.gc()
  }
}
const text = (body, headers = {}) => new Response(body, { headers: { 'content-type': 'text/plain', ...headers } })

// Through the real createServer + compressionMiddleware (what a deployed app runs).
const api = (pattern, GET) => ({ pattern, module: { GET } })
const Blank = () => null
const redirecting = createServer({ routes: [301, 302, 303, 307, 308].map((status) => ({
  path: '/r/' + status,
  component: Blank,
  serverLoader: ({ request }) => redirect(new URL(request.url).searchParams.get('to'), status),
})) })
const Page = () => h(Suspense, { fallback: h('i', null, 'wait') }, h(async () => {
  await sleep(300)
  return h('p', null, '[whole]')
}, null))
const isr = Object.fromEntries(['string', 'stream'].map((mode) => [mode, createServer({
  routes: [{ path: '/isr/' + mode, component: Page }],
  config: { mode: 'isr', ssr: { mode }, isr: { revalidate: 60 } },
})]))
const compressed = createServer({ routes: [], middleware: [compressionMiddleware()], apiRoutes: [
  api('/c/render-slow', async ({ request }) => {
    request.signal.addEventListener('abort', () => { state.sources['c-render-slow'].abortSeen = true })
    const body = source('c-render-slow', { count: 3 })
    await sleep(400)
    return text(body)
  }),
  api('/c/mid', () => text(source('c-mid', { delay: 10 }))),
  api('/c/broken', () => text(source('c-broken', { count: 12, failAfter: 6, delay: 5 }))),
  api('/c/ok', () => text(source('c-ok', { count: 12, delay: 5 }))),
] })

export default async (request) => {
  const { pathname } = new URL(request.url)
  const [, kind, key] = pathname.split('/')
  if (kind === 'collect') return text(await collect().then(() => 'collected'))
  if (kind === 'alive') {
    await collect()
    return Response.json(requests.filter((r) => r.pathname.includes(key) && r.request.deref() !== undefined).map((r) => r.pathname))
  }
  requests.push({ pathname, request: new WeakRef(request) })
  if (kind === 'c') return compressed(request)
  if (kind === 'r') return redirecting(request)
  if (kind === 'isr') return isr[key](request)
  if (kind === 'state') {
    return Response.json({ ...state, timers: process.getActiveResourcesInfo().filter((t) => t === 'Timeout').length })
  }
  if (kind === 'render-slow') {
    // The render ignores the signal (worst case): it still finishes after the client left.
    const body = source(key, { count: 3 })
    request.signal.addEventListener('abort', () => { state.sources[key].abortSeen = true })
    await sleep(400)
    return text(body)
  }
  if (kind === 'late') return text(source(key, { firstDelay: 300, delay: 10 }))
  if (kind === 'mid') return text(source(key, { delay: 10 }))
  if (kind === 'flood') return text(source(key, { chunk: 'x'.repeat(65536) }))
  if (kind === 'broken') return text(source(key, { count: 12, failAfter: 6, delay: 5 }))
  if (kind === 'broken-length') {
    return text(source(key, { count: 12, failAfter: 6, delay: 5 }), { 'content-length': String(12 * 2000) })
  }
  if (kind === 'ok') return text(source(key, { count: 12, delay: 5 }))
  if (kind === 'stream-until-abort') {
    const s = (state.sources[key] = { pulls: 0, cancelled: 1, abortSeen: false })
    return text(new ReadableStream({
      async start(c) {
        c.enqueue(enc.encode('open'))
        await new Promise((r) => request.signal.addEventListener('abort', r, { once: true }))
        s.abortSeen = true
      },
    }))
  }
  if (kind === 'throw') throw new Error('secret internal detail')
  if (kind === 'abort-own' || kind === 'abort-cause' || kind === 'abort-other') {
    // The handler waits on the request's signal (as an upstream fetch given
    // that signal would), then fails the way such a fetch fails.
    state.sources[key] = { pulls: 0, cancelled: 1, abortSeen: false }
    await new Promise((r) => request.signal.addEventListener('abort', r, { once: true }))
    state.sources[key].abortSeen = true
    if (kind === 'abort-own') throw request.signal.reason
    if (kind === 'abort-cause') throw new Error('upstream failed', { cause: request.signal.reason })
    throw new DOMException('upstream timed out', 'AbortError')
  }
  return text('ok')
}
`

let port = 0
let stop: (() => Promise<void>) | undefined
let runnerLog = (): string => ''
let baselineTimers = -1

async function state(): Promise<RunnerState> {
  return JSON.parse((await raw(port, '/state')).body.toString()) as RunnerState
}

/**
 * Wait until the runner's callbacks for `paths` have settled, `done` holds and
 * (after the baseline is taken) every timer the request started has ended.
 */
async function settled(
  paths: string[],
  done: (s: RunnerState) => boolean,
  what: string,
): Promise<RunnerState> {
  const deadline = Date.now() + 3000
  let last = await state()
  while (Date.now() < deadline) {
    if (
      !last.open.some((u) => paths.includes(u)) &&
      done(last) &&
      (baselineTimers < 0 || last.timers === baselineTimers)
    ) {
      return last
    }
    await new Promise((r) => setTimeout(r, 25))
    last = await state()
  }
  throw new Error(`${what}: request never settled: ${JSON.stringify(last)}`)
}

/** Open a GET and destroy the client socket when `when` says so. */
function disconnectAt(
  path: string,
  when: 'ms' | 'headers' | 'data',
  ms = 0,
  acceptEncoding?: string,
): Promise<void> {
  return new Promise((resolve) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        agent: false,
        headers: acceptEncoding === undefined ? {} : { 'Accept-Encoding': acceptEncoding },
      },
      (res) => {
        if (when === 'headers') {
          req.destroy()
          resolve()
        } else if (when === 'data') {
          res.once('data', () => {
            req.destroy()
            resolve()
          })
        }
      },
    )
    req.on('error', () => resolve())
    req.end()
    if (when === 'ms') {
      setTimeout(() => {
        req.destroy()
        resolve()
      }, ms)
    }
  })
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
  const runner = await startRunner(node, ['--expose-gc', join(outDir, 'index.js')])
  port = runner.port
  stop = runner.stop
  runnerLog = runner.log
  baselineTimers = (await settled([], () => true, 'baseline')).timers
}, 20000)

afterAll(async () => {
  await stop?.()
  await rm(TMP, { recursive: true, force: true })
})

function expectClean(s: RunnerState, key: string): void {
  const src = s.sources[key]
  expect(src, `source ${key} was created`).toBeDefined()
  expect(src?.cancelled, `${key}: body cancelled exactly once`).toBe(1)
  expect(s.leaked, 'no close/drain listener left on res').toEqual([])
  expect(s.timers, 'no timer left behind').toBe(baselineTimers)
}

describe.skipIf(node === null)('node runner: client disconnect settles the request', () => {
  it('during the render (before the handler resolves): signal aborts, body cancelled, nothing written', async () => {
    await disconnectAt('/render-slow/a', 'ms', 100)
    const s = await settled(
      ['/render-slow/a'],
      (x) => (x.sources.a?.cancelled ?? 0) > 0,
      'render-slow',
    )
    expectClean(s, 'a')
    expect(s.sources.a?.abortSeen, 'the handler saw request.signal abort').toBe(true)
    expect(s.sources.a?.pulls, 'the body was never read for a client that left').toBe(0)
  })

  it('during the render, with compressionMiddleware attached', async () => {
    await disconnectAt('/c/render-slow', 'ms', 100, 'gzip')
    const s = await settled(
      ['/c/render-slow'],
      (x) => (x.sources['c-render-slow']?.cancelled ?? 0) > 0,
      'c/render-slow',
    )
    expectClean(s, 'c-render-slow')
    expect(s.sources['c-render-slow']?.abortSeen).toBe(true)
    // Deterministic (the client left 300 ms before the handler returned): the
    // hook sees the aborted signal and never reads the body, whatever the
    // platform does with a cancel through the compressor.
    expect(s.sources['c-render-slow']?.pulls, 'no compression work for a client that left').toBe(0)
  })

  it('between the head and the first body chunk', async () => {
    await disconnectAt('/late/b', 'headers')
    const s = await settled(['/late/b'], (x) => (x.sources.b?.cancelled ?? 0) > 0, 'late')
    expectClean(s, 'b')
  })

  it('mid-body (identity and gzip)', async () => {
    await disconnectAt('/mid/c', 'data')
    const s = await settled(['/mid/c'], (x) => (x.sources.c?.cancelled ?? 0) > 0, 'mid')
    expectClean(s, 'c')
    await disconnectAt('/c/mid', 'data', 0, 'gzip')
    const g = await settled(['/c/mid'], (x) => (x.sources['c-mid']?.cancelled ?? 0) > 0, 'c/mid')
    expectClean(g, 'c-mid')
    // The stream stays stopped.
    const pulls = g.sources['c-mid']?.pulls
    await new Promise((r) => setTimeout(r, 150))
    expect((await state()).sources['c-mid']?.pulls).toBe(pulls)
  })

  it('a client that stops reading holds the source back, then its disconnect cancels it', async () => {
    let destroy = (): void => {}
    await new Promise<void>((resolve) => {
      const req = httpRequest(
        { host: '127.0.0.1', port, path: '/flood/d', agent: false },
        (res) => {
          res.pause()
          resolve()
        },
      )
      req.on('error', () => {})
      destroy = () => req.destroy()
      req.end()
    })
    await new Promise((r) => setTimeout(r, 300))
    const before = (await state()).sources.d?.pulls ?? 0
    await new Promise((r) => setTimeout(r, 200))
    const held = (await state()).sources.d?.pulls ?? 0
    expect(held, 'backpressure: the source is no longer pulled').toBe(before)
    // Socket buffers hold a few MB at most: 64 KiB chunks, bounded.
    expect(held).toBeLessThan(400)
    destroy()
    const s = await settled(['/flood/d'], (x) => (x.sources.d?.cancelled ?? 0) > 0, 'flood')
    expectClean(s, 'd')
  })
})

// Review of #4995: after a disconnect the runner skipped logging ANY
// AbortError, so an unrelated one (an upstream fetch's own timeout) vanished.
// Only the disconnect's own reason (or an error caused by it) is quiet.
describe.skipIf(node === null)('node runner: handler errors after a disconnect', () => {
  it.each([
    ['abort-own', 'rethrows the signal reason', false],
    ['abort-cause', 'wraps the signal reason as its cause', false],
    ['abort-other', 'throws an unrelated AbortError', true],
  ] as const)('%s: a handler that %s is logged: %s', async (kind, _what, logged) => {
    await disconnectAt(`/${kind}/k${kind}`, 'ms', 100)
    const s = await settled(
      [`/${kind}/k${kind}`],
      (x) => x.sources[`k${kind}`]?.abortSeen === true,
      kind,
    )
    expect(s.leaked).toEqual([])
    // stderr arrives through a pipe: give it a moment past the settle.
    await new Promise((r) => setTimeout(r, 100))
    expect(runnerLog().includes(`/${kind}/k${kind}`), runnerLog()).toBe(logged)
  })
})

// A handler that waits for nothing but the signal keeps nothing alive itself.
describe.skipIf(node === null)('node runner: a request lives until its answer is out', () => {
  it.each(['abort-own', 'stream-until-abort'])('%s: the client leaving is heard after a collection', async (kind) => {
    const key = `held-${kind}`
    const req = httpRequest({ host: '127.0.0.1', port, path: `/${kind}/${key}`, agent: false }, (res) => res.resume())
    req.on('error', () => {})
    req.end()
    try {
      await vi.waitFor(async () => expect((await state()).sources[key]).toBeDefined())
      await raw(port, '/collect')
    } finally {
      req.destroy()
    }
    await settled([`/${kind}/${key}`], (s) => s.sources[key]?.abortSeen === true, kind)
  })

  it('and no longer: none of some hundred is left, on open connections and closed ones', async () => {
    const agent = new Agent({ keepAlive: true, maxSockets: 4 })
    const send = (method: string, path: string, body?: string): Promise<void> =>
      new Promise((resolve, reject) => {
        const req = httpRequest({ host: '127.0.0.1', port, path, method, agent }, (res) => {
          res.resume()
          res.on('end', () => resolve())
        })
        req.on('error', reject)
        req.end(body)
      })
    try {
      const all: Promise<void>[] = []
      for (let n = 0; n < 100; n++) all.push(send('GET', '/x/many'), send('POST', '/x/many', 'body'), send('GET', '/ok/many'))
      for (let n = 0; n < 20; n++) all.push(disconnectAt(`/render-slow/many${n}`, 'ms', 50))
      await Promise.all(all)
      // Only these: node 22 keeps one compressed request, however many there were.
      const alive = async (): Promise<unknown> => JSON.parse((await raw(port, '/alive/many')).body.toString())
      await vi.waitFor(async () => expect(await alive()).toEqual([]), { timeout: 3000 })
    } finally {
      agent.destroy()
    }
  }, 15_000)
})

const decoders: Record<string, (b: Buffer) => Buffer> = {
  br: zlib.brotliDecompressSync,
  gzip: zlib.gunzipSync,
  ...(typeof zlib.zstdDecompressSync === 'function' ? { zstd: zlib.zstdDecompressSync } : {}),
}

describe.skipIf(node === null)(
  'node runner: a body that breaks after the head ends as aborted',
  () => {
    it('identity, chunked: no terminating chunk', async () => {
      const r = await observe(port, '/broken/e')
      expect(r.status).toBe(200)
      expect(r.complete).toBe(false)
      expect(r.body.byteLength).toBe(6 * 2000)
    })

    it('identity with Content-Length: short body, aborted', async () => {
      const r = await observe(port, '/broken-length/f')
      expect(r.headers['content-length']).toBe('24000')
      expect(r.complete).toBe(false)
      expect(r.body.byteLength).toBeLessThan(24000)
    })

    it.each(Object.keys(decoders))(
      '%s: a truncated encoding never ends as a complete response',
      async (coding) => {
        const r = await observe(port, '/c/broken', coding)
        expect(r.headers['content-encoding']).toBe(coding)
        expect(r.complete).toBe(false)
      },
    )

    it('a normal end still ends normally (identity and every coding)', async () => {
      const plain = await observe(port, '/ok/g')
      expect(plain.complete).toBe(true)
      expect(plain.error).toBeNull()
      expect(plain.body.toString()).toBe('x'.repeat(24000))
      for (const [coding, decode] of Object.entries(decoders)) {
        const r = await observe(port, '/c/ok', coding)
        expect(r.headers['content-encoding']).toBe(coding)
        expect(r.complete).toBe(true)
        expect(decode(r.body).toString()).toBe('x'.repeat(24000))
      }
    })

    it('a handler that throws gets a 500 without its error text, and the server keeps serving', async () => {
      const r = await observe(port, '/throw')
      expect(r.status).toBe(500)
      expect(r.complete).toBe(true)
      expect(r.body.toString()).toBe('Internal Server Error')
      expect(r.body.toString()).not.toContain('secret')
      const s = await settled(
        ['/broken/e', '/broken-length/f', '/c/broken', '/ok/g', '/c/ok', '/throw'],
        () => true,
        'after broken bodies',
      )
      expect(s.leaked).toEqual([])
      expect((await raw(port, '/anything')).body.toString()).toBe('ok')
    })
  },
)

describe.skipIf(node === null)('node runner: a redirect whose target needs encoding', () => {
  it.each([301, 302, 303, 307, 308])('%i carries a Location that names the target', async (status) => {
    for (const [to, location] of [
      ['/next', '/next'],
      ['/a\u0001b?q=\u007f', '/a%01b?q=%7F'],
      ['/\u017elu\u0165 page', '/%C5%BElu%C5%A5%20page'],
      ['https://a.test/\u20ac', 'https://a.test/%E2%82%AC'],
    ] as const) {
      const r = await observe(port, `/r/${status}?to=${encodeURIComponent(to)}`)
      expect([to, r.status, r.headers.location]).toEqual([to, status, location])
    }
    expect((await raw(port, '/anything')).body.toString()).toBe('ok')
  })
})

describe.skipIf(node === null)('node runner: a visitor leaves while an ISR page renders', () => {
  it.each(['string', 'stream'])('the one who waits for it, and the next one, get the whole page (%s)', async (mode) => {
    const path = `/isr/${mode}`
    const leaving = disconnectAt(path, 'ms', 100)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const waiting = await raw(port, path)
    await leaving

    expect([waiting.headers['x-isr-cache'], waiting.body.toString()]).toEqual(['MISS', expect.stringContaining('[whole]')])
    const next = await raw(port, path)
    expect([next.headers['x-isr-cache'], next.body.toString()]).toEqual(['HIT', expect.stringContaining('[whole]')])
  })
})
