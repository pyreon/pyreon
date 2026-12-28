/**
 * The files that name whole URLs (the sitemap, the feed, `llms.txt` and the API description) under a base: an `origin` with the
 * base, the form that was needed before, and one without it give the same files, and no URL has the base twice.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Plugin, ResolvedConfig } from 'vite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { aiPlugin } from '../ai'
import { viteRouteBase } from '../config'
import { setPrerenderedList } from '../prerendered-list'
import { generateSitemap, seoPlugin, type SeoPluginConfig } from '../seo'
import { callCloseBundle } from './end-build'

const root = mkdtempSync(join(tmpdir(), 'pyreon-origin-base-'))

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

interface Hooks {
  configResolved: (config: object) => void
  buildStart?: () => Promise<void>
  writeBundle?: () => void
  generateBundle: (this: { emitFile: (file: { fileName: string; source: string }) => void }) => Promise<void>
}

/**
 * The files that `plugin` writes in a build of an app with the page `/about`, whose base zero has compiled in. In the sitemap
 * the pages of the route files (`/about`) come first, then the other prerendered ones.
 */
async function filesOf(plugin: Plugin, base: string): Promise<Record<string, string>> {
  const hooks = plugin as unknown as Hooks
  const files: Record<string, string> = {}
  mkdirSync(join(root, 'dist'), { recursive: true })
  mkdirSync(join(root, 'src/routes'), { recursive: true })
  writeFileSync(join(root, 'src/routes/about.tsx'), '')
  const build = { root, command: 'build', plugins: [], base, define: { __ZERO_BASE__: JSON.stringify(base) }, build: { outDir: 'dist' } }
  setPrerenderedList(build as unknown as ResolvedConfig, { paths: ['/', '/about', '/app/inside'], unlisted: [] })
  hooks.configResolved(build)
  await hooks.buildStart?.()
  await hooks.generateBundle.call({ emitFile: (file) => (files[file.fileName] = file.source) })
  hooks.writeBundle?.()
  await callCloseBundle(plugin as Parameters<typeof callCloseBundle>[0])

  return files
}

const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((match) => match[1])

/** Both forms of `origin`, and for the second one also the slash that people leave at its end. */
const ORIGINS = ['https://x.com', 'https://x.com/app', 'https://x.com/app/']

