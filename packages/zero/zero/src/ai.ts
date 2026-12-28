/**
 * AI integration utilities for Zero.
 *
 * - llms.txt auto-generation from routes and API routes
 * - JSON-LD auto-inference from route meta + Meta props
 * - AI plugin manifest (/.well-known/ai-plugin.json) from API routes
 *
 * @example
 * ```ts
 * // vite.config.ts
 * import { aiPlugin } from "@pyreon/zero/ai"
 *
 * export default {
 *   plugins: [
 *     aiPlugin({
 *       name: "My App",
 *       origin: "https://example.com",
 *       description: "A modern web application",
 *     }),
 *   ],
 * }
 * ```
 */
import { apiFilePathToPattern, isApiRoute } from '@pyreon/compiler/fs-route-convention'
import type { Plugin } from 'vite'
import { viteRouteBase } from './config'
import { isPageRoute, parseFileRoutes } from './fs-router'
import { stripBase } from './base-path'
import { appAddress } from './join-base'
import { generateAiPluginManifest, generateOpenApiSpec, parseApiFiles } from './ai-manifests'
import { declareDevParity } from './dev-parity'
import { pluginsHaveServer } from './zero-plugin-config'

// ─── Types ──────────────────────────────────────────────────────────────────

export interface AiPluginConfig {
  /** App/API name. */
  name: string
  /** App description for AI agents. */
  description: string
  /** The site's origin, e.g. "https://example.com". `aiPlugin` adds the app's base, unless it is there already. */
  origin: string
  /** Contact email (required by OpenAI plugin spec). */
  contactEmail?: string
  /** Legal info URL. */
  legalUrl?: string
  /** Logo URL for the plugin. */
  logoUrl?: string
  /** Routes directory relative to project root. Default: "src/routes" */
  routesDir?: string
  /** API routes directory relative to project root. Default: "src/api" */
  apiDir?: string
  /**
   * API route descriptions — map of pattern to description.
   * Used for llms.txt and ai-plugin.json.
   *
   * @example
   * ```ts
   * apiDescriptions: {
   *   "GET /api/posts": "List all blog posts, supports ?page=N&limit=N",
   *   "GET /api/posts/:id": "Get a single post by ID",
   *   "POST /api/posts": "Create a new post (requires auth)",
   * }
   * ```
   */
  apiDescriptions?: Record<string, string>
  /**
   * Page descriptions — map of URL path to description.
   * Used for llms.txt. Falls back to route meta.title/description.
   */
  pageDescriptions?: Record<string, string>
  /**
   * Additional content to append to llms.txt.
   * Useful for authentication instructions, rate limits, etc.
   */
  llmsExtra?: string
}

// ─── llms.txt generation ────────────────────────────────────────────────────

/**
 * Generate llms.txt content from route files and config.
 *
 * Format follows the llms.txt proposal (https://llmstxt.org/):
 * ```
 * # {name}
 *
 * > {description}
 *
 * Dynamic pages (one page per parameter value):
 *
 * - `/users/:id`
 *
 * API endpoints:
 *
 * - `GET /api/posts`: List posts
 *
 * ## Pages
 *
 * - [/about]({origin}/about): About page
 *
 * ## Optional
 *
 * - [Full reference]({origin}/llms-full.txt): …
 * ```
 *
 * `llmsExtra` is appended as written, before `## Optional`; to keep the shape,
 * give it `##` sections of links only.
 */
