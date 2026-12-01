// @vitest-environment node
/**
 * #4992 — the node and bun runners served `/assets/*` (and every other client
 * file) from disk before any middleware, uncompressed. The adapters now write
 * `.br` / `.gz` siblings at build time and the runners serve the best one the
 * client accepts. Real runners, real sockets, raw bytes (no client-side
 * decompression: `node:http`, not `fetch`).
 */
import { execSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import { afterAll, describe, expect, it } from 'vitest'
import { bunAdapter } from '../adapters/bun'
import { nodeAdapter } from '../adapters/node'
import { STATIC_CODINGS_RUNTIME, precompressStaticFiles } from '../adapters/precompress'
import { negotiateEncoding } from '../internal-server'

const TMP = join(import.meta.dirname, '..', '..', '.test-adapter-precompress')
const CLIENT = join(TMP, 'client-src')
const SERVER = join(TMP, 'server-src')
const BUNDLE = `export const msg = ${JSON.stringify('compress me '.repeat(800))};\n`

async function fixture(): Promise<void> {
  await rm(TMP, { recursive: true, force: true })
  await mkdir(join(CLIENT, 'assets'), { recursive: true })
  await mkdir(SERVER, { recursive: true })
  await writeFile(join(CLIENT, 'index.html'), '<html></html>')
  await writeFile(join(CLIENT, 'assets', 'app-abc12345.js'), BUNDLE)
  await writeFile(join(CLIENT, 'assets', 'tiny-abc12345.js'), 'export {}\n')
  await writeFile(join(CLIENT, 'assets', 'photo-abc12345.png'), Buffer.alloc(4000, 7))
  await writeFile(join(SERVER, 'entry-server.js'), 'export default () => new Response("ok")')
}

afterAll(async () => {
  await rm(TMP, { recursive: true, force: true })
})

function which(bin: string): string | null {
  try {
    return execSync(`which ${bin}`, { encoding: 'utf-8' }).trim() || null
  } catch {
    return null
  }
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createNetServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, () => {
      const addr = srv.address()
      const port = addr && typeof addr === 'object' ? addr.port : 0
      srv.close(() => resolve(port))
    })
  })
}

async function start(bin: string, args: string[], port: number): Promise<() => Promise<void>> {
  const proc = spawn(bin, args, {
    env: { ...process.env, NODE_ENV: 'production', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  proc.stdout?.on('data', (d) => (log += String(d)))
  proc.stderr?.on('data', (d) => (log += String(d)))
  const deadline = Date.now() + 10000
  for (;;) {
    if (proc.exitCode !== null) throw new Error(`runner exited (${proc.exitCode}):\n${log}`)
    try {
      await fetch(`http://127.0.0.1:${port}/__ping__`, { signal: AbortSignal.timeout(200) })
      break
    } catch {
      if (Date.now() > deadline) {
        proc.kill('SIGKILL')
        throw new Error(`runner did not start within 10s:\n${log}`)
      }
      await new Promise((r) => setTimeout(r, 50))
    }
  }

  return async () => {
    proc.kill('SIGTERM')
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const exited = await Promise.race([
        new Promise<boolean>((r) => proc.once('exit', () => r(true))),
        new Promise<boolean>((r) => {
          timer = setTimeout(() => r(false), 1000)
        }),
      ])
      if (!exited) proc.kill('SIGKILL')
    } finally {
      clearTimeout(timer)
    }
  }
}

function raw(
  port: number,
  path: string,
  acceptEncoding?: string,
): Promise<{ headers: Record<string, string | string[] | undefined>; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        headers: acceptEncoding === undefined ? {} : { 'Accept-Encoding': acceptEncoding },
      },
      (res) => {
        const parts: Buffer[] = []
        res.on('data', (d: Buffer) => parts.push(d))
        res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(parts) }))
        res.on('error', reject)
      },
    )
    req.on('error', reject)
    req.end()
  })
}

const RUNNERS = [
  {
    name: 'node',
    bin: which('node'),
    adapter: nodeAdapter,
    entry: 'index.js',
    args: (entry: string) => [entry],
  },
  {
    name: 'bun',
    bin: which('bun'),
    adapter: bunAdapter,
    entry: 'index.ts',
    args: (entry: string) => ['run', entry],
  },
] as const

