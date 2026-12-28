import { mkdtempSync, mkdirSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ResolvedConfig } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseFileRoutes } from '../fs-router'
import { expandRoutesForLocales, type I18nRoutingConfig } from '../i18n-routing'
import {
  generateRobots,
  generateRssFeed,
  generateSitemap,
  jsonLd,
  seoPlugin,
  type SitemapConfig,
} from '../seo'
import { serializeServerConfig } from '../server-config'
import {
  clusterPathsByLocale,
  formatLoc,
  resolveHreflangI18n,
  stripLocalePrefix,
} from '../internal-server'
import { toRfc822 } from '../internal'
import { setPrerenderedList } from '../prerendered-list'
import { beforeAdapter, runBeforeAdapter } from '../before-adapter'
import { callCloseBundle, endBuild } from './end-build'

describe('formatLoc (trailingSlash policy)', () => {
  const origin = 'https://example.com'

  it("'preserve' reproduces the prior bare-origin / verbatim-path form", () => {
    expect(formatLoc(origin, '/', 'preserve')).toBe('https://example.com')
    expect(formatLoc(origin, '/resume', 'preserve')).toBe('https://example.com/resume')
    expect(formatLoc(origin, '/posts/', 'preserve')).toBe('https://example.com/posts/')
  })

  it("'always' appends a slash to non-root paths and the root", () => {
    expect(formatLoc(origin, '/', 'always')).toBe('https://example.com/')
    expect(formatLoc(origin, '/resume', 'always')).toBe('https://example.com/resume/')
    // already-slashed path is not doubled
    expect(formatLoc(origin, '/posts/', 'always')).toBe('https://example.com/posts/')
  })

  it("'never' strips trailing slashes from non-root paths; root stays bare", () => {
    expect(formatLoc(origin, '/', 'never')).toBe('https://example.com')
    expect(formatLoc(origin, '/posts/', 'never')).toBe('https://example.com/posts')
    expect(formatLoc(origin, '/resume', 'never')).toBe('https://example.com/resume')
  })
})

describe('generateSitemap — trailingSlash', () => {
  const files = ['index.tsx', 'about.tsx']

  it("defaults to 'preserve' (no behaviour change — emits bare paths)", () => {
    const sitemap = generateSitemap(files, { origin: 'https://example.com' })
    expect(sitemap).toContain('<loc>https://example.com/about</loc>')
    expect(sitemap).not.toContain('<loc>https://example.com/about/</loc>')
  })

  it("'always' emits directory-style locs (the GitHub-Pages 301 fix)", () => {
    const sitemap = generateSitemap(files, {
      origin: 'https://example.com',
      trailingSlash: 'always',
    })
    expect(sitemap).toContain('<loc>https://example.com/about/</loc>')
    // root canonicalises to origin + '/'
    expect(sitemap).toContain('<loc>https://example.com/</loc>')
    expect(sitemap).not.toContain('<loc>https://example.com/about</loc>')
  })

  it("'always' also applies to hreflang variant hrefs", () => {
    const sitemap = generateSitemap(
      ['index.tsx', 'about.tsx'],
      {
        origin: 'https://example.com',
        additionalPaths: [{ path: '/de/about' }],
        trailingSlash: 'always',
      },
      { locales: ['en', 'de'], defaultLocale: 'en', strategy: 'prefix-except-default' },
    )
    expect(sitemap).toContain('hreflang="de" href="https://example.com/de/about/"')
    expect(sitemap).toContain('hreflang="x-default" href="https://example.com/about/"')
  })
})

