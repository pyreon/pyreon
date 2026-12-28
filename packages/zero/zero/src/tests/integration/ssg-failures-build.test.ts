/**
 * A page that fails to prerender fails an ssg build (#5414), and an API route
 * gets no page (#5415). REAL `vite build`s: in the first fixture `/broken` throws
 * in its loader when PYREON_TEST_BROKEN_PAGE is 1, and `/gone` answers notFound().
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { build, type InlineConfig, type Plugin } from 'vite'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ZeroConfig } from '../../types'
import { seoPlugin } from '../../seo'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const FIXTURE = resolve(import.meta.dirname, 'fixture-ssg-failures')
const PATHS_FIXTURE = resolve(import.meta.dirname, 'fixture-ssg-failures-paths')
const NOT_FOUND_FIXTURE = resolve(import.meta.dirname, 'fixture-ssg-not-found')
const AI = { name: 'Fixture', description: 'A fixture', origin: 'https://example.com' }
const REPORT = join(FIXTURE, 'node_modules/.cache/pyreon-zero/ssg-errors.json')
// The real path: macOS reports a change in its temp folder under that name only, and watch mode would miss it.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-ssg-failures-')))
let printed: string[] = []
let count = 0

const viteConfig = (config: ZeroConfig, root: string, outDir: string, plugin?: Plugin, emptyOutDir = true): InlineConfig => ({
  cacheDir: testCacheDir(),
  root,
  configFile: false,
  logLevel: 'info',
  plugins: [zeroPlugin(config), plugin],
  resolve: { conditions: ['bun'] },
  build: { outDir, emptyOutDir },
})

const sitemapUrls = (xml = ''): (string | undefined)[] => [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]).sort()

/** The message of a failed build, without the colors that a terminal gets. */
const messageOf = ({ message }: Error): string => stripVTControlCharacters(message)

/** What the builds printed, for the message of a check that fails. */
const said = (): string => printed.join('\n')

/** Polling: a Mac tells late of files that were written before the watcher started. */
const POLLING = { chokidar: { usePolling: true, interval: 50 } }

/** Watches the app of `NOT_FOUND_FIXTURE` and `trigger`. By build, when it ended: `listed`, the items in the sitemap, and `files`. */
async function watchBuilds(trigger: string, zero: ZeroConfig, onStart = (): void => {}) {
  const out = join(scratch, `dist-${count++}`)
  const listed: (string | undefined)[][] = []
  const files: string[][] = []
  const failed: string[] = []
  const observer: Plugin = {
    name: 'test-observer',
    enforce: 'post',
    buildStart() {
      this.addWatchFile(trigger)
      // The server build in a step gets this plugin too.
      if (this.meta.watchMode) onStart()
    },
    writeBundle: {
      order: 'post',
      handler() {
        if (!this.meta.watchMode) return
        const file = join(out, 'sitemap.xml')
        listed.push(sitemapUrls(existsSync(file) ? readFileSync(file, 'utf8') : '').filter((url) => url?.includes('/items/')))
        files.push(readdirSync(out, { recursive: true, encoding: 'utf8' }))
      },
    },
  }
  const seo = { sitemap: { origin: 'https://example.com', useSsgPaths: true } }
  const config = viteConfig({ mode: 'ssg', seo, ...zero }, NOT_FOUND_FIXTURE, out, observer)
  const watched: InlineConfig = { ...config, build: { ...config.build, watch: POLLING } }
  const watcher = await build(watched)
  if (!('close' in watcher)) throw new Error('Vite returned no watcher')
  watcher.on('event', (event) => {
    if (event.code === 'ERROR') failed.push(messageOf(event.error))
  })

  return { listed, files, failed, close: () => watcher.close() }
}

