import { writeFile } from 'node:fs/promises'
import { requestUrl } from './data-request'
import { join, resolve } from 'node:path'
import { isApiRoute } from '@pyreon/compiler/fs-route-convention'
import { escapeJsonForScript } from '@pyreon/core'
import type { Middleware } from '@pyreon/server'
import type { Plugin, ResolvedConfig } from 'vite'
import { viteRouteBase } from './config'
import { appAddress, isFullUrl, joinBase, pathInApp } from './join-base'
import { getPrerenderedList } from './prerendered-list'
import { generateRssFeed } from './seo-rss'
import { writtenOutput } from './written-output'
import type { RssConfig } from './seo-rss'
import type { I18nRoutingConfig } from './i18n-routing'
import {
  clusterPathsByLocale,
  formatLoc,
  isExcluded,
  resolveHreflangI18n,
  stripTrailingSlash,
  type Cluster,
} from './seo-internals'

// ─── SEO utilities ──────────────────────────────────────────────────────────
//
// Zero provides built-in SEO tooling:
// - Automatic sitemap.xml generation from file-based routes
// - Configurable robots.txt
// - Structured data (JSON-LD) helpers
// - Open Graph / Twitter Card meta helpers

export interface SitemapConfig {
  /** The site's origin (required), e.g. "https://example.com". `seoPlugin` adds the app's base, unless it is there already. */
  origin: string
  /**
   * Paths to exclude from the sitemap. Applies to file-scanned routes AND to
   * `additionalPaths` (including SSG-enumerated paths under `useSsgPaths`).
   *
   * - A `string` matches the path itself and every path under it, on a
   *   segment boundary: `'/blog'` drops `/blog` and `/blog/post`, but keeps
   *   `/blogroll`. A trailing slash on either side is ignored.
   * - A `RegExp` is tested against the normalised path (no trailing slash):
   *   `/^\/why$/` drops `/why` only, keeping `/why/<id>`.
   *
   * Excluding a prefix that a page sits under is a string; excluding one
   * page without its children is a RegExp.
   *
   * When the app has a base, name a page without it. An `additionalPaths`
   * entry that you write with the base is also found the way you wrote it.
   */
  exclude?: (string | RegExp)[]
  /** Default change frequency. Default: "weekly" */
  changefreq?: ChangeFreq
  /** Default priority. Default: 0.7 */
  priority?: number
  /**
   * Default `<lastmod>` applied to every entry that doesn't carry its own
   * (an explicit `additionalPaths[].lastmod` always wins):
   *   - `'build-time'` — stamp the date of the build (`YYYY-MM-DD`). The
   *     honest automated choice: file mtimes are NOT reliable in CI (a git
   *     checkout stamps checkout time on every file), so "when did this
   *     deploy happen" is the strongest truthful signal available.
   *   - an ISO date string (e.g. `'2026-07-01'`) — applied verbatim.
   *   - omitted (default) — no `<lastmod>` unless an entry supplies one.
   */
  lastmod?: 'build-time' | string
  /** Additional URLs to include (for dynamic routes). */
  additionalPaths?: SitemapEntry[]
  /**
   * When `true` and the build prerenders pages, the sitemap takes the list of
   * them from the SSG plugin and includes EVERY prerendered URL —
   * including dynamic routes enumerated via `getStaticPaths` (PR A) and
   * per-locale variants (PR H, when shipped). Without this flag the
   * sitemap walks the file-system route tree directly and silently
   * skips dynamic routes (`[id]` / `[...slug]`) because their concrete
   * values aren't knowable without running each route's enumerator.
   *
   * Sequencing: when `true`, sitemap.xml emission moves from Vite's
   * `generateBundle` hook (where the SSG plugin's path enumeration
   * hasn't run yet) to `closeBundle` with `enforce: 'post'` so it
   * runs AFTER the SSG plugin. The user must ensure `seoPlugin()` is
   * placed AFTER `zero()` in the Vite plugin array (the canonical
   * ordering — `closeBundle` hooks fire in plugin-registration order).
   *
   * Falls back gracefully: when nothing was prerendered (mode is
   * not `ssg`, or the SSG step was skipped), the sitemap still walks
   * the file-system routes — same shape as without this flag.
   *
   * Default: `false` (preserves prior behaviour). Set `true` for SSG
   * sites that ship dynamic-route enumerations.
   */
  useSsgPaths?: boolean
  /**
   * Emit `<xhtml:link rel="alternate" hreflang="...">` cross-references
   * inside each `<url>` entry, declaring the locale variants of every
   * page (PR K — i18n follow-up).
   *
   * Accepts:
   *   - `true` — take the i18n config from the SSG plugin, which has it
   *     from `zero({ i18n: ... })`.
   *     Zero-config win — declare i18n once, sitemap picks it up.
   *   - `I18nRoutingConfig` — pass the i18n config explicitly. Use when
   *     the project doesn't run SSG (file-scan sitemap path) but still
   *     wants hreflang in the emitted sitemap.
   *   - `false` / omitted — no hreflang, plain `<url>` entries.
   *
   * The emitted shape per page-cluster is the Google-recommended form:
   *
   *   <url>
   *     <loc>https://example.com/about</loc>
   *     <xhtml:link rel="alternate" hreflang="en" href="https://example.com/about"/>
   *     <xhtml:link rel="alternate" hreflang="de" href="https://example.com/de/about"/>
   *     <xhtml:link rel="alternate" hreflang="cs" href="https://example.com/cs/about"/>
   *     <xhtml:link rel="alternate" hreflang="x-default" href="https://example.com/about"/>
   *   </url>
   *
   * The `x-default` entry points at the default-locale URL so search
   * engines have a fallback when the user's language doesn't match any
   * of the configured locales. URLs are clustered by their un-prefixed
   * (default-locale) form — `/about`, `/de/about`, `/cs/about` collapse
   * into ONE `<url>` entry with three `xhtml:link` siblings.
   */
  hreflang?: boolean | I18nRoutingConfig
  /**
   * Trailing-slash policy applied to every non-root `<loc>` (and the
   * `xhtml:link` hreflang hrefs).
   *
   * - `'preserve'` (default) — emit paths exactly as resolved. No
   *   behaviour change. Under a base the root is `/app/`, as its canonical.
   * - `'always'` — append a trailing slash to every non-root path
   *   (`/resume` → `/resume/`, root → `${origin}/`).
   * - `'never'` — strip trailing slashes from non-root paths
   *   (`/resume/` → `/resume`, root → `${origin}`).
   *
   * **Set `'always'` when deploying SSG output to a host that 301-
   * redirects `/path` → `/path/`** (GitHub Pages, and Netlify /
   * Cloudflare Pages with directory-style URLs). The default
   * `'preserve'` emits `/resume`, which those hosts 301 to `/resume/` —
   * a redirect Lighthouse penalises ("Avoid multiple page redirects").
   * Matching the directory-style output up front removes the hop.
   *
   * Kept `'preserve'` by default rather than auto-switching on adapter:
   * not every SSG host redirects (some serve `/resume` → the directory's
   * `index.html` with no hop), so silently rewriting every URL by
   * deploy target would be the wrong default for those hosts. Opt in
   * explicitly to match YOUR host's behaviour.
   */
  trailingSlash?: TrailingSlash
}

