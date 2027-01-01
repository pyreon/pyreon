/**
 * A page of a built app links the stylesheets of its layouts, its route and the
 * islands that it shows, and no other page's: in the static files and in the answers of the built server.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { allowSecondCopyOfRegistered } from '@pyreon/reactivity'
import type { UserConfig } from 'vite'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import type { ZeroServer } from '../../entry-server'
import type { ZeroConfig } from '../../types'
import type { ZeroUserConfig } from '../../vite-plugin'
import { buildRouteStylesFixture } from './fixture-route-styles/build'

const TIMEOUT_MS = 180_000
const LAZY = { entryClient: '/src/entry-client-lazy.ts' }
const ISLANDS_ONLY = { routeRules: { '/**': { hydrate: 'islands' as const } } }
const ISLANDS = { ...LAZY, ...ISLANDS_ONLY }

const scratch = mkdtempSync(join(tmpdir(), 'pyreon-route-styles-'))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))
afterEach(() => void vi.unstubAllGlobals())

type Page = (path: string) => Promise<string>

/** Builds the fixture, and says where it is. */
async function buildDist(zero: ZeroUserConfig, vite?: UserConfig, root?: string): Promise<string> {
  const dist = mkdtempSync(join(scratch, 'dist-'))
  // This process has loaded @pyreon/* from src; what a build renders with brings its own copy.
  vi.stubEnv('PYREON_SINGLE_INSTANCE', 'silent')
  allowSecondCopyOfRegistered({ rebind: true })
  await buildRouteStylesFixture(dist, zero, vite, root)

  return dist
}

