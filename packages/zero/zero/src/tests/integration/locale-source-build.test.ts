/**
 * Real-build test of the one locale source: a `zero build` of an SSR app with
 * `zero({ i18n })`, ONE module-level `createI18n({ locale: routeLocale })`
 * under `<I18nProvider>`, and a page that renders `t()`, `@pyreon/format`'s
 * `formatNumber` and the i18n locale. The BUILT `dist/server/entry-server.js`
 * handler is driven directly.
 *
 * - concurrent requests for `/ar/about`, `/de/about` and `/about` each render
 *   their own `<html lang dir>`, translation and number format (the module
 *   instance never shares a locale across requests);
 * - nothing a visitor sends reaches `<html lang>` unless it is a configured
 *   locale: an unknown prefix, a crafted cookie, a crafted Accept-Language;
 * - the Accept-Language redirect at the root stays out of shared caches.
 */
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import pyreon from '@pyreon/vite-plugin'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const TEMPLATE = resolve(import.meta.dirname, '../../../../create-zero/templates/_shared/src/entry-server.ts')
// A PRIVATE copy: zero materializes its build entries inside the root, and other suites build in parallel.
const FIXTURE = resolve(import.meta.dirname, '.tmp-fixture-locale-source')
cpSync(resolve(import.meta.dirname, 'fixture-locale-source'), FIXTURE, { recursive: true })
writeFileSync(join(FIXTURE, 'src/entry-server.ts'), readFileSync(TEMPLATE, 'utf-8').replaceAll('{{ssrMode}}', 'string'))
const DIST = join(FIXTURE, 'dist-locale')
let handler: (req: Request) => Promise<Response>

beforeAll(async () => {
  await rm(DIST, { recursive: true, force: true })
  await build({
    cacheDir: testCacheDir(),
    root: FIXTURE,
    configFile: false,
    logLevel: 'error',
    plugins: [pyreon(), ...zeroPlugin({ mode: 'ssr', i18n: { locales: ['en', 'de', 'ar'], defaultLocale: 'en' } })],
    resolve: { conditions: ['bun'] },
    build: { outDir: 'dist-locale', emptyOutDir: true },
  })
  // The test process already loaded @pyreon/* from src (for the build); the built bundle carries its own copy.
  process.env.PYREON_SINGLE_INSTANCE = 'silent'
  const mod = (await import(pathToFileURL(join(DIST, 'server', 'entry-server.js')).href)) as {
    default: (req: Request) => Promise<Response>
  }
  handler = mod.default
}, 180_000)

afterAll(async () => {
  await rm(FIXTURE, { recursive: true, force: true })
})

async function get(path: string, headers: Record<string, string> = {}) {
  const res = await handler(new Request(`https://site.test${path}`, { headers }))
  const html = await res.text()
  const htmlTag = html.match(/<html[^>]*>/)?.[0] ?? ''

  return {
    res,
    html,
    lang: htmlTag.match(/\slang="([^"]*)"/)?.[1],
    dir: htmlTag.match(/\sdir="([^"]*)"/)?.[1],
    out: html.match(/<p id="out">([^<]*)<\/p>/)?.[1],
  }
}

const num = (locale: string) => new Intl.NumberFormat(locale).format(1234.5)

describe('built SSR app: one locale source', () => {
  it('concurrent requests each render their own lang, dir, translation and numbers', async () => {
    const pages = await Promise.all([get('/ar/about?d=30'), get('/de/about?d=0'), get('/about?d=15'), get('/de/about?d=5')])
    expect(pages.map((p) => [p.res.status, p.lang, p.dir, p.out])).toEqual([
      [200, 'ar', 'rtl', `مرحبا|${num('ar')}|ar`],
      [200, 'de', 'ltr', `Hallo|${num('de')}|de`],
      [200, 'en', 'ltr', `Hello|${num('en')}|en`],
      [200, 'de', 'ltr', `Hallo|${num('de')}|de`],
    ])
    // One <html> start tag, so no second lang the template's `lang="en"` left behind.
    for (const p of pages) expect(p.html.match(/<html[\s>]/g)).toHaveLength(1)
  })

  it('an unknown locale prefix never reaches <html lang>', async () => {
    for (const path of ['/xx/about', '/de%22%20onload=%22x/about', '/..%2F..%2Fetc/about']) {
      const page = await get(path)
      expect([path, page.lang, page.dir]).toEqual([path, 'en', 'ltr'])
    }
  })

  it('a crafted cookie or Accept-Language is ignored: no redirect, the default locale', async () => {
    for (const headers of [
      { cookie: 'locale=../../x' },
      { cookie: 'locale=de%22%3E%3Cscript%3E' },
      { 'accept-language': '"><script>,x-evil' },
    ]) {
      const page = await get('/', headers)
      expect([page.res.status, page.res.headers.get('location'), page.lang]).toEqual([200, null, 'en'])
    }
  })

  it('the Accept-Language redirect at the root is private and varies by language and cookie', async () => {
    const { res } = await get('/', { 'accept-language': 'ar-EG,ar;q=0.9' })
    expect([res.status, res.headers.get('location'), res.headers.get('cache-control')]).toEqual([302, '/ar/', 'private, no-store'])
    expect(res.headers.get('vary')).toMatch(/^Accept-Language, Cookie\b/)
  })
})