describe('generateSitemap', () => {
  it('lists pages, not API routes (#5415)', () => {
    // A `.tsx` file under api/ and a nested api/ folder are pages.
    const files = ['index.tsx', 'api/health.ts', 'api/users/index.ts', 'api/docs.tsx', 'posts/api/usage.ts']
    const paths = [...generateSitemap(files, { origin: 'https://x.dev' }).matchAll(/<loc>https:\/\/x\.dev([^<]*)/g)].map((m) => m[1])
    expect(paths).toEqual(['', '/api/docs', '/posts/api/usage'])
  })

  const config = { origin: 'https://example.com' }

  it('generates sitemap from route files', () => {
    const files = ['index.tsx', 'about.tsx', 'posts/index.tsx']
    const sitemap = generateSitemap(files, config)

    expect(sitemap).toContain('<?xml version="1.0"')
    expect(sitemap).toContain('<loc>https://example.com</loc>')
    expect(sitemap).toContain('<loc>https://example.com/about</loc>')
    expect(sitemap).toContain('<loc>https://example.com/posts</loc>')
  })

  it('dedups a path present in BOTH the route scan and additionalPaths (no duplicate <url>)', () => {
    // Regression: the same static route routinely appears in the
    // file-system scan AND `additionalPaths` (SSG-emitted paths merged
    // via seoPlugin). The non-i18n cluster path was a raw 1:1 map with
    // no dedup → a duplicate `<url>`/`<loc>` reached the sitemap.
    const files = ['index.tsx', 'about.tsx']
    const sitemap = generateSitemap(files, {
      origin: 'https://example.com',
      additionalPaths: [{ path: '/about' }, { path: '/extra' }],
    })
    const aboutLocs = sitemap.split('<loc>https://example.com/about</loc>').length - 1
    expect(aboutLocs).toBe(1) // exactly one, not two
    expect(sitemap).toContain('<loc>https://example.com/extra</loc>')
    // Total <url> blocks: index + about + extra = 3 (about not doubled)
    expect(sitemap.split('<url>').length - 1).toBe(3)
  })

  it('applies `exclude` to additionalPaths too (the prerendered pages arrive that way)', () => {
    // Regression: `exclude` filtered only the route-file scan. With
    // `useSsgPaths` every prerendered page ALSO arrives as an additional
    // path, so an excluded page was listed anyway.
    const sitemap = generateSitemap(['index.tsx', 'discord.tsx'], {
      origin: 'https://example.com',
      exclude: ['/discord'],
      additionalPaths: [{ path: '/discord' }, { path: '/open' }],
    })
    expect(sitemap).not.toContain('/discord')
    expect(sitemap).toContain('<loc>https://example.com/open</loc>')
  })

  it('lists no API route: a file in the top `api` folder is no page', () => {
    const sitemap = generateSitemap(['index.tsx', 'api/posts.ts', 'api/index.ts', 'docs/api/intro.tsx'], config)
    const addresses = [...sitemap.matchAll(/<loc>[^<]*?example.com([^<]*)/g)].map(([, path]) => path)
    expect(addresses).toEqual(['', '/docs/api/intro'])
  })

  it('excludes the not-found view under both of its names', () => {
    // `_404.tsx` is the fs-router's not-found slot, not a page; it used to
    // be published as `/_404`.
    const sitemap = generateSitemap(['index.tsx', '_404.tsx', 'docs/_not-found.tsx'], config)
    expect(sitemap).not.toContain('_404')
    expect(sitemap).not.toContain('_not-found')
    expect(sitemap.split('<url>').length - 1).toBe(1)
  })

  it('names a nested index as the router does, and lists it once', () => {
    const sitemap = generateSitemap(['index.tsx', 'posts/index.tsx', '(app)/index.tsx', '(app)/team/index.tsx'], {
      origin: 'https://example.com',
      additionalPaths: [{ path: '/posts' }, { path: '/posts/' }, { path: '/posts/hello' }],
    })
    const addresses = [...sitemap.matchAll(/<loc>https:\/\/example\.com([^<]*)/g)].map(([, path]) => path)
    expect(addresses).toEqual(['', '/posts', '/team', '/posts/hello'])
  })

  it('excludes layout, error, and loading files', () => {
    const files = ['index.tsx', '_layout.tsx', '_error.tsx', '_loading.tsx']
    const sitemap = generateSitemap(files, config)

    expect(sitemap).toContain('<loc>https://example.com</loc>')
    expect(sitemap).not.toContain('_layout')
    expect(sitemap).not.toContain('_error')
    expect(sitemap).not.toContain('_loading')
  })

  it('skips dynamic routes', () => {
    const files = ['index.tsx', 'posts/[id].tsx', 'blog/[...slug].tsx']
    const sitemap = generateSitemap(files, config)

    expect(sitemap).toContain('<loc>https://example.com</loc>')
    expect(sitemap).not.toContain('[id]')
    expect(sitemap).not.toContain('[...slug]')
  })

  it('strips route groups from paths', () => {
    const files = ['(admin)/dashboard.tsx']
    const sitemap = generateSitemap(files, config)

    expect(sitemap).toContain('<loc>https://example.com/dashboard</loc>')
    expect(sitemap).not.toContain('(admin)')
  })

  it('respects exclude paths', () => {
    const files = ['index.tsx', 'about.tsx', 'admin/settings.tsx']
    const sitemap = generateSitemap(files, {
      ...config,
      exclude: ['/admin'],
    })

    expect(sitemap).toContain('<loc>https://example.com</loc>')
    expect(sitemap).toContain('<loc>https://example.com/about</loc>')
    expect(sitemap).not.toContain('admin')
  })

  it('string exclude matches on a segment boundary (route scan)', () => {
    const files = ['index.tsx', 'blog.tsx', 'blog/post.tsx', 'blogroll.tsx', 'blog-archive.tsx']
    const sitemap = generateSitemap(files, { ...config, exclude: ['/blog'] })

    expect(sitemap).toContain('<loc>https://example.com/blogroll</loc>')
    expect(sitemap).toContain('<loc>https://example.com/blog-archive</loc>')
    expect(sitemap).not.toContain('<loc>https://example.com/blog</loc>')
    expect(sitemap).not.toContain('<loc>https://example.com/blog/post</loc>')
  })

  it('string exclude matches on a segment boundary (additionalPaths, trailing slash tolerant)', () => {
    const sitemap = generateSitemap([], {
      ...config,
      additionalPaths: [{ path: '/blog' }, { path: '/blog/post' }, { path: '/blog/' }, { path: '/blogroll' }],
      exclude: ['/blog'],
    })

    expect(sitemap).toContain('<loc>https://example.com/blogroll</loc>')
    expect(sitemap).not.toContain('<loc>https://example.com/blog</loc>')
    expect(sitemap).not.toContain('<loc>https://example.com/blog/post</loc>')
    expect(sitemap).not.toContain('<loc>https://example.com/blog/</loc>')
  })

  it('RegExp exclude drops exactly the matched page and keeps its children (route scan)', () => {
    const sitemap = generateSitemap(['index.tsx', 'why.tsx', 'why/one.tsx'], {
      ...config,
      exclude: [/^\/why$/],
    })

    expect(sitemap).not.toContain('<loc>https://example.com/why</loc>')
    expect(sitemap).toContain('<loc>https://example.com/why/one</loc>')
  })

  it('RegExp exclude drops exactly the matched page and keeps its children (additionalPaths)', () => {
    const sitemap = generateSitemap([], {
      ...config,
      additionalPaths: [{ path: '/why' }, { path: '/why/one' }],
      exclude: [/^\/why$/],
    })

    expect(sitemap).not.toContain('<loc>https://example.com/why</loc>')
    expect(sitemap).toContain('<loc>https://example.com/why/one</loc>')
  })

  it('includes additional paths for dynamic routes', () => {
    const files = ['index.tsx']
    const sitemap = generateSitemap(files, {
      ...config,
      additionalPaths: [
        { path: '/posts/1', changefreq: 'daily', priority: 0.9 },
        { path: '/posts/2', lastmod: '2026-03-01' },
      ],
    })

    expect(sitemap).toContain('<loc>https://example.com/posts/1</loc>')
    expect(sitemap).toContain('<changefreq>daily</changefreq>')
    expect(sitemap).toContain('<priority>0.9</priority>')
    expect(sitemap).toContain('<lastmod>2026-03-01</lastmod>')
  })

  it('uses custom changefreq and priority', () => {
    const files = ['index.tsx']
    const sitemap = generateSitemap(files, {
      ...config,
      changefreq: 'daily',
      priority: 1.0,
    })

    expect(sitemap).toContain('<changefreq>daily</changefreq>')
    expect(sitemap).toContain('<priority>1</priority>')
  })
})

