import { createRequire } from 'node:module'
import path from 'node:path'
import { transform as esbuildTransform } from 'esbuild'
import { withSilent } from '@pyreon/reactivity'
import type { EnvironmentModuleGraph, Plugin, ResolvedConfig, ViteDevServer } from 'vite'
import { compileMarkdown } from './pipeline/parse'
import { slugFromPath } from './_shared/derive-slug'
import { type HighlighterOptions, unknownLangWarning } from './pipeline/highlighter'
import {
  renderPerComponentVirtual,
  renderVirtualModule,
  scanMdxDir,
  type ScanResult,
} from './mdx-scan/scanner'
import {
  extractImportBindings,
  formatValidationError,
  validateComponentRefs,
} from './mdx-scan/validate'
import {
  commonJsModule,
  ConfigLoadSession,
  type ConfigLoadTracker,
  emptyConfigWarning,
  unknownConfigKeysWarning,
  findConfigFile,
  loadConfig,
  type LoadedConfig,
  viteRunnerLoader,
} from './config-loader'
import {
  buildIndexJson,
  buildSearchIndex,
  type CollectionEntryForIndex,
  isSearchable,
  makeSearchDoc,
} from './search/index-builder'
import { promises as fsp } from 'node:fs'
import type { SitemapPage } from './seo/sitemap'
import {
  collectionFromMetaId,
  metaModuleId,
  renderMetaModule,
  renderVirtualCollections,
  VIRTUAL_META_PREFIX,
} from './virtual-collections'
import type { MetaModuleEntry } from './virtual-collections'
import { writeContentTypes } from './type-emit/content-types'
import {
  emitFrontmatterSchemas,
  writeVscodeSnippetFile,
} from './type-emit/frontmatter-schema'
import {
  formatSchemaIssues,
  isStandardSchema,
  validateAgainstSchema,
} from './schema-validate'
import type { Heading } from './types'
import { COMPILE_CACHE, setCompileCacheEntry, setResolvedRootForPaths } from './plugin-state'
import {
  buildPageSearchEntry,
  collectUnpublishedFiles,
  collectionSlugFor,
  emitSeoOutputs,
  findCollectionForFileImpl,
  hasMarkdownInContentDir,
  isMarkdownId,
  isRelativePath,
  makeInternalLinkResolver,
  reportPath,
  resolvePublishNow,
  selectPublishedEntries,
  type EntryMeta,
} from './plugin-helpers'

/**
 * `ssrLoadModule` for `content.config.*`, inside the `@pyreon/reactivity`
 * singleton sentinel's silent window — the same opt-out `@pyreon/zero`'s
 * `ssrLoadModuleQuiet` uses. This plugin process holds one set of
 * `@pyreon/*` modules (the ones `vite.config.ts` loaded), and the dev SSR
 * graph evaluates the APP's set, which the config shares. That pair is
 * expected (`@pyreon/zero` allows it once), not an app bug.
 */
function ssrLoadQuiet(server: ViteDevServer, file: string): Promise<{ default?: unknown }> {
  return withSilent(() => server.ssrLoadModule(file) as Promise<{ default?: unknown }>)
}

/** A `ConfigLoadTracker` that records nothing (a `.cjs` reached outside a config load). */
const untrackedRequire: ConfigLoadTracker = {
  requireCjs: (file) => createRequire(file)(file),
  addDependency: () => {},
}

/** Whether `id`'s importer chain in `graph` reaches the config file. */
function reachesConfig(graph: EnvironmentModuleGraph, id: string, configFile: string): boolean {
  const start = graph.getModuleById(id)
  if (!start) return false
  const seen = new Set([start])
  const queue = [start]
  while (queue.length > 0) {
    const mod = queue.pop()!
    if (mod.file === configFile) return true
    for (const importer of mod.importers) {
      if (!seen.has(importer)) {
        seen.add(importer)
        queue.push(importer)
      }
    }
  }

  return false
}

/**
 * The files of the config's graph in the dev SSR environment: every module
 * reachable from the config file that lives under the app root, outside
 * `node_modules`. An edit to any of them reloads the config. That includes a
 * linked workspace package's source under the root (it resolves to its real
 * path): editing a schema there should update the config. A package
 * installed in `node_modules`, or anything outside the root, is not a
 * dependency. Also after a FAILED load: the failing module is already in
 * the graph.
 */
function configGraphFiles(graph: EnvironmentModuleGraph, configFile: string, root: string): string[] {
  const files = new Set<string>([configFile])
  const rootPrefix = root.endsWith(path.sep) ? root : root + path.sep
  const queue = [...(graph.getModulesByFile(configFile) ?? [])]
  const seen = new Set(queue)
  while (queue.length > 0) {
    const mod = queue.pop()!
    for (const dep of mod.importedModules) {
      if (seen.has(dep)) continue
      seen.add(dep)
      const file = dep.file
      if (file === null || !file.startsWith(rootPrefix) || file.split(path.sep).includes('node_modules')) continue
      files.add(file)
      queue.push(dep)
    }
  }

  return [...files]
}

/** Log at error level; a hand-built logger (programmatic callers, tests) may only have `warn`. */
function logError(logger: { warn: (msg: string) => void; error?: (msg: string) => void }, msg: string): void {
  if (typeof logger.error === 'function') logger.error(msg)
  else logger.warn(msg)
}

// ─── @pyreon/zero-content Vite plugin ──────────────────────────────────────
//
// Explicit plugin (NOT auto-wired by zero — content is opt-in, unlike
// image/font/script which are universally beneficial).
//
// Responsibilities:
//   - `transform`        — compile `.md` / `.mdx` to a `.tsx` module via
//                          the markdown pipeline; emit a build-time
//                          search index entry per page
//   - `resolveId` / `load` — serve the two virtual modules:
//                            * `virtual:zero-content/components`
//                            * `virtual:zero-content/collections`
//   - `configResolved`   — auto-discover + load `content.config.{ts,...}`,
//                          stamp Vite root for diagnostics path-labels
//   - `buildStart`       — clear per-build state (SSG inner sub-build
//                          reuses the plugin instance)
//   - `closeBundle`      — emit `dist/search-index*.json`
//   - `handleHotUpdate`  — invalidate the components virtual module on
//                          `src/mdx/` edits; invalidate `content-types.d.ts`
//                          on `content.config.ts` edits