describe.each(RUNNERS)('$name runner serves precompressed static files', ({ name, bin, adapter, entry, args }) => {
  it.skipIf(bin === null)(
    'br / gzip siblings by Accept-Encoding, identity otherwise, never for images',
    async () => {
      await fixture()
      const outDir = join(TMP, `${name}-out`)
      const port = await freePort()
      await adapter({ precompress: true }).build({
        kind: 'ssr',
        serverEntry: join(SERVER, 'entry-server.js'),
        clientOutDir: CLIENT,
        outDir,
        config: { port },
      })
      const assets = join(outDir, 'client', 'assets')
      expect(existsSync(join(assets, 'app-abc12345.js.br'))).toBe(true)
      expect(existsSync(join(assets, 'app-abc12345.js.gz'))).toBe(true)
      expect(existsSync(join(assets, 'tiny-abc12345.js.br'))).toBe(false)
      expect(existsSync(join(assets, 'photo-abc12345.png.br'))).toBe(false)

      const stop = await start(bin as string, args(join(outDir, entry)), port)
      try {
        const br = await raw(port, '/assets/app-abc12345.js', 'gzip, deflate, br')
        expect(br.headers['content-encoding']).toBe('br')
        expect(br.headers.vary).toBe('Accept-Encoding')
        expect(String(br.headers['content-type'])).toContain('javascript')
        expect(br.headers['cache-control']).toBe('public, max-age=31536000, immutable')
        expect(brotliDecompressSync(br.body).toString('utf8')).toBe(BUNDLE)
        expect(br.body.byteLength).toBeLessThan(BUNDLE.length / 10)

        const gz = await raw(port, '/assets/app-abc12345.js', 'gzip;q=1, br;q=0.5')
        expect(gz.headers['content-encoding']).toBe('gzip')
        expect(gunzipSync(gz.body).toString('utf8')).toBe(BUNDLE)

        const plain = await raw(port, '/assets/app-abc12345.js')
        expect(plain.headers['content-encoding']).toBeUndefined()
        expect(plain.headers.vary).toBe('Accept-Encoding')
        expect(plain.body.toString('utf8')).toBe(BUNDLE)

        const tiny = await raw(port, '/assets/tiny-abc12345.js', 'br')
        expect(tiny.headers['content-encoding']).toBeUndefined()
        expect(tiny.body.toString('utf8')).toBe('export {}\n')

        const png = await raw(port, '/assets/photo-abc12345.png', 'br, gzip')
        expect(png.headers['content-encoding']).toBeUndefined()
        expect(png.headers.vary).toBeUndefined()
        expect(png.body.byteLength).toBe(4000)
      } finally {
        await stop()
      }
    },
    30000,
  )

  it('precompression is opt-in: the default writes no siblings', async () => {
    await fixture()
    const outDir = join(TMP, `${name}-off`)
    await adapter().build({
      kind: 'ssr',
      serverEntry: join(SERVER, 'entry-server.js'),
      clientOutDir: CLIENT,
      outDir,
      config: {},
    })
    expect(existsSync(join(outDir, 'client', 'assets', 'app-abc12345.js'))).toBe(true)
    expect(existsSync(join(outDir, 'client', 'assets', 'app-abc12345.js.br'))).toBe(false)
  })
})

describe('precompressStaticFiles', () => {
  it('drops a stale sibling that no longer pays for itself, skips hidden dirs', async () => {
    await fixture()
    const dir = join(TMP, 'pc')
    await mkdir(join(dir, '.vite'), { recursive: true })
    // Random-looking bytes do not compress: no sibling, and a stale one goes.
    const noise = randomBytes(3000)
    await writeFile(join(dir, 'noise.json'), noise)
    await writeFile(join(dir, 'noise.json.br'), 'stale')
    await writeFile(join(dir, '.vite', 'manifest.json'), '{}'.padEnd(4000, ' '))
    await writeFile(join(dir, 'page.html'), '<p>hello</p>'.repeat(300))
    await writeFile(join(dir, 'app.js.map'), JSON.stringify({ mappings: 'AAAA;'.repeat(2000) }))
    expect(await precompressStaticFiles(dir)).toBe(1)
    expect(existsSync(join(dir, 'app.js.map.br'))).toBe(false)
    expect(existsSync(join(dir, 'noise.json.br'))).toBe(false)
    expect(existsSync(join(dir, '.vite', 'manifest.json.br'))).toBe(false)
    expect(gunzipSync(await readFile(join(dir, 'page.html.gz'))).toString()).toBe('<p>hello</p>'.repeat(300))
  })
})