/** Builds the fixture, and answers with the HTML of a path: the file of a static build, else what the server says. */
async function buildApp(zero: ZeroConfig, vite?: UserConfig, root?: string): Promise<{ dist: string; page: Page }> {
  const dist = await buildDist(zero, vite, root)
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
 * and never runs in the browser, `Panel` shows `Counter`, `Hint` comes late in the children of a component, and the only
 * stylesheet of the island on `/team` is the entry's, which is linked already.
 */
const PAGES: [path: string, own: string[], islands: string[]][] = [
  ['/', ['card', 'home'], ['footer', 'map']],
  ['/about', ['card', 'about'], ['footer', 'map']],
  ['/plain', [], ['footer', 'map']],
  ['/live', ['live'], ['counter', 'footer', 'map']],
  ['/article', ['article'], ['card', 'panel', 'counter', 'hint', 'footer', 'map']],
  ['/team', ['members'], ['footer', 'map']],
  ['/404', [], ['footer', 'map']],
]

/** The two that declare it, or all by a rule. */
const isIslandsOnly = (path: string, zero: ZeroUserConfig): boolean => path === '/article' || path === '/404' || zero.routeRules?.['/**'] !== undefined

/** What an islands-only page needs besides: the layout around `/article` loads `Side` with `lazy()`, the page loads `Quote`. */
const lazyOf = (path: string, zero: ZeroUserConfig): string[] => {
  if (path === '/article') return ['side', 'quote']

  return isIslandsOnly(path, zero) ? ['side'] : []
}

/**
 * Expects that `html`, the page of a row of `PAGES`, links what it needs, each once: outermost first, its islands last.
 * And that it starts no app in the browser when it is islands-only.
 */
function expectPage(dist: string, html: string, [path, ofPage, islands]: (typeof PAGES)[number], zero: ZeroUserConfig): void {
  const own = [...ofPage, ...lazyOf(path, zero)]
  const styles = stylesOf(dist, html)

  expect(html.includes('<meta name="pyreon-hydrate" content="islands">'), path).toBe(isIslandsOnly(path, zero))
  expect(new Set(styles.slice(0, 4)), path).toEqual(new Set(['entry', 'shell', 'team', 'missing']))
  expect(styles.slice(4, 4 + own.length), path).toEqual(own)
  expect(styles.slice(4 + own.length).sort(), path).toEqual([...islands].sort())
  // A stream sends its head before the last islands render: their links stand in front of them.
  const late = html.slice(html.indexOf('</head>')).match(/<link rel="stylesheet"[^>]*>/g) ?? []
  if (zero.ssr?.mode === 'stream') expect(late.every((link) => link.includes(' data-pyreon-late')), path).toBe(true)
  else expect(late, path).toEqual([])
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
    for (const row of PAGES) expectPage(dist, await page(row[0]), row, zero)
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

describe("`mode: 'auto'`, where the app's API route needs a server", { timeout: TIMEOUT_MS }, () => {
  /** What the built server answers, in a process of its own: this one has drawn the static pages with the same bundle. */
  function answersOf(dist: string): Record<string, string> {
    const script = join(dist, 'ask.mjs')
    writeFileSync(
      script,
      `const { default: server } = await import(${JSON.stringify(pathToFileURL(join(dist, 'server/entry-server.js')).href)})
const answers = {}
for (const path of ${JSON.stringify(PAGES.map(([path]) => path))}) answers[path] = await (await server(new Request('http://site.test' + path))).text()
process.stdout.write(JSON.stringify(answers), () => process.exit(0))`,
    )
    const run = spawnSync('node', [script], { encoding: 'utf8', timeout: 20_000, env: { PATH: process.env.PATH, NODE_ENV: 'production' } })
    expect(run.status, run.stderr).toBe(0)

    return JSON.parse(run.stdout) as Record<string, string>
  }

  it.each<[name: string, zero: ZeroUserConfig, ofServer: string[]]>([
    ['every page', { mode: 'auto' }, ['/404']],
    ['every page, islands-only', { mode: 'auto', ...ISLANDS }, ['/404']],
    ['a page that only the server renders among them', { mode: 'auto', routeRules: { '/live': { renderMode: 'ssr' } } }, ['/live', '/404']],
  ])('%s: the file and the answer of the server link the same stylesheets', async (_name, zero, ofServer) => {
    const dist = await buildDist(zero)
    const answers = answersOf(dist)
    for (const row of PAGES) {
      const [path] = row
      const file = join(dist, path, 'index.html')
      expect(existsSync(file), path).toBe(!ofServer.includes(path))
      expectPage(dist, answers[path]!, row, zero)
      if (existsSync(file)) expectPage(dist, readFileSync(file, 'utf8'), row, zero)
    }
  })
})

describe('assets of a page are those its component uses', { timeout: TIMEOUT_MS }, () => {
  const ROOT = join(import.meta.dirname, 'fixture-page-files')
  /** `/report/1` has middleware too: the build writes the page when the app says that it needs none. */
  const STATIC = { mode: 'ssg' as const, ssg: { withoutMiddleware: ['/report/*'] } }
  /** At the end the stylesheet of a page that loads its text with `lazy()`, and one that a page links itself (`?url`), with its picture. */
  const SHOWN = ['component', 'helper', 'meta', 'error', 'loader', 'post', 'post.css', 'sheet.css', 'background']
  /** Whose files are in the output: the export that uses them, or the stylesheet that they are. */
  const of = (dist: string): string[] =>
    readdirSync(join(dist, 'assets')).flatMap((file) => {
      if (file.endsWith('.css')) return [...readFileSync(join(dist, 'assets', file), 'utf8').matchAll(/--from-(\w+)/g)].map(([, name]) => `${name}.css`)

      return /^of-(\w+)-/.exec(file)?.[1] ?? []
    })

  it.each<[name: string, zero: ZeroConfig]>([
    ['static files', { ...STATIC, ...ISLANDS_ONLY }],
    ['server', { mode: 'ssr', ...ISLANDS_ONLY }],
    ['server for an edge runtime', { mode: 'ssr', adapter: 'deno', ...ISLANDS_ONLY }],
    ['server that keeps its pages', { mode: 'isr', isr: { revalidate: 60 }, ...ISLANDS_ONLY }],
  ])('%s, every page islands-only', async (_name, zero) => {
    const { dist, page } = await buildApp(zero, {}, ROOT)
    expect(of(dist).sort()).toEqual([...SHOWN].sort())
    const [sheet, ...others] = hrefs(await page('/report/1'))
    expect([sheet, others]).toEqual([expect.stringMatching(/^\/assets\/sheet-/), []])
    const [, background] = /url\(["']?([^"')]+)/.exec(readFileSync(join(dist, sheet!), 'utf8'))!
    expect(readFileSync(join(dist, 'assets', background!.replace(/^.*\//, '')), 'utf8')).toContain('background')
    // The page loads its text with `lazy()` from a template import.
    expect(stylesOf(dist, await page('/post/first'))).toEqual(['post'])
    const pictures = [...`${await page('/report/1')}${await page('/post/first')}`.matchAll(/<img src="([^"]*)"/g)].map((m) => m[1]!)
    expect(pictures.map((src) => /of-(\w+)-/.exec(src)?.[1])).toEqual(['loader', 'component', 'helper', 'post'])
    for (const src of pictures) expect(readFileSync(join(dist, src), 'utf8')).toContain('<svg')
  })

  it('and those of its stylesheets, whatever is in their names', async () => {
    const files = mkdtempSync(join(scratch, 'files-'))
    const pictures = ['photo (1)', "it's", 'žluť, 100']
    for (const name of pictures) writeFileSync(join(files, `${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg"><title>${name}</title></svg>`)
    writeFileSync(join(files, 'names.css'), pictures.map((name, i) => `.picture-${i} { background: url("./${name}.svg") }`).join('\n'))
    const adds: UserConfig = {
      plugins: [{ name: 'adds', enforce: 'pre', transform: (code, id) => (id.endsWith('/report/[id].tsx') ? `import ${JSON.stringify(join(files, 'names.css'))}\n${code}` : null) }],
      build: { cssMinify: 'lightningcss' },
    }
    const { dist } = await buildApp({ ...STATIC, ...ISLANDS_ONLY }, adds, ROOT)
    const titles = readdirSync(join(dist, 'assets')).flatMap((file) => (file.endsWith('.svg') && !file.startsWith('of-') ? readFileSync(join(dist, 'assets', file), 'utf8') : []))
    expect(titles.map((text) => /<title>(.*)<\/title>/.exec(text)![1]).sort()).toEqual([...pictures].sort())
  })

  it('and no other file whose name ends alike, also without hashes in the names', async () => {
    const own = join(mkdtempSync(join(scratch, 'files-')), 'background.svg')
    writeFileSync(own, '<svg xmlns="http://www.w3.org/2000/svg"><title>of the middleware</title></svg>')
    const plain: UserConfig = {
      plugins: [
        {
          name: 'plain-names',
          enforce: 'pre',
          config: () => ({ build: { rolldownOptions: { output: { assetFileNames: 'assets/[name][extname]' } } } }),
          transform: (code, id) => (id.endsWith('/report/[id].tsx') ? code.replace("'../../files/of-middleware.svg'", JSON.stringify(own)) : null),
        },
      ],
    }
    const { dist } = await buildApp({ ...STATIC, ...ISLANDS_ONLY }, plain, ROOT)
    expect(readdirSync(join(dist, 'assets')).filter((file) => file.endsWith('background.svg'))).toEqual(['of-background.svg'])
  })

  it('and those that a plugin gives the page when its file is written', async () => {
    const source = '<svg xmlns="http://www.w3.org/2000/svg"><title>late</title></svg>'
    const late: UserConfig = {
      plugins: [
        {
          name: 'late',
          renderChunk(code) {
            if (!code.includes('of-post-')) return null
            const file = this.getFileName(this.emitFile({ type: 'asset', name: 'of-late.svg', source }))

            return code.replace(/\/assets\/of-post-[\w-]+\.svg/, `/${file}`)
          },
        },
      ],
      build: { sourcemap: true },
    }
    const { dist, page } = await buildApp({ ...STATIC, ...ISLANDS_ONLY }, late, ROOT)
    const [, src] = /<img src="([^"]*)"/.exec(await page('/post/first'))!
    expect(src).toMatch(/of-late-/)
    expect(readFileSync(join(dist, src!), 'utf8')).toBe(source)
    expect(of(dist).sort()).toEqual([...SHOWN, 'late'].sort())
    // A source map lies beside its script: none came over from the server.
    const maps = readdirSync(dist, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.map'))
    expect(maps.length).toBeGreaterThan(0)
    for (const map of maps) expect(existsSync(join(dist, map.slice(0, -4))), map).toBe(true)
  })

  // The browser opens these pages itself: it runs their loader and their guard.
  it.each<[name: string, zero: ZeroConfig]>([
    ['static files', STATIC],
    ['server', { mode: 'ssr' }],
  ])('%s', async (_name, zero) => {
    const { dist } = await buildApp(zero, {}, ROOT)
    expect(of(dist).sort()).toEqual([...SHOWN, 'glob', 'guard', 'mail.css'].sort())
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
    await expect(buildApp({ mode: 'ssr', ...ISLANDS }, cut)).rejects.toThrow('[Pyreon] The server build has no place for the list of the stylesheets of the pages')
  })

  it('says what to add when the server entry of the app answers without `createServer`', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await buildApp({ mode: 'ssr', ...ISLANDS_ONLY }, {}, join(import.meta.dirname, 'fixture-own-entry'))
    const said = warn.mock.calls.map(([text]) => String(text)).filter((text) => text.includes('stylesheets'))
    warn.mockRestore()
    expect(said).toEqual([expect.stringContaining('createServer({ routes, routeMiddleware, apiRoutes })')])
  })
})

describe('the files of single pages', { timeout: TIMEOUT_MS }, () => {
  const pwa = { manifest: { name: 'Pages', icons: [] } }
  /** The list of the service worker, the stylesheets of a page and one of its pictures. */
  async function build(mode: 'ssg' | 'ssr') {
    const { dist, page } = await buildApp({ mode, pwa, ...ISLANDS })
    const { precache } = JSON.parse(/const CFG = (.*);/.exec(readFileSync(join(dist, 'sw.js'), 'utf8'))![1]!) as { precache: string[] }
    // The files of the islands are in the client build, with their scripts.
    const [entry, ...own] = hrefs(await page('/about')).filter((file) => !/\/(?:Footer|Map)-/.test(file))
    expect(precache).toContain(entry)
    expect(precache.some((file) => /\/islands-runtime-[\w-]+\.js$/.test(file))).toBe(true)
    expect(own).toHaveLength(4)
    const picture = /\/assets\/picture-[\w-]+\.svg/.exec(await page('/'))![0]

    return { precache, own, picture }
  }

  it('are kept by the service worker when a page is visited, not before (every page islands-only)', async () => {
    const { precache, own, picture } = await build('ssr')
    for (const file of [...own, picture]) expect(precache).not.toContain(file)
  })

  it('are kept from the start when they are the stylesheets of a page that is', async () => {
    const { precache, own, picture } = await build('ssg')
    expect(precache).toContain('/about/index.html')
    for (const file of own) expect(precache).toContain(file)
    expect(precache).not.toContain(picture)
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
    for (const [path, more] of [['/about', []], ['/live', ['counter']], ['/article', ['counter', 'hint', 'panel', 'quote', 'side']]] as const) {
      expect(stylesOf(dist, await page(path)).slice(4).sort(), path).toEqual([...joined, ...more].sort())
    }
    expect(stylesOf(dist, await page('/plain')).slice(4)).toEqual(['footer', 'map'])
    expect(await page('/about')).toMatch(/<link rel="modulepreload"[^>]* href="\/assets\/pages-/)
  })

  it.each<[name: string, zero: ZeroConfig, withImports: boolean]>([
    ['the app', { mode: 'ssg' }, true],
    ['the app, without what they import', { mode: 'ssg' }, false],
    ['every page islands-only', { mode: 'ssg', ...ISLANDS }, true],
    ['every page islands-only, without what they import', { mode: 'ssg', ...ISLANDS }, false],
  ])('of an island that the app joins with others in one chunk is on each page with it (%s)', async (_name, zero, withImports) => {
    const codeSplitting = { includeDependenciesRecursively: withImports, groups: [{ name: 'islands', test: /src\/islands\/\w+\.tsx/ }] }
    const { dist, page } = await buildApp(zero, { build: { rolldownOptions: { output: { codeSplitting } } } })
    for (const path of ['/plain', '/live']) {
      const html = await page(path)
      expect(stylesOf(dist, html), path).toEqual(expect.arrayContaining(['footer', 'counter', 'panel', 'map']))
      expect(new Set(hrefs(html)).size, path).toBe(hrefs(html).length)
    }
  })

  it('of an island that the client entry imports itself is linked with the entry, once', async () => {
    const entry: UserConfig = {
      plugins: [{ name: 'entry', enforce: 'pre', transform: (code, id) => (id.endsWith('/entry-client-lazy.ts') ? `import './islands/Counter'\n${code}` : null) }],
    }
    const { dist, page } = await buildApp({ mode: 'ssg', ...ISLANDS }, entry)
    const styles = stylesOf(dist, await page('/live'))
    expect(styles.filter((name) => name === 'counter')).toEqual(['counter'])
    expect(styles.indexOf('counter')).toBeLessThan(styles.indexOf('live'))
  })

  it('there is one stylesheet, linked once, with `build.cssCodeSplit: false`', async () => {
    const { dist, page } = await buildApp({ mode: 'ssg' }, { build: { cssCodeSplit: false } })
    expect(hrefs(await page('/about'))).toHaveLength(1)
    expect(new Set(stylesOf(dist, await page('/about')))).toContain('about')
  })
})