// ─── PR K — hreflang sitemap cross-references ────────────────────────────────

describe('stripLocalePrefix (PR K)', () => {
  const locales = ['en', 'de', 'cs']

  it('strips a locale prefix from a non-root path', () => {
    expect(stripLocalePrefix('/de/about', locales, 'en', 'prefix-except-default')).toEqual({
      unPrefixed: '/about',
      locale: 'de',
    })
  })

  it('handles the locale root /de → /', () => {
    expect(stripLocalePrefix('/de', locales, 'en', 'prefix-except-default')).toEqual({
      unPrefixed: '/',
      locale: 'de',
    })
  })

  it('treats an unprefixed path as default-locale under prefix-except-default', () => {
    expect(stripLocalePrefix('/about', locales, 'en', 'prefix-except-default')).toEqual({
      unPrefixed: '/about',
      locale: 'en',
    })
  })

  it('treats an unprefixed path as standalone under prefix strategy', () => {
    // Under `prefix` every locale carries an explicit prefix; an
    // unprefixed URL doesn't belong to any locale subtree.
    expect(stripLocalePrefix('/about', locales, 'en', 'prefix')).toEqual({
      unPrefixed: '/about',
      locale: null,
    })
  })

  it('does NOT match partial locale prefixes', () => {
    // `/encyclopedia` must NOT be detected as locale `en` — only exact
    // `/en` or `/en/*` matches.
    expect(stripLocalePrefix('/encyclopedia', locales, 'en', 'prefix-except-default')).toEqual({
      unPrefixed: '/encyclopedia',
      locale: 'en', // unprefixed → default
    })
  })
})

describe('clusterPathsByLocale (PR K)', () => {
  const i18n = { locales: ['en', 'de', 'cs'], defaultLocale: 'en' } as const

  it('groups variants of the same un-prefixed path into one cluster', () => {
    const entries = [
      { path: '/about' },
      { path: '/de/about' },
      { path: '/cs/about' },
    ]
    const clusters = clusterPathsByLocale(entries, i18n)
    expect(clusters).toHaveLength(1)
    const cluster = clusters[0]!
    expect(cluster.variantsByLocale.size).toBe(3)
    expect(cluster.variantsByLocale.get('en')).toEqual({ path: '/about' })
    expect(cluster.variantsByLocale.get('de')).toEqual({ path: '/de/about' })
    expect(cluster.variantsByLocale.get('cs')).toEqual({ path: '/cs/about' })
  })

  it('groups them however a trailing slash is written', () => {
    const clusters = clusterPathsByLocale([{ path: '/posts/' }, { path: '/de/posts' }, { path: '/cs/' }, { path: '/' }], i18n)
    expect(clusters.map(({ variantsByLocale }) => [...variantsByLocale.keys()])).toEqual([['en', 'de'], ['cs', 'en']])
  })

  it('picks the default-locale variant as the canonical entry', () => {
    const entries = [
      { path: '/de/about' },
      { path: '/about' }, // default locale (en under prefix-except-default)
      { path: '/cs/about' },
    ]
    const clusters = clusterPathsByLocale(entries, i18n)
    expect(clusters[0]?.canonical.path).toBe('/about')
  })

  it('returns single-variant clusters when i18n is undefined', () => {
    const entries = [{ path: '/about' }, { path: '/de/about' }]
    const clusters = clusterPathsByLocale(entries, undefined)
    expect(clusters).toHaveLength(2)
    expect(clusters.every((c) => c.variantsByLocale.size === 1)).toBe(true)
  })

  it('preserves cluster order from caller insertion order', () => {
    // Insertion-order preservation matters for stable sitemap diffs
    // across build runs.
    const entries = [
      { path: '/de/zebra' },
      { path: '/zebra' },
      { path: '/about' },
    ]
    const clusters = clusterPathsByLocale(entries, i18n)
    expect(clusters[0]?.canonical.path).toBe('/zebra')
    expect(clusters[1]?.canonical.path).toBe('/about')
  })
})

