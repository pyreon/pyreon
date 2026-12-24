/**
 * `seoMiddleware` in one app, as a dev server and as a built server, each at
 * the root and under a base (#5576): the same requests, the same answers.
 *
 * A dev server never asked an app's middleware for a path with an extension,
 * so its sitemap was the HTML template there. On the built server the
 * middleware did not know the base.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import pyreon from '@pyreon/vite-plugin'
import { build, createServer, type Plugin } from 'vite'
import { afterAll, describe, expect, it } from 'vitest'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import type { ZeroConfig } from '../../types'
import { DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const SITE = 'https://site.example'
const FIXTURE = resolve(import.meta.dirname, 'fixture-seo-middleware')
const scratch = mkdtempSync(join(tmpdir(), 'pyreon-seo-middleware-'))
const HTML = { accept: 'text/html' }

afterAll(() => rmSync(scratch, { recursive: true, force: true }))

interface Answer {
  status: number
  type: string
  text: string
}

/** Answers for paths, in the order of the paths. */
type Ask = (paths: string[], headers?: Record<string, string>) => Promise<Answer[]>

const config = (base: string, options: ZeroConfig = {}, ...plugins: Plugin[]) => ({
  root: FIXTURE,
  configFile: false as const,
  logLevel: 'error' as const,
  plugins: [pyreon(), ...zeroPlugin({ mode: 'ssr', base, ...options }), ...plugins],
  resolve: { conditions: ['bun'] },
  ssr: { resolve: { conditions: ['bun'] } },
})

async function onDevServer(base: string, use: (ask: Ask, origin: string) => Promise<void>, options?: ZeroConfig, ...plugins: Plugin[]): Promise<void> {
  const server = await createServer({ cacheDir: testCacheDir(), ...config(base, options, ...plugins), server: { port: 0, host: '127.0.0.1' } })
  try {
    await server.listen()
    const origin = `http://127.0.0.1:${(server.httpServer!.address() as { port: number }).port}`
    await use(async (paths, headers = {}) => {
      const answers: Answer[] = []
      for (const path of paths) {
        const response = await devFetch(origin + path, path, { headers })
        answers.push({ status: response.status, type: response.headers.get('content-type') ?? '', text: await response.text() })
      }

      return answers
    }, origin)
  } finally {
    await server.close()
  }
}

/** Runs the built server as a host does: in a folder without the sources and `node_modules`. */
async function onBuiltServer(base: string, use: (ask: Ask, dist: string) => Promise<void>, options?: ZeroConfig): Promise<void> {
  const dist = mkdtempSync(join(scratch, 'dist-'))
  await build({ cacheDir: testCacheDir(), ...config(base, options), build: { outDir: dist, emptyOutDir: true } })
  const entry = pathToFileURL(join(dist, 'server', 'entry-server.js')).href
  await use(async (paths, headers = {}) => {
    const script = `const handler = (await import(${JSON.stringify(entry)})).default
const answers = []
for (const path of ${JSON.stringify(paths)}) {
  const response = await handler(new Request('http://localhost' + path, { headers: ${JSON.stringify(headers)} }))
  answers.push({ status: response.status, type: response.headers.get('content-type') ?? '', text: await response.text() })
}
process.stdout.write(JSON.stringify(answers))`

    return JSON.parse(execFileSync('node', ['--input-type=module', '-e', script], { encoding: 'utf8', cwd: dist })) as Answer[]
  }, dist)
}

const all = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].map((match) => match[1]!)

