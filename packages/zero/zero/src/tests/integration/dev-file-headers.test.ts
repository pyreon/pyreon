/**
 * `zero dev` sends the security headers with what Vite and the plugins of the
 * app answer, as a host sends them after the deploy: files from `public/`,
 * files of the source, pages. An answer with a framing header of its own
 * decides framing alone. The tools of the dev server and what `server.proxy`
 * forwards are nothing of the app: they get none.
 */
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer as createHttpServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { createServer, type UserConfig, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { frameAt, resolveSecurity, staticSecurityHeaders } from '../../security-headers'
import type { SecurityPlan } from '../../security-headers'
import type { ZeroConfig } from '../../types'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_BOOT_TIMEOUT_MS, DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const FIXTURE = resolve(import.meta.dirname, '.tmp-fixture-dev-file-headers')
const POLICY = "object-src 'none'; form-action 'self'; base-uri 'self'"
const NAMES = ['x-content-type-options', 'referrer-policy', 'permissions-policy', 'x-frame-options', 'content-security-policy']

let backend: Server
const servers: ViteDevServer[] = []

beforeAll(async () => {
  cpSync(resolve(import.meta.dirname, 'fixture-build'), FIXTURE, { recursive: true })
  for (const dir of ['public/embed', 'src/assets']) mkdirSync(join(FIXTURE, dir), { recursive: true })
  for (const file of ['public/doc.pdf', 'public/page.html', 'public/embed/card.html', 'public/embed/doc.pdf', 'src/assets/in-source.pdf']) writeFileSync(join(FIXTURE, file), 'file')
  backend = createHttpServer((_req, res) => {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN')
    res.end('backend')
  })
  await new Promise<void>((done) => void backend.listen(0, '127.0.0.1', done))
})

afterAll(async () => {
  for (const server of servers) await server.close()
  await new Promise((done) => backend.close(done))
  await rm(FIXTURE, { recursive: true, force: true })
})

/** A dev server; the returned function asks it for a path and gives the status and the security headers of the answer. */
async function dev(config: ZeroConfig, server: UserConfig['server'] = {}, paths: string[] = []): Promise<(path: string) => Promise<Record<string, unknown>>> {
  const vite = await createServer({
    cacheDir: testCacheDir(),
    root: FIXTURE,
    configFile: false,
    logLevel: 'silent',
    plugins: [
      pyreon(),
      ...zeroPlugin(config),
      {
        name: 'app-answers',
        configureServer(s) {
          s.middlewares.use((req, res, next) => {
            const path = req.url ?? ''
            if (!paths.includes(path)) return next()
            if (path.includes('own')) res.writeHead(200, { 'X-Frame-Options': 'SAMEORIGIN' })
            res.end('answer')
          })
        },
      },
    ],
    resolve: { conditions: ['bun'] },
    ssr: { resolve: { conditions: ['bun'] } },
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { port: 0, host: '127.0.0.1', ...server },
  })
  servers.push(vite)
  await vite.listen()
  const origin = new URL(vite.resolvedUrls?.local[0] ?? '').origin

  return async (path) => {
    const res = await devFetch(origin + path, path, { headers: { accept: 'text/html,*/*' } })
    await res.text()

    return { path, status: res.status, ...Object.fromEntries(NAMES.flatMap((name) => (res.headers.has(name) ? [[name, res.headers.get(name)]] : []))) }
  }
}

/** What a host sends for `path`. */
const hosted = (config: ZeroConfig, path: string): Record<string, unknown> => {
  const plan = resolveSecurity(config) as SecurityPlan
  const pairs = Object.entries(staticSecurityHeaders(plan, frameAt(plan, path)))

  return { path, status: 200, ...Object.fromEntries(pairs.map(([name, value]) => [name.toLowerCase(), value])) }
}

const none = (path: string): Record<string, unknown> => ({ path, status: 200 })

describe.each(['ssr', 'ssg', 'spa'] as const)("zero dev, mode: '%s'", { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, (mode) => {
  const config: ZeroConfig = { mode, routeRules: { '/embed/**': { frame: 'same-origin' } } }
  let ask: Awaited<ReturnType<typeof dev>>

  beforeAll(async () => {
    const target = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`
    ask = await dev(config, { proxy: { '/backend': { target } } }, ['/made.txt', '/own.html', '/api/own', '/__tool/', '/__tool/frame.html'])
  }, DEV_SERVER_BOOT_TIMEOUT_MS)

  it('files get what a host sends with them', async () => {
    for (const path of ['/doc.pdf', '/page.html', '/embed/card.html', '/embed/doc.pdf', '/src/assets/in-source.pdf', '/src/entry-client.ts', '/made.txt', '/']) {
      expect(await ask(path)).toEqual(hosted(config, path))
    }
    const outside = `/@fs${join(FIXTURE, 'src/assets/in-source.pdf')}`
    expect(await ask(outside)).toEqual(hosted(config, outside))
  })

  it('an answer with its own X-Frame-Options decides framing alone', async () => {
    for (const path of ['/own.html', '/api/own']) {
      expect(await ask(path)).toEqual({ ...hosted(config, path), 'x-frame-options': 'SAMEORIGIN', 'content-security-policy': POLICY })
    }
  })

  it('the tools of the dev server get none', async () => {
    for (const path of ['/@vite/client', '/__tool/', '/__tool/frame.html']) expect(await ask(path)).toEqual(none(path))
  })

  it('what `server.proxy` forwards keeps the headers of its server', async () => {
    for (const path of ['/backend/page', '/backend/page.html']) expect(await ask(path)).toEqual({ ...none(path), 'x-frame-options': 'SAMEORIGIN' })
  })
})

describe("zero dev beside the headers of the app's Vite config", { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, () => {
  it.each(['ssg', 'spa'] as const)("mode: '%s': an own X-Frame-Options in `server.headers` decides framing alone", async (mode) => {
    const ask = await dev({ mode }, { headers: { 'X-Frame-Options': 'SAMEORIGIN' } })
    for (const path of ['/', '/doc.pdf', '/page.html']) {
      expect(await ask(path)).toEqual({ ...hosted({}, path), 'x-frame-options': 'SAMEORIGIN', 'content-security-policy': POLICY })
    }
  })

  it('under a base path', async () => {
    const config: ZeroConfig = { mode: 'spa', base: '/app/', routeRules: { '/embed/**': { frame: 'same-origin' } } }
    const ask = await dev(config, {}, ['/app/__tool/', '/app/__tool/frame.html'])
    const outside = `/app/@fs${join(FIXTURE, 'src/assets/in-source.pdf')}`
    for (const path of ['/app/', '/app/doc.pdf', '/app/embed/doc.pdf', outside]) expect(await ask(path)).toEqual(hosted(config, path))
    for (const path of ['/app/@vite/client', '/app/__tool/', '/app/__tool/frame.html']) expect(await ask(path)).toEqual(none(path))
  })

  it('`security: false` adds none', async () => {
    const ask = await dev({ mode: 'spa', security: false })
    for (const path of ['/', '/doc.pdf']) expect(await ask(path)).toEqual(none(path))
  })
})