export function generateLlmsTxt(
  routeFiles: string[],
  apiFiles: string[],
  config: AiPluginConfig,
): string {
  const lines: string[] = []

  // Header — the llmstxt.org shape: H1, blank line, `>` summary.
  lines.push(`# ${config.name}`)
  lines.push('')
  lines.push(`> ${config.description}`)
  lines.push('')

  const routes = parseFileRoutes(routeFiles)

  // llmstxt.org: everything between the summary and the first `##` is free
  // prose or lists (no headings), and every `##` section is a list of LINKS.
  // Dynamic routes and API endpoints are not fetchable URLs, so they are
  // described here, before the link sections, rather than as `##` sections of
  // bare `- /users/:id` bullets (which break the shape).
  const dynamicRoutes = routes.filter(
    (r) => isPageRoute(r) && (r.urlPath.includes(':') || r.isCatchAll),
  )
  if (dynamicRoutes.length > 0) {
    lines.push('Dynamic pages (one page per parameter value):')
    lines.push('')
    for (const route of dynamicRoutes) {
      const desc = config.pageDescriptions?.[route.urlPath]
      lines.push(desc ? `- \`${route.urlPath}\`: ${desc}` : `- \`${route.urlPath}\``)
    }
    lines.push('')
  }

  // Zero's own API routes (`src/routes/api/`) and the files in `apiDir`.
  const apiPatterns = [...new Set([...routeFiles.filter(isApiRoute).map(apiFilePathToPattern), ...parseApiFiles(apiFiles)])]
  if (apiPatterns.length > 0 || config.apiDescriptions) {
    lines.push('API endpoints:')
    lines.push('')
    // From apiDescriptions (most detailed — user-provided)
    if (config.apiDescriptions) {
      for (const [endpoint, desc] of Object.entries(config.apiDescriptions)) {
        lines.push(`- \`${endpoint}\`: ${desc}`)
      }
    }
    // From auto-discovered API files (only those not already described)
    const describedPatterns = new Set(
      Object.keys(config.apiDescriptions ?? {}).map((k) => k.replace(/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+/, '')),
    )
    for (const pattern of apiPatterns) {
      if (!describedPatterns.has(pattern)) lines.push(`- \`${pattern}\``)
    }
    lines.push('')
  }

  // Static pages: a `##` section of links.
  const pages = routes.filter((r) => isPageRoute(r) && !r.isCatchAll && !r.urlPath.includes(':'))
  if (pages.length > 0) {
    lines.push('## Pages')
    lines.push('')
    for (const page of pages) {
      const desc = config.pageDescriptions?.[page.urlPath]
      const url = `${config.origin}${page.urlPath === '/' ? '' : page.urlPath}`
      lines.push(desc ? `- [${page.urlPath}](${url}): ${desc}` : `- [${page.urlPath}](${url})`)
    }
    lines.push('')
  }

  // Extra content
  if (config.llmsExtra) {
    lines.push(config.llmsExtra)
    lines.push('')
  }

  // The llms-full.txt this plugin also emits. llmstxt.org's "Optional"
  // section is the place for it, and it guarantees the file holds at least
  // one Markdown link: an app with no static page (only dynamic routes or
  // API routes) would otherwise emit an llms.txt without links, which
  // Lighthouse's `llms-txt` audit fails ("File does not appear to contain
  // any links.").
  lines.push('## Optional')
  lines.push('')
  lines.push(`- [Full reference](${config.origin}/llms-full.txt): Every route with its render mode, and the API reference.`)
  lines.push('')

  return lines.join('\n')
}

/**
 * Generate llms-full.txt — expanded version with more detail.
 * Includes all route metadata and API descriptions.
 */
export function generateLlmsFullTxt(
  routeFiles: string[],
  apiFiles: string[],
  config: AiPluginConfig,
): string {
  const lines: string[] = []

  lines.push(`# ${config.name} — Full Reference`)
  lines.push(`> ${config.description}`)
  lines.push('')
  lines.push(`Base URL: ${config.origin}`)
  lines.push('')

  // All pages with details
  const routes = parseFileRoutes(routeFiles)
  const pages = routes.filter(isPageRoute)

  if (pages.length > 0) {
    lines.push('## All Routes')
    lines.push('')
    for (const page of pages) {
      const desc = config.pageDescriptions?.[page.urlPath] ?? ''
      const dynamic = page.urlPath.includes(':') ? ' (dynamic)' : ''
      const catchAll = page.isCatchAll ? ' (catch-all)' : ''
      lines.push(`### ${page.urlPath}${dynamic}${catchAll}`)
      if (desc) lines.push(desc)
      lines.push(`- File: ${page.filePath}`)
      lines.push(`- Render mode: ${page.renderMode}`)
      lines.push('')
    }
  }

  // API endpoints with full detail
  if (config.apiDescriptions) {
    lines.push('## API Reference')
    lines.push('')
    for (const [endpoint, desc] of Object.entries(config.apiDescriptions)) {
      lines.push(`### ${endpoint}`)
      lines.push(desc)
      lines.push('')
    }
  }

  if (config.llmsExtra) {
    lines.push('## Additional Information')
    lines.push('')
    lines.push(config.llmsExtra)
    lines.push('')
  }

  return lines.join('\n')
}