export interface ContentPluginOptions {
  /**
   * Disable Shiki code highlighting. Default: enabled.
   *
   * Highlighting is a build-time cost only — the SSR output ships
   * pre-rendered HTML with no Shiki runtime — so the default is on.
   * Set to `false` when running tests or building a quick preview
   * where un-highlighted code is acceptable.
   */
  highlight?: boolean
  /**
   * Shiki configuration (themes + languages). Passed through to the
   * shared highlighter instance. `langs` EXTENDS the default language
   * set (`DEFAULT_HIGHLIGHT_LANGS`: typescript, tsx, javascript, jsx,
   * json, jsonc, bash, shell, html, css, scss, markdown, mdx, yaml, toml,
   * diff, swift, kotlin, xml, svelte, vue, nginx, ini, dockerfile — plus
   * their Shiki aliases). A fence naming a language that is not loaded
   * renders as plain text with a build warning.
   */
  highlighter?: HighlighterOptions
  /**
   * Override the `src/mdx/` scan directory. Useful for tests + projects
   * with non-standard structure. Default: `path.join(config.root, 'src', 'mdx')`.
   */
  mdxDir?: string
  /**
   * Skip the final esbuild JSX→h() pass. Tests assert on the raw
   * emit-jsx output; production builds always want the JSX compiled.
   * Default: `true` (compile JSX).
   */
  compileJsx?: boolean
  /**
   * Maximum body length (in characters) indexed per page for search.
   * Pre-fix (PR-D audit M23) this was a hardcoded 1500 with no
   * configuration surface and no log of pages truncated, so authors
   * had no way to discover that content past the first ~1500 chars
   * never appeared in search results.
   *
   * Defaults remain 1500 to keep the docs shipped index size
   * within the existing 300 KB warn threshold. Set higher for blog
   * collections that lean on full-text recall; set to `Infinity` to
   * disable truncation entirely (the chunkWarn / chunkError bounds
   * still apply at the per-collection JSON level).
   */
  searchBodyMax?: number
  /**
   * Bytes over which one collection's search index (`search-index-<collection>.json`) logs a build warning. Default
   * `300 * 1024` (300 KiB). An index this size is downloaded on the first query, so the warning is the cue to split the
   * collection, mark it `searchable: false`, or lower `searchBodyMax`.
   */
  searchChunkWarnBytes?: number
  /**
   * Bytes over which one collection's search index fails the build. Default `1024 * 1024` (1 MiB). Raise it for a large
   * site that accepts the download; `Infinity` turns the failure off.
   */
  searchChunkErrorBytes?: number
  /**
   * PR-L audit M19 — SEO + build output emission. When configured,
   * `closeBundle` writes a sitemap.xml / RSS feed / llms.txt into
   * `dist/` after the search index. Each output is opt-in; omitting
   * a key skips that artifact.
   *
   * Pages are derived by walking each collection's accumulated
   * entries; the consumer maps `collection → urlPrefix` so the same
   * helpers serve docs at `/docs/<slug>` AND a blog at
   * `/blog/<slug>` from the same content tree.
   */
  seo?: SeoEmitOptions
}

export interface SeoEmitOptions {
  /** Site origin (no trailing slash). Required for any SEO output. */
  baseUrl?: string
  /** Map collection name → URL prefix. Defaults to `/<collection>`
   *  when omitted. Pass `null` to skip a collection entirely. */
  collectionUrls?: Record<string, string | null>
  /** Emit `dist/sitemap.xml`. */
  sitemap?: boolean | { changefreq?: SitemapPage['changefreq']; priority?: number }
  /** Emit `dist/rss.xml`. Pass an object to scope to one collection
   *  (typically `blog` / `news`). */
  rss?:
    | boolean
    | {
      collection: string
      title: string
      description?: string
      language?: string
      /**
       * Output path inside `outDir`, which is also the URL the feed is
       * served at (`<atom:link rel="self">`). Default `'rss.xml'`; a blog
       * under `/blog` usually wants `'blog/rss.xml'`.
       */
      path?: string
      /**
       * `'summary'` (default) puts the entry's `description` in each item.
       * `'full'` also renders the whole markdown body to HTML as
       * `<content:encoded>`, with absolute URLs — what feed readers and
       * importers (dev.to "Publishing from RSS") use as the article body.
       */
      content?: 'summary' | 'full'
      /** Keep only the newest N items. Default: all. */
      limit?: number
    }
  /** Emit `dist/llms.txt`. Pass an object to override the site title /
   *  description; defaults to "Site" otherwise. */
  llms?:
    | boolean
    | {
      title?: string
      description?: string
    }
}

// Virtual modules the plugin serves.
//
//   - `virtual:zero-content/components` — re-exports every component
//     discovered in `src/mdx/`. Markdown auto-imports from this module
//     for any uppercase JSX tag.
//   - `virtual:zero-content/collections` — runtime registry that
//     `getCollection` / `getEntry` read from. Uses `import.meta.glob`
//     to lazy-load each collection's entries.
/**
 * The frontmatter reader `content()` compiles every page with — split the
 * leading `---` block from the body and parse it (YAML by default, `---json`
 * supported). Exported so tools that EMIT pages for a content collection
 * (e.g. `@pyreon/lathe`'s docs plugin) can assert their output against the
 * exact reader that will consume it, instead of a stand-in parser.
 */
export { parseFrontmatter, type Frontmatter } from './pipeline/frontmatter'

export const VIRTUAL_COMPONENTS_ID = 'virtual:zero-content/components'
const RESOLVED_VIRTUAL_COMPONENTS_ID = '\0' + VIRTUAL_COMPONENTS_ID
export const VIRTUAL_COLLECTIONS_ID = 'virtual:zero-content/collections'
const RESOLVED_VIRTUAL_COLLECTIONS_ID = '\0' + VIRTUAL_COLLECTIONS_ID

// ─── Cross-build cache for the markdown pipeline ──────────────────────────
//
// PR-A audit C2 — pre-fix the markdown pipeline ran TWICE per build:
// once for the outer client build, once for the SSG inner SSR sub-build.
// Both invocations have their own plugin instance (so per-instance state
// can't bridge), but they share the same Node process (the SSG inner
// build is spawned via `buildSsrBundle`, not a child process). A module-
// level cache survives across plugin-instance boundaries within the
// process and lets the second transform skip remark + Shiki entirely.
//
// Cache key combines:
//   - the file id (so two `.md` files with identical content don't
//     collide on slug derivation),
//   - a FNV-1a hash of the source code (HMR + content changes invalidate
//     naturally),
//   - a hash of the highlight/highlighter options (a theme swap in
//     `content.config.ts` reaches us as a different opts shape, so the
//     cache key shifts and the entry rebuilds).
//
// The cache holds the FINAL esbuild-compiled output so we skip BOTH the
// remark pass AND the esbuild JSX→h() pass on the hit path. Storage is a
// plain `Map` with a soft cap — the per-build entry count is bounded by
// the markdown-file count, so unbounded growth in long-lived processes
// (e.g. dev server) is the only concern; the LRU cap addresses that.
// The cache itself lives in `plugin-state.ts`, so its test reset is not
// exported from this public entry.

/** FNV-1a 32-bit string hash. Cheap, allocation-free, good enough for
 * cache discrimination — we want fast equality buckets, not crypto. */
function fnv1aHash(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0
  }
  return h.toString(36)
}

function computeCompileCacheKey(
  id: string,
  code: string,
  opts: import('./pipeline/parse').CompileOptions,
  compileJsxEnabled: boolean,
  /** The owning collection: its schema decides the shipped frontmatter. */
  collection: string | null = null,
): string {
  // `JSON.stringify(opts)` is cheap because opts is shallow; the same
  // value passed every transform produces the same key string.
  const optsKey = JSON.stringify({
    h: opts.highlight ?? null,
    hl: opts.highlighter ?? null,
    j: compileJsxEnabled,
    c: collection,
  })
  return `${id}|${code.length}|${fnv1aHash(code)}|${fnv1aHash(optsKey)}`
}


/** Frontmatter that does not match its collection schema (message lists every issue). */
class FrontmatterSchemaError extends Error {}

/**
 * The Vite plugin. Default export so users write:
 *
 *   import content from '@pyreon/zero-content/plugin'
 *   plugins: [pyreon(), zero(), content()]
 */