export interface SitemapEntry {
  /** A path in the app, or a full URL, which stays as it is. */
  path: string
  changefreq?: ChangeFreq
  priority?: number
  lastmod?: string
}

export type ChangeFreq = 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never'

/** Trailing-slash policy for sitemap `<loc>` paths. See {@link SitemapConfig.trailingSlash}. */
export type TrailingSlash = 'always' | 'never' | 'preserve'

/** A pattern for {@link SitemapConfig.exclude} that matches `path` alone. */
function exactPath(path: string): RegExp {
  const normalised = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path

  return new RegExp(`^${normalised.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
}

/** Route files that are not pages (see the special files in `fs-router.ts`). */
const NON_PAGE_ROUTE_FILES = new Set(['_layout', '_error', '_loading', '_404', '_not-found'])

/**
 * Generate a sitemap.xml string from route file paths.
 *
 * When `i18n` is set (PR K — passed by `seoPlugin` after reading the
 * i18n config from `zero({ i18n: ... })`), URLs are clustered by their
 * un-prefixed (default-locale) form and each `<url>` carries
 * `<xhtml:link rel="alternate" hreflang="...">` siblings for every
 * locale variant + an `x-default` entry pointing at the default locale.
 */
export function generateSitemap(
  routeFiles: string[],
  config: SitemapConfig,
  i18n?: I18nRoutingConfig,
): string {
  const { origin, exclude = [], changefreq = 'weekly', priority = 0.7, trailingSlash = 'preserve' } = config
  // Resolve the config-level default <lastmod>. 'build-time' stamps the day
  // this sitemap was generated (W3C date form); an explicit string passes
  // through verbatim; per-entry lastmod always wins (see renderClusterEntry).
  const defaultLastmod =
    config.lastmod === 'build-time' ? new Date().toISOString().slice(0, 10) : config.lastmod

  const paths = routeFiles
    .filter((f) => {
      // API routes answer requests; they are not pages either.
      if (isApiRoute(f)) return false
      // Exclude the fs-router's special files — they are not pages. The
      // set mirrors `fs-router.ts` (`_layout`, `_error`, `_loading`, and
      // the not-found view under both its names); `_404` used to slip
      // through and publish `/_404` as a page URL.
      const name = f
        .split('/')
        .pop()
        ?.replace(/\.\w+$/, '')

      return name === undefined || !NON_PAGE_ROUTE_FILES.has(name)
    })
    .map((f) => {
      // Convert file path to URL
      let path = f
        .replace(/\.\w+$/, '')
        .replace(/\/index$/, '/')
        .replace(/^index$/, '/')

      // Skip dynamic routes — they need additionalPaths
      if (path.includes('[')) return null

      // Strip route groups
      path = path.replace(/\([\w-]+\)\//g, '')

      if (!path.startsWith('/')) path = `/${path}`

      return path
    })
    .filter((p): p is string => p !== null)
    .filter((p) => !isExcluded(p, exclude))

  // Dedup by path (first-wins, order-preserving). The same static route
  // routinely appears in BOTH the file-system route scan AND
  // `additionalPaths` (e.g. SSG-emitted paths merged in via
  // `seoPlugin`), which previously produced a DUPLICATE `<url>` entry —
  // the i18n branch of `clusterPathsByLocale` dedups via `byUnPrefixed`,
  // but the non-i18n branch is a raw 1:1 `entries.map(...)`, so without
  // this the duplicate reached the emitted sitemap. Dedup here covers
  // both branches at the single source. The route-scan entry wins so its
  // configured `changefreq`/`priority` is kept over a bare dup.
  //
  // The key is the address without a trailing slash: a nested index file
  // scans as `/posts/` while the SSG manifest lists the same page as
  // `/posts`, and `additionalPaths` may name it by its full URL. The
  // `trailingSlash` policy decides the spelling at render time.
  const allPaths: SitemapEntry[] = (() => {
    const byPath = new Map<string, SitemapEntry>()
    for (const e of [
      ...paths.map((p) => ({ path: p, changefreq, priority })),
      // `exclude` applies to every source, not just the route-file scan: the
      // SSG manifest (`useSsgPaths`) and `additionalPaths` arrive here, and
      // an excluded page they listed used to reach the sitemap anyway.
      ...(config.additionalPaths ?? []).filter(({ path }) => {
        const inApp = isFullUrl(path) ? pathInApp(path, origin, '/') : undefined

        return !isExcluded(path, exclude) && (inApp === undefined || !isExcluded(inApp, exclude))
      }),
    ]) {
      const key = stripTrailingSlash(formatLoc(origin, e.path, 'preserve'))
      if (!byPath.has(key)) byPath.set(key, e)
    }

    return [...byPath.values()]
  })()

  // PR K: when i18n is set, cluster URLs by their un-prefixed (default-
  // locale) form so each `<url>` entry can carry the hreflang siblings
  // for every locale variant. Without i18n the cluster collapses to a
  // single-entry form (one per path) and the renderer skips xhtml:link.
  const clusters = clusterPathsByLocale(allPaths, i18n)
  const hasHreflang = i18n != null && i18n.locales.length > 0
  const xmlnsHreflang = hasHreflang ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : ''

  const entries = clusters
    .map((cluster) => renderClusterEntry(cluster, origin, changefreq, priority, i18n, trailingSlash, defaultLastmod))
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${xmlnsHreflang}>
${entries}
</urlset>`
}

function renderClusterEntry(
  cluster: Cluster,
  origin: string,
  changefreq: ChangeFreq,
  priority: number,
  i18n: I18nRoutingConfig | undefined,
  trailingSlash: TrailingSlash,
  defaultLastmod?: string,
): string {
  const { canonical, variantsByLocale } = cluster
  const loc = formatLoc(origin, canonical.path, trailingSlash)

  const lines: string[] = [
    '  <url>',
    `    <loc>${escapeXml(loc)}</loc>`,
    `    <changefreq>${canonical.changefreq ?? changefreq}</changefreq>`,
    `    <priority>${canonical.priority ?? priority}</priority>`,
  ]
  const lastmod = canonical.lastmod ?? defaultLastmod
  // `<loc>` and the hreflang hrefs are escaped a few lines down; this one was
  // not, inside the same function. `additionalPaths[].lastmod` is typed
  // `string` and the documented pattern is deriving it from a data source, so
  // it can forge a whole `<url>` entry.
  if (lastmod) lines.push(`    <lastmod>${escapeXml(lastmod)}</lastmod>`)

  if (i18n != null && i18n.locales.length > 0 && variantsByLocale.size > 1) {
    // hreflang per locale variant + x-default → default locale's URL.
    for (const locale of i18n.locales) {
      const variant = variantsByLocale.get(locale)
      if (!variant) continue
      const variantLoc = formatLoc(origin, variant.path, trailingSlash)
      lines.push(
        `    <xhtml:link rel="alternate" hreflang="${escapeXml(locale)}" href="${escapeXml(variantLoc)}"/>`,
      )
    }
    // x-default — the fallback when no locale matches the user.
    const defaultVariant = variantsByLocale.get(i18n.defaultLocale)
    if (defaultVariant) {
      const defaultLoc = formatLoc(origin, defaultVariant.path, trailingSlash)
      lines.push(
        `    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(defaultLoc)}"/>`,
      )
    }
  }
  lines.push('  </url>')

  return lines.join('\n')
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

// ─── Robots.txt ─────────────────────────────────────────────────────────────

export interface RobotsConfig {
  /** Rules per user-agent. */
  rules?: RobotsRule[]
  /** Sitemap URL. */
  sitemap?: string
  /** Host directive. */
  host?: string
}

export interface RobotsRule {
  userAgent: string
  allow?: string[]
  disallow?: string[]
  crawlDelay?: number
}

/**
 * Generate a robots.txt string.
 */
export function generateRobots(config: RobotsConfig = {}): string {
  const { rules = [{ userAgent: '*', allow: ['/'] }], sitemap, host } = config
  const lines: string[] = []

  for (const rule of rules) {
    lines.push(`User-agent: ${rule.userAgent}`)
    if (rule.allow) {
      for (const path of rule.allow) lines.push(`Allow: ${path}`)
    }
    if (rule.disallow) {
      for (const path of rule.disallow) lines.push(`Disallow: ${path}`)
    }
    if (rule.crawlDelay) lines.push(`Crawl-delay: ${rule.crawlDelay}`)
    lines.push('')
  }

  if (sitemap) lines.push(`Sitemap: ${sitemap}`)
  if (host) lines.push(`Host: ${host}`)

  return lines.join('\n')
}


// ─── RSS 2.0 feed — re-exported from `./seo-rss` ────────────────────────────
//
// The RSS builder lives in its own client-safe file so it can be
// exported from `@pyreon/zero`'s main client entry. Re-exported here
// so existing `import { generateRssFeed } from '@pyreon/zero/seo'`
// imports keep working AND `seoPlugin` can wire it into the Vite
// build hook below.
export type { RssConfig, RssItem } from './seo-rss'
export { generateRssFeed } from './seo-rss'

// ─── Structured data (JSON-LD) ──────────────────────────────────────────────

export type JsonLdType =
  | 'WebSite'
  | 'WebPage'
  | 'Article'
  | 'BlogPosting'
  | 'Product'
  | 'Organization'
  | 'Person'
  | 'BreadcrumbList'
  | 'FAQPage'
  | (string & {})

/**
 * Generate a JSON-LD script tag string for structured data.
 *
 * @example
 * useHead({
 *   script: [jsonLd({
 *     "@type": "WebSite",
 *     name: "My Site",
 *     url: "https://example.com",
 *   })],
 * })
 */
export function jsonLd(data: Record<string, unknown>): string {
  const ld = {
    '@context': 'https://schema.org',
    ...data,
  }

  return `<script type="application/ld+json">${escapeJsonForScript(JSON.stringify(ld))}</script>`
}

// ─── SEO Vite plugin ────────────────────────────────────────────────────────

export interface SeoPluginConfig {
  /** Sitemap configuration. */
  sitemap?: SitemapConfig
  /** Robots.txt configuration. */
  robots?: RobotsConfig
  /**
   * RSS 2.0 feed configuration. Emits `dist/rss.xml` during the
   * client build. Items aren't auto-derived from routes (zero has no
   * built-in notion of "blog posts") — the user supplies an
   * up-front list.
   *
   * For collection-driven sites, derive items from your data source
   * inside `vite.config.ts`:
   *
   *     seoPlugin({
   *       rss: {
   *         title: 'My Blog',
   *         origin: 'https://example.com',
   *         items: posts.map((p) => ({ title: p.title, link: `/blog/${p.slug}` })),
   *       },
   *     })
   */
  rss?: RssConfig
}

/** `config` for an app under `base`: the origins are the app's address, and the paths that the app wrote itself have no base. A full URL stays as it is. */
function underBase({ sitemap, rss, ...rest }: SeoPluginConfig, base: string): SeoPluginConfig {
  const own = (url: string, origin: string) => (isFullUrl(url) ? url : (pathInApp(url, origin, base) ?? url))
  // `generateSitemap` tests `exclude` on the path in the app. An entry may also name a page the way the app wrote it, with the base.
  const isExcludedAsWritten = (path: string, { origin, exclude = [] }: SitemapConfig) => {
    const inApp = isFullUrl(path) ? pathInApp(path, appAddress(origin, base), base) : undefined

    return isExcluded(path, exclude) || (inApp !== undefined && isExcluded(joinBase(base, inApp), exclude))
  }

  return {
    ...rest,
    ...(sitemap && {
      sitemap: {
        ...sitemap,
        origin: appAddress(sitemap.origin, base),
        additionalPaths: (sitemap.additionalPaths ?? [])
          .filter((entry) => !isExcludedAsWritten(entry.path, sitemap))
          .map((entry) => ({ ...entry, path: own(entry.path, sitemap.origin) })),
      },
    }),
    ...(rss && {
      rss: {
        ...rss,
        origin: appAddress(rss.origin, base),
        items: rss.items.map((item) => ({ ...item, link: own(item.link, rss.origin) })),
        ...(rss.feedUrl && { feedUrl: own(rss.feedUrl, rss.origin) }),
      },
    }),
  }
}

/**
 * Zero SEO Vite plugin.
 * Generates sitemap.xml and robots.txt at build time.
 *
 * @example
 * import { seoPlugin } from "@pyreon/zero/seo"
 *
 * export default {
 *   plugins: [
 *     pyreon(),
 *     zero(),
 *     seoPlugin({
 *       sitemap: {
 *         origin: "https://example.com",
 *         useSsgPaths: true, // include dynamic-route enumerations
 *       },
 *       robots: { sitemap: "https://example.com/sitemap.xml" },
 *     }),
 *   ],
 * }
 */
export function seoPlugin(userConfig: SeoPluginConfig = {}): Plugin {
  // PR F — when `useSsgPaths` is true, sitemap.xml emission moves to
  // `closeBundle` (post-SSG) so the SSG plugin's list of pages is
  // available. Otherwise it stays at `generateBundle` for the
  // file-scan-only fast path.
  const useSsgPaths = userConfig.sitemap?.useSsgPaths === true
  let root = process.cwd()
  let distDir = ''
  let thisBuild!: ResolvedConfig
  const output = writtenOutput()
  // Known once zero has resolved it.
  let base = () => '/'

  return {
    name: 'pyreon-zero-seo',
    apply: 'build',
    // `enforce: 'post'` for the closeBundle case so we run AFTER the
    // SSG plugin has its list of pages. `closeBundle` hooks fire in
    // plugin-registration order, but enforce-post pushes us to the
    // tail regardless of where seoPlugin lands in the user's array.
    ...(useSsgPaths ? ({ enforce: 'post' } as const) : {}),

    configResolved(resolved) {
      thisBuild = resolved
      root = resolved.root
      base = () => viteRouteBase(resolved)
      distDir = resolve(resolved.root, resolved.build.outDir)
    },

    async generateBundle(_, _bundle) {
      const config = underBase(userConfig, base())

      // Skip sitemap emission here when `useSsgPaths` is true — moves to
      // `closeBundle` below, where the list of prerendered pages is known.
      if (config.sitemap && !useSsgPaths) {
        const { scanRouteFiles } = await import('./fs-router')
        const routesDir = join(root, 'src', 'routes')

        try {
          const files = await scanRouteFiles(routesDir)
          // File-scan path can't take i18n from the SSG plugin, which has not
          // run yet. Honour explicit user config (`hreflang: { locales: [...] }`);
          // auto-detect mode (`hreflang: true`) is a no-op here.
          const hreflangI18n = resolveHreflangI18n(config.sitemap.hreflang, undefined)
          const sitemap = generateSitemap(files, config.sitemap, hreflangI18n)

          this.emitFile({
            type: 'asset',
            fileName: 'sitemap.xml',
            source: sitemap,
          })
        } catch {
          // Sitemap generation failed — skip silently
        }
      }

      // Generate robots.txt
      if (config.robots) {
        const robots = generateRobots(config.robots)

        this.emitFile({
          type: 'asset',
          fileName: 'robots.txt',
          source: robots,
        })
      }

      // Generate rss.xml — items are supplied up-front (no
      // auto-derivation from routes; zero has no notion of "posts").
      if (config.rss) {
        const rss = generateRssFeed(config.rss)
        this.emitFile({
          type: 'asset',
          fileName: 'rss.xml',
          source: rss,
        })
      }
    },

    writeBundle: output.written,

    async closeBundle() {
      // PR F — `useSsgPaths` path. Take the pages the SSG plugin wrote at its
      // own `closeBundle`, merge into the file-scan paths, emit sitemap.xml to
      // dist via writeFile (Vite's `emitFile` API only works during the
      // bundling phase, not at closeBundle).
      const config = underBase(userConfig, base())
      if (!output.take() || !config.sitemap || !useSsgPaths) return

      const { scanRouteFiles } = await import('./fs-router')
      const routesDir = join(root, 'src', 'routes')
      // None when nothing was prerendered. `unlisted`: the scan of the route
      // files below finds the static ones of them too. `i18n` is here so that
      // hreflang siblings need no second declaration of it (PR K).
      const { paths, unlisted, i18n } = getPrerenderedList(thisBuild) ?? { paths: [], unlisted: [] }

      try {
        // File-scan still runs as a fallback for static routes that
        // weren't prerendered (e.g. static routes that are present
        // alongside the SSG output). The merge dedups
        // by path so a static route emitted by both paths only
        // appears once in the sitemap.
        let files: string[] = []
        try {
          files = await scanRouteFiles(routesDir)
        } catch {
          // routesDir missing — only the prerendered pages land in the sitemap.
        }

        const merged: SitemapConfig = {
          ...config.sitemap,
          // As patterns: a string would drop every page below the path too.
          exclude: [...(config.sitemap.exclude ?? []), ...unlisted.map(exactPath)],
          additionalPaths: [...paths.map((path) => ({ path })), ...(config.sitemap.additionalPaths ?? [])],
        }
        // Resolve hreflang i18n config in priority order:
        //   1. Explicit user config (object form: hreflang: { locales: [...] })
        //   2. Auto-detect from the SSG plugin (hreflang: true)
        //   3. Nothing — emit plain sitemap without xhtml:link
        const hreflangI18n = resolveHreflangI18n(config.sitemap.hreflang, i18n)
        const sitemap = generateSitemap(files, merged, hreflangI18n)
        await writeFile(join(distDir, 'sitemap.xml'), sitemap, 'utf-8')
      } catch {
        // Sitemap generation failed — skip silently
      }
    },
  }
}

// ─── SEO middleware (serve sitemap/robots/rss in dev) ──────────────────────

/**
 * SEO middleware for dev server.
 * Serves sitemap.xml, robots.txt, and rss.xml dynamically during
 * development.
 */
export function seoMiddleware(config: SeoPluginConfig = {}): Middleware {
  return async (ctx) => {
    if (requestUrl(ctx).pathname === '/robots.txt' && config.robots) {
      return new Response(generateRobots(config.robots), {
        headers: { 'Content-Type': 'text/plain' },
      })
    }

    if (requestUrl(ctx).pathname === '/rss.xml' && config.rss) {
      return new Response(generateRssFeed(config.rss), {
        headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
      })
    }

    if (requestUrl(ctx).pathname === '/sitemap.xml' && config.sitemap) {
      try {
        const { scanRouteFiles } = await import('./fs-router')
        const routesDir = `${process.cwd()}/src/routes`
        const files = await scanRouteFiles(routesDir)
        const sitemap = generateSitemap(files, config.sitemap)

        return new Response(sitemap, {
          headers: { 'Content-Type': 'application/xml' },
        })
      } catch {
        // Sitemap generation failed — continue to rendering
      }
    }
  }
}
