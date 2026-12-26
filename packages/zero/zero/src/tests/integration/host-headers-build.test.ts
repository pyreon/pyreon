/**
 * Real builds for the security headers of what a host serves WITHOUT zero's
 * server: a `mode: 'spa'` build runs no adapter, so `host-headers-plugin.ts`
 * writes its `_headers`; an SSG build gets it from the adapter; `vite preview`
 * sends the headers itself. A user's `public/_headers` wins.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build, type InlineConfig, preview } from 'vite'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import type { ZeroConfig } from '../../types'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const FIXTURE = resolve(import.meta.dirname, '.tmp-fixture-host-headers')
cpSync(resolve(import.meta.dirname, 'fixture-build'), FIXTURE, { recursive: true })
const HEADERS = join(FIXTURE, 'dist', '_headers')
const CSP = "object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'"

const vite = (config: ZeroConfig) => ({
  cacheDir: testCacheDir(),
  root: FIXTURE,
  configFile: false as const,
  logLevel: 'error' as const,
  plugins: [pyreon(), ...zeroPlugin(config)],
  resolve: { conditions: ['bun'] },
  build: { outDir: 'dist', emptyOutDir: true },
})

afterEach(() => vi.restoreAllMocks())

afterAll(async () => {
  await rm(FIXTURE, { recursive: true, force: true })
})

describe('security headers of a real static build', () => {
  it("mode: 'spa' writes `_headers`, and the static adapter prints the nginx and Caddy lines", async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await build(vite({ mode: 'spa', adapter: 'static', buildSummary: false }))
    const text = readFileSync(HEADERS, 'utf-8')
    expect(text).toContain('/*\n  X-Content-Type-Options: nosniff\n')
    expect(text).toContain('  X-Frame-Options: DENY\n')
    expect(text).toContain(`  Content-Security-Policy: ${CSP}\n`)
    expect(text).not.toContain('Strict-Transport-Security')
    const printed = log.mock.calls.flat().join('\n')
    expect(printed).toContain('add_header X-Frame-Options "DENY" always;')
    expect(printed).toContain('    X-Frame-Options "DENY"')
  }, 180_000)

  it("mode: 'ssr' with the static adapter, every page prerendered: the same file and the same lines", async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const home = join(FIXTURE, 'src/routes/index.ts')
    const source = readFileSync(home, 'utf-8')
    writeFileSync(home, `${source}\nexport const renderMode = 'ssg'\n`)
    try {
      await build(vite({ mode: 'ssr', adapter: 'static', buildSummary: false, routeRules: { '/embed/**': { frame: 'same-origin' } } }))
    } finally {
      writeFileSync(home, source)
    }
    const text = readFileSync(HEADERS, 'utf-8')
    expect(text).toContain('/*\n  X-Content-Type-Options: nosniff\n')
    expect(text).toContain('  X-Frame-Options: DENY\n')
    const printed = log.mock.calls.flat().join('\n')
    expect(printed.match(/add_header X-Frame-Options "DENY" always;/g)).toHaveLength(1)
    expect(printed).toContain('  # /embed/**: X-Frame-Options: SAMEORIGIN')
  }, 180_000)

  it('security: false writes no `_headers`', async () => {
    await build(vite({ mode: 'spa', adapter: 'static', security: false, buildSummary: false }))
    expect(existsSync(join(FIXTURE, 'dist', 'index.html'))).toBe(true)
    expect(existsSync(HEADERS)).toBe(false)
  }, 180_000)

  it("mode: 'ssg' keeps a header the app's public/_headers sets, and adds the rest", async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    mkdirSync(join(FIXTURE, 'public'), { recursive: true })
    writeFileSync(join(FIXTURE, 'public', '_headers'), '/*\n  X-Frame-Options: SAMEORIGIN\n')
    try {
      await build(vite({ mode: 'ssg', adapter: 'cloudflare', buildSummary: false }))
    } finally {
      await rm(join(FIXTURE, 'public'), { recursive: true, force: true })
    }
    const text = readFileSync(HEADERS, 'utf-8')
    expect(text.match(/X-Frame-Options: .*/g)).toEqual(['X-Frame-Options: SAMEORIGIN'])
    expect(text).toContain('X-Content-Type-Options: nosniff')
    // The app's framing decision wins whole: no `frame-ancestors` that says something else.
    expect(text).not.toContain('frame-ancestors')
  }, 180_000)

  it.each(['ssg', 'spa', 'ssr'] as const)("mode: '%s' stops for a frame list the app's own policy would lose, also with the platform's adapter", async (mode) => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // No `adapter` in the config: zero picks the one of the platform it builds on.
    vi.stubEnv('CF_PAGES', '1')
    mkdirSync(join(FIXTURE, 'public'), { recursive: true })
    writeFileSync(join(FIXTURE, 'public', '_headers'), "/*\n  Content-Security-Policy: default-src 'self'\n")
    try {
      await expect(
        build(vite({ mode, buildSummary: false, routeRules: { '/embed/**': { frame: ['https://partner.example'] } } })),
      ).rejects.toThrow("/embed/*\n  Content-Security-Policy: default-src 'self'; frame-ancestors https://partner.example\n")
    } finally {
      vi.unstubAllEnvs()
      await rm(join(FIXTURE, 'public'), { recursive: true, force: true })
    }
  }, 180_000)

  it('says in watch mode why they cannot be written, and builds the next change', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {})
    const own = join(FIXTURE, 'public', '_headers')
    const trigger = join(FIXTURE, 'changed.txt')
    mkdirSync(join(FIXTURE, 'public'), { recursive: true })
    writeFileSync(own, "/*\n  Content-Security-Policy: default-src 'self'\n")
    writeFileSync(trigger, '')
    const config = vite({ mode: 'spa', buildSummary: false, routeRules: { '/embed/**': { frame: ['https://partner.example'] } } })
    const watched: InlineConfig = {
      ...config,
      plugins: [
        ...config.plugins,
        {
          name: 'test-watch-trigger',
          buildStart() {
            this.addWatchFile(trigger)
          },
        },
      ],
      // Polling: a Mac tells late of files that were written before the watcher started.
      build: { ...config.build, watch: { chokidar: { usePolling: true, interval: 50 } } },
    }
    const watcher = await build(watched)
    if (!('close' in watcher)) throw new Error('Vite returned no watcher')
    try {
      const reason = expect.stringContaining('frame-ancestors https://partner.example')
      await vi.waitFor(() => expect(printed).toHaveBeenCalledWith(reason), { timeout: 60_000, interval: 100 })

      writeFileSync(own, '/*\n  X-Own: yes\n')
      writeFileSync(trigger, 'changed')
      const written = () => readFileSync(HEADERS, 'utf-8')
      await vi.waitFor(() => expect(written()).toMatch(/X-Frame-Options: DENY[^]*X-Own: yes/), { timeout: 60_000, interval: 100 })
    } finally {
      await watcher.close()
      await rm(join(FIXTURE, 'public'), { recursive: true, force: true })
    }
  }, 180_000)

  it('vite preview sends them, per-path framing included', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const config = vite({
      mode: 'spa',
      adapter: 'static',
      buildSummary: false,
      routeRules: { '/embed/**': { frame: 'same-origin' } },
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await build(config)
    const server = await preview({ ...config, preview: { port: 0, host: '127.0.0.1' } })
    try {
      const address = server.httpServer.address()
      const origin = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`
      const frames: (string | null)[] = []
      for (const path of ['/', '/embed/card']) {
        const res = await fetch(origin + path, { headers: { accept: 'text/html' } })
        await res.text()
        expect(res.headers.get('x-content-type-options')).toBe('nosniff')
        frames.push(res.headers.get('x-frame-options'))
      }
      expect(frames).toEqual(['DENY', 'SAMEORIGIN'])
    } finally {
      await server.close()
    }
  }, 180_000)

  it('vite preview: an own X-Frame-Options decides framing alone, and `preview.proxy` keeps the headers of its server', async () => {
    const backend = createHttpServer((_req, res) => void res.writeHead(200, { 'X-Frame-Options': 'SAMEORIGIN' }).end('backend'))
    await new Promise<void>((done) => void backend.listen(0, '127.0.0.1', done))
    const config = vite({ mode: 'spa', adapter: 'node', buildSummary: false })
    await build(config)
    const server = await preview({
      ...config,
      plugins: [...config.plugins, { name: 'app-answers', configurePreviewServer: (s) => void s.middlewares.use('/own', (_req, res) => void res.writeHead(200, { 'X-Frame-Options': 'SAMEORIGIN' }).end('own')) }],
      preview: {
        port: 0,
        host: '127.0.0.1',
        headers: { 'X-Frame-Options': 'SAMEORIGIN' },
        proxy: { '/backend': `http://127.0.0.1:${(backend.address() as AddressInfo).port}` },
      },
    })
    try {
      const origin = `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`
      const answers: unknown[] = []
      for (const path of ['/', '/_headers', '/own', '/backend']) {
        const res = await fetch(origin + path, { headers: { accept: 'text/html' } })
        await res.text()
        answers.push([path, res.headers.get('x-frame-options'), res.headers.get('content-security-policy')])
      }
      const policy = CSP.replace("; frame-ancestors 'none'", '')
      expect(answers).toEqual([['/', 'SAMEORIGIN', policy], ['/_headers', 'SAMEORIGIN', policy], ['/own', 'SAMEORIGIN', policy], ['/backend', 'SAMEORIGIN', null]])
    } finally {
      await server.close()
      await new Promise((done) => backend.close(done))
    }
  }, 180_000)
})