export default function content(options: ContentPluginOptions = {}): Plugin {
  // Shared state across the plugin's hooks: the resolved config (root +
  // server reference for invalidation), the cached scan result, and a
  // single in-flight scan promise so concurrent virtual-module loads
  // don't trigger N concurrent scans.
  let resolvedConfig: ResolvedConfig | null = null
  let viteServer: ViteDevServer | null = null
  /** Files the last config load read (see `loadContentConfig`). */
  let configDependencies = new Set<string>()
  /** This instance's config loads: serialised, superseding, own require-cache bookkeeping. */
  const configSession = new ConfigLoadSession()
  /** The tracker of the dev config load in flight (the `.cjs` load hook records on it). */
  let activeTracker: ConfigLoadTracker | null = null
  /** The config file, or a file the last config load read: an edit reloads the config. */
  const isConfigFile = (file: string): boolean =>
    contentConfigFile !== null && (file === contentConfigFile || configDependencies.has(path.resolve(file)))
  let cachedScan: ScanResult | null = null
  let scanInFlight: Promise<ScanResult> | null = null
  let loadedConfig: LoadedConfig | null = null
  // The `content.config.*` found at configResolved, loaded or not: an HMR
  // edit to it retries the load even after a failed first load.
  let contentConfigFile: string | null = null
  // Whether the dev-mode `/search-index.json` middleware has walked
  // the collection paths + force-transformed every `.md` file at least
  // once. Set on first request, cleared in `handleHotUpdate` when a
  // `.md` / `.mdx` file changes so newly-added files surface on the
  // next request without a dev-server restart.
  let _devIndexWarmed = false
  // Per-collection entries accumulated by transform() for the build-time
  // search index. Populated for every .md/.mdx under a collection path;
  // consumed once in closeBundle to write dist/search-index.json +
  // dist/search-index-<collection>.json files. Cleared per build via
  // buildStart so dev → build doesn't carry stale dev-mode entries.
  const searchEntries: Map<string, Map<string, CollectionEntryForIndex>> =
    new Map()
  // Whether this run's OUTER client build wrote the index and SEO outputs.
  // An islands-only static site compiles no Markdown in its client build
  // (no page module runs in the browser), so only @pyreon/zero's inner SSG
  // build sees the entries; then the inner build writes them instead.
  let clientBuildEmitted = false
  // Frontmatter + raw source per collection entry, keyed like
  // `searchEntries`. Read at closeBundle for publish filtering and RSS
  // bodies. Cleared per build alongside `searchEntries`.
  const entryMeta: Map<string, Map<string, EntryMeta>> = new Map()
  // Fence languages already warned about as not loaded. Bounded by the
  // number of DISTINCT fence-language names in the site's markdown;
  // lives as long as the plugin instance (one build or dev server).
  const warnedUnknownLangs = new Set<string>()
  const stashEntryMeta = (collection: string, slug: string, meta: EntryMeta): void => {
    let m = entryMeta.get(collection)
    if (!m) {
      m = new Map<string, EntryMeta>()
      entryMeta.set(collection, m)
    }
    m.set(slug, meta)
  }
  // The instant this build decides publish state at — fixed once per
  // build (buildStart) so the bundle, search index and feeds agree.
  let publishNow = Date.now()
  /** A production build — the only kind that hides unpublished entries. */
  const isProductionBuild = (): boolean =>
    resolvedConfig?.command === 'build' && resolvedConfig.isProduction

  const getMdxDir = (): string => {
    if (options.mdxDir) return options.mdxDir
    const root = resolvedConfig?.root ?? process.cwd()
    return path.join(root, 'src', 'mdx')
  }

  const performScan = async (): Promise<ScanResult> => {
    const scan = await scanMdxDir(getMdxDir())
    cachedScan = scan
    return scan
  }

  const ensureScan = async (): Promise<ScanResult> => {
    if (cachedScan) return cachedScan
    if (!scanInFlight) {
      scanInFlight = performScan().finally(() => {
        scanInFlight = null
      })
    }
    return scanInFlight
  }

  const isUnderMdxDir = (file: string): boolean => {
    const mdxDir = getMdxDir()
    const rel = path.relative(mdxDir, file)
    return !rel.startsWith('..') && !path.isAbsolute(rel)
  }

  /**
   * THE config load. Every load (build, dev start, dev reload) goes through
   * here, one at a time per plugin instance (`ConfigLoadSession`): a reload
   * requested while another is in flight supersedes it.
   *
   *   - Dev loads through the dev server's SSR environment, so the config
   *     shares module instances with the app's renderer (the same
   *     `@pyreon/*` copies, the app's plugins, aliases and virtual
   *     modules). A standalone runner resolved `@pyreon/zero-content` to
   *     `lib/` while the app's SSR graph used `src/`, and the app's first
   *     page reaching the package failed with "Multiple instances". The
   *     config graph's `.cjs` files are served by this plugin's `load` hook.
   *   - A build has no dev server: a standalone Vite runner
   *     (`viteRunnerLoader`), with the same `.cjs` support.
   *
   * The files the load read (also when it fails) become the dependency set:
   * an edit to any of them reloads the config, and the dev watcher is told.
   * Resolves `undefined` for a load a newer one superseded. `changedFile`:
   * the edit that triggered a dev reload.
   */
  const loadContentConfig = async (
    config: ResolvedConfig,
    changedFile?: string,
  ): Promise<LoadedConfig | null | undefined> => {
    const server = viteServer
    const result = await configSession.run(
      async (tracker) => {
        if (server === null) return loadConfig(config.root, runnerLoaderFor(config, tracker))
        const ssrGraph = server.environments?.ssr?.moduleGraph
        if (ssrGraph) invalidateConfigGraph(ssrGraph, changedFile)
        activeTracker = tracker
        try {
          return await loadConfig(config.root, (file) => ssrLoadQuiet(server, file))
        } finally {
          activeTracker = null
          if (ssrGraph && contentConfigFile !== null) {
            for (const file of configGraphFiles(ssrGraph, contentConfigFile, config.root)) tracker.addDependency(file)
          }
        }
      },
      (files) => {
        configDependencies = new Set(files.map((f) => path.resolve(f)))
        viteServer?.watcher?.add([...configDependencies])
      },
    )

    return result === null ? undefined : result.value
  }

  /** The build's loader: a standalone Vite module runner, resolving like the app. */
  const runnerLoaderFor = (config: ResolvedConfig, tracker: ConfigLoadTracker) => {
    // A hand-built config (programmatic callers, tests) may carry no `resolve`.
    const resolve = (config as Partial<ResolvedConfig>).resolve
    return viteRunnerLoader(
      config.root,
      resolve
        ? { alias: resolve.alias, preserveSymlinks: resolve.preserveSymlinks, tsconfigPaths: resolve.tsconfigPaths }
        : {},
      tracker,
    )
  }

  /**
   * Mark stale, before a dev reload, only what the reload must re-evaluate:
   * the config file, the edited file, and the config graph's `.cjs` modules
   * (an edit to a file reached only through `require()` is not in the SSR
   * graph; the `.cjs` module that requires it must load again). Never the
   * rest of the dependency set: a module the reload did not change (a linked
   * workspace package the config imports) keeps its instance, which the app
   * may share.
   */
  const invalidateConfigGraph = (graph: EnvironmentModuleGraph, changedFile: string | undefined): void => {
    const cjs = [...configDependencies].filter((f) => f.endsWith('.cjs'))
    for (const file of [contentConfigFile, changedFile, ...cjs]) {
      if (file == null) continue
      for (const mod of graph.getModulesByFile(file) ?? []) graph.invalidateModule(mod)
    }
  }

  /** Adopt a freshly loaded config: warn when it declares nothing, emit types. */
  const adoptConfig = async (
    loaded: LoadedConfig | null | undefined,
    logger: { warn: (msg: string) => void },
  ): Promise<void> => {
    // `undefined`: a newer load superseded this one and adopts instead.
    if (loaded === null || loaded === undefined) return
    loadedConfig = loaded
    const where = resolvedConfig?.root ?? process.cwd()
    const empty = emptyConfigWarning(loaded, where)
    if (empty !== null) logger.warn(empty)
    if (process.env.NODE_ENV !== 'production') {
      const unknownKeys = unknownConfigKeysWarning(loaded, where)
      if (unknownKeys !== null) logger.warn(unknownKeys)
    }
    await maybeEmitTypes(loaded)
  }

  const maybeEmitTypes = async (cfg: LoadedConfig): Promise<void> => {
    if (!resolvedConfig) return
    await writeContentTypes({
      root: resolvedConfig.root,
      configFile: cfg.configFile,
      collectionNames: Object.keys(cfg.config.collections),
    })
    // Frontmatter JSON Schema + .vscode-settings snippet — written
    // alongside content-types.d.ts so the consumer's tsconfig + IDE
    // setup picks them up automatically.
    try {
      const artifacts = await emitFrontmatterSchemas({
        config: cfg.config,
        root: resolvedConfig.root,
      })
      await writeVscodeSnippetFile(
        { config: cfg.config, root: resolvedConfig.root },
        artifacts,
      )
    } catch {
      // Schema emission is best-effort. Failures don't block the build.
    }
  }

  /**
   * Look up which collection (if any) the given markdown file belongs
   * to. Used by `transform` to apply the right schema.
   *
   * Match by path-prefix — every collection has a `path` (default
   * `src/content/<name>`). The first collection whose path is a prefix
   * of `id` wins.
   */
  const findCollectionForFile = (id: string): string | null => {
    if (loadedConfig === null) return null
    const root = resolvedConfig?.root ?? process.cwd()
    return findCollectionForFileImpl(id, loadedConfig.config.collections, root)
  }

  /**
   * The frontmatter an entry SHIPS: its collection schema's parsed output
   * (defaults applied, values typed as the schema says), so the runtime
   * value is the one the generated `CollectionSchemas` types promise.
   * Throws the formatted issues when the frontmatter does not validate.
   */
  const parseEntryFrontmatter = async (
    collectionName: string,
    raw: Record<string, unknown>,
    file: string,
  ): Promise<Record<string, unknown>> => {
    const def = loadedConfig?.config.collections[collectionName]
    if (!def || !isStandardSchema(def.schema)) return raw
    const v = await validateAgainstSchema(def.schema, raw)
    if (!v.ok) throw new FrontmatterSchemaError(formatSchemaIssues(v.issues, reportPath(file), collectionName))
    const value = v.value
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new FrontmatterSchemaError(
        `[@pyreon/zero-content] ${reportPath(file)}: the "${collectionName}" schema must output an object (the frontmatter), got ${Array.isArray(value) ? 'an array' : typeof value}.`,
      )
    }
    return value as Record<string, unknown>
  }

  /**
   * Every entry file of a collection, minus the unpublished ones a
   * production build omits — the same set the virtual collections glob
   * bundles.
   */
  const collectionFiles = async (collectionName: string): Promise<string[]> => {
    if (loadedConfig === null) return []
    const def = loadedConfig.config.collections[collectionName]
    if (!def) return []
    const root = resolvedConfig?.root ?? process.cwd()
    const dir = path.resolve(root, def.path ?? `src/content/${collectionName}`)
    let files: string[]
    try {
      files = (await fsp.readdir(dir, { recursive: true }))
        .filter((f) => /\.mdx?$/.test(f))
        .map((f) => path.join(dir, f))
    } catch {
      return []
    }
    if (isProductionBuild()) {
      const excluded = new Set(
        (await collectUnpublishedFiles(loadedConfig.config, root, publishNow))[collectionName] ?? [],
      )
      files = files.filter((f) => !excluded.has(f))
    }
    return files.sort()
  }

  const plugin: Plugin = {
    name: 'pyreon-zero-content',
    enforce: 'pre',

    async configResolved(config) {
      resolvedConfig = config
      // Record root for `reportPath` so plugin diagnostics carry
      // clickable Vite-root-relative paths (PR-A audit H5). Pre-fix
      // `shortId` stripped to the last `/src/` segment, which broke
      // click-to-open in monorepos with several `src/` directories.
      setResolvedRootForPaths(config.root)
      // Try to load content.config.{ts,...} at configResolved time so
      // the rest of the plugin has the collection map ready before any
      // transform fires: `.js` / `.mjs` here; `.ts` / `.mts` at buildStart
      // or configureServer. Every load uses the same loader
      // (`runnerLoaderFor`).
      const configFile = await findConfigFile(config.root)
      if (configFile === null) {
        // No config file found. Detect whether the user has any `.md`
        // / `.mdx` files under the conventional `src/content/` tree and
        // surface a one-time DX-grade warning naming the missing setup
        // step. Cheap fs scan limited to one top-level dir; we don't
        // walk every `src/` subtree (false-positive risk on monorepos).
        if (await hasMarkdownInContentDir(config.root)) {
          config.logger.warn(
            `[@pyreon/zero-content] Found markdown under src/content/ but no content.config.{ts,js,mjs} at project root. Create one:

  // src/content.config.ts
  import { defineCollection, defineConfig, z } from '@pyreon/zero-content'

  export default defineConfig({
    collections: {
      docs: defineCollection({
        type: 'pages',
        path: 'src/content/docs',
        schema: z.object({ title: z.string() }),
      }),
    },
  })

Until this file exists, getCollection() / getEntry() will throw "No content collection registry available" at runtime.`,
          )
        }
        return
      }
      contentConfigFile = configFile
      // Where the config loads (all through `loadContentConfig`):
      //   - a build: `.js` / `.mjs` here, `.ts` / `.mts` in buildStart,
      //     through a standalone Vite module runner;
      //   - dev: in configureServer, through the dev server's SSR graph (the
      //     app's module instances). Never here in dev: a standalone load
      //     would register `@pyreon/*` copies the app's SSR graph cannot
      //     share.
      // A failure STOPS a build, which would otherwise ship every collection
      // empty (#5005). In dev it is logged as an error and the server stays
      // up while the author fixes the file (an edit reloads it).
      // `@pyreon/zero`'s SSG / SSR sub-build resolves this same plugin
      // instance again: the config the outer build loaded stands.
      if (loadedConfig?.configFile === configFile && config.command === 'build') return
      if (/\.(m?js)$/.test(configFile) && config.command === 'build') {
        await adoptConfig(await loadContentConfig(config), config.logger)
      }
    },

    async configureServer(server) {
      viteServer = server
      // A new or deleted entry changes its collection's listing metadata.
      const staleMeta = (file: string): void => {
        if (!isMarkdownId(file)) return
        const collectionName = findCollectionForFile(file)
        if (collectionName === null) return
        const mod = server.moduleGraph.getModuleById('\0' + metaModuleId(collectionName))
        if (mod) server.moduleGraph.invalidateModule(mod)
      }
      server.watcher?.on('add', staleMeta)
      server.watcher?.on('unlink', staleMeta)
      // Dev start: load the config through this server's SSR graph.
      if (loadedConfig === null && resolvedConfig && contentConfigFile !== null) {
        try {
          await adoptConfig(await loadContentConfig(resolvedConfig), server.config.logger)
        } catch (err) {
          logError(server.config.logger, (err as Error).message)
        }
      }

      // ── Dev-mode /search-index*.json middleware ────────────────────────
      //
      // In production, `closeBundle` writes the catalog + per-collection
      // JSON files to `dist/`. In dev there is no closeBundle, so any
      // request for `/search-index.json` falls through to the SPA
      // fallback which serves `index.html` — minisearch then parses it
      // as JSON and throws `Unexpected token '<', "<!DOCTYPE "...`.
      //
      // The fix walks each searchable collection's `path` config on disk
      // when the URL is requested, transforms each `.md` file via the
      // plugin's own pipeline (so `searchEntries` populates), then
      // serves the canonical JSON shape `buildSearchIndex` writes to
      // disk in production. Cached once per dev-server lifetime (the
      // `_devIndexWarmed` flag) so repeat Cmd+K opens don't re-walk.
      const SEARCH_CATALOG_URL = '/search-index.json'
      // Any collection name: production writes `search-index-<name>.json` for
      // every name, and the catalog URL-encodes it (decoded below).
      const SEARCH_COLLECTION_URL_RE = /^\/search-index-(.+)\.json$/
      const warmDevSearchIndex = async (): Promise<void> => {
        if (_devIndexWarmed) return
        if (!loadedConfig) return
        const rootDir = resolvedConfig?.root ?? process.cwd()
        // Walk each searchable collection's `.md` / `.mdx` files and
        // Transform each so the plugin records its static search entry.
        // Evaluating SSR modules also executes the page's application code
        // and dependency graph, which can block an otherwise complete index.
        const walkers = Object.entries(loadedConfig.config.collections)
          .filter(([, def]) => isSearchable(def))
          .map(async ([name, def]) => {
            const collectionPath = def.path ?? `src/content/${name}`
            const absRoot = path.isAbsolute(collectionPath)
              ? collectionPath
              : path.join(rootDir, collectionPath)
            const files: string[] = []
            const walk = async (dir: string): Promise<void> => {
              let dirents: import('node:fs').Dirent[]
              try {
                dirents = await fsp.readdir(dir, { withFileTypes: true })
              } catch {
                return
              }
              for (const d of dirents) {
                const full = path.join(dir, d.name)
                if (d.isDirectory()) await walk(full)
                else if (d.isFile() && /\.(md|mdx)$/i.test(d.name))
                  files.push(full)
              }
            }
            await walk(absRoot)
            // Request the SSR transform without evaluating the module. The
            // transform hook already records every field the index needs.
            await Promise.all(
              files.map((f) =>
                server.transformRequest(f, { ssr: true }).catch(() => {
                  /* one bad file shouldn't kill the index */
                }),
              ),
            )
          })
        await Promise.all(walkers)
        _devIndexWarmed = true
      }
      // Build the catalog + per-collection JSON in-memory from
      // `searchEntries`. Mirrors the structure `closeBundle` writes to
      // disk so the runtime code path is identical in dev + prod.
      const buildDevCatalogJson = (): string => {
        const collections: Array<{ name: string; url: string }> = []
        if (loadedConfig) {
          for (const [name, def] of Object.entries(
            loadedConfig.config.collections,
          )) {
            if (!isSearchable(def)) continue
            const m = searchEntries.get(name)
            if (!m || m.size === 0) continue
            collections.push({ name, url: `/search-index-${encodeURIComponent(name)}.json` })
          }
        }
        return JSON.stringify({ collections })
      }
      const buildDevCollectionJson = (name: string): string | null => {
        const m = searchEntries.get(name)
        if (!m) return null
        const entries = Array.from(m.values()).sort((a, b) =>
          a.slug.localeCompare(b.slug),
        )
        const docs = entries.map((e) => makeSearchDoc(name, e))
        return buildIndexJson(docs)
      }

      // Guard against partial-mock test environments where
      // `server.middlewares` is undefined; the production Vite shape
      // always carries it.
      if (
        !server.middlewares ||
        typeof server.middlewares.use !== 'function'
      ) {
        return
      }
      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? ''
        // Strip query string + fragment so `/search-index.json?t=…`
        // (HMR cache-buster) still matches.
        const cleanUrl = url.split('?')[0]!.split('#')[0]!
        if (cleanUrl !== SEARCH_CATALOG_URL) {
          const m = SEARCH_COLLECTION_URL_RE.exec(cleanUrl)
          if (!m) return next()
          let collectionName: string
          try {
            collectionName = decodeURIComponent(m[1]!)
          } catch {
            return next()
          }
          // A configured collection is ours whatever its name; any other URL
          // keeps the pre-existing contract (a `[a-z0-9_-]` name is answered,
          // with a 404 when unknown; anything else is left to Vite, so a
          // `public/search-index-v2.1.json` is still served).
          const configured =
            loadedConfig !== null && Object.hasOwn(loadedConfig.config.collections, collectionName)
          if (!configured && !/^[a-z0-9_-]+$/i.test(collectionName)) return next()
          await warmDevSearchIndex()
          const json = buildDevCollectionJson(collectionName)
          if (json === null) {
            res.statusCode = 404
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: `unknown collection: ${collectionName}` }))
            return
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-cache')
          res.end(json)
          return
        }
        await warmDevSearchIndex()
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-cache')
        res.end(buildDevCatalogJson())
      })
    },

    async buildStart() {
      // Clear stale per-build state. Vite reuses the plugin instance
      // across consecutive builds (e.g. SSG's inner SSR sub-build);
      // without this, a fresh build inherits the previous run's
      // searchEntries and emits duplicate / stale documents.
      searchEntries.clear()
      entryMeta.clear()
      publishNow = resolvePublishNow()
      if (process.env.PYREON_ZERO_SSG_INNER_BUILD !== '1') clientBuildEmitted = false
      // A build has no dev server: load the config through a Vite module
      // runner, so it resolves like the app, and let a failure stop the
      // build. This used Node's own `import()` and swallowed every error, so
      // a config Node could not resolve (an extensionless relative import)
      // built a site with empty collections and no diagnostic (#5005).
      // `@pyreon/zero`'s SSG / SSR sub-build reuses this plugin instance;
      // the config the outer build loaded stands.
      if (loadedConfig === null && contentConfigFile !== null && resolvedConfig?.command === 'build') {
        await adoptConfig(await loadContentConfig(resolvedConfig), resolvedConfig.logger)
      }
    },

    resolveId(source) {
      // Barrel (legacy): `virtual:zero-content/components`
      if (source === VIRTUAL_COMPONENTS_ID) return RESOLVED_VIRTUAL_COMPONENTS_ID
      // Per-component virtual sub-module: `virtual:zero-content/components/Foo`
      // (PR-G audit C3). HMR-invalidates ONLY pages that import the
      // changed component, instead of the barrel's all-pages cascade.
      if (source.startsWith(VIRTUAL_COMPONENTS_ID + '/')) {
        return '\0' + source
      }
      if (source === VIRTUAL_COLLECTIONS_ID) return RESOLVED_VIRTUAL_COLLECTIONS_ID
      if (source.startsWith(VIRTUAL_META_PREFIX)) return '\0' + source
      return null
    },

    async load(id) {
      // Dev: a `.cjs` file of the CONFIG's graph (reached from the config
      // file through the importer chain), served as an ES module that
      // `require()`s it, as the build's runner does. App code's `.cjs`
      // imports are left to Vite.
      if (id.split('?')[0]!.endsWith('.cjs') && contentConfigFile !== null) {
        const graph = (this as { environment?: { moduleGraph?: EnvironmentModuleGraph } }).environment?.moduleGraph
        if (graph && reachesConfig(graph, id, contentConfigFile)) {
          return commonJsModule(id.split('?')[0]!, activeTracker ?? untrackedRequire)
        }
      }
      if (id === RESOLVED_VIRTUAL_COMPONENTS_ID) {
        const scan = await ensureScan()
        // Surface duplicates as a build-time error so users notice them.
        // `this.warn` is enough at the plugin level — it shows in Vite's
        // dev console and CI build log.
        for (const dup of scan.duplicates) {
          this.warn(
            `[@pyreon/zero-content] Duplicate component name "${dup.name}" found in: ${dup.files.join(', ')}. Only the first is exposed via virtual:zero-content/components; rename one to disambiguate.`,
          )
        }
        for (const { name, filePath } of scan.rejected ?? []) {
          this.warn(
            `[Pyreon] zero-content: ${reportPath(filePath)} has an anonymous default export and its file name "${name}" is not a component identifier, so markdown cannot use it. Rename the file (letters, digits, _ and $, starting with a capital) or name the function (\`export default function ${name.replace(/[^A-Za-z0-9_$]/g, '')}() {…}\`).`,
          )
        }
        return renderVirtualModule(scan)
      }
      // PR-G audit C3 — per-component virtual sub-modules. Emits a
      // tiny module that re-exports ONLY the named component from the
      // main components virtual module so edits to that component's
      // file invalidate just the consumers that imported it, not
      // every .md page in the project.
      if (id.startsWith('\0' + VIRTUAL_COMPONENTS_ID + '/')) {
        const name = id.slice(('\0' + VIRTUAL_COMPONENTS_ID + '/').length)
        // Validate it's a real component name (built-in OR scanned). An
        // unknown name → fall through to a build-time error from the
        // re-exported barrel binding, which yields a clearer message
        // than a vanishing virtual module would.
        if (!/^[A-Z][A-Za-z0-9_]*$/.test(name)) return null
        return renderPerComponentVirtual(name)
      }
      if (id === RESOLVED_VIRTUAL_COLLECTIONS_ID) {
        if (loadedConfig === null) {
          // No content.config — emit an empty registry so the runtime
          // throws an instructive error if someone calls getCollection.
          return `// Auto-generated by @pyreon/zero-content. No content.config found.
import { _setRegistry } from '@pyreon/zero-content/internal'
_setRegistry({})
export {}
`
        }
        const root = resolvedConfig?.root ?? process.cwd()
        // A production build leaves unpublished entries of an
        // `unpublished: 'omit'` collection out of the glob, so they are
        // never bundled or routable. Dev keeps them for authoring.
        if (isProductionBuild()) {
          return renderVirtualCollections({
            config: loadedConfig.config,
            root,
            exclude: await collectUnpublishedFiles(loadedConfig.config, root, publishNow),
            publishCutoff: publishNow,
          })
        }
        return renderVirtualCollections({ config: loadedConfig.config, root })
      }
      const collectionName = collectionFromMetaId(id)
      if (collectionName !== null) {
        const collections = loadedConfig?.config.collections
        // Own keys only: a name like `constructor` must not resolve to a
        // prototype member.
        const def = collections && Object.hasOwn(collections, collectionName) ? collections[collectionName] : undefined
        if (!def) return renderMetaModule([])
        const root = resolvedConfig?.root ?? process.cwd()
        const collectionDir = path.resolve(root, def.path ?? `src/content/${collectionName}`)
        // In dev it is marked stale when an entry changes (handleHotUpdate)
        // and when one is added or removed (the watcher in
        // configureServer). Not `addWatchFile(dir)`: Vite treats a watched
        // file of a module as an import and fails to resolve a directory.
        const entries: MetaModuleEntry[] = []
        for (const file of await collectionFiles(collectionName)) {
          const source = await fsp.readFile(file, 'utf8')
          try {
            // No highlighting: only frontmatter, headings, word count and
            // excerpt are kept — the body is the page chunk's business.
            const result = await compileMarkdown(source, file, {
              highlight: false,
              frontmatter: (raw) => parseEntryFrontmatter(collectionName, raw, file),
            })
            entries.push({
              slug: slugFromPath(path.relative(collectionDir, file)),
              frontmatter: result.frontmatter,
              headings: result.headings,
              wordCount: result.wordCount,
              excerpt: result.excerpt,
            })
          } catch (err) {
            this.error((err as Error).message)
          }
        }
        return renderMetaModule(entries)
      }
      return null
    },

    async transform(code, id) {
      // Only transform `.md` / `.mdx` files. The check uses `.md` /
      // `.mdx` boundary so query-suffixed imports (e.g. `?raw`) don't
      // accidentally match.
      if (!isMarkdownId(id)) return null
      try {
        // `exactOptionalPropertyTypes` — only set keys when the
        // value isn't `undefined`, otherwise we'd be widening the
        // CompileOptions field type.
        const opts: import('./pipeline/parse').CompileOptions = {}
        if (options.highlight !== undefined) opts.highlight = options.highlight
        if (options.highlighter !== undefined)
          opts.highlighter = options.highlighter
        // PR-F audit H7 — local images route through zero's <Image>.
        // Returns a TSX expression spliced into `<Image src={...}>`;
        // null falls through to a plain <img>.
        opts.resolveLocalImage = (src) => {
          if (!isRelativePath(src)) return null
          return `import(${JSON.stringify(src + '?optimize')})`
        }
        // PR-F audit H8 — `[foo](./bar.md)` rewrites to the route
        // URL. We thread the current file's collection (if any) so
        // we can resolve relative `.md` references against the
        // collection's base path.
        opts.resolveInternalLink = makeInternalLinkResolver(id)
        // Ship the collection schema's parsed output, not the raw YAML.
        const owningCollection = findCollectionForFile(id)
        if (owningCollection !== null) {
          opts.frontmatter = (raw) => parseEntryFrontmatter(owningCollection, raw, id)
        }
        const compileJsxEnabled = options.compileJsx !== false
        const cacheKey = computeCompileCacheKey(id, code, opts, compileJsxEnabled, owningCollection)
        const cached = COMPILE_CACHE.get(cacheKey)

        // Cache HIT — pre-pulled `code` for the inner SSR sub-build,
        // OR a repeated transform of an unchanged file. Skip remark +
        // Shiki + esbuild entirely. We still need to keep the search-
        // index population path consistent for the OUTER client build,
        // but the inner SSR build's `searchEntries` map is discarded
        // (only the outer's `closeBundle` writes the index), so on the
        // cache-hit path we ONLY populate when no entry exists yet for
        // this collection+slug.
        if (cached !== undefined) {
          // Re-run the search-index stash for the outer build's first
          // pass IF it wasn't already populated. Cheap structural work
          // — no remark/Shiki.
          if (resolvedConfig?.command === 'build') {
            const collectionName = findCollectionForFile(id)
            if (collectionName !== null && loadedConfig) {
              const collMap = searchEntries.get(collectionName)
              // PERF — reuse the slug we already computed at first-
              // compile time (stored on the cache entry). Pre-fix this
              // path re-ran `path.relative + .replace + .split.join`
              // on every cache-hit, doing O(path-length) work per
              // file × N hits per build for zero new information.
              const slug = cached.slug
              if (!collMap || !collMap.has(slug)) {
                let m = collMap
                if (!m) {
                  m = new Map<string, CollectionEntryForIndex>()
                  searchEntries.set(collectionName, m)
                }
                const fm = cached.frontmatter
                stashEntryMeta(collectionName, slug, {
                  frontmatter: fm as Record<string, unknown>,
                  source: cached.source,
                })
                m.set(
                  slug,
                  buildPageSearchEntry({
                    collectionName,
                    pageSlug: slug,
                    title: String(fm.title ?? slug),
                    description:
                      typeof fm.description === 'string'
                        ? fm.description
                        : undefined,
                    source: cached.source,
                    headings: (cached.headings ?? []) as Heading[],
                    bodyMax: options.searchBodyMax ?? 1500,
                  }),
                )
              }
            }
          }
          return { code: cached.code, map: null }
        }

        // Set by the search-index stash below when this file belongs to a
        // collection; falls back to the pipeline's own slug otherwise (a
        // file outside every collection is never indexed, so the value is
        // unused there).
        let indexedSlug: string | null = null
        const result = await compileMarkdown(code, id, opts)

        // Surface non-fatal compile warnings (unknown directive name
        // typos with "did you mean…?" hints + the unclosed-`:::`
        // heuristic from `remark-callout`). Each is piped through
        // `this.warn` so Vite + the dev server show the file path
        // clickably. Pre-fix (PR-A audit C9 + H6) these failed
        // silently — `:::warn` became visible literal text and
        // `:::tip` without `:::` ate the rest of the file.
        for (const w of result.warnings) {
          this.warn(`${w} (${reportPath(id)})`)
        }
        // A fence language the highlighter has not loaded renders as
        // plain text. Warn once per language for this plugin instance
        // (one per build / dev server) rather than once per fence, so
        // a site with 50 `gitignore` fences prints one line (#4257).
        for (const lang of result.unknownLangs) {
          if (warnedUnknownLangs.has(lang)) continue
          warnedUnknownLangs.add(lang)
          this.warn(`${unknownLangWarning(lang)} (first seen in ${reportPath(id)})`)
        }

        // Validate component references against built-ins + scan +
        // hoisted imports. Unknown names → build error with a
        // did-you-mean hint.
        if (result.componentRefs.length > 0) {
          const scan = await ensureScan()
          const hoistedNames = result.hoistedEsm.flatMap(extractImportBindings)
          const validation = validateComponentRefs({
            scannedNames: scan.components.map((c) => c.name),
            hoistedNames,
            referencedNames: result.componentRefs,
          })
          if (!validation.ok) {
            this.error(formatValidationError(validation, reportPath(id)))
          }
        }

        const collectionName = findCollectionForFile(id)
        if (collectionName !== null && loadedConfig) {
          // (Frontmatter was validated — and replaced by the schema's
          // parsed output — inside compileMarkdown via `opts.frontmatter`.)
          // Stash the entry for the search index. The body text comes
          // from the ORIGINAL markdown source (not the JSX-compiled
          // output) — `stripMarkdown` undoes code fences, HTML tags,
          // link syntax, headings, and emphasis markers. Skipped when
          // the collection opts out of search (data collections default
          // to non-searchable; pages default in).
          //
          // Pre-fix this was gated on `command === 'build'` — fine for
          // the closeBundle filesystem write, but it meant the dev-mode
          // `configureServer` middleware (which serves /search-index*.json
          // on demand) had an EMPTY `searchEntries` until a build was
          // run. Symptom: Cmd+K search returned 0 results in dev mode
          // because the middleware's response was an empty catalog,
          // even though the on-disk markdown files were healthy.
          // Population is now always-on; closeBundle stays build-only.
          if (resolvedConfig) {
            const collectionPath =
              loadedConfig.config.collections[collectionName]!.path ??
              `src/content/${collectionName}`
            const slug = collectionSlugFor(id, collectionPath, resolvedConfig.root)
            // Remember the slug the index actually used, so the
            // cache-hit path re-stashes under the SAME key and its
            // `has(slug)` guard can match. Storing anything else here
            // duplicates every page — see `collectionSlugFor`.
            indexedSlug = slug
            const frontmatter = result.frontmatter as Record<string, unknown>
            const title = String(frontmatter.title ?? slug)
            const description =
              typeof frontmatter.description === 'string'
                ? frontmatter.description
                : undefined
            // One search document per page, with its heading anchors stored
            // for query-time deep-linking (the runtime jumps a result to the
            // heading that best matches the query). The body is truncated to
            // ~searchBodyMax chars at a word boundary — most hits land in
            // title / headings / description (boosted at query time), and the
            // full body for a large docs site would blow the index threshold.
            let collMap = searchEntries.get(collectionName)
            if (!collMap) {
              collMap = new Map<string, CollectionEntryForIndex>()
              searchEntries.set(collectionName, collMap)
            }
            stashEntryMeta(collectionName, slug, { frontmatter, source: code })
            collMap.set(
              slug,
              buildPageSearchEntry({
                collectionName,
                pageSlug: slug,
                title,
                description,
                source: code,
                headings: (result.headings ?? []) as Heading[],
                bodyMax: options.searchBodyMax ?? 1500,
              }),
            )
          }
        }

        // Compile the emitted JSX to plain JS (h() calls). Downstream
        // tooling sees the original .md/.mdx extension and won't run
        // its own JSX transform; we run esbuild here so the module is
        // bundle-ready out of the box.
        //
        // We emit `h(...)` calls + `Fragment` markers — Pyreon's `h`
        // takes (tag, props, ...children) just like React's
        // `createElement`, so the esbuild-emitted call shape works
        // unmodified. The markdown body doesn't contain user-written
        // signal-driven JSX (just structural article wrappers around
        // compiled prose), so the @pyreon/vite-plugin signal auto-call
        // optimization isn't needed here.
        if (options.compileJsx === false) {
          // Cache the JSX-only output so a repeat compile (or the inner
          // SSR sub-build) re-uses it (PR-A audit C2 — the markdown
          // pipeline used to run twice per SSG build).
          setCompileCacheEntry(cacheKey, {
            code: result.code,
            componentRefs: result.componentRefs,
            hoistedEsm: result.hoistedEsm,
            frontmatter: result.frontmatter,
            headings: result.headings,
            slug: indexedSlug ?? result.slug,
            source: code,
          })
          return { code: result.code, map: null }
        }
        const compiled = await esbuildTransform(result.code, {
          loader: 'tsx',
          jsx: 'transform',
          jsxFactory: 'h',
          jsxFragment: 'Fragment',
          format: 'esm',
          target: 'esnext',
          banner: `import { h, Fragment } from '@pyreon/core'`,
        })
        setCompileCacheEntry(cacheKey, {
          code: compiled.code,
          componentRefs: result.componentRefs,
          hoistedEsm: result.hoistedEsm,
          frontmatter: result.frontmatter,
          headings: result.headings,
          slug: indexedSlug ?? result.slug,
          source: code,
        })
        return { code: compiled.code, map: null }
      } catch (err) {
        // A schema failure already names the file and every issue.
        if (err instanceof FrontmatterSchemaError) {
          this.error(err.message)
        } else {
          this.error(
            `[@pyreon/zero-content] failed to compile ${reportPath(id)}: ${(err as Error).message}`,
          )
        }
      }
    },

    async closeBundle() {
      // Build-time search index emission. Walks the per-collection
      // entries the transform() hook accumulated and writes
      // `dist/search-index.json` (catalog) + `dist/search-index-<name>.json`
      // (per-collection chunk). The runtime <Search> from
      // @pyreon/zero-content/search lazy-fetches the catalog on first
      // Cmd+K open.
      //
      // Build mode only — dev mode does nothing (no closeBundle fires
      // for `vite dev`). SSR sub-builds skip via `command !== 'build'`
      // check at the transform-collection step.
      if (!loadedConfig || resolvedConfig?.command !== 'build') return
      // @pyreon/zero's INNER SSG server build is also `command: 'build'`, so
      // it slips past the gate above. Its `build.outDir` is the ABSOLUTE
      // `dist/.zero-ssg-server/` (which previously doubled into
      // `<root>/<root>/dist/…` via path.join). The outer client build owns
      // the index: the inner build writes it only when the client build had
      // no entries — a static site whose client build compiles no Markdown
      // (islands only) — and then into the inner build's parent, `dist/`.
      const innerBuild = process.env.PYREON_ZERO_SSG_INNER_BUILD === '1'
      if (innerBuild && clientBuildEmitted) return
      if (searchEntries.size === 0) return
      // `path.resolve` (not `path.join`) so an absolute `build.outDir` resets
      // the base instead of concatenating onto `root` (join would produce a
      // doubled `<root>/<absolute-outDir>` path).
      const buildOutDir = path.resolve(
        resolvedConfig.root,
        resolvedConfig.build.outDir,
      )
      if (innerBuild && path.basename(buildOutDir) !== '.zero-ssg-server') return
      const outDir = innerBuild ? path.dirname(buildOutDir) : buildOutDir
      if (!innerBuild) clientBuildEmitted = true
      // Walk each collection's accumulated entries, sorted by slug for
      // deterministic output (same slug order across builds keeps git
      // diffs minimal if the artifact ever gets committed).
      const allEntries: Record<string, CollectionEntryForIndex[]> = {}
      for (const [name, m] of searchEntries.entries()) {
        allEntries[name] = Array.from(m.values()).sort((a, b) =>
          a.slug.localeCompare(b.slug),
        )
      }
      // A production build never lists an unpublished entry (draft, or
      // dated after this build) in the search index or any SEO output —
      // even when the page itself is still bundled (`unpublished:
      // 'runtime'`), because a public index or feed is a disclosure.
      const entriesByCollection = resolvedConfig.isProduction
        ? selectPublishedEntries(allEntries, entryMeta, loadedConfig.config, publishNow)
        : allEntries
      try {
        const result = await buildSearchIndex({
          config: loadedConfig.config,
          entries: entriesByCollection,
          root: resolvedConfig.root,
          outDir,
          // Thread Vite's resolved `base` into the index builder so
          // catalog URLs emitted into `dist/search-index.json` are
          // prefixed correctly under subpath deploys (e.g.
          // `/pyreon/search-index-docs.json`). Without this
          // the runtime's `fetch('/search-index-docs.json')` escapes
          // the subpath and 404s on GitHub Pages preview deploys.
          base: resolvedConfig.base,
          ...(options.searchChunkWarnBytes === undefined ? {} : { chunkWarnBytes: options.searchChunkWarnBytes }),
          ...(options.searchChunkErrorBytes === undefined ? {} : { chunkErrorBytes: options.searchChunkErrorBytes }),
        })
        for (const w of result.warnings) {
          this.warn(w)
        }
      } catch (err) {
        this.error(
          `[@pyreon/zero-content] failed to write search index: ${(err as Error).message}`,
        )
      }

      // PR-L audit M19 — emit SEO outputs (sitemap / RSS / llms.txt)
      // when configured. Each output is opt-in via the `seo` plugin
      // option; missing options skip the artifact.
      if (options.seo && options.seo.baseUrl) {
        try {
          await emitSeoOutputs(
            options.seo,
            entriesByCollection,
            outDir,
            (msg) => this.warn(msg),
            { config: loadedConfig.config, meta: entryMeta },
          )
        } catch (err) {
          this.warn(
            `[@pyreon/zero-content] failed to write SEO outputs: ${(err as Error).message}`,
          )
        }
      }
    },

    async handleHotUpdate(ctx) {
      // Any `.md` / `.mdx` edit invalidates the dev search-index cache
      // so the next /search-index*.json request rebuilds + serves the
      // freshly-transformed entry shape (`searchEntries` itself updates
      // automatically via the re-running transform hook). Cheap — the
      // warming step's `transformRequest` calls are idempotent.
      if (isMarkdownId(ctx.file)) {
        _devIndexWarmed = false
        // The collection's metadata module (listings) holds this entry's
        // frontmatter, headings, word count and excerpt: mark it stale so
        // the next SSR render or page load rebuilds it. It is deliberately
        // NOT returned for HMR propagation: it is reached through the
        // collections registry every page imports, so propagating would
        // turn every markdown edit into a full reload of every page. An
        // open listing picks up an edited title on its next load.
        const collectionName = findCollectionForFile(ctx.file)
        const metaMod =
          collectionName === null
            ? undefined
            : ctx.server.moduleGraph.getModuleById('\0' + metaModuleId(collectionName))
        if (metaMod) ctx.server.moduleGraph.invalidateModule(metaMod)
      }
      // 1. src/mdx/ — invalidate the components virtual module.
      if (isUnderMdxDir(ctx.file)) {
        cachedScan = null
        const mod = ctx.server.moduleGraph.getModuleById(
          RESOLVED_VIRTUAL_COMPONENTS_ID,
        )
        if (mod) {
          ctx.server.moduleGraph.invalidateModule(mod)
          return [mod, ...ctx.modules]
        }
        return undefined
      }
      // 2. content.config — re-load the config, re-emit types, and
      // invalidate the collections virtual module. Dependent .md files
      // get re-validated automatically because Vite propagates the
      // collection-module invalidation through their import graph.
      //
      // PR-G audit H4 — also blow away the compile cache. The cache
      // key is content-based (FNV-1a of the source) and does NOT
      // include schema identity, so a stricter schema added to
      // content.config.ts would otherwise let unchanged `.md` files
      // skip the re-validate pass and silently violate the new rules.
      // Clearing the cache forces every dependent `.md` to recompile
      // AND re-validate the next time it transforms.
      // Also after a FAILED first load: fixing the config must not need a
      // dev-server restart.
      if (isConfigFile(ctx.file)) {
        COMPILE_CACHE.clear()
        try {
          await adoptConfig(
            await loadContentConfig(resolvedConfig ?? ctx.server.config, path.resolve(ctx.file)),
            ctx.server.config.logger,
          )
        } catch (err) {
          logError(
            ctx.server.config.logger,
            `${(err as Error).message}\n(reloading ${path.basename(ctx.file)} after an edit; the last config that loaded stays in use)`,
          )
        }
        const mod = ctx.server.moduleGraph.getModuleById(
          RESOLVED_VIRTUAL_COLLECTIONS_ID,
        )
        if (mod) {
          ctx.server.moduleGraph.invalidateModule(mod)
          return [mod, ...ctx.modules]
        }
        return undefined
      }
      return undefined
    },
  }
  // Its dev hook serves `/search-index*.json` on demand; `closeBundle` writes
  // the same files at build. Declared for @pyreon/zero's dev/production parity
  // contract (`dev-parity.ts` there; registry key, so no import of it).
  ;(plugin as Plugin & Record<symbol, unknown>)[Symbol.for('pyreon.zero.devParity')] = { build: 'closeBundle' }

  return plugin
}