describe('generateSitemap — hreflang (PR K)', () => {
  const i18n = {
    locales: ['en', 'de', 'cs'],
    defaultLocale: 'en',
  } as const
  const baseConfig = { origin: 'https://example.com' }

  it('emits xhtml:link siblings for each locale variant of a clustered URL', () => {
    const config = {
      ...baseConfig,
      additionalPaths: [
        { path: '/about' },
        { path: '/de/about' },
        { path: '/cs/about' },
      ],
    }
    const sitemap = generateSitemap([], config, i18n)
    // Clustered: 3 inputs → 1 <url> with 3 hreflang siblings + x-default.
    expect(sitemap.match(/<url>/g) ?? []).toHaveLength(1)
    expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="en" href="https://example.com/about"/>')
    expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="de" href="https://example.com/de/about"/>')
    expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="cs" href="https://example.com/cs/about"/>')
  })

  it('emits an x-default hreflang pointing at the default-locale URL', () => {
    const config = {
      ...baseConfig,
      additionalPaths: [{ path: '/about' }, { path: '/de/about' }],
    }
    const sitemap = generateSitemap([], config, i18n)
    expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="x-default" href="https://example.com/about"/>')
  })

  it('declares xmlns:xhtml on the urlset only when hreflang is active', () => {
    const withI18n = generateSitemap(
      [],
      { ...baseConfig, additionalPaths: [{ path: '/' }, { path: '/de' }] },
      i18n,
    )
    expect(withI18n).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"')

    const withoutI18n = generateSitemap([], {
      ...baseConfig,
      additionalPaths: [{ path: '/' }, { path: '/about' }],
    })
    expect(withoutI18n).not.toContain('xmlns:xhtml')
  })

  it('skips xhtml:link entries for single-variant clusters', () => {
    // A URL that only exists in one locale (e.g. an asset-only page
    // that didn't get duplicated) shouldn't emit hreflang siblings —
    // there's no alternate to point at.
    const config = {
      ...baseConfig,
      additionalPaths: [{ path: '/standalone' }, { path: '/de/about' }, { path: '/about' }],
    }
    const sitemap = generateSitemap([], config, i18n)
    // The /standalone URL has no alternate → no xhtml:link for that <url>
    const standaloneBlock = sitemap.slice(
      sitemap.indexOf('<loc>https://example.com/standalone</loc>'),
      sitemap.indexOf('</url>', sitemap.indexOf('<loc>https://example.com/standalone</loc>')),
    )
    expect(standaloneBlock).not.toContain('<xhtml:link')
    // The clustered /about URL DOES emit alternates.
    expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="de"')
  })

  it('handles locale root paths (/de → unPrefixed /)', () => {
    const config = {
      ...baseConfig,
      additionalPaths: [{ path: '/' }, { path: '/de' }, { path: '/cs' }],
    }
    const sitemap = generateSitemap([], config, i18n)
    // All three cluster as the "/" URL.
    expect(sitemap.match(/<url>/g) ?? []).toHaveLength(1)
    expect(sitemap).toContain('<loc>https://example.com</loc>')
    expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="en" href="https://example.com"/>')
    expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="de" href="https://example.com/de"/>')
    expect(sitemap).toContain('<xhtml:link rel="alternate" hreflang="cs" href="https://example.com/cs"/>')
  })

  it('omits hreflang when i18n is undefined (back-compat)', () => {
    const config = {
      ...baseConfig,
      additionalPaths: [{ path: '/' }, { path: '/about' }],
    }
    const sitemap = generateSitemap([], config)
    expect(sitemap).not.toContain('<xhtml:link')
    expect(sitemap).not.toContain('xmlns:xhtml')
  })
})

describe('resolveHreflangI18n (PR K)', () => {
  const i18nFromBuild = { locales: ['en', 'de'], defaultLocale: 'en' } as const
  const userI18n = { locales: ['en', 'fr'], defaultLocale: 'en' } as const

  it('returns undefined when hreflang is false or omitted', () => {
    expect(resolveHreflangI18n(false, i18nFromBuild)).toBeUndefined()
    expect(resolveHreflangI18n(undefined, i18nFromBuild)).toBeUndefined()
  })

  it('returns the config of the build when hreflang is true', () => {
    expect(resolveHreflangI18n(true, i18nFromBuild)).toBe(i18nFromBuild)
  })

  it('returns undefined when hreflang is true but nothing was prerendered', () => {
    // File-scan path (no prerendered pages) with `hreflang: true` → no-op.
    expect(resolveHreflangI18n(true, undefined)).toBeUndefined()
  })

  it('prefers explicit user config over that of the build', () => {
    expect(resolveHreflangI18n(userI18n, i18nFromBuild)).toBe(userI18n)
  })
})

describe('generateRobots', () => {
  it('generates default robots.txt', () => {
    const robots = generateRobots()
    expect(robots).toContain('User-agent: *')
    expect(robots).toContain('Allow: /')
  })

  it('generates robots with custom rules', () => {
    const robots = generateRobots({
      rules: [
        { userAgent: '*', allow: ['/'], disallow: ['/admin', '/api'] },
        { userAgent: 'Googlebot', allow: ['/'], crawlDelay: 2 },
      ],
    })

    expect(robots).toContain('User-agent: *')
    expect(robots).toContain('Disallow: /admin')
    expect(robots).toContain('Disallow: /api')
    expect(robots).toContain('User-agent: Googlebot')
    expect(robots).toContain('Crawl-delay: 2')
  })

  it('includes sitemap URL', () => {
    const robots = generateRobots({
      sitemap: 'https://example.com/sitemap.xml',
    })

    expect(robots).toContain('Sitemap: https://example.com/sitemap.xml')
  })

  it('includes host directive', () => {
    const robots = generateRobots({
      host: 'https://example.com',
    })

    expect(robots).toContain('Host: https://example.com')
  })
})

