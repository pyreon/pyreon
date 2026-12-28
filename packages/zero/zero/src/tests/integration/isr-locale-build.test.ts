/**
 * Real-build test for #5083 and #5086: a `zero build` of an app whose
 * `src/entry-server.ts` is the create-zero template (as `--mode isr` writes
 * it), with `zero({ mode: 'isr', i18n })` and `aiPlugin()`, then the BUILT
 * `dist/server/entry-server.js` handler driven directly (the shipped entry,
 * with the config the build injected — not a hand-fed `__ZERO_SERVER_CONFIG__`):
 *
 * - #5083: an ISR page is a MISS, then a HIT, shared-cacheable for the
 *   revalidation window (the template's middleware used to stamp `no-cache`,
 *   which the ISR cache refuses, so every request was a BYPASS);
 * - #5086: a German visitor at `/` is redirected to `/de/` by the production
 *   server (only `vite dev` did that), the redirect and the root page are
 *   kept out of shared caches, and a cached root never answers them;
 * - #5086 (class): `/.well-known/openapi.yaml`, which `aiPlugin` serves in
 *   dev, is in the build output.
 */
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { allowSecondCopyOfRegistered } from '@pyreon/reactivity'
import pyreon from '@pyreon/vite-plugin'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { aiPlugin } from '../../ai'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

// Default: cached in process, never handed to a shared cache (isr.sharedCache is opt-in).
const PAGE_CC = 'private, no-cache'

const TEMPLATE = resolve(import.meta.dirname, '../../../../create-zero/templates/_shared/src/entry-server.ts')
// A PRIVATE copy: zero materializes its build entries inside the root, and
// other suites build in parallel.
const FIXTURE = resolve(import.meta.dirname, '.tmp-fixture-isr-locale')
cpSync(resolve(import.meta.dirname, 'fixture-isr-locale'), FIXTURE, { recursive: true })
// The scaffold's server entry, `{{ssrMode}}` substituted as scaffold.ts does for ISR.
writeFileSync(join(FIXTURE, 'src/entry-server.ts'), readFileSync(TEMPLATE, 'utf-8').replaceAll('{{ssrMode}}', 'string'))
const DIST = join(FIXTURE, 'dist-isr')
let handler: (req: Request) => Promise<Response>

beforeAll(async () => {
  await rm(DIST, { recursive: true, force: true })
  await build({
    cacheDir: testCacheDir(),
    root: FIXTURE,
    configFile: false,
    logLevel: 'error',
    plugins: [
      pyreon(),
      ...zeroPlugin({ mode: 'isr', isr: { revalidate: 60 }, i18n: { locales: ['en', 'de'], defaultLocale: 'en' } }),
      aiPlugin({ name: 'Fixture', description: 'ISR + locale fixture', origin: 'https://site.test' }),
    ],
    resolve: { conditions: ['bun'] },
    build: { outDir: 'dist-isr', emptyOutDir: true },
  })
  // The test process already loaded @pyreon/* from src (for the build); the
  // built bundle carries its own copy, which is expected, as in a prerender.
  process.env.PYREON_SINGLE_INSTANCE = 'silent'
  allowSecondCopyOfRegistered({ rebind: true })
  const mod = (await import(pathToFileURL(join(DIST, 'server', 'entry-server.js')).href)) as {
    default: (req: Request) => Promise<Response>
  }
  handler = mod.default
}, 180_000)

afterAll(async () => {
  await rm(FIXTURE, { recursive: true, force: true })
})

async function get(path: string, headers: Record<string, string> = {}): Promise<Response> {
  const res = await handler(new Request(`https://site.test${path}`, { headers }))
  await res.text()

  return res
}

describe('built ISR app from the create-zero template', () => {
  it('#5083: the second GET of a page is an ISR HIT (in process; private by default)', async () => {
    const first = await get('/about')
    const second = await get('/about')
    expect([
      [first.status, first.headers.get('x-isr-cache'), first.headers.get('cache-control')],
      [second.status, second.headers.get('x-isr-cache'), second.headers.get('cache-control')],
    ]).toEqual([
      [200, 'MISS', PAGE_CC],
      [200, 'HIT', PAGE_CC],
    ])
    // The default security headers are on the HIT too: added per answer, outside the cache.
    expect(second.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('#5086: the production server redirects a German visitor at / to /de/', async () => {
    for (const headers of [{ 'accept-language': 'de-DE,de;q=0.9' }, { cookie: 'locale=de' }]) {
      const res = await get('/', headers)
      expect([res.status, res.headers.get('location'), res.headers.get('cache-control'), res.headers.get('vary')]).toEqual([
        302,
        '/de/',
        'private, no-store',
        // No `Accept-Encoding`: a redirect has no body to compress.
        'Accept-Language, Cookie',
      ])
      // The security headers reach every answer, this redirect included (#5179).
      expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    }
  })

  it('#5086: the root the cache holds for default-locale visitors never answers a German one', async () => {
    await get('/', { 'accept-language': 'en' })
    const hit = await get('/', { 'accept-language': 'en' })
    expect(hit.headers.get('x-isr-cache')).toBe('HIT')
    expect(hit.headers.get('cache-control')).toMatch(/^private/)
    const german = await get('/', { 'accept-language': 'de' })
    expect([german.status, german.headers.get('location')]).toEqual([302, '/de/'])
  })

  it('#5086: the locale pages render and cache in process', async () => {
    await get('/de/about')
    const hit = await get('/de/about')
    expect([hit.status, hit.headers.get('x-isr-cache'), hit.headers.get('cache-control')]).toEqual([200, 'HIT', PAGE_CC])
  })

  it('#5086 class: aiPlugin emits every file its dev middleware serves, openapi.yaml included', () => {
    for (const file of ['llms.txt', 'llms-full.txt', '.well-known/ai-plugin.json', '.well-known/openapi.json', '.well-known/openapi.yaml']) {
      expect(existsSync(join(DIST, file)), file).toBe(true)
    }
  })
})
