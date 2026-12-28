/**
 * A page of a built app links the stylesheets of its layouts, its route and the
 * islands that it shows, and no other page's: in the static files and in the answers of the built server.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { allowSecondCopyOfRegistered } from '@pyreon/reactivity'
import type { UserConfig } from 'vite'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import type { ZeroServer } from '../../entry-server'
import type { ZeroConfig } from '../../types'
import { buildRouteStylesFixture } from './fixture-route-styles/build'

const TIMEOUT_MS = 180_000
const LAZY = { entryClient: '/src/entry-client-lazy.ts' }
const ISLANDS = { ...LAZY, routeRules: { '/**': { hydrate: 'islands' as const } } }

const scratch = mkdtempSync(join(tmpdir(), 'pyreon-route-styles-'))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))
afterEach(() => void vi.unstubAllGlobals())

type Page = (path: string) => Promise<string>

/** Builds the fixture, and answers with the HTML of a path: the file of a static build, else what the server says. */
async function buildApp(zero: ZeroConfig, vite?: UserConfig, root?: string): Promise<{ dist: string; page: Page }> {
  const dist = mkdtempSync(join(scratch, 'dist-'))
  // This process has loaded @pyreon/* from src; what a build renders with brings its own copy.
  vi.stubEnv('PYREON_SINGLE_INSTANCE', 'silent')
  allowSecondCopyOfRegistered({ rebind: true })
  await buildRouteStylesFixture(dist, zero, vite, root)
  if (zero.mode === 'ssg') {
    return { dist, page: async (path) => readFileSync(join(dist, path === '/404' ? '404.html' : join(path, 'index.html')), 'utf8') }
  }
  // An adapter with an edge runtime deploys a second bundle. What it gets from its wrapper there:
  const edge = existsSync(join(dist, 'server-edge'))
  const deployed = join(dist, edge ? 'server-edge' : 'server')
  if (edge) {
    vi.stubGlobal('AsyncLocalStorage', AsyncLocalStorage)
    vi.stubGlobal('__PYREON_SSR_TEMPLATE__', readFileSync(join(deployed, 'template.html'), 'utf8'))
  }
  const { default: server } = (await import(pathToFileURL(join(deployed, 'entry-server.js')).href)) as { default: ZeroServer }

  return { dist, page: async (path) => (await server(new Request(`http://site.test${path}`))).text() }
}

const hrefs = (html: string): string[] => [...html.matchAll(/<link rel="stylesheet"[^>]* href="([^"]*)"/g)].map((m) => m[1]!)

/** The styles that `html` links, by the names of the fixture's files, in the order of the cascade. */
const stylesOf = (dist: string, html: string, base = '/'): string[] =>
  hrefs(html).flatMap((href) => {
    expect(href.startsWith(base)).toBe(true)

    return [...readFileSync(join(dist, href.slice(base.length)), 'utf8').matchAll(/--from-(\w+)/g)].map((m) => m[1]!)
  })

/**
 * What each page needs, besides the entry's `body` rule and the layouts that come with the routes: what the page
 * imports, in this order, then its islands. The root layout shows the island `Footer`, which loads `Map` with `lazy()`
 * and never runs in the browser, and `Panel` shows `Counter`.
 */
const PAGES: [path: string, own: string[], islands: string[]][] = [
  ['/', ['card', 'home'], ['footer', 'map']],
  ['/about', ['card', 'about'], ['footer', 'map']],
  ['/plain', [], ['footer', 'map']],
  ['/live', ['live'], ['counter', 'footer', 'map']],
  ['/article', ['article'], ['card', 'panel', 'counter', 'footer', 'map']],
  ['/team', ['members'], ['footer', 'map']],
  ['/404', [], ['footer', 'map']],
]

/** What an islands-only page needs besides: the layout around `/article` loads `Side` with `lazy()`, the page loads `Quote`. */
const lazyOf = (path: string, zero: ZeroConfig): string[] => {
  if (path === '/article') return ['side', 'quote']

  return zero.routeRules ? ['side'] : []
}