async function buildFixture(
  config: ZeroConfig,
  root = FIXTURE,
  plugin?: Plugin,
  out = join(scratch, `dist-${count++}`),
  emptyOutDir = true,
): Promise<{
  failure: string
  out: string
  read: (file: string) => string | undefined
  files: () => string[]
  mtimes: () => string[]
}> {
  const failure = await build(viteConfig(config, root, out, plugin, emptyOutDir)).then(
    () => '',
    messageOf,
  )
  const read = (file: string): string | undefined => {
    const path = join(out, file)

    return existsSync(path) ? readFileSync(path, 'utf8') : undefined
  }

  const files = (recursive = false): string[] =>
    existsSync(out) ? readdirSync(out, { recursive, encoding: 'utf8' }).sort() : []

  return {
    failure,
    out,
    read,
    files: () => files(),
    mtimes: () => files(true).map((file) => `${file} ${statSync(join(out, file)).mtimeMs}`),
  }
}

beforeEach(() => {
  printed = []
  for (const method of ['error', 'warn', 'log', 'info'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void printed.push(stripVTControlCharacters(args.join(' '))))
  }
  vi.stubEnv('PYREON_TEST_BROKEN_PAGE', '1')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
  for (const root of [FIXTURE, PATHS_FIXTURE, NOT_FOUND_FIXTURE]) {
    rmSync(join(root, 'node_modules'), { recursive: true, force: true })
  }
})