describe('jsonLd', () => {
  it('generates JSON-LD script tag', () => {
    const result = jsonLd({
      '@type': 'WebSite',
      name: 'My Site',
      url: 'https://example.com',
    })

    expect(result).toContain('<script type="application/ld+json">')
    const jsonStr = result.slice(result.indexOf('>') + 1, result.lastIndexOf('<'))
    const data = JSON.parse(jsonStr)
    expect(data['@context']).toBe('https://schema.org')
    expect(data['@type']).toBe('WebSite')
    expect(data.name).toBe('My Site')
  })

  it('preserves all data fields', () => {
    const result = jsonLd({
      '@type': 'Article',
      headline: 'Test Article',
      author: { '@type': 'Person', name: 'Author' },
    })

    const jsonStr = result.slice(result.indexOf('>') + 1, result.lastIndexOf('<'))
    const data = JSON.parse(jsonStr)
    expect(data.headline).toBe('Test Article')
    expect(data.author.name).toBe('Author')
  })

  it('escapes </script> and script-data breakouts in user-controlled fields (XSS)', () => {
    // The normal JSON-LD case: a field built from user/CMS/DB content.
    const payload = '</script><img src=x onerror=alert(1)><!--<script>'
    const result = jsonLd({ '@type': 'Product', name: payload })

    // The body must carry EXACTLY ONE closing tag — the real wrapper's. A raw
    // `</script>` in the value would close the element early (XSS). Bisect: the
    // unescaped code produces two `</script>` occurrences.
    expect(result.split('</script>').length - 1).toBe(1)
    const body = result.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '')
    expect(body).not.toContain('</script')
    expect(body).not.toContain('<!--')
    expect(body).not.toContain('<script')
    // The escaped payload still round-trips to the exact original value.
    expect(JSON.parse(body).name).toBe(payload)
  })
})

// ─── PR F — useSsgPaths integration ─────────────────────────────────────────

describe('seoPlugin — useSsgPaths (PR F)', () => {
  // The SSG plugin hands over the pages it wrote by Vite's resolved config,
  // which every plugin of a build gets in `configResolved`: here the minimum
  // of it. The dist dir is a fresh one per test.
  function makeFixture(paths: string[] | null) {
    const root = mkdtempSync(join(tmpdir(), 'pyreon-seo-fixture-'))
    const distDir = join(root, 'dist')
    mkdirSync(distDir, { recursive: true })
    const warnings: string[] = []
    const logger = { warn: (text: string) => warnings.push(text) }
    const build = { root, logger, build: { outDir: 'dist' } } as unknown as ResolvedConfig
    if (paths !== null) setPrerenderedList(build, { paths, unlisted: [] })

    return {
      root,
      distDir,
      build,
      warnings,
      cleanup: () => rmSync(root, { recursive: true, force: true }),
    }
  }

  it('moves to closeBundle + sets enforce: "post" when useSsgPaths is true', () => {
    // Without `useSsgPaths`, `enforce` is undefined (default) AND
    // sitemap emits at generateBundle. With `useSsgPaths`, `enforce`
    // flips to 'post' AND closeBundle handles emission. Both contracts
    // matter — without enforce: 'post' the plugin might run BEFORE the
    // SSG plugin has its list of pages.
    const off = seoPlugin({ sitemap: { origin: 'https://example.com' } }) as any
    const on = seoPlugin({ sitemap: { origin: 'https://example.com', useSsgPaths: true } }) as any
    expect(off.enforce).toBeUndefined()
    expect(on.enforce).toBe('post')
  })

  it('emits sitemap.xml with the prerendered pages at closeBundle', async () => {
    const f = makeFixture(['/', '/about', '/blog/post-a', '/blog/post-b'])
    try {
      const plugin = seoPlugin({
        sitemap: { origin: 'https://example.com', useSsgPaths: true },
      }) as any
      plugin.configResolved(f.build)
      await endBuild(plugin)

      const xml = readFileSync(join(f.distDir, 'sitemap.xml'), 'utf-8')
      // Every page appears as a <loc>.
      expect(xml).toContain('<loc>https://example.com</loc>')
      expect(xml).toContain('<loc>https://example.com/about</loc>')
      expect(xml).toContain('<loc>https://example.com/blog/post-a</loc>')
      expect(xml).toContain('<loc>https://example.com/blog/post-b</loc>')
    } finally {
      f.cleanup()
    }
  })

  it('does not list the pages of another build', async () => {
    const other = makeFixture(['/other-build'])
    const f = makeFixture(null)
    try {
      const plugin = seoPlugin({
        sitemap: { origin: 'https://example.com', useSsgPaths: true, additionalPaths: [{ path: '/mine' }] },
      }) as any
      plugin.configResolved(f.build)
      await endBuild(plugin)

      const xml = readFileSync(join(f.distDir, 'sitemap.xml'), 'utf-8')
      expect(xml).toContain('<loc>https://example.com/mine</loc>')
      expect(xml).not.toContain('/other-build')
      expect(f.warnings).toEqual([expect.stringMatching(/^\[Pyreon\] seoPlugin names only the `additionalPaths` in sitemap\.xml: ENOENT/)])
    } finally {
      other.cleanup()
      f.cleanup()
    }
  })

  it('an app that names its pages in `ssg.paths` needs no route files', async () => {
    const f = makeFixture(['/about'])
    try {
      const plugin = seoPlugin({ sitemap: { origin: 'https://example.com', useSsgPaths: true } }) as any
      plugin.configResolved(f.build)
      await endBuild(plugin)
      expect(readFileSync(join(f.distDir, 'sitemap.xml'), 'utf-8')).toContain('<loc>https://example.com/about</loc>')
      expect(f.warnings).toEqual([])
    } finally {
      f.cleanup()
    }
  })

  it('is written once: before the adapter runs, and not again at the end of the build', async () => {
    const f = makeFixture(['/about'])
    try {
      const plugin = seoPlugin({ sitemap: { origin: 'https://example.com', useSsgPaths: true } }) as any
      const sitemap = join(f.distDir, 'sitemap.xml')
      plugin.configResolved(f.build)
      plugin.writeBundle({})
      const found: boolean[] = []
      beforeAdapter(f.build, async () => void found.push(existsSync(sitemap)))
      await runBeforeAdapter(f.build)
      expect(found).toEqual([true])
      expect(readFileSync(sitemap, 'utf-8')).toContain('<loc>https://example.com/about</loc>')
      writeFileSync(sitemap, 'as the adapter took it')
      await callCloseBundle(plugin)
      expect(readFileSync(sitemap, 'utf-8')).toBe('as the adapter took it')
    } finally {
      f.cleanup()
    }
  })

  it('falls back gracefully when nothing was prerendered (no SSG step ran)', async () => {
    const f = makeFixture(null)
    try {
      const plugin = seoPlugin({
        sitemap: { origin: 'https://example.com', useSsgPaths: true },
      }) as any
      plugin.configResolved(f.build)
      // Should not throw — sitemap may still emit from the file-scan
      // fallback (or be empty if no routes found). The contract is
      // "don't crash when ssgPlugin didn't run."
      await expect(endBuild(plugin)).resolves.toBeUndefined()
    } finally {
      f.cleanup()
    }
  })

  it('skips closeBundle emission entirely when useSsgPaths is false', async () => {
    const f = makeFixture(['/should-not-appear'])
    try {
      const plugin = seoPlugin({
        sitemap: { origin: 'https://example.com' },
      }) as any
      plugin.configResolved(f.build)
      await endBuild(plugin)
      // Without `useSsgPaths`, closeBundle must be a no-op — sitemap
      // emission stays at generateBundle for that path.
      expect(existsSync(join(f.distDir, 'sitemap.xml'))).toBe(false)
    } finally {
      f.cleanup()
    }
  })
})