describe.each<[name: string, zero: ZeroConfig]>([
  ['static files', { mode: 'ssg' }],
  ['static files, the app loads on demand', { mode: 'ssg', ...LAZY }],
  ['static files without modulepreload', { mode: 'ssg', ...LAZY, ssg: { modulePreload: false } }],
  ['static files, every page islands-only', { mode: 'ssg', ...ISLANDS }],
  ['server', { mode: 'ssr' }],
  ['server that streams, the app loads on demand', { mode: 'ssr', ssr: { mode: 'stream' }, ...LAZY }],
  ['server, every page islands-only', { mode: 'ssr', ...ISLANDS }],
  ['server for an edge runtime, every page islands-only', { mode: 'ssr', adapter: 'deno', ...ISLANDS }],
  ['server that keeps its pages', { mode: 'isr', isr: { revalidate: 60 } }],
])('%s', (_name, zero) => {
  it('links the stylesheets of the page, outermost first, then those of its islands, each once', { timeout: TIMEOUT_MS }, async () => {
    const { dist, page } = await buildApp(zero)
    for (const [path, ofPage, islands] of PAGES) {
      const own = [...ofPage, ...lazyOf(path, zero)]
      const html = await page(path)
      const styles = stylesOf(dist, html)

      expect(new Set(styles.slice(0, 4)), path).toEqual(new Set(['entry', 'shell', 'team', 'missing']))
      expect(styles.slice(4, 4 + own.length), path).toEqual(own)
      expect(styles.slice(4 + own.length).sort(), path).toEqual([...islands].sort())
      // A stream sends its head before the last islands render: their links stand in front of them.
      const late = html.slice(html.indexOf('</head>')).match(/<link rel="stylesheet"[^>]*>/g) ?? []
      if (zero.ssr?.mode === 'stream') expect(late.every((link) => link.includes(' data-pyreon-late')), path).toBe(true)
      else expect(late, path).toEqual([])
    }
    // The pages' images and the files that their stylesheets name are there as well.
    const [picture] = /\/assets\/picture-[\w-]+\.svg/.exec(await page('/')) ?? []
    expect(existsSync(join(dist, picture!))).toBe(true)
    const home = hrefs(await page('/')).map((href) => readFileSync(join(dist, href), 'utf8')).join('')
    expect(existsSync(join(dist, /\/assets\/texture-[\w-]+\.svg/.exec(home)![0]))).toBe(true)
    // A file that only the server's own code imports is not among them.
    expect(readdirSync(join(dist, 'assets')).filter((file) => file.startsWith('mail-logo'))).toEqual([])
    // The manifest is this build's own, and the app did not ask for it.
    expect(existsSync(join(dist, '.vite'))).toBe(false)
  })
})

describe('assets of a page are those its component uses', { timeout: TIMEOUT_MS }, () => {
  const ROOT = join(import.meta.dirname, 'fixture-page-files')
  const ISLANDS_ONLY = { routeRules: { '/**': { hydrate: 'islands' as const } } }
  const SHOWN = ['component', 'helper', 'meta', 'error']
  /** Whose files are in the output: the export that uses them. */
  const of = (dist: string): string[] =>
    readdirSync(join(dist, 'assets')).flatMap((file) => {
      if (file.endsWith('.css')) return readFileSync(join(dist, 'assets', file), 'utf8').includes('--from-mail') ? 'mail' : []

      return /^of-(\w+)-/.exec(file)?.[1] ?? []
    })

  it.each<[name: string, zero: ZeroConfig]>([
    ['static files', { mode: 'ssg', ...ISLANDS_ONLY }],
    ['server', { mode: 'ssr', ...ISLANDS_ONLY }],
    ['server for an edge runtime', { mode: 'ssr', adapter: 'deno', ...ISLANDS_ONLY }],
    ['server that keeps its pages', { mode: 'isr', isr: { revalidate: 60 }, ...ISLANDS_ONLY }],
  ])('%s, every page islands-only', async (_name, zero) => {
    const { dist, page } = await buildApp(zero, {}, ROOT)
    expect(of(dist).sort()).toEqual([...SHOWN].sort())
    expect(hrefs(await page('/report/1'))).toEqual([])
    expect(await page('/report/1')).toMatch(/of-component-[\w-]+\.svg/)
  })

  // The browser opens these pages itself: it runs their loader and their guard.
  it.each<[name: string, zero: ZeroConfig]>([
    ['static files', { mode: 'ssg' }],
    ['server', { mode: 'ssr' }],
  ])('%s', async (_name, zero) => {
    const { dist } = await buildApp(zero, {}, ROOT)
    expect(of(dist).sort()).toEqual([...SHOWN, 'glob', 'guard', 'loader', 'mail'].sort())
  })
})

