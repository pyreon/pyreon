/**
 * `revalidateHandler` in a real app, as the docs write it: `src/entry-server.ts`
 * exports the server, an API route imports it. Built and run on the node adapter's
 * entry, and on the dev server.
 */
import { cpSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { allowSecondCopyOfRegistered } from '@pyreon/reactivity'
import pyreon from '@pyreon/vite-plugin'
import { build, createServer, type InlineConfig, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ZeroConfig } from '../../types'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_BOOT_TIMEOUT_MS, DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const SECRET = 'a-secret-for-this-test'
const FIXTURE = resolve(import.meta.dirname, 'fixture-revalidate')
// A PRIVATE copy: zero writes its build entries inside the root.
const APP = resolve(import.meta.dirname, '.tmp-fixture-revalidate')

const viteConfig = (zero: ZeroConfig, more: InlineConfig): InlineConfig => ({
  cacheDir: testCacheDir(),
  root: APP,
  configFile: false,
  logLevel: 'error',
  plugins: [pyreon(), ...zeroPlugin({ buildSummary: false, ...zero })],
  resolve: { conditions: ['bun'] },
  ...more,
})

const call = (origin: string, path: string, secret = SECRET): Request =>
  new Request(`${origin}/api/_pyreon-revalidate?path=${encodeURIComponent(path)}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${secret}` },
  })

/** One build, and what it warned about. */
async function buildApp(zero: ZeroConfig, outDir: string): Promise<{ dist: string; warnings: string[] }> {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await build(viteConfig(zero, { build: { outDir, emptyOutDir: true } }))

    return { dist: join(APP, outDir), warnings: warn.mock.calls.map(([line]) => String(line)) }
  } finally {
    warn.mockRestore()
  }
}

const aboutTimes = (warnings: string[]) => warnings.filter((line) => line.includes('export a `revalidate` time'))

beforeAll(async () => {
  await rm(APP, { recursive: true, force: true })
  cpSync(FIXTURE, APP, { recursive: true })
  process.env.PYREON_REVALIDATE_SECRET = SECRET
  // The test process already loaded @pyreon/* from src; the built bundle carries its own copy.
  process.env.PYREON_SINGLE_INSTANCE = 'silent'
})

afterAll(async () => {
  delete process.env.PYREON_REVALIDATE_SECRET
  delete process.env.PYREON_SINGLE_INSTANCE
  await rm(APP, { recursive: true, force: true })
})

describe('a build with a server', () => {
  let output: Awaited<ReturnType<typeof buildApp>>
  let handler: (req: Request) => Promise<Response>

  beforeAll(async () => {
    output = await buildApp({ mode: 'ssr' }, 'dist-server')
    const entry = pathToFileURL(join(output.dist, 'server', 'entry-server.js')).href
    allowSecondCopyOfRegistered({ rebind: true })
    handler = ((await import(entry)) as { default: typeof handler }).default
  }, 180_000)

  const get = async (path: string) => {
    const res = await handler(new Request(`https://site.test${path}`))

    return `${res.headers.get('x-isr-cache')} ${/<main>(.*?)<\/main>/.exec(await res.text())?.[1]}`
  }
  const revalidate = async (path: string, secret?: string) => {
    const res = await handler(call('https://site.test', path, secret))

    return { status: res.status, body: await res.text() }
  }

  it('a call makes the page fresh for the next visitor', async () => {
    expect([await get('/posts/1'), await get('/posts/1')]).toEqual(['MISS render 1', 'HIT render 1'])
    expect(await revalidate('/posts/1')).toEqual({ status: 200, body: '{"accepted":true,"path":"/posts/1"}' })
    expect(await get('/posts/1')).toBe('MISS render 2')
  })

  it('refuses a wrong secret, and a path that is not for it', async () => {
    expect((await revalidate('/posts/1', 'wrong')).status).toBe(403)
    expect(await revalidate('/')).toEqual({ status: 404, body: 'Not found' })
    expect(await revalidate('/admin')).toEqual({ status: 404, body: 'Not found' })
    expect(await get('/posts/1')).toBe('HIT render 2')
  })

  it('does not claim that a file changed', async () => {
    const { status, body } = await revalidate('/about')
    expect([status, JSON.parse(body)]).toEqual([409, { accepted: false, path: '/about', reason: expect.stringContaining('file') }])
  })

  it('names the page whose time has no effect, once', () => {
    const lines = aboutTimes(output.warnings)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('no effect: /news.\n')
    expect(lines[0]).toContain("export const renderMode = 'isr'")
  })

  it('puts no list of the pages into the output', () => {
    const files = readdirSync(output.dist, { recursive: true }).map(String)
    expect(files.length).toBeGreaterThan(5)
    expect(files.filter((file) => file.includes('_pyreon-revalidate.json'))).toEqual([])
    expect(readFileSync(join(output.dist, 'server', 'entry-server.js'), 'utf8')).not.toContain('_pyreon-revalidate.json')
  })
})

describe('a build without a server', () => {
  it('names the page too, with a way out that needs none', async () => {
    // The page with `renderMode = 'isr'` needs a server, so such a build refuses it.
    const post = join('src', 'routes', 'posts', '[id].ts')
    rmSync(join(APP, post))
    const { warnings } = await buildApp({ mode: 'ssg', ssg: { paths: ['/', '/about', '/news'] } }, 'dist-static').finally(() =>
      cpSync(join(FIXTURE, post), join(APP, post)),
    )
    const lines = aboutTimes(warnings)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('no effect: /news.\n')
    expect(lines[0]).toContain("zero({ mode: 'isr' })")
  }, 180_000)
})

describe('the dev server', { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, () => {
  let server: ViteDevServer
  let origin: string

  beforeAll(async () => {
    const config = viteConfig({ mode: 'ssr' }, {
      ssr: { resolve: { conditions: ['bun'] } },
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { port: 0 },
    })
    server = await createServer(config)
    await server.listen()
    const address = server.httpServer?.address()
    if (address && typeof address === 'object') origin = `http://localhost:${address.port}`
  }, DEV_SERVER_BOOT_TIMEOUT_MS)

  afterAll(async () => {
    await server?.close()
  })

  it('gives the same answers as the built server', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const revalidate = async (path: string) => {
      const request = call(origin, path)
      const res = await devFetch(request.url, `revalidate ${path}`, { method: 'POST', headers: request.headers })

      return [res.status, await res.text()]
    }
    try {
      expect(await revalidate('/posts/1')).toEqual([200, '{"accepted":true,"path":"/posts/1"}'])
      expect((await revalidate('/about'))[0]).toBe(409)
      expect(await revalidate('/')).toEqual([404, 'Not found'])
      expect(log.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('revalidateHandler'))).toEqual([
        '[Pyreon] revalidateHandler refused "/": the route / exports no `revalidate`.',
      ])
    } finally {
      log.mockRestore()
    }
  })
})