describe('seoPlugin in an app with languages', () => {
  const FILES = ['index.tsx', 'about.tsx', 'admin/index.tsx', 'admin/users.tsx']
  const root = mkdtempSync(join(tmpdir(), 'pyreon-seo-languages-'))
  const routes = join(root, 'src/routes')

  beforeAll(() => {
    mkdirSync(join(routes, 'admin'), { recursive: true })
    for (const file of FILES) writeFileSync(join(routes, file), 'export default () => null\n')
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  /** The `sitemap.xml` of a build of the app. The SSG plugin has written `prerendered`, and nothing at `unlisted`. */
  async function sitemapOf(i18n: I18nRoutingConfig, sitemap: Partial<SitemapConfig>, prerendered: string[] = [], unlisted: string[] = []): Promise<string> {
    const dist = mkdtempSync(join(root, 'dist-'))
    const build = { root, define: { __ZERO_SERVER_CONFIG__: JSON.stringify(serializeServerConfig({ i18n }).value) }, build: { outDir: dist } }
    setPrerenderedList(build as unknown as ResolvedConfig, { paths: prerendered, unlisted })
    const plugin = seoPlugin({ sitemap: { origin: 'https://example.com', ...sitemap } }) as any
    plugin.configResolved(build)
    let xml: string | undefined
    await plugin.generateBundle.call({ emitFile: ({ source }: { source: string }) => (xml = source) })
    await endBuild(plugin)

    return xml ?? readFileSync(join(dist, 'sitemap.xml'), 'utf-8')
  }

  const pagesOf = async (...build: Parameters<typeof sitemapOf>) =>
    [...(await sitemapOf(...build)).matchAll(/<loc>https:\/\/example\.com([^<]*)/g)].map((match) => match[1]!).sort()

  const languages = { locales: ['en', 'de'], defaultLocale: 'en' }
  const strategies = [
    { strategy: undefined, en: '' },
    { strategy: 'prefix-except-default', en: '' },
    { strategy: 'prefix', en: '/en' },
  ] as const

  it.each(strategies)('strategy $strategy: lists the pages that the app has, with and without the prerendered ones', async ({ strategy, en }) => {
    const i18n = { ...languages, ...(strategy && { strategy }) }
    const pages = [en, '/de'].flatMap((prefix) => ['', '/about', '/admin', '/admin/users'].map((path) => prefix + path)).sort()
    expect(await pagesOf(i18n, {})).toEqual(pages)
    expect(await pagesOf(i18n, { useSsgPaths: true })).toEqual(pages)
    expect(await pagesOf(i18n, { useSsgPaths: true }, pages.map((path) => path || '/'))).toEqual(pages)
  })

  it.each(strategies)('strategy $strategy: `hreflang: true` links the languages of every page', async ({ strategy, en }) => {
    const i18n = { ...languages, ...(strategy && { strategy }) }
    const names = ['', '/about', '/admin', '/admin/users']
    for (const sitemap of [{}, { useSsgPaths: true }]) {
      const xml = await sitemapOf(i18n, { ...sitemap, hreflang: true }, ['/de/admin'])
      expect([...xml.matchAll(/<loc>https:\/\/example\.com([^<]*)/g)].map((match) => match[1]).sort()).toEqual(names.map((name) => en + name))
      expect([...xml.matchAll(/hreflang="de" href="https:\/\/example\.com([^"]*)/g)].map((match) => match[1]).sort()).toEqual(names.map((name) => `/de${name}`))
    }
  })

  it('a page that one language does not have stays listed in the others', async () => {
    const without = (path: string) => pagesOf(languages, { useSsgPaths: true }, [], [path])
    expect(await without('/about')).toEqual(['', '/admin', '/admin/users', '/de', '/de/about', '/de/admin', '/de/admin/users'])
    expect(await without('/de/about/')).toEqual(['', '/about', '/admin', '/admin/users', '/de', '/de/admin', '/de/admin/users'])
    expect(await without('/admin')).toContain('/admin/users')
    const more = { useSsgPaths: true, additionalPaths: [{ path: '/about/' }, { path: '/more/' }] }
    expect((await pagesOf(languages, more, [], ['/about'])).filter((path) => /^\/(about|more)/.test(path))).toEqual(['/more/'])
  })

  it('reads the routes below the root of Vite, and says when there are none', async () => {
    const plugin = seoPlugin({ sitemap: { origin: 'https://example.com' } }) as any
    const warnings: string[] = []
    const files: string[] = []
    const context = { warn: (text: string) => warnings.push(text), emitFile: ({ fileName }: { fileName: string }) => files.push(fileName) }
    for (const folder of [root, join(root, 'src')]) {
      plugin.configResolved({ root: folder, build: { outDir: 'dist' } })
      await plugin.generateBundle.call(context)
    }
    expect(files).toEqual(['sitemap.xml'])
    expect(warnings).toEqual([expect.stringMatching(/^\[Pyreon\] seoPlugin wrote no sitemap\.xml: ENOENT/)])
    expect(warnings[0]).toContain(join(root, 'src/src/routes'))
  })

  it('says so too when the sitemap waits for the prerendered pages', async () => {
    const plugin = seoPlugin({ sitemap: { origin: 'https://example.com', useSsgPaths: true } }) as any
    const warnings: string[] = []
    // The build wrote its other files: only the routes are missing.
    const dist = mkdtempSync(join(root, 'dist-'))
    plugin.configResolved({ root: join(root, 'src'), logger: { warn: (text: string) => warnings.push(text) }, build: { outDir: dist } })
    await endBuild(plugin)
    expect(warnings).toEqual([expect.stringMatching(/^\[Pyreon\] seoPlugin wrote no sitemap\.xml: ENOENT/)])
    expect(warnings[0]).toContain(join(root, 'src/src/routes'))
    expect(existsSync(join(dist, 'sitemap.xml'))).toBe(false)
  })

  it('an app with an empty list of languages keeps its pages', async () => {
    expect(await pagesOf({ locales: [], defaultLocale: 'en' }, {})).toEqual(['', '/about', '/admin', '/admin/users'])
  })

  it.each(strategies)('strategy $strategy: `exclude` finds the prerendered pages of every language, with and without `hreflang`', async ({ strategy, en }) => {
    const i18n = { ...languages, ...(strategy && { strategy }) }
    const prerendered = expandRoutesForLocales(parseFileRoutes(FILES), i18n).map(({ urlPath }) => urlPath)
    const pages = (exclude: string, hreflang: boolean) => pagesOf(i18n, { exclude: [exclude], hreflang, useSsgPaths: true }, prerendered)
    expect((await pages('/admin', false)).filter((path) => path.includes('admin'))).toEqual([])
    expect((await pages('/admin', true)).filter((path) => path.includes('admin'))).toEqual([])
    expect((await pages('/admin', false)).filter((path) => path.includes('about'))).toEqual(expect.arrayContaining([`${en}/about`, '/de/about']))
    expect((await pages('/de/admin', false)).filter((path) => path.includes('admin'))).toEqual(expect.arrayContaining([`${en}/admin`, `${en}/admin/users`]))
    expect((await pages('/de/admin', false)).filter((path) => path.startsWith('/de/admin'))).toEqual([])
  })

  it('`exclude` finds a page with and without a slash at its end, each time it is asked', async () => {
    const additionalPaths = ['/drafts/', '/drafts/1/', '/drafts/2', '/news/'].map((path) => ({ path }))
    const pages = async (exclude: string | RegExp) => (await pagesOf(languages, { exclude: [exclude], additionalPaths })).filter((path) => /drafts|news/.test(path))
    expect(await pages('/drafts')).toEqual(['/news/'])
    expect(await pages(/^\/drafts/g)).toEqual(['/news/'])
    expect(await pages(/^\/drafts$/)).toEqual(['/drafts/1/', '/drafts/2', '/news/'])
    expect(await pagesOf(languages, { exclude: ['/'], additionalPaths })).toEqual([])
  })

  it('`exclude` finds the pages of every language in `additionalPaths`', async () => {
    const additionalPaths = ['/de/drafts/1', '/drafts/2', '/de/posts/1'].map((path) => ({ path }))
    const pages = await pagesOf(languages, { exclude: ['/drafts'], additionalPaths })
    expect(pages.filter((path) => /drafts|posts/.test(path))).toEqual(['/de/posts/1'])
  })
})