describe('ssg — a page that fails to prerender', () => {
  it('fails the build after writing the other pages, and keeps the report out of the output', async () => {
    const { failure, read } = await buildFixture({ mode: 'ssg' })

    expect(failure).toContain('1 page failed to prerender: /broken.')
    expect(failure).toContain('node_modules/.cache/pyreon-zero/ssg-errors.json')
    expect(printed.join('\n')).toContain('BROKEN_LOADER_FAILED')
    expect(read('index.html')).toContain('HOME_PAGE')
    expect(read('broken/index.html')).toBeUndefined()

    expect(read('_pyreon-ssg-errors.json')).toBeUndefined()
    const report = JSON.parse(readFileSync(REPORT, 'utf8')) as {
      errors: { path: string; message: string }[]
    }
    expect(report.errors.map((e) => [e.path, e.message])).toEqual([
      ['/broken', 'BROKEN_LOADER_FAILED'],
    ])
  }, 180_000)

  it('passes when nothing failed: notFound() is an answer, an API route is no page, and the old report goes', async () => {
    vi.stubEnv('PYREON_TEST_BROKEN_PAGE', '0')
    const { failure, read } = await buildFixture({ mode: 'ssg', ai: AI })

    expect(failure).toBe('')
    expect(read('broken/index.html')).toContain('BROKEN_PAGE')
    expect(read('gone/index.html')).toBeUndefined()
    expect(read('api/health/index.html')).toBeUndefined()
    expect(printed.join('\n')).toContain('the app answers notFound(): /gone.')
    expect(existsSync(REPORT)).toBe(false)
    // Nothing answers an API route in this output.
    expect(read('llms.txt')).toContain('https://example.com/broken')
    expect(read('llms.txt')).not.toContain('/api/health')
    expect(printed.join('\n')).toContain('because the output has no server: /api/health.')
  }, 180_000)

  it('passes when ssg.onPathError returns the page to publish; null keeps it a failure', async () => {
    const handled = await buildFixture({
      mode: 'ssg',
      ssg: { onPathError: () => '<h1>LATER</h1>' },
    })
    expect(handled.failure).toBe('')
    expect(handled.read('broken/index.html')).toContain('LATER')
    // The build summary counts it as a page, not as a failed one.
    expect(printed.join('\n')).toContain('2 prerendered pages')
    expect(printed.join('\n')).not.toContain('FAILED to prerender')

    const skipped = await buildFixture({
      mode: 'ssg',
      ssg: { onPathError: () => null, errorArtifact: 'none' },
    })
    expect(skipped.failure).toContain('1 page failed to prerender: /broken.')
    expect(skipped.failure).not.toContain('saved in')
    expect(existsSync(REPORT)).toBe(false)
  }, 180_000)

  it('reports a getStaticPaths that throws, for the whole route and with a way out that works', async () => {
    const ssg = await buildFixture({ mode: 'ssg' }, PATHS_FIXTURE)
    expect(ssg.failure).toContain('No page of /:slug was prerendered, because `getStaticPaths` failed.')
    expect(ssg.failure).toContain('catch the error inside it')
    expect(ssg.failure).not.toContain('onPathError')

    printed = []
    const ssr = await buildFixture({ mode: 'ssr' }, PATHS_FIXTURE)
    expect(ssr.failure).toBe('')
    expect(printed.join('\n')).toContain('PATHS_FAILED')
    expect(printed.join('\n')).toContain('no page of /:slug was prerendered, because its getStaticPaths FAILED')
  }, 180_000)

  it('passes when getStaticPaths returns an empty list, and says so', async () => {
    vi.stubEnv('PYREON_TEST_BROKEN_PAGE', 'empty')
    const { failure } = await buildFixture({ mode: 'ssg' }, PATHS_FIXTURE)
    expect(failure).toBe('')
    expect(printed.join('\n')).toContain('/:slug has no pages: its getStaticPaths returned an empty list.')
  }, 180_000)

  it('names the page when the report cannot be written, and does not fail for the report alone', async () => {
    // A file where the report's folder should be: nothing can be written there.
    mkdirSync(join(FIXTURE, 'node_modules/.cache'), { recursive: true })
    rmSync(join(FIXTURE, 'node_modules/.cache/pyreon-zero'), { recursive: true, force: true })
    writeFileSync(join(FIXTURE, 'node_modules/.cache/pyreon-zero'), '')
    try {
      const missing = await buildFixture({ mode: 'ssg' })
      expect(missing.failure).toContain('1 page failed to prerender: /broken.')
      expect(missing.failure).not.toContain('saved in')

      const supplied = await buildFixture({ mode: 'ssg', ssg: { onPathError: () => '<h1>LATER</h1>' } })
      expect(supplied.failure).toBe('')
      expect(printed.join('\n')).toContain('The error report was not updated')
    } finally {
      rmSync(join(FIXTURE, 'node_modules/.cache/pyreon-zero'), { force: true })
    }
  }, 180_000)

  it('does not fail an ssr build: its server renders the page', async () => {
    const { failure, read } = await buildFixture({
      mode: 'ssr',
      ai: AI,
      routeRules: { '/broken': { renderMode: 'ssg' } },
      ssg: { onPathError: () => '<h1>LATER</h1>' },
    })
    expect(failure).toBe('')
    // A file would hide the page the server renders.
    expect(read('broken/index.html')).toBeUndefined()
    expect(read('client/broken/index.html')).toBeUndefined()
    expect(read('llms.txt')).toContain('/api/health')
    expect(printed.join('\n')).toContain('Failed to prerender "/broken"')
    // Its server build runs after the prerender and must not lose the result.
    expect(printed.join('\n')).toContain('1 page FAILED to prerender')
  }, 180_000)

  it('is a failed build in watch mode, and the next change is built', async () => {
    const out = join(scratch, `dist-${count++}`)
    const trigger = join(scratch, 'fixed.txt')
    writeFileSync(trigger, '')
    const watchTrigger: Plugin = {
      name: 'test-watch-trigger',
      buildStart() {
        this.addWatchFile(trigger)
      },
    }
    const config = viteConfig({ mode: 'ssg' }, FIXTURE, out, watchTrigger)
    const watched: InlineConfig = { ...config, build: { ...config.build, watch: POLLING } }
    const watcher = await build(watched)
    if (!('close' in watcher)) throw new Error('Vite returned no watcher')
    const failed: string[] = []
    watcher.on('event', (event) => {
      if (event.code === 'ERROR') failed.push(messageOf(event.error))
    })
    try {
      const report = /1 page failed to prerender: \/broken\..*\n {2}\/broken \(src\/routes\/broken\.ts\): BROKEN_LOADER_FAILED$/
      await vi.waitFor(() => expect(failed, said()).toHaveLength(1), { timeout: 60_000, interval: 100 })
      expect(failed[0]).toMatch(report)
      expect(failed[0]?.match(/BROKEN_LOADER_FAILED/g)).toHaveLength(1)
      expect(printed).toContainEqual(expect.stringMatching(report))
      expect(existsSync(join(out, 'broken/index.html'))).toBe(false)

      vi.stubEnv('PYREON_TEST_BROKEN_PAGE', '0')
      writeFileSync(trigger, 'fixed')
      const page = () => readFileSync(join(out, 'broken/index.html'), 'utf8')
      await vi.waitFor(() => expect(page()).toContain('BROKEN_PAGE'), { timeout: 60_000, interval: 100 })
    } finally {
      await watcher.close()
    }
  }, 180_000)

  it('counts the pages of this build only: none, although an earlier build had some (#5427)', async () => {
    const { failure } = await buildFixture({ mode: 'ssr' })
    expect(failure).toBe('')
    expect(printed.join('\n')).toContain('built in')
    expect(printed.join('\n')).not.toMatch(/\d prerendered page/)
  }, 180_000)
})

