/**
 * A route whose `search` refuses the address without parameters (a key with no
 * default). In dev the not-found page says which route, which key and what to
 * write: the route is there, so nobody would look for a missing default. A
 * prerendered page is the page without a query, so SSG has none to write and
 * reports the same reason.
 */
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { build, createServer, type ViteDevServer } from 'vite'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_BOOT_TIMEOUT_MS, DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const FIXTURE = resolve(import.meta.dirname, 'fixture-search-refused')
const NOTE = 'is not found at an address without "token"'

describe('dev', { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, () => {
  let server: ViteDevServer
  let origin = ''
  const get = (path: string): Promise<Response> => devFetch(`${origin}${path}`, `GET ${path}`, { observe: () => origin })

  beforeAll(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    server = await createServer({
      cacheDir: testCacheDir(),
      root: FIXTURE,
      configFile: false,
      plugins: [pyreon(), zeroPlugin({ mode: 'ssr' })],
      resolve: { conditions: ['bun'] },
      ssr: { resolve: { conditions: ['bun'] } },
      optimizeDeps: {
        exclude: [
          '@pyreon/core',
          '@pyreon/reactivity',
          '@pyreon/router',
          '@pyreon/runtime-dom',
          '@pyreon/runtime-server',
          '@pyreon/head',
          '@pyreon/server',
          '@pyreon/vite-plugin',
        ],
      },
      server: { port: 0 },
      logLevel: 'silent',
    })
    await server.listen()
    const address = server.httpServer?.address()
    if (address && typeof address === 'object') origin = `http://localhost:${address.port}`
  }, DEV_SERVER_BOOT_TIMEOUT_MS)

  afterAll(async () => {
    vi.restoreAllMocks()
    await server?.close()
  })

  it('the not-found page says why', async () => {
    const res = await get('/reset')
    const html = await res.text()
    expect(res.status).toBe(404)
    expect(html).toContain('Fixture Not Found')
    expect(html).not.toContain('Choose a password')
    expect(html).toContain('data-pyreon-dev-note')
    expect(html).toContain(NOTE)
  })

  it('a page that is there, and a path no route matches, carry no note', async () => {
    const found = await get('/reset?token=t')
    expect(found.status).toBe(200)
    expect(await found.text()).toContain('Choose a password')

    const missing = await get('/nowhere')
    const html = await missing.text()
    expect(missing.status).toBe(404)
    expect(html).toContain('Fixture Not Found')
    expect(html).not.toContain('data-pyreon-dev-note')
  })
})

describe('ssg', () => {
  const out = mkdtempSync(join(tmpdir(), 'pyreon-search-refused-'))
  const read = (file: string): string => readFileSync(join(out, file), 'utf8')
  let failure: unknown

  beforeAll(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await build({
      cacheDir: testCacheDir(),
      root: FIXTURE,
      configFile: false,
      logLevel: 'silent',
      plugins: zeroPlugin({ mode: 'ssg' }),
      resolve: { conditions: ['bun'] },
      build: { outDir: out, emptyOutDir: true },
    }).catch((err: unknown) => (failure = err))
  }, 120_000)

  afterAll(async () => {
    vi.restoreAllMocks()
    await rm(out, { recursive: true, force: true })
  })

  it('fails without the page, and reports the reason', () => {
    expect(existsSync(join(out, 'reset/index.html'))).toBe(false)
    expect(String(failure)).toContain('1 page failed to prerender: /reset.')
    const report = readFileSync(join(FIXTURE, 'node_modules/.cache/pyreon-zero/ssg-errors.json'), 'utf8')
    const { errors } = JSON.parse(report) as { errors: { path: string; message: string }[] }
    expect(errors.map((error) => error.path)).toEqual(['/reset'])
    expect(errors[0]!.message).toContain(`/reset was not prerendered. [Pyreon Router] "/reset" ${NOTE}`)
  })

  it('still writes a page with defaults for the empty query, which it states; the not-found page states nothing', () => {
    expect(read('list/index.html')).toContain('page 1')
    expect(read('list/index.html')).toContain('<meta name="pyreon-query" content="">')
    expect(read('404.html')).toContain('Fixture Not Found')
    expect(read('404.html')).not.toContain('pyreon-query')
  })
})