describe('generateRssFeed', () => {
  it('emits a minimal feed with channel metadata + one item', () => {
    const xml = generateRssFeed({
      title: 'Blog',
      origin: 'https://x.com',
      items: [{ title: 'Post', link: '/blog/post' }],
    })
    expect(xml).toContain('<rss version="2.0">')
    expect(xml).toContain('<title>Blog</title>')
    expect(xml).toContain('<link>https://x.com</link>')
    expect(xml).toContain('<title>Post</title>')
    expect(xml).toContain('<link>https://x.com/blog/post</link>')
    expect(xml).toContain('<guid isPermaLink="true">https://x.com/blog/post</guid>')
  })

  it.each([
    ['2025-01-15T12:00:00Z', 'Wed, 15 Jan 2025 12:00:00 GMT'],
    ['2025-12-31T23:59:59Z', 'Wed, 31 Dec 2025 23:59:59 GMT'],
  ])('toRfc822(%j) === %j', (iso, expected) => {
    expect(toRfc822(iso)).toBe(expected)
  })

  it('passes invalid dates through verbatim', () => {
    expect(toRfc822('not a date')).toBe('not a date')
  })

  it('emits lastBuildDate from explicit override OR first item pubDate', () => {
    const explicit = generateRssFeed({
      title: 't',
      origin: 'https://x.com',
      items: [],
      lastBuildDate: '2025-06-01T00:00:00Z',
    })
    expect(explicit).toContain('<lastBuildDate>Sun, 01 Jun 2025 00:00:00 GMT</lastBuildDate>')

    const fromItem = generateRssFeed({
      title: 't',
      origin: 'https://x.com',
      items: [{ title: 'p', link: '/p', pubDate: '2024-01-02T00:00:00Z' }],
    })
    expect(fromItem).toContain('<lastBuildDate>Tue, 02 Jan 2024 00:00:00 GMT</lastBuildDate>')
  })

  it('renders item categories', () => {
    const xml = generateRssFeed({
      title: 't',
      origin: 'https://x.com',
      items: [{ title: 'p', link: '/p', categories: ['pyreon', 'release'] }],
    })
    expect(xml).toContain('<category>pyreon</category>')
    expect(xml).toContain('<category>release</category>')
  })

  it('honors a custom GUID with isPermaLink=false', () => {
    const xml = generateRssFeed({
      title: 't',
      origin: 'https://x.com',
      items: [{ title: 'p', link: '/p', guid: 'urn:custom-id' }],
    })
    expect(xml).toContain('<guid isPermaLink="false">urn:custom-id</guid>')
  })

  it('XML-escapes title / link / description', () => {
    const xml = generateRssFeed({
      title: 'A & B',
      origin: 'https://x.com',
      items: [
        {
          title: 'Post with <tag>',
          link: '/p?a=1&b=2',
          description: 'has "quotes" & ampersand',
        },
      ],
    })
    expect(xml).toContain('<title>A &amp; B</title>')
    expect(xml).toContain('<title>Post with &lt;tag&gt;</title>')
    expect(xml).toContain('a=1&amp;b=2')
    expect(xml).toContain('has &quot;quotes&quot; &amp; ampersand')
  })

  it('strips trailing slashes from origin to avoid `//path`', () => {
    const xml = generateRssFeed({
      title: 't',
      origin: 'https://x.com/',
      items: [{ title: 'p', link: '/p' }],
    })
    expect(xml).toContain('<link>https://x.com/p</link>')
    expect(xml).not.toContain('https://x.com//p')
  })
})