// ─── JSON-LD auto-inference ─────────────────────────────────────────────────

export interface InferJsonLdOptions {
  /** Page URL. */
  url: string
  /** Page title. */
  title?: string
  /** Page description. */
  description?: string
  /** Page image. */
  image?: string
  /** Site name. */
  siteName?: string
  /** Page type hint. */
  type?: 'website' | 'article' | 'product' | 'profile'
  /** Article metadata. */
  publishedTime?: string
  /** Article author. */
  author?: string
  /** Article tags. */
  tags?: string[]
  /** Breadcrumb path segments. */
  breadcrumbs?: Array<{ name: string; url: string }>
}

/**
 * Auto-infer JSON-LD structured data from page metadata.
 *
 * Returns an array of JSON-LD objects (multiple schemas can apply to one page).
 * For example, an article page gets both `Article` and `BreadcrumbList`.
 *
 * @example
 * ```tsx
 * const schemas = inferJsonLd({
 *   url: "https://example.com/blog/my-post",
 *   title: "My Post",
 *   description: "A great article",
 *   type: "article",
 *   author: "Vit Bokisch",
 *   publishedTime: "2026-03-31",
 * })
 * // → [Article schema, BreadcrumbList schema]
 * ```
 */
export function inferJsonLd(options: InferJsonLdOptions): Record<string, unknown>[] {
  const schemas: Record<string, unknown>[] = []

  // Base: WebPage or Article
  if (options.type === 'article') {
    const article: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: options.title,
      url: options.url,
    }
    if (options.description) article.description = options.description
    if (options.image) article.image = options.image
    if (options.publishedTime) article.datePublished = options.publishedTime
    if (options.author) {
      article.author = { '@type': 'Person', name: options.author }
    }
    if (options.tags && options.tags.length > 0) {
      article.keywords = options.tags.join(', ')
    }
    if (options.siteName) {
      article.publisher = { '@type': 'Organization', name: options.siteName }
    }
    schemas.push(article)
  } else if (options.type === 'product') {
    const product: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: options.title,
      url: options.url,
    }
    if (options.description) product.description = options.description
    if (options.image) product.image = options.image
    schemas.push(product)
  } else {
    const webpage: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: options.title,
      url: options.url,
    }
    if (options.description) webpage.description = options.description
    if (options.image) webpage.thumbnailUrl = options.image
    schemas.push(webpage)
  }

  // BreadcrumbList from URL path or explicit breadcrumbs
  if (options.breadcrumbs && options.breadcrumbs.length > 0) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: options.breadcrumbs.map((bc, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: bc.name,
        item: bc.url,
      })),
    })
  } else {
    // Auto-generate breadcrumbs from URL path
    const urlObj = safeParseUrl(options.url)
    if (urlObj) {
      const segments = urlObj.pathname.split('/').filter(Boolean)
      if (segments.length > 0) {
        const items = [
          { '@type': 'ListItem', position: 1, name: 'Home', item: urlObj.origin },
        ]
        let path = ''
        for (let i = 0; i < segments.length; i++) {
          path += `/${segments[i]}`
          items.push({
            '@type': 'ListItem',
            position: i + 2,
            name: capitalize(segments[i]!.replace(/-/g, ' ')),
            item: `${urlObj.origin}${path}`,
          })
        }
        schemas.push({
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: items,
        })
      }
    }
  }

  return schemas
}

// ─── Vite plugin ────────────────────────────────────────────────────────────

/**
 * AI integration Vite plugin.
 *
 * Generates at build time:
 * - `/llms.txt` — concise site summary for AI agents
 * - `/llms-full.txt` — detailed reference for AI agents
 * - `/.well-known/ai-plugin.json` — OpenAI plugin manifest
 * - `/.well-known/openapi.yaml` — minimal OpenAPI spec from API routes
 *
 * - `/.well-known/openapi.json` — the same spec as JSON
 *
 * In dev, serves the same files (one list, `aiFiles`) via middleware.
 *
 * @example
 * ```ts
 * import { aiPlugin } from "@pyreon/zero/ai"
 *
 * export default {
 *   plugins: [
 *     aiPlugin({
 *       name: "My App",
 *       origin: "https://example.com",
 *       description: "A modern web application",
 *       apiDescriptions: {
 *         "GET /api/posts": "List blog posts",
 *         "GET /api/posts/:id": "Get post by ID",
 *       },
 *     }),
 *   ],
 * }
 * ```
 */