describe('the server build of an app whose every page is islands-only', { timeout: TIMEOUT_MS }, () => {
  it('names the stylesheets also when a plugin makes it small', async () => {
    const small: UserConfig = { plugins: [{ name: 'small', config: () => ({ build: { minify: true } }) }] }
    const { dist, page } = await buildApp({ mode: 'ssr', ...ISLANDS }, small)
    expect(readFileSync(join(dist, 'server/entry-server.js'), 'utf8')).not.toContain('//#region')
    expect(stylesOf(dist, await page('/about')).slice(4)).toEqual(['card', 'about', 'side', 'footer', 'map'])
  })

  it('fails when a plugin takes the place of their names away', async () => {
    const cut: UserConfig = { plugins: [{ name: 'cut', renderChunk: (code) => code.replaceAll('PYREON_CLIENT_STYLES', 'SOMETHING') }] }
    await expect(buildApp({ mode: 'ssr', ...ISLANDS }, cut)).rejects.toThrow('[Pyreon] The server build has no list of the stylesheets of the pages')
  })
})

describe('the files of single pages', { timeout: TIMEOUT_MS }, () => {
  it.each<[mode: 'ssg' | 'ssr']>([['ssg'], ['ssr']])('are kept by the service worker when a page is visited, not before (%s, every page islands-only)', async (mode) => {
    const pwa = { manifest: { name: 'Pages', icons: [] } }
    const { dist, page } = await buildApp({ mode, pwa, ...ISLANDS })
    const { precache } = JSON.parse(/const CFG = (.*);/.exec(readFileSync(join(dist, 'sw.js'), 'utf8'))![1]!) as { precache: string[] }
    // The files of the islands are in the client build, with their scripts.
    const [entry, ...own] = hrefs(await page('/about')).filter((file) => !/\/(?:Footer|Map)-/.test(file))
    expect(precache).toContain(entry)
    expect(precache.some((file) => /\/islands-runtime-[\w-]+\.js$/.test(file))).toBe(true)
    expect(own).toHaveLength(4)
    for (const file of [...own, .../\/assets\/picture-[\w-]+\.svg/.exec(await page('/'))!]) expect(precache).not.toContain(file)
  })
})

describe('addresses', { timeout: TIMEOUT_MS }, () => {
  it('stand under the base path, and the hints of a host name them as well', async () => {
    const { dist, page } = await buildApp({ mode: 'ssg', ...LAZY, ssg: { earlyHints: true } }, { base: '/app/' })
    expect(stylesOf(dist, await page('/about'), '/app/').slice(4)).toEqual(['card', 'about', 'footer', 'map'])
    const hints = readFileSync(join(dist, '_headers'), 'utf8').split(/\n(?=\/)/).find((block) => block.startsWith('/about\n'))!
    const hinted = [...hints.matchAll(/Link: <([^>]*)>; rel=preload; as=style; crossorigin/g)].map((m) => m[1])
    expect(hinted).toEqual(hrefs(await page('/about')).slice(1))
  })

  it("follow renderBuiltUrl, with the nonce of Vite's own links", async () => {
    const { page } = await buildApp(
      { mode: 'ssr' },
      { experimental: { renderBuiltUrl: (file) => `https://files.example.com/${file}` }, html: { cspNonce: '%NONCE%' } },
    )
    const links = [...(await page('/about')).matchAll(/<link rel="stylesheet"[^>]*>/g)].map((m) => m[0])
    expect(links).toHaveLength(5)
    for (const link of links) {
      expect(link).toMatch(/ href="https:\/\/files\.example\.com\/assets\/[^"]+\.css"/)
      expect(link).toContain(' nonce="%NONCE%"')
    }
  })

  it('of a page that the app joins with others in one chunk is on each of them', async () => {
    const groups = [{ name: 'pages', test: /src\/routes\/(?:about|live|article\/index)/ }]
    const { dist, page } = await buildApp({ mode: 'ssg' }, { build: { rolldownOptions: { output: { codeSplitting: { groups } } } } })
    const joined = ['about', 'article', 'card', 'footer', 'live', 'map']
    for (const [path, more] of [['/about', []], ['/live', ['counter']], ['/article', ['counter', 'panel', 'quote', 'side']]] as const) {
      expect(stylesOf(dist, await page(path)).slice(4).sort(), path).toEqual([...joined, ...more].sort())
    }
    expect(stylesOf(dist, await page('/plain')).slice(4)).toEqual(['footer', 'map'])
    expect(await page('/about')).toMatch(/<link rel="modulepreload"[^>]* href="\/assets\/pages-/)
  })

  it('there is one stylesheet, linked once, with `build.cssCodeSplit: false`', async () => {
    const { dist, page } = await buildApp({ mode: 'ssg' }, { build: { cssCodeSplit: false } })
    expect(hrefs(await page('/about'))).toHaveLength(1)
    expect(new Set(stylesOf(dist, await page('/about')))).toContain('about')
  })
})