describe('generateSitemap — lastmod default', () => {
  const files = ['index.tsx', 'about.tsx']

  it("lastmod: 'build-time' stamps today's date (YYYY-MM-DD) on every entry", () => {
    const sitemap = generateSitemap(files, {
      origin: 'https://example.com',
      lastmod: 'build-time',
    })
    const today = new Date().toISOString().slice(0, 10)
    const count = (sitemap.match(/<lastmod>/g) ?? []).length
    expect(count).toBe(2)
    expect(sitemap).toContain(`<lastmod>${today}</lastmod>`)
  })

  it('an explicit ISO string passes through verbatim', () => {
    const sitemap = generateSitemap(files, {
      origin: 'https://example.com',
      lastmod: '2026-01-15',
    })
    expect(sitemap).toContain('<lastmod>2026-01-15</lastmod>')
  })

  it('a per-entry lastmod (additionalPaths) wins over the config default', () => {
    const sitemap = generateSitemap(['index.tsx'], {
      origin: 'https://example.com',
      lastmod: '2026-01-15',
      additionalPaths: [{ path: '/posts/1', lastmod: '2025-12-31' }],
    })
    expect(sitemap).toContain('<lastmod>2025-12-31</lastmod>') // per-entry
    expect(sitemap).toContain('<lastmod>2026-01-15</lastmod>') // default on index
  })

  it('omitted lastmod emits none (prior behaviour unchanged)', () => {
    const sitemap = generateSitemap(files, { origin: 'https://example.com' })
    expect(sitemap).not.toContain('<lastmod>')
  })
})