export function aiPlugin(config: AiPluginConfig): Plugin {
  // Known once zero has resolved it.
  let base = () => '/'
  let root = ''
  let isBuild = false
  // Without a server nothing answers an API route of the deployed app, so the
  // files do not name them.
  let served = true
  let routeFiles: string[] = []
  let apiFiles: string[] = []

  return declareDevParity(
    {
      name: 'pyreon-zero-ai',
      enforce: 'post',

      configResolved(resolvedConfig) {
        base = () => viteRouteBase(resolvedConfig)
        root = resolvedConfig.root
        isBuild = resolvedConfig.command === 'build'
        served = pluginsHaveServer(resolvedConfig.plugins)
      },

      async buildStart() {
        // Scan for route and API files
        try {
          const { join } = await import('node:path')

          const routesDir = join(root, config.routesDir ?? 'src/routes')
          const apiDir = join(root, config.apiDir ?? 'src/api')

          routeFiles = (await scanDir(routesDir, routesDir)).filter((file) => served || !isApiRoute(file))
          apiFiles = await scanDir(apiDir, apiDir)
        } catch {
          // Directories may not exist
        }
      },

      // Dev serves exactly the files a build emits: one list, so a URL that
      // answers in dev cannot 404 in production (`openapi.yaml` was served
      // in dev and never emitted, #5086).
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          // This runs before Vite takes the base off.
          const pathname = stripBase((req.url ?? '').split('?')[0]!, server.config)
          const file = aiFiles(routeFiles, apiFiles, config, base()).find((f) => `/${f.fileName}` === pathname)
          if (!file) return next()
          res.setHeader('Content-Type', file.contentType)
          res.end(file.source)
        })
      },

      async generateBundle() {
        if (!isBuild) return
        for (const file of aiFiles(routeFiles, apiFiles, config, base())) {
          this.emitFile({ type: 'asset', fileName: file.fileName, source: file.source })
        }
      },
    },
    { build: 'generateBundle' },
  )
}

/** One file `aiPlugin` serves in dev and emits at build. */
interface AiFile {
  /** Path under the site root, no leading slash. */
  fileName: string
  contentType: string
  source: string
}

/**
 * Every file `aiPlugin` publishes, for dev and build alike. The OpenAPI spec
 * is published twice: as `openapi.json`, and as `openapi.yaml` with the SAME
 * JSON text (a JSON document is valid YAML 1.2), for tools that look for the
 * YAML name.
 */
function aiFiles(routeFiles: string[], apiFiles: string[], userConfig: AiPluginConfig, base: string): AiFile[] {
  const config = { ...userConfig, origin: appAddress(userConfig.origin, base) }
  const openApi = JSON.stringify(generateOpenApiSpec(apiFiles, config), null, 2)

  return [
    { fileName: 'llms.txt', contentType: 'text/plain; charset=utf-8', source: generateLlmsTxt(routeFiles, apiFiles, config) },
    {
      fileName: 'llms-full.txt',
      contentType: 'text/plain; charset=utf-8',
      source: generateLlmsFullTxt(routeFiles, apiFiles, config),
    },
    {
      fileName: '.well-known/ai-plugin.json',
      contentType: 'application/json',
      source: JSON.stringify(generateAiPluginManifest(config), null, 2),
    },
    { fileName: '.well-known/openapi.json', contentType: 'application/json', source: openApi },
    { fileName: '.well-known/openapi.yaml', contentType: 'application/yaml', source: openApi },
  ]
}

// ─── Helpers ────────────────────────────────────────────────────────────────

async function scanDir(dir: string, base: string): Promise<string[]> {
  const { readdir, stat } = await import('node:fs/promises')
  const { join, relative } = await import('node:path')

  try {
    const entries = await readdir(dir)
    const files: string[] = []
    for (const entry of entries) {
      const full = join(dir, entry)
      const s = await stat(full)
      if (s.isDirectory()) {
        files.push(...(await scanDir(full, base)))
      } else {
        files.push(relative(base, full))
      }
    }

    return files
  } catch {
    return []
  }
}

function safeParseUrl(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