describe('a client build that fails', () => {
  // Vite calls `closeBundle` after a failed build too.
  const brokenImport: Plugin = {
    name: 'broken-import',
    transform: (code, id) => (id.endsWith('entry-client.ts') ? `import './missing-module'\n${code}` : null),
  }
  const pwa: ZeroConfig['pwa'] = { manifest: { name: 'Fixture', short_name: 'Fixture', icons: [] } }

  it.each<ZeroConfig>([
    { mode: 'ssg' },
    { mode: 'ssr', adapter: 'static' },
    { mode: 'ssr', adapter: 'node' },
    { mode: 'spa', pwa },
  ])('ends with its own error, and leaves the output of an earlier build alone: %o', async (config) => {
    vi.stubEnv('PYREON_TEST_BROKEN_PAGE', '0')
    const routeRules: ZeroConfig['routeRules'] = config.adapter === 'static' ? { '/**': { renderMode: 'ssg' } } : {}
    const good = await buildFixture({ ...config, routeRules })
    expect(good.failure).toBe('')
    const mtimes = good.mtimes()
    expect(mtimes.length).toBeGreaterThan(1)
    printed = []

    for (const out of [undefined, good.out]) {
      const { failure } = await buildFixture({ ...config, routeRules }, FIXTURE, brokenImport, out)
      expect(failure).toContain('./missing-module')
      expect(failure).toContain('entry-client.ts')
    }
    expect(good.mtimes()).toEqual(mtimes)
    expect(printed.join('\n')).not.toMatch(/\[zero:|✓ built in/)
  }, 180_000)
})

describe('an output without a server and without a page', () => {
  it.each([
    [[], 'ssg.paths lists no page'],
    [() => [], 'ssg.paths lists no page'],
    [() => undefined as never, 'ssg.paths must return an array of paths, but it returned undefined'],
    [{ paths: ['/'] } as never, 'ssg.paths must be an array of paths, or a function that returns one, but it is object'],
  ])('fails for ssg.paths %o', async (paths, message) => {
    const { failure, files } = await buildFixture({ mode: 'ssg', ssg: { paths } })
    expect(failure).toContain(message)
    expect(files()).not.toContain('.zero-ssg-server')
  }, 180_000)
})

describe("adapter: 'static' with mode: 'ssr'", () => {
  it('fails and names the pages that are not prerendered, because no server can answer them', async () => {
    const { failure } = await buildFixture({
      mode: 'ssr',
      adapter: 'static',
      routeRules: { '/gone': { renderMode: 'ssg' } },
    })
    expect(failure).toContain("with mode: 'ssr' these pages need one: /, /broken.")
  }, 180_000)

  it('builds files and no server bundle when every page is prerendered, and fails when one is missing', async () => {
    const config: ZeroConfig = {
      mode: 'ssr',
      adapter: 'static',
      routeRules: { '/**': { renderMode: 'ssg' } },
    }
    const broken = await buildFixture(config)
    expect(broken.failure).toContain('1 page failed to prerender: /broken.')

    vi.stubEnv('PYREON_TEST_BROKEN_PAGE', '0')
    const good = await buildFixture(config)
    expect(good.failure).toBe('')
    expect(good.read('broken/index.html')).toContain('BROKEN_PAGE')
    expect(good.files()).not.toContain('server')
  }, 180_000)

  it("writes the shell of a renderMode: 'spa' page, as mode: 'ssg' does", async () => {
    const routeRules: ZeroConfig['routeRules'] = { '/**': { renderMode: 'ssg' }, '/broken': { renderMode: 'spa' } }
    const ssg = await buildFixture({ mode: 'ssg', routeRules })
    const ssr = await buildFixture({ mode: 'ssr', adapter: 'static', routeRules })
    for (const built of [ssg, ssr]) {
      expect(built.failure).toBe('')
      expect(built.read('broken/index.html')).toContain('<script type="module"')
      expect(built.read('broken/index.html')).not.toContain('BROKEN_PAGE')
    }
    expect(ssr.read('broken/index.html')).toBe(ssg.read('broken/index.html'))
  }, 180_000)
})

describe('a page that answers "not found"', () => {
  const read = (json: string | undefined): unknown => JSON.parse(json ?? 'null')

  it('is a failure when a part of it crashed: the cause decides, not the status', async () => {
    vi.stubEnv('PYREON_TEST_BROKEN_WIDGET', '1')
    const built = await buildFixture({ mode: 'ssg' }, NOT_FOUND_FIXTURE)

    expect(built.failure).toMatch(/2 pages failed to prerender: (\/half, \/old|\/old, \/half)\./)
    expect(built.failure).toContain('The 404 page is missing: 404.html.')
    expect(built.failure).toContain('ssg.emit404: false')
    expect(printed.join('\n')).toContain('a component threw: WIDGET_CRASHED')
    for (const file of ['half/index.html', 'old/index.html', '404.html']) expect(built.read(file)).toBeUndefined()
    expect(built.read('index.html')).toContain('HOME_PAGE')
  }, 180_000)

  it('is not a failure when nothing crashed, and is not listed as a page', async () => {
    const built = await buildFixture(
      {
        mode: 'ssg',
        seo: { sitemap: { origin: 'https://example.com', useSsgPaths: true } },
        ssg: { paths: ['/', '/half', '/items/one', '/old', '/old/child', '/typo'] },
      },
      NOT_FOUND_FIXTURE,
    )
    expect(built.failure).toBe('')

    // A component's notFound() writes no page. A loader's, or a path without a
    // route, writes the app's not-found page.
    expect(built.read('half/index.html')).toBeUndefined()
    for (const file of ['old/index.html', 'typo/index.html', '404.html']) {
      expect(built.read(file)).toContain('SITE_LAYOUT')
      expect(built.read(file)).toContain('NOT_FOUND_PAGE')
      expect(built.read(file)).toContain('PART_NOT_FOUND')
    }
    expect(printed.join('\n')).toContain('not listed as a page: /old, /typo.')

    // `/items/one` comes from the list only: its route file is `items/[id]`.
    expect(sitemapUrls(built.read('sitemap.xml'))).toEqual([
      'https://example.com',
      'https://example.com/items/one',
      'https://example.com/old/child',
    ])
  }, 180_000)

  it('gives the sitemap its pages when `seoPlugin()` stands before `zero()`', async () => {
    const out = join(scratch, `dist-${count++}`)
    const config = viteConfig({ mode: 'ssg' }, NOT_FOUND_FIXTURE, out)
    config.plugins?.unshift(seoPlugin({ sitemap: { origin: 'https://example.com', useSsgPaths: true } }))
    await build(config)
    expect(sitemapUrls(readFileSync(join(out, 'sitemap.xml'), 'utf8'))).toContain('https://example.com/items/one')
  }, 180_000)

  it('gives the sitemap the pages of each build in watch mode', async () => {
    const trigger = join(scratch, 'trigger.txt')
    writeFileSync(trigger, '')
    let ids = ['one', 'two']
    const builds = await watchBuilds(trigger, { ssg: { paths: () => ids.map((id) => `/items/${id}`) } })
    try {
      await vi.waitFor(() => expect(builds.listed.length, said()).toBeGreaterThan(0), { timeout: 80_000, interval: 100 })
      expect(builds.listed[0], said()).toEqual(['https://example.com/items/one', 'https://example.com/items/two'])

      ids = ['two', 'three']
      writeFileSync(trigger, 'again')
      const now = ['https://example.com/items/three', 'https://example.com/items/two']
      await vi.waitFor(() => expect(builds.listed.at(-1), said()).toEqual(now), { timeout: 80_000, interval: 100 })
    } finally {
      await builds.close()
    }
  }, 180_000)

  it('is built to its end in watch mode before the next change is', async () => {
    const trigger = join(scratch, 'saved-twice.txt')
    writeFileSync(trigger, '')
    const order: string[] = []
    const builds = await watchBuilds(trigger, {
      ssg: {
        paths: async () => {
          order.push('pages')
          // A file is saved while the pages of the first build are written.
          if (order.length === 2) {
            writeFileSync(trigger, 'again')
            await new Promise((done) => setTimeout(done, 1_000))
          }
          order.push('written')

          return ['/items/one']
        },
      },
    }, () => order.push('build'))
    try {
      await vi.waitFor(() => expect(builds.listed.length, said()).toBeGreaterThan(1), { timeout: 80_000, interval: 100 })
      expect(order.slice(0, 6), said()).toEqual(['build', 'pages', 'written', 'build', 'pages', 'written'])
      expect(new Set(builds.listed.map(String)), said()).toEqual(new Set(['https://example.com/items/one']))
      expect(builds.failed, said()).toEqual([])
    } finally {
      await builds.close()
    }
  }, 180_000)

  it('has its server bundled in watch mode when the build ends', async () => {
    const trigger = join(scratch, 'server.txt')
    writeFileSync(trigger, '')
    const builds = await watchBuilds(trigger, { mode: 'ssr', adapter: 'node' })
    try {
      await vi.waitFor(() => expect(builds.files.length, said()).toBeGreaterThan(0), { timeout: 80_000, interval: 100 })
      // The server, its page template and the copy of the browser files that the adapter makes.
      expect(builds.files[0], said()).toEqual(expect.arrayContaining(['server/entry-server.js', 'server/template.html', 'client/index.html']))
      expect(builds.failed, said()).toEqual([])
    } finally {
      await builds.close()
    }
  }, 180_000)

  it('is left to the server when there is one, and so is the 404 page', async () => {
    const built = await buildFixture(
      {
        mode: 'ssr',
        routeRules: { '/': { renderMode: 'ssg' }, '/old': { renderMode: 'ssg' } },
        seo: { sitemap: { origin: 'https://example.com' } },
      },
      NOT_FOUND_FIXTURE,
    )
    expect(built.failure).toBe('')
    // Where the host looks for a file first, one of these would win with status 200.
    for (const file of ['404.html', 'old/index.html', 'client/old/index.html']) expect(built.read(file)).toBeUndefined()
    expect(printed.join('\n')).toContain('answers notFound(): /old. The server answers them with status 404.')
    expect(read(built.read('_pyreon-ssg-paths.json'))).toEqual({ paths: ['/'] })
    // Every file in the client folder is served.
    expect(built.read('client/index.html')).toContain('HOME_PAGE')
    expect(built.read('client/_pyreon-ssg-paths.json')).toBeUndefined()
    // Without `useSsgPaths` the sitemap scans the route files below Vite's root.
    expect(built.read('sitemap.xml')).toContain('<loc>https://example.com/old/child</loc>')
  }, 180_000)

  it.each(['node', 'bun'] as const)('the %s server has the list of the pages it serves from files', async (adapter) => {
    const built = await buildFixture(
      {
        mode: 'ssr',
        adapter,
        routeRules: { '/': { renderMode: 'ssg' }, '/old': { renderMode: 'ssg' } },
        seo: { sitemap: { origin: 'https://example.com', useSsgPaths: true } },
      },
      NOT_FOUND_FIXTURE,
    )
    expect(built.failure).toBe('')
    expect(read(built.read('server/_pyreon-ssg-paths.json'))).toEqual({ paths: ['/'] })
    expect(built.read(adapter === 'node' ? 'index.js' : 'index.ts')).toMatch(/server.{1,4}_pyreon-ssg-paths\.json/)
    expect(built.read('sitemap.xml')).not.toContain('/old<')
  }, 180_000)

  it.each([
    ['static', false],
    ['netlify', false],
    ['cloudflare', false],
    ['vercel', false],
    ['vercel', true],
    ['cloudflare', true],
  ] as const)('what %s deploys names only the pages that were written (server: %s)', async (adapter, withServer) => {
    // The guard of this page answers notFound().
    vi.stubEnv('PYREON_TEST_NOT_FOUND_ID', 'no-page')
    // A list of an earlier build, which Vite keeps with `emptyOutDir: false`.
    const out = mkdtempSync(join(scratch, 'kept-'))
    writeFileSync(join(out, '_pyreon-ssg-paths.json'), '{"paths":["/items/no-page"]}')
    const vercelOutput = join(NOT_FOUND_FIXTURE, '.vercel')
    try {
      const seo = { sitemap: { origin: 'https://example.com', useSsgPaths: true } }
      const built = await buildFixture(
        withServer
          ? { mode: 'ssr', adapter, seo, routeRules: { '/**': { renderMode: 'ssg' } } }
          : { mode: 'ssg', adapter, seo },
        NOT_FOUND_FIXTURE,
        undefined,
        out,
        false,
      )
      expect(built.failure).toBe('')
      expect(printed.join('\n')).toMatch(/answers notFound\(\): .*\/items\/no-page/)

      const deployed = adapter === 'vercel' ? join(vercelOutput, 'output/static') : built.out
      const files = readdirSync(deployed, { recursive: true, encoding: 'utf8' })
      expect(files).toContain(join('items', 'one', 'index.html'))
      expect(files.filter((file) => file.includes('no-page'))).toEqual([])
      const naming = files.filter((file) => {
        const path = join(deployed, file)

        return statSync(path).isFile() && readFileSync(path, 'utf8').includes('no-page')
      })
      expect(naming).toEqual([])
      // `/items/one` is known once the pages are written, and the adapter takes the files after that.
      expect(sitemapUrls(readFileSync(join(deployed, 'sitemap.xml'), 'utf8'))).toContain('https://example.com/items/one')
      if (withServer) {
        const routes = readFileSync(join(deployed, adapter === 'vercel' ? '../config.json' : '_routes.json'), 'utf8')
        expect(routes).toMatch(/sitemap\W+xml/)
      }
      // Without a server nothing reads the list.
      if (!withServer || adapter === 'vercel') expect(files).not.toContain('_pyreon-ssg-paths.json')
    } finally {
      rmSync(vercelOutput, { recursive: true, force: true })
    }
  }, 180_000)
})