describe('an app under the base /app/', () => {
  it.each(ORIGINS)('origin %s: every address in the sitemap has the base once', async (origin) => {
    // Paths that the app wrote itself may have the base; a route of the app may have the name of the base.
    const additionalPaths = [{ path: '/posts/1' }, { path: '/app/posts/2' }]
    await filesOf(seoPlugin({ sitemap: { origin, useSsgPaths: true, additionalPaths } }), '/app/')

    expect(all(readFileSync(join(root, 'dist/sitemap.xml'), 'utf8'), /<loc>([^<]*)/g)).toEqual([
      'https://x.com/app/about',
      'https://x.com/app/',
      'https://x.com/app/app/inside',
      'https://x.com/app/posts/1',
      'https://x.com/app/posts/2',
    ])
  })

  it.each(ORIGINS)('origin %s: every address in the feed has the base once', async (origin) => {
    const items = ['/blog/a', '/app/blog/b', 'https://x.com/app/blog/c'].map((link) => ({ title: link, link }))
    const feed = async (feedUrl: string) => (await filesOf(seoPlugin({ rss: { title: 'Feed', origin, items, feedUrl } }), '/app/'))['rss.xml']!
    const xml = await feed('/rss.xml')

    expect(all(xml, /<(?:link|atom:link)(?: href="|>)([^<"]*)/g)).toEqual([
      'https://x.com/app',
      'https://x.com/app/rss.xml',
      'https://x.com/app/blog/a',
      'https://x.com/app/blog/b',
      'https://x.com/app/blog/c',
    ])
    expect(await feed('/app/rss.xml')).toBe(xml)
    expect(await feed('https://feeds.example.com/x.xml')).toContain('href="https://feeds.example.com/x.xml"')
  })

  // What is written in full is an address already: in the app, next to it on the same host, or on another site.
  const FULL = ['https://x.com/app/posts/', 'https://x.com/feed.xml', 'https://other.com/news/d?a=1#b', 'HTTP://x.com/old']

  it.each(ORIGINS)('origin %s: a full URL stays exactly as it is written', async (origin) => {
    const additionalPaths = FULL.map((path) => ({ path }))
    await filesOf(seoPlugin({ sitemap: { origin, useSsgPaths: true, additionalPaths, trailingSlash: 'never' } }), '/app/')
    expect(all(readFileSync(join(root, 'dist/sitemap.xml'), 'utf8'), /<loc>([^<]*)/g).slice(-FULL.length)).toEqual(FULL)

    for (const feedUrl of FULL) {
      const rss = { title: 'Feed', origin, items: FULL.map((link) => ({ title: link, link })), feedUrl }
      const xml = (await filesOf(seoPlugin({ rss }), '/app/'))['rss.xml']!
      expect(all(xml, /<(?:link|atom:link)(?: href="|>)([^<"]*)/g)).toEqual(['https://x.com/app', feedUrl, ...FULL])
      expect(all(xml, /<guid[^>]*>([^<]*)/g)).toEqual(FULL)
    }
  })

  it.each(ORIGINS)('origin %s: a page has one entry, however its address is written', async (origin) => {
    const additionalPaths = ['/about', '/app/about', 'https://x.com/app/about', 'https://x.com/app/'].map((path) => ({ path }))
    await filesOf(seoPlugin({ sitemap: { origin, useSsgPaths: true, additionalPaths } }), '/app/')

    expect(all(readFileSync(join(root, 'dist/sitemap.xml'), 'utf8'), /<loc>([^<]*)/g)).toEqual([
      'https://x.com/app/about',
      'https://x.com/app/',
      'https://x.com/app/app/inside',
    ])
  })

  /** The pages of the sitemap when `additionalPaths` has `path` and `exclude` has `entry`. */
  const pagesWith = async (origin: string, path: string, entry: string | RegExp) => {
    await filesOf(seoPlugin({ sitemap: { origin, useSsgPaths: true, additionalPaths: [{ path }], exclude: [entry] } }), '/app/')

    return all(readFileSync(join(root, 'dist/sitemap.xml'), 'utf8'), /<loc>https:..x.com.app([^<]*)/g)
  }
  const PAGES = ['/about', '/', '/app/inside']

  // The page without the base is found in every spelling, and a spelling with the base also by an entry that has it.
  it.each<[string | RegExp, string[], string[]]>([
    ['/hid', ['/hid', '/app/hid', 'https://x.com/app/hid'], ['/hid2']],
    [/^\/hid$/, ['/hid', '/app/hid', 'https://x.com/app/hid'], ['/hid2']],
    ['/app/hid', ['/app/hid', 'https://x.com/app/hid'], ['/hid', '/app/hid2']],
    [/^\/app\/hid$/g, ['/app/hid', 'https://x.com/app/hid'], ['/hid', '/app/hid2']],
    ['https://x.com/app/hid', ['https://x.com/app/hid'], ['/hid']],
  ])('`exclude: [%s]` finds a page in `additionalPaths` as the app wrote it, or without the base', async (entry, dropped, kept) => {
    for (const origin of ORIGINS) {
      for (const path of dropped) expect(await pagesWith(origin, path, entry), path).toEqual(PAGES)
      for (const path of kept) expect(await pagesWith(origin, path, entry), path).toEqual([...PAGES, path.replace('/app/', '/')])
    }
  })

  it('`exclude` sees a page that zero found without the base', async () => {
    // `/app/about` is not a page with two segments, and `/app` is the page of that name, not the whole app.
    const twoSegments = /^\/[^/]+\/[^/]+$/
    expect(await pagesWith('https://x.com', '/posts', twoSegments)).toEqual(['/about', '/', '/posts'])
    for (const entry of ['/app', '/app/', /^\/app/]) expect(await pagesWith('https://x.com', '/posts', entry)).toEqual(['/about', '/', '/posts'])

    vi.spyOn(process, 'cwd').mockReturnValue(root)
    const fromFiles = async (exclude: (string | RegExp)[]) =>
      all((await filesOf(seoPlugin({ sitemap: { origin: 'https://x.com', exclude } }), '/app/'))['sitemap.xml']!, /<loc>([^<]*)/g)
    expect(await fromFiles([twoSegments, '/app'])).toEqual(['https://x.com/app/about'])
    expect(await fromFiles(['/about'])).toEqual([])
  })

  it.each(ORIGINS)('origin %s: every address for AI agents has the base once', async (origin) => {
    const files = await filesOf(aiPlugin({ name: 'App', description: 'An app', origin }), '/app/')

    expect(files['llms.txt']).toContain('[/about](https://x.com/app/about)')
    expect(files['llms.txt']).toContain('(https://x.com/app/llms-full.txt)')
    expect(files['llms-full.txt']).toContain('Base URL: https://x.com/app\n')
    expect(JSON.parse(files['.well-known/openapi.json']!).servers).toEqual([{ url: 'https://x.com/app' }])
    expect(JSON.parse(files['.well-known/ai-plugin.json']!).api.url).toBe('https://x.com/app/.well-known/openapi.yaml')
  })
})

it('changes no address of an app without a base', async () => {
  const config: SeoPluginConfig = { sitemap: { origin: 'https://x.com', useSsgPaths: true } }
  await filesOf(seoPlugin(config), '/')

  expect(readFileSync(join(root, 'dist/sitemap.xml'), 'utf8')).toBe(
    generateSitemap(['about.tsx'], { origin: 'https://x.com', additionalPaths: [{ path: '/' }, { path: '/about' }, { path: '/app/inside' }] }),
  )
})

describe('viteRouteBase', () => {
  it.each([
    // Zero's own base counts, also when the files are on a CDN.
    { base: 'https://cdn.example.com/', define: { __ZERO_BASE__: '"/app/"' }, route: '/app/' },
    { base: '/app/', define: {}, route: '/app/' },
    { base: 'https://cdn.example.com/', define: {}, route: '/' },
    { base: './', define: {}, route: '/' },
  ])('$base with $define gives $route', ({ base, define, route }) => {
    expect(viteRouteBase({ base, define })).toBe(route)
  })
})
