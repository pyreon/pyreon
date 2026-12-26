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
 * - `<html lang>` is always a configured locale, whatever the prefix, the
 *   cookie and Accept-Language say;
 * - the Accept-Language redirect at the root stays out of shared caches.
 *
 * Run for three builds: string SSR, streaming SSR, and ISR. Under ISR the
 * cache key is the URL, and the URL carries the resolved locale: a cached
 * page is served only to visitors of that locale's URL, whatever language
 * the visitor who filled the cache sent, and the root (where the language
 * is negotiated per visitor) is never answered from another visitor's
 * redirect.
 */
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { allowSecondCopyOfRegistered } from '@pyreon/reactivity'
import pyreon from '@pyreon/vite-plugin'
import { build as viteBuild } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const TEMPLATE = resolve(import.meta.dirname, '../../../../create-zero/templates/_shared/src/entry-server.ts')
const SOURCE = resolve(import.meta.dirname, 'fixture-locale-source')
const I18N = { locales: ['en', 'de', 'ar'], defaultLocale: 'en' }

interface Build {
  name: string
  ssrMode: 'string' | 'stream'
  zero: Parameters<typeof zeroPlugin>[0]
}

const BUILDS: Build[] = [
  { name: 'string SSR', ssrMode: 'string', zero: { mode: 'ssr', i18n: I18N } },
  { name: 'streaming SSR', ssrMode: 'stream', zero: { mode: 'ssr', i18n: I18N } },
  { name: 'ISR', ssrMode: 'string', zero: { mode: 'isr', isr: { revalidate: 60 }, i18n: I18N } },
]

/** Builds the fixture with one zero config into a PRIVATE copy (zero materializes entries in the root; suites build in parallel). */
async function buildApp(build: Build): Promise<{ handler: (req: Request) => Promise<Response>; cleanup: () => Promise<void> }> {
  const slug = build.name.replace(/\W+/g, '-').toLowerCase()
  const fixture = resolve(import.meta.dirname, `.tmp-fixture-locale-source-${slug}`)
  await rm(fixture, { recursive: true, force: true })
  cpSync(SOURCE, fixture, { recursive: true })
  writeFileSync(join(fixture, 'src/entry-server.ts'), readFileSync(TEMPLATE, 'utf-8').replaceAll('{{ssrMode}}', build.ssrMode))
  await viteBuild({
    cacheDir: testCacheDir(),
    root: fixture,
    configFile: false,
    logLevel: 'error',
    plugins: [pyreon(), ...zeroPlugin(build.zero)],
    resolve: { conditions: ['bun'] },
    build: { outDir: 'dist-locale', emptyOutDir: true },
  })
  // The test process already loaded @pyreon/* from src (for the build); the built bundle carries its own copy.
  process.env.PYREON_SINGLE_INSTANCE = 'silent'
  allowSecondCopyOfRegistered({ rebind: true })
  const mod = (await import(pathToFileURL(join(fixture, 'dist-locale', 'server', 'entry-server.js')).href)) as {
    default: (req: Request) => Promise<Response>
  }

  return { handler: mod.default, cleanup: () => rm(fixture, { recursive: true, force: true }) }
}

const num = (locale: string) => new Intl.NumberFormat(locale).format(1234.5)