describe.each([
  ['dev server', onDevServer],
  ['built server', onBuiltServer],
])('seoMiddleware on a %s', (_, start) => {
  it.each([
    { base: '/', prefix: '' },
    { base: '/app/', prefix: '/app' },
  ])('base $base: the three files, and each address in them opens its page', async ({ base, prefix }) => {
    await start(base, async (ask) => {
      // `robots.txt` belongs to the site, not to the app. A crawler sends no `Accept: text/html`, a browser does.
      const files = ['/robots.txt', `${prefix}/sitemap.xml`, `${prefix}/rss.xml`, `${prefix}/feed.json`]
      const answers = await ask(files)

      expect(answers.map(({ status, type }) => `${status} ${type}`)).toEqual([
        '200 text/plain',
        '200 application/xml',
        '200 application/rss+xml; charset=utf-8',
        '200 application/json',
      ])
      expect(await ask(files, HTML)).toEqual(answers)
      const [robots, sitemap, feed] = answers.map(({ text }) => text) as [string, string, string]

      expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`)
      const pages = all(sitemap, /<loc>([^<]*)/g)

      expect([...pages].sort()).toEqual([`${SITE}${prefix && base}`, `${SITE}${prefix}/about`])
      expect(all(sitemap, /hreflang="de" href="([^"]*)"/g)).toEqual([`${SITE}${prefix}/de/about`])
      expect(all(feed, /<link>([^<]*)/g)).toEqual([SITE + prefix, `${SITE}${prefix}/about`])

      const addresses = [...pages, `${SITE}${prefix}/de/about`].map((url) => new URL(url).pathname)
      const opened = await ask(addresses, HTML)

      expect(opened.map(({ status, text }) => `${status} ${all(text, /<main id="([^"]*)"/g)[0]}`).sort()).toEqual(['200 about', '200 de-about', '200 home'])
    })
  }, DEV_SERVER_TEST_TIMEOUT_MS)

  it('lists the pages of every language of the app, and leaves one out in every language', async () => {
    // `/de/about` is a page in a folder of this app, and the sitemap has it as the German one of `/about`.
    const i18n = { locales: ['en', 'cs'], defaultLocale: 'en' }
    await start(
      '/app/',
      async (ask) => {
        const [sitemap] = await ask(['/app/sitemap.xml'])

        expect(all(sitemap!.text, /<loc>https:..site.example([^<]*)/g).sort()).toEqual(['/app/', '/app/about', '/app/cs', '/app/cs/about', '/app/cs/de/about'])
      },
      { i18n },
    )
  }, DEV_SERVER_TEST_TIMEOUT_MS)
})

describe('the `sitemap.xml` of a build with languages', () => {
  it.each([
    { strategy: 'prefix-except-default', en: '' },
    { strategy: 'prefix', en: '/en' },
  ] as const)('strategy $strategy: names every page of every language, and each address opens its page', async ({ strategy, en }) => {
    // `/de/about` is a page in a folder of this app; its languages are English and Czech.
    const i18n = { locales: ['en', 'cs'], defaultLocale: 'en', strategy }
    const seo = { sitemap: { origin: SITE, exclude: ['/de', '/drafts'] } }
    await onBuiltServer(
      '/app/',
      async (ask, dist) => {
        const pages = all(readFileSync(join(dist, 'sitemap.xml'), 'utf8'), /<loc>https:..site.example([^<]*)/g)

        expect([...pages].sort()).toEqual([`/app${en || '/'}`, `/app${en}/about`, '/app/cs', '/app/cs/about'].sort())
        expect((await ask(pages, HTML)).map(({ status, text }) => `${status} ${all(text, /<main id="([^"]*)"/g)[0]}`).sort()).toEqual(['200 about', '200 about', '200 home', '200 home'])
      },
      { i18n, seo },
    )
  }, DEV_SERVER_TEST_TIMEOUT_MS)
})

describe('a path with an extension on a dev server', () => {
  it.each(['/', '/app/'])('base %s: a file is served before the middleware is asked, and other plugins still get what nobody answered', async (base) => {
    const rpc: Plugin = {
      name: 'user-rpc',
      configureServer: (server) => {
        server.middlewares.use((req, res, next) => (req.url === '/rpc/user.add' ? res.end(`rpc ${req.method}`) : next()))

        return () => {
          server.middlewares.use((req, res, next) => (req.originalUrl?.endsWith('/post.add') ? res.end(`rpc ${req.method}`) : next()))
        }
      },
    }
    await onDevServer(
      base,
      async (ask, origin) => {
        expect((await ask([`${base}own.txt`]))[0]).toMatchObject({ status: 200, text: 'the file\n' })
        // The second one is outside of the base.
        for (const path of [`${base}post.add`, '/rpc/user.add']) {
          const post = await devFetch(origin + path, 'a call to a plugin of the app', { method: 'POST', body: '{}' })

          expect(`${path} ${post.status} ${await post.text()}`).toBe(`${path} 200 rpc POST`)
        }
      },
      {},
      rpc,
    )
  }, DEV_SERVER_TEST_TIMEOUT_MS)
})
