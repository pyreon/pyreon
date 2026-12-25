/**
 * The sitemap that `seoMiddleware` answers is made of the routes of the app,
 * because a deployed server has no `src/routes` to read.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { parseFileRoutes } from '../fs-router'
import { expandRoutesForLocales, type I18nRoutingConfig } from '../i18n-routing'
import { type SitemapConfig, seoMiddleware } from '../seo'
import { testMiddleware } from '../testing'
import type { ZeroConfig } from '../types'

const origin = 'https://site.example'
const Page = () => h('p', null, 'page')
const page = (path: string, more: Partial<RouteRecord> = {}): RouteRecord => ({ path, component: Page, ...more })
const all = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].map((match) => match[1]!)

afterEach(() => vi.restoreAllMocks())

async function sitemapOf(routes: RouteRecord[], sitemap: Partial<SitemapConfig> = {}, config: Partial<ZeroConfig> = {}): Promise<string> {
  const handler = createServer({
    routes,
    config: { mode: 'ssr', ...config },
    middleware: [seoMiddleware({ sitemap: { origin, ...sitemap } })],
  })
  const response = await handler(new Request('http://localhost/sitemap.xml'))
  expect(response.headers.get('content-type')).toBe('application/xml')

  return response.text()
}

const locations = (sitemap: string): string[] => all(sitemap, /<loc>https:\/\/site\.example([^<]*)/g)

describe('the sitemap of seoMiddleware', () => {
  it('lists the pages with one address, in layouts too', async () => {
    const routes = [
      page('/', {
        children: [
          page('/'),
          page('/about'),
          page('/admin', { children: [page('/admin'), page('/admin/users')] }),
          page('/docs', { children: [page('start'), page('guides', { children: [page('forms'), page(':name')] })] }),
        ],
      }),
      page('/posts/:id'),
      page('/posts/:id/edit'),
      page('/old', { redirect: '/about' }),
      page('/files/:rest*'),
      page('*'),
    ]
    expect(locations(await sitemapOf(routes))).toEqual(['', '/about', '/admin', '/admin/users', '/docs/start', '/docs/guides/forms'])
  })

  it('adds `additionalPaths` and leaves out what `exclude` names', async () => {
    const routes = [page('/'), page('/admin'), page('/posts/:id')]
    const sitemap = await sitemapOf(routes, { exclude: ['/admin'], additionalPaths: [{ path: '/posts/1', priority: 1 }, { path: '/' }] })
    expect(locations(sitemap)).toEqual(['', '/posts/1'])
    expect(all(sitemap, /<priority>([^<]*)/g)).toEqual(['0.7', '1'])
  })

  it('lists no page for a folder that has only a layout and a not-found page', async () => {
    const routes = [page('/'), page('/empty', { children: [], notFoundComponent: Page })]
    expect(locations(await sitemapOf(routes))).toEqual([''])
  })

  describe('`exclude` in an app with languages', () => {
    const files = ['index.tsx', 'admin/index.tsx', 'admin/users.tsx', 'administration.tsx']
    const listed = async (exclude: SitemapConfig['exclude'], i18n?: I18nRoutingConfig, sitemap: Partial<SitemapConfig> = {}) => {
      const routes = parseFileRoutes(files)
      const pages = (i18n ? expandRoutesForLocales(routes, i18n) : [...routes, ...parseFileRoutes(files.map((file) => `de/${file}`))]).map(({ urlPath }) => page(urlPath))

      return locations(await sitemapOf(pages, { exclude, ...sitemap }, i18n ? { i18n } : {})).sort()
    }
    const languages = { locales: ['en', 'de'], defaultLocale: 'en' }
    const strategies = [
      { strategy: undefined, en: '' },
      { strategy: 'prefix-except-default', en: '' },
      { strategy: 'prefix', en: '/en' },
    ] as const

    it.each(strategies)('strategy $strategy: a page is left out in every language, with and without `hreflang`', async ({ strategy, en }) => {
      const i18n = { ...languages, ...(strategy && { strategy }) }
      const rest = [en, `${en}/administration`, '/de', '/de/administration'].sort()
      expect(await listed(['/admin'], i18n)).toEqual(rest)
      expect(await listed(['/admin/'], i18n)).toEqual(rest)
      expect(await listed([/^\/admin(\/|$)/], i18n)).toEqual(rest)
      expect(await listed([/^\/admin$/g], i18n)).toEqual([...rest, `${en}/admin/users`, '/de/admin/users'].sort())
      expect(await listed(['/admin'], i18n, { hreflang: true })).toEqual([en, `${en}/administration`])
    })

    it.each(strategies)('strategy $strategy: a name with a language leaves the page out in that one', async ({ strategy, en }) => {
      const i18n = { ...languages, ...(strategy && { strategy }) }
      const pages = [en, `${en}/admin`, `${en}/admin/users`, `${en}/administration`]
      expect(await listed(['/de/admin'], i18n)).toEqual([...pages, '/de', '/de/administration'].sort())
      expect(await listed(['/de'], i18n)).toEqual(pages)
    })

    it.each(strategies)('strategy $strategy: `additionalPaths` too, as a path and as an address', async ({ strategy }) => {
      const i18n = { ...languages, ...(strategy && { strategy }) }
      const additionalPaths = ['/de/drafts/1', `${origin}/en/drafts/2`, '/drafts/3', '/de/posts/1'].map((path) => ({ path }))
      const pages = await listed(['/drafts', '/admin'], i18n, { additionalPaths })
      expect(pages.filter((path) => /drafts|posts/.test(path))).toEqual(['/de/posts/1'])
    })

    it('without `i18n` the languages of `hreflang` count', async () => {
      const hreflang = { locales: ['en', 'de'], defaultLocale: 'en' }
      expect(await listed(['/admin'], undefined, { hreflang })).toEqual(['', '/administration'])
    })

    it('without `i18n` a folder named `de` is a folder', async () => {
      expect(await listed(['/admin'])).toEqual(['', '/administration', '/de', '/de/admin', '/de/admin/users', '/de/administration'])
    })
  })

  it('links the languages of `zero({ i18n })` with `hreflang: true`', async () => {
    const i18n = { locales: ['en', 'de'], defaultLocale: 'en' }
    const sitemap = await sitemapOf([page('/about'), page('/de/about')], { hreflang: true }, { i18n })
    expect(locations(sitemap)).toEqual(['/about'])
    expect(all(sitemap, /hreflang="([^"]*)"/g)).toEqual(['en', 'de', 'x-default'])
  })

  it('has the base of the app in every address, also when a proxy has removed it from the request', async () => {
    const rss = { title: 'News', origin, items: [{ title: 'one', link: '/posts/1' }] }
    const handler = createServer({
      routes: [page('/'), page('/about')],
      config: { mode: 'ssr', base: '/app/' },
      middleware: [seoMiddleware({ sitemap: { origin, additionalPaths: [{ path: '/posts/1' }] }, rss })],
    })
    const ask = async (path: string) => (await handler(new Request(`http://localhost${path}`))).text()
    for (const prefix of ['/app', '']) {
      expect(locations(await ask(`${prefix}/sitemap.xml`)), prefix).toEqual(['/app/', '/app/about', '/app/posts/1'])
      expect(all(await ask(`${prefix}/rss.xml`), /<link>https:\/\/site\.example([^<]*)/g), prefix).toEqual(['/app', '/app/posts/1'])
    }
  })

  it('reads the files of the working directory outside of a zero server', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zero-seo-middleware-'))
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir)
    try {
      const ask = () => testMiddleware(seoMiddleware({ sitemap: { origin } }), '/sitemap.xml')
      expect((await ask()).response).toBeUndefined()
      mkdirSync(join(dir, 'src/routes'), { recursive: true })
      writeFileSync(join(dir, 'src/routes/about.tsx'), 'export default () => null\n')
      expect(locations(await (await ask()).response!.text())).toEqual(['/about'])
    } finally {
      cwd.mockRestore()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