describe.each(BUILDS)('built app ($name): one locale source', (build) => {
  let app: Awaited<ReturnType<typeof buildApp>>

  beforeAll(async () => {
    app = await buildApp(build)
  }, 180_000)

  afterAll(async () => {
    await app?.cleanup()
  })

  async function get(path: string, headers: Record<string, string> = {}) {
    const res = await app.handler(new Request(`https://site.test${path}`, { headers }))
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

  it('concurrent requests each render their own lang, dir, translation and numbers', async () => {
    const pages = await Promise.all([get('/ar/about?d=30'), get('/de/about?d=0'), get('/about?d=15'), get('/de/about?d=5')])
    expect(pages.map((p) => [p.res.status, p.lang, p.dir, p.out])).toEqual([
      [200, 'ar', 'rtl', `مرحبا|${num('ar')}|ar`],
      [200, 'de', 'ltr', `Hallo|${num('de')}|de`],
      [200, 'en', 'ltr', `Hello|${num('en')}|en`],
      [200, 'de', 'ltr', `Hallo|${num('de')}|de`],
    ])
    // One <html> start tag, so no second lang the template's `lang="en"` left behind.
    for (const p of pages) {
      expect(p.html.match(/<html[\s>]/g)).toHaveLength(1)
      expect(p.html.indexOf('<p id="out">'), 'the page is inside the document').toBeLessThan(p.html.indexOf('</body>'))
    }
  })

  it('an unknown locale prefix never reaches <html lang>', async () => {
    for (const path of ['/xx/about', '/de%22%20onload=%22x/about', '/..%2F..%2Fetc/about']) {
      const page = await get(path)
      expect([path, page.lang, page.dir]).toEqual([path, 'en', 'ltr'])
    }
  })

  it('a cookie or Accept-Language that names no configured locale: no redirect, the default locale', async () => {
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

  it('every answer has the language of its own request', async () => {
    // A German visitor (header and cookie) fills the default-locale URL first: the page is the URL's locale, not theirs.
    const first = await get('/about', { 'accept-language': 'de-DE,de;q=0.9', cookie: 'locale=de' })
    const second = await get('/about', { 'accept-language': 'ar' })
    const german = await get('/de/about', { 'accept-language': 'ar', cookie: 'locale=ar' })
    expect([first, second, german].map((p) => [p.res.status, p.lang, p.out])).toEqual([
      [200, 'en', `Hello|${num('en')}|en`],
      [200, 'en', `Hello|${num('en')}|en`],
      [200, 'de', `Hallo|${num('de')}|de`],
    ])
    // The root is negotiated for each request.
    const root = await Promise.all([get('/', { 'accept-language': 'en' }), get('/', { 'accept-language': 'de' }), get('/', { 'accept-language': 'en' }), get('/', { cookie: 'locale=ar' })])
    expect(root.map((p) => [p.res.status, p.res.headers.get('location'), p.lang])).toEqual([
      [200, null, 'en'],
      [302, '/de/', undefined],
      [200, null, 'en'],
      [302, '/ar/', undefined],
    ])
    for (const p of root) expect(p.res.headers.get('cache-control'), 'the root never gets shared-cache permission').toMatch(/^private/)
  })

  if (build.zero.mode === 'isr') {
    it('ISR: the cache key is the URL, which carries the resolved locale; a HIT is that locale', async () => {
      // Filled by a visitor whose language differs (a MISS, or a HIT if an earlier case already filled it).
      const miss = await get('/ar/about', { 'accept-language': 'de' })
      // A request with a cookie is answered but never stored, so each URL is filled by one without.
      await Promise.all([get('/about'), get('/de/about')])
      const hits = await Promise.all([get('/ar/about', { 'accept-language': 'en' }), get('/about', { cookie: 'locale=ar' }), get('/de/about')])
      expect([miss, ...hits].map((p) => [p.res.headers.get('x-isr-cache'), p.lang, p.dir, p.out])).toEqual([
        [expect.stringMatching(/^(MISS|HIT)$/), 'ar', 'rtl', `مرحبا|${num('ar')}|ar`],
        ['HIT', 'ar', 'rtl', `مرحبا|${num('ar')}|ar`],
        ['HIT', 'en', 'ltr', `Hello|${num('en')}|en`],
        ['HIT', 'de', 'ltr', `Hallo|${num('de')}|de`],
      ])
      // Private by default (isr.sharedCache is opt-in), so no shared cache keys it by anything less than the URL.
      for (const p of hits) expect(p.res.headers.get('cache-control')).toMatch(/^private/)
    })
  }
})