describe('STATIC_CODINGS_RUNTIME negotiates like negotiateEncoding', () => {
  const codings = new Function(`${STATIC_CODINGS_RUNTIME}; return __pyreonStaticCodings`)() as (
    accept: string | undefined,
    path: string,
  ) => [string, string][] | null

  it('is null for a type that is never precompressed', () => {
    expect(codings('br', '/assets/a.png')).toBeNull()
    expect(codings('br', '/assets.v2/README')).toBeNull()
  })

  it.each([
    undefined,
    '',
    'br',
    'gzip',
    'gzip, deflate, br',
    'gzip;q=1, br;q=0.5',
    'br;q=0.5, gzip;q=0.5',
    '*',
    '*;q=0',
    'br;q=0, *',
    'X-Gzip',
    'br;q=abc, gzip',
    'identity',
  ])('%j', (accept) => {
    const runner = codings(accept, '/assets/app.js') ?? []
    const best = negotiateEncoding(accept ?? null, ['br', 'gzip']).encoding
    expect(runner[0]?.[0] ?? null).toBe(best)
  })
})

// Review of #4992: the compression hook returned the ORIGINAL response after
// locking its body, and the node runner called getReader() outside its try in
// an async http callback: one broken body was an unhandled rejection that
// exited the process. The runner must survive any body, and must cancel the
// body when the client goes away.
describe('node runner survives broken bodies and cancels on disconnect', () => {
  const node = which('node')

  it.skipIf(node === null)(
    'errors before / after the threshold, mid-stream, a locked body; disconnect cancels an endless stream',
    async () => {
      await fixture()
      // Through the REAL pipeline (the built lib's createServer +
      // compressionMiddleware, what a deployed app runs), plus a raw locked body.
      const lib = pathToFileURL(join(import.meta.dirname, '..', '..', 'lib')).href
      await writeFile(
        join(SERVER, 'entry-server.js'),
        `import { createServer } from '${lib}/server.js'
import { compressionMiddleware } from '${lib}/compression.js'
const enc = new TextEncoder()
const big = 'compress me '.repeat(500)
const erroring = (prefix, delay = 0) => { let i = 0; return new ReadableStream({ async pull(c) {
  if (i < prefix.length) { if (delay && i > 0) await new Promise((r) => setTimeout(r, delay)); c.enqueue(enc.encode(prefix[i++])); return }
  c.error(new Error('source broke')) } }) }
globalThis.__pulls = 0
const text = (body) => new Response(body, { headers: { 'content-type': 'text/plain' } })
const api = (pattern, GET) => ({ pattern, module: { GET } })
const app = createServer({ routes: [], middleware: [compressionMiddleware()], apiRoutes: [
  api('/err-before', () => text(erroring([]))),
  api('/err-small', () => text(erroring(['tiny']))),
  api('/err-after', () => text(erroring([big]))),
  api('/err-mid', () => text(erroring([big, big], 30))),
  api('/endless', () => new Response(new ReadableStream({ async pull(c) {
    globalThis.__pulls++; await new Promise((r) => setTimeout(r, 10)); c.enqueue(enc.encode('data: ' + 'x'.repeat(200) + '\\n\\n')) } }),
    { headers: { 'content-type': 'text/event-stream' } })),
  api('/pulls', () => text(String(globalThis.__pulls))),
  api('/ok', () => text('alive')),
] })
export default async (req) => {
  if (new URL(req.url).pathname === '/locked') { const r = text('x'.repeat(5000)); r.body.getReader(); return r }
  return app(req)
}
`,
      )
      const outDir = join(TMP, 'node-broken')
      const port = await freePort()
      await nodeAdapter().build({
        kind: 'ssr',
        serverEntry: join(SERVER, 'entry-server.js'),
        clientOutDir: CLIENT,
        outDir,
        config: { port },
      })
      const stop = await start(node as string, [join(outDir, 'index.js')], port)
      try {
        for (const path of ['/err-before', '/err-small', '/err-after', '/err-mid', '/locked']) {
          await raw(port, path, 'gzip').catch(() => undefined)
          const ok = await raw(port, '/ok', 'gzip')
          expect(ok.body.toString(), `server still serving after ${path}`).toBe('alive')
        }
        const locked = await raw(port, '/locked')
        expect(locked.body.toString()).toBe('Internal Server Error')

        // Client disconnect: the endless stream must stop being pulled.
        await new Promise<void>((resolve) => {
          const r = httpRequest({ host: '127.0.0.1', port, path: '/endless', headers: { 'Accept-Encoding': 'gzip' } }, (res) => {
            res.once('data', () => {
              r.destroy()
              resolve()
            })
          })
          r.on('error', () => resolve())
          r.end()
        })
        await new Promise((r) => setTimeout(r, 150))
        const first = Number((await raw(port, '/pulls')).body.toString())
        await new Promise((r) => setTimeout(r, 300))
        const second = Number((await raw(port, '/pulls')).body.toString())
        expect(second).toBe(first)
      } finally {
        await stop()
      }
    },
    30000,
  )
})
