import { promises as fs } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { withSilent } from '@pyreon/reactivity'
import type { InlineConfig, Plugin, ResolvedConfig } from 'vite'
import { jsIdentifier, RESERVED_BINDING_WORDS } from './_shared/codegen-identifier'
import { levenshtein } from './_shared/levenshtein'
import { isBrandedComponentsRegistry } from './config'
import type { ContentConfig } from './types'

// ─── content.config.ts loader ─────────────────────────────────────────────
//
// Loads the user's `content.config.ts` (or `.js` / `.mjs`) at build time.
// Used by the Vite plugin in `configResolved` so the rest of the plugin
// has the collection map ready before any `.md` file is transformed.
//
// Resolution: walks for the FIRST matching file under `<root>`:
//   1. content.config.ts
//   2. content.config.mts
//   3. content.config.js
//   4. content.config.mjs
//
// Returns `null` when no config is found — apps without collections
// still work for the markdown pipeline + virtual:zero-content/components,
// but `getCollection` will throw.
//
// A config that EXISTS is never skipped quietly: a load failure is a
// `[Pyreon]` error naming the file and the cause (the build stops; the dev
// server logs it), and a config that declares no collections is a warning.
// Every load goes through Vite (the dev server's SSR graph, or a Vite module
// runner where there is none), so the config resolves imports the way the
// app does: extensionless relative imports, `.ts` / `.tsx` / `.mts`, index
// files, the app's `resolve.alias` and `resolve.tsconfigPaths`. Node's own
// `import()` resolves none of the first three, and the build used to load
// `.ts` configs with it and drop the error.

const CANDIDATE_FILES = [
  'content.config.ts',
  'content.config.mts',
  'content.config.js',
  'content.config.mjs',
]

export interface LoadedConfig {
  config: ContentConfig
  /** Absolute path to the loaded config file. Used for HMR + sourcemap. */
  configFile: string
}

/**
 * Locate `content.config.{ts,mts,js,mjs}` under `<root>`. Returns the
 * absolute path of the first match, or `null` when none exist.
 *
 * @internal exported for testing
 */
export async function findConfigFile(root: string): Promise<string | null> {
  for (const candidate of CANDIDATE_FILES) {
    const abs = path.join(root, candidate)
    try {
      const stat = await fs.stat(abs)
      if (stat.isFile()) return abs
    } catch {
      // Not present — try the next candidate.
    }
  }

  return null
}

/**
 * Load + validate the user's `content.config.{ts,...}`. Returns the
 * config object PLUS the resolved file path (for HMR).
 *
 * The plugin passes the loader: the dev server's `ssrLoadModule`, or
 * `viteRunnerLoader` where there is no dev server.
 *
 * Throws when the loader fails (a `[Pyreon]` error with the original error's
 * message AND stack, and the error itself as `cause`), when the config file
 * has no default export, or when its shape is wrong. A config without a
 * `collections` map (one that only sets `components` / `mdxDir`) loads with
 * `collections: {}`.
 */
export async function loadConfig(
  root: string,
  // Vite's ssrLoadModule is the canonical TS loader, but threading the
  // dev-server reference into a node-only helper is ergonomically
  // poor. The plugin passes a loader callback instead so this module
  // stays SSR-loader-agnostic.
  loader: (file: string) => Promise<{ default?: unknown }>,
): Promise<LoadedConfig | null> {
  const configFile = await findConfigFile(root)
  if (configFile === null) return null
  let mod: { default?: unknown }
  try {
    mod = await loader(configFile)
  } catch (err) {
    // A relative `.js` file written as CommonJS is transformed as an ES module
    // (as Vite does for the app); say what to change.
    const commonJsHint = err instanceof Error ? commonJsHintFor(err) : ''
    throw new Error(
      `[Pyreon] zero-content: Failed to load content config ${path.relative(root, configFile)}: ${describeLoadError(err)}${commonJsHint}\nFix the error above (or the module it names); until the config loads, every collection is empty and getCollection() / getEntry() find nothing.`,
      { cause: err },
    )
  }
  if (!mod.default) {
    throw new Error(
      `[@pyreon/zero-content] ${path.relative(root, configFile)} has no default export. Export your defineConfig({...}) result as default.`,
    )
  }
  const config = mod.default
  validateConfigShape(config, configFile, root)

  return {
    config: config.collections === undefined ? { ...config, collections: {} } : (config as ContentConfig),
    configFile,
  }
}

/**
 * A hint for a CommonJS file evaluated as an ES module, or `''`. Never
 * "rename it to .cjs" when the failing frame already is a `.cjs` file.
 */
function commonJsHintFor(err: Error): string {
  if (!/\b(?:module|exports|require) is not defined\b/.test(err.message)) return ''
  if (failingFrameIsCjs(err)) {
    return '\nA .cjs file was evaluated as an ES module, which the content config loader never does: load the config through the plugin (or `viteRunnerLoader`), or convert that file to ESM.'
  }

  return '\nA file the config imports looks like CommonJS: rename it to .cjs (loaded with require()) or convert it to ESM.'
}

/** Whether the first stack frame of `err` is in a `.cjs` file. */
function failingFrameIsCjs(err: Error): boolean {
  const frame = (err.stack ?? '').split('\n').find((l) => /^\s+at /.test(l))

  return frame !== undefined && /\.cjs(?::\d+)*\)?\s*$/.test(frame)
}

/**
 * The original error's message followed by its stack frames (the frames
 * name the module that failed, which the message alone often does not).
 */
function describeLoadError(err: unknown): string {
  if (!(err instanceof Error)) return String(err)
  const stack = err.stack ?? ''
  const head = `${err.name}: ${err.message}`
  const frames = stack.startsWith(head) ? stack.slice(head.length) : stack === '' ? '' : `\n${stack}`

  return `${err.message}${frames}`
}

/**
 * Sanity-check the config object's shape. Doesn't run zod schemas —
 * just the structural assertions any consumer would expect.
 *
 * @internal exported for testing
 */
export function validateConfigShape(
  config: unknown,
  configFile: string,
  root: string,
): asserts config is Omit<ContentConfig, 'collections'> & { collections?: ContentConfig['collections'] } {
  const where = path.relative(root, configFile)
  if (config === null || typeof config !== 'object') {
    throw new Error(
      `[@pyreon/zero-content] ${where}: defineConfig must return an object.`,
    )
  }
  // No `collections` at all (`undefined`) is a config that only sets
  // `components` / `mdxDir` (a site that renders markdown but never queries a
  // collection): it loads with no collections. Any other value that is not a
  // plain object (`null`, an array, a Map, a string) is a mistake.
  const declared = (config as { collections?: unknown }).collections
  const collections = declared === undefined ? {} : declared
  if (!isPlainObject(collections)) {
    throw new Error(
      `[@pyreon/zero-content] ${where}: defineConfig must include a "collections" map.`,
    )
  }
  for (const [name, def] of Object.entries(collections)) {
    // Any other name works (`docs-en`, `2024`, `class`, `über`, `a b`): code
    // generation mangles it into a binding and keeps the string as the key.
    // A name also becomes a file name (`search-index-<name>.json`, the
    // default `src/content/<name>` directory), so it cannot be a path.
    // oxlint-disable-next-line no-control-regex
    if (name === '.' || name === '..' || /[/\\\u0000-\u001f\u007f]/.test(name)) {
      throw new Error(
        `[Pyreon] zero-content: ${where}: collection name ${JSON.stringify(name)} cannot be used. A collection name becomes a file name, so it must contain no "/", "\\" or control characters (and not be "." or ".."). Rename it, e.g. "docs-en".`,
      )
    }
    if (def === null || typeof def !== 'object') {
      throw new Error(
        `[@pyreon/zero-content] ${where}: collection "${name}" must be a defineCollection({...}) call.`,
      )
    }
    const type = (def as { type?: unknown }).type
    if (type !== 'pages' && type !== 'data') {
      throw new Error(
        `[@pyreon/zero-content] ${where}: collection "${name}" has invalid type "${String(type)}"; expected 'pages' or 'data'.`,
      )
    }
    if (!(def as { schema?: unknown }).schema) {
      throw new Error(
        `[@pyreon/zero-content] ${where}: collection "${name}" is missing a schema.`,
      )
    }
    // PR-A audit C4 — a `components:` value must come from
    // `defineComponents({...})` or `mergeComponents(...)`. The brand
    // symbol is the runtime tell. Raw `{...}` literals would be
    // silently accepted pre-fix; now we throw with a fix hint.
    const components = (def as { components?: unknown }).components
    if (components !== undefined && !isBrandedComponentsRegistry(components)) {
      throw new Error(
        `[@pyreon/zero-content] ${where}: collection "${name}".components must be the result of \`defineComponents({...})\` or \`mergeComponents(...)\`, not a raw object literal. Wrap your map:\n\n  import { defineComponents } from '@pyreon/zero-content'\n  components: defineComponents({ ... })`,
      )
    }
  }
  // Top-level `components:` on `defineConfig({...})` carries the same
  // contract.
  const topLevel = (config as { components?: unknown }).components
  if (topLevel !== undefined && !isBrandedComponentsRegistry(topLevel)) {
    throw new Error(
      `[@pyreon/zero-content] ${where}: top-level \`components:\` must be the result of \`defineComponents({...})\` or \`mergeComponents(...)\`, not a raw object literal.`,
    )
  }
}

/**
 * A warning for a config that loaded but declares nothing (no collections,
 * no `components`, no `mdxDir`), or `null`. Not an error — a project may keep
 * the file while it has no content yet — but never silent, since every
 * `getCollection()` then finds nothing. A config that sets only `components`
 * or `mdxDir` declares what it is for, and gets no warning.
 *
 * @internal exported for the plugin + tests
 */
export function emptyConfigWarning(loaded: LoadedConfig, root: string): string | null {
  const { collections, components, mdxDir } = loaded.config
  if (Object.keys(collections).length > 0 || components !== undefined || mdxDir !== undefined) return null
  return `[Pyreon] zero-content: ${path.relative(root, loaded.configFile)} declares no collections, so getCollection() / getEntry() find nothing. Add one with defineCollection({ type: 'pages', path: 'src/content/docs', schema }), or delete the file.`
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false
  const proto = Object.getPrototypeOf(value)

  return proto === Object.prototype || proto === null
}

const CONFIG_KEYS = ['collections', 'components', 'mdxDir'] as const

/**
 * A warning naming every top-level key of the config that `ContentConfig`
 * does not have, with the nearest valid key (`collection` → `collections`),
 * or `null`. A misspelled key is otherwise ignored silently: the config loads
 * with no collections. The plugin logs it in development only.
 *
 * @internal exported for the plugin + tests
 */
export function unknownConfigKeysWarning(loaded: LoadedConfig, root: string): string | null {
  const unknown = Object.keys(loaded.config).filter((k) => !(CONFIG_KEYS as readonly string[]).includes(k))
  if (unknown.length === 0) return null
  const named = unknown.map((key) => {
    let nearest: string = CONFIG_KEYS[0]
    let best = Number.POSITIVE_INFINITY
    for (const valid of CONFIG_KEYS) {
      const d = levenshtein(key, valid, { caseInsensitive: true })
      if (d < best) {
        best = d
        nearest = valid
      }
    }

    return `"${key}" (did you mean "${nearest}"?)`
  })

  return `[Pyreon] zero-content: ${path.relative(root, loaded.configFile)} has unknown top-level key${unknown.length > 1 ? 's' : ''} ${named.join(', ')}. defineConfig reads only ${CONFIG_KEYS.join(', ')}; any other key is ignored.`
}

/** The parts of the app's resolution a config load reuses. */
export type ConfigResolveOptions = Pick<
  ResolvedConfig['resolve'],
  'alias' | 'preserveSymlinks' | 'tsconfigPaths'
>

/** Node's require cache (`Module._cache`), shared by every `createRequire`. */
const requireCache = createRequire(import.meta.url).cache

const inNodeModules = (file: string): boolean => file.split(path.sep).includes('node_modules')

/**
 * What one config load records: the files it read (so an edit to any of them
 * reloads the config) and the `.cjs` files it `require()`d.
 */
export interface ConfigLoadTracker {
  /**
   * `require()` a `.cjs` file for this load. Node runs it once per load; the
   * require-cache entries it adds outside `node_modules` (the file and what
   * it `require()`s) are recorded. The diff is taken around the synchronous
   * `require()`, so loads that overlap (another plugin instance) never
   * claim each other's files.
   */
  requireCjs(file: string): unknown
  /** Record a file this load read. */
  addDependency(file: string): void
}

/**
 * One plugin instance's config loads. Loads run one at a time, in order; a
 * load requested while another is in flight supersedes it (version counter:
 * the older result is discarded, never adopted after the newer one, and a
 * superseded load that fails resolves `null` instead of throwing). Every load
 * runs the current `.cjs` files, each once, as one object: the first time a
 * load touches a file it is evicted from Node's require cache whoever left it
 * there (`ConfigLoadTracker.requireCjs`). No state outlives a load.
 *
 * @internal exported for the plugin + tests
 */
export class ConfigLoadSession {
  private latest = 0
  private queue: Promise<unknown> = Promise.resolve()

  /**
   * Run `load` after this session's earlier loads. Resolves `{ value }`, or
   * `null` when a newer load was requested before this one finished (the
   * newer one runs next and is the one to adopt). `onDependencies` gets the
   * files the load read, also when it throws (so fixing the module the error
   * names reloads the config), but not for a superseded load.
   */
  run<T>(
    load: (tracker: ConfigLoadTracker) => Promise<T>,
    onDependencies?: (files: string[]) => void,
  ): Promise<{ value: T } | null> {
    const version = ++this.latest
    const result = this.queue.then(async () => {
      if (version !== this.latest) return null
      const required = new Set<string>()
      const dependencies = new Set<string>()
      const tracker: ConfigLoadTracker = {
        requireCjs(file) {
          // The first time THIS load touches a file, drop it (and what it
          // `require()`s outside node_modules) from Node's require cache,
          // whoever left it there: an earlier load, another plugin instance
          // (a dev-server restart, a second site), app code. Within the load
          // the file then runs once, as one object.
          if (!required.has(file)) evictFromRequireCache(file, required)
          const before = new Set(Object.keys(requireCache))
          const exported: unknown = createRequire(file)(file)
          for (const added of Object.keys(requireCache)) {
            if (!before.has(added) && !inNodeModules(added)) required.add(added)
          }
          dependencies.add(file)

          return exported
        },
        addDependency(file) {
          dependencies.add(file)
        },
      }
      try {
        const value = await load(tracker)

        return version === this.latest ? { value } : null
      } catch (err) {
        // A superseded load's failure is stale too (a broken save followed by
        // the fix): the newer load reports, this one resolves null.
        if (version !== this.latest) return null
        throw err
      } finally {
        if (version === this.latest) onDependencies?.([...new Set([...dependencies, ...required])])
      }
    })
    this.queue = result.catch(() => undefined)

    return result
  }
}

/**
 * Delete `file` and its descendants outside `node_modules` from Node's require
 * cache, except those `keep` (this load already ran them).
 */
function evictFromRequireCache(file: string, keep: ReadonlySet<string>): void {
  const entry = requireCache[file]
  if (entry === undefined) return
  delete requireCache[file]
  for (const child of entry.children) {
    if (!keep.has(child.id) && !inNodeModules(child.id)) evictFromRequireCache(child.id, keep)
  }
}

/** A tracker for a one-off load (tests, scripts): records nothing. */
const untracked: ConfigLoadTracker = {
  requireCjs: (file) => createRequire(file)(file),
  addDependency: () => {},
}

/**
 * A loader that evaluates the config through a standalone Vite module
 * runner (`runnerImport`): the BUILD's loader (no dev server exists there;
 * dev loads through the dev server's SSR environment instead, see the
 * plugin). Vite transforms the config and its relative imports and resolves
 * them like the app (extensionless, index files, `.ts` / `.tsx` / `.mts`,
 * plus the app's `alias` and `tsconfigPaths` when passed); packages are
 * loaded by Node, as Vite loads a `vite.config.ts`. Every module the runner
 * loads is recorded on `tracker`, including the one that fails.
 *
 * @internal exported for the plugin + tests
 */
export function viteRunnerLoader(
  root: string,
  resolve: Partial<ConfigResolveOptions> = {},
  tracker: ConfigLoadTracker = untracked,
): (file: string) => Promise<{ default?: unknown }> {
  return async (file) => {
    const { runnerImport } = await import('vite')
    const inline: InlineConfig = {
      root,
      logLevel: 'error',
      plugins: [configGraphPlugin(tracker)],
      resolve: {
        ...(resolve.alias !== undefined ? { alias: resolve.alias } : {}),
        ...(resolve.preserveSymlinks !== undefined ? { preserveSymlinks: resolve.preserveSymlinks } : {}),
        ...(resolve.tsconfigPaths !== undefined ? { tsconfigPaths: resolve.tsconfigPaths } : {}),
      },
    }
    tracker.addDependency(file)
    // The runner leaves packages to Vite's resolver with Node conditions. In
    // a build process that loaded `@pyreon/*` under other conditions (a
    // `bun --bun vite build`), the config's `@pyreon/zero-content` import is
    // a second module record of a package this process holds: expected for a
    // config load, so it runs inside the sentinel's silent window. (The SSG
    // prerender allows the SSR bundle's copy separately.)
    const { module } = await withSilent(() => runnerImport<{ default?: unknown }>(file, inline))

    return module
  }
}

/**
 * Serve a `.cjs` file of the config's graph as a small ES module that
 * `require()`s it. Vite transforms every RELATIVE import as an ES module, so
 * a `.cjs` file a config imports (`module.exports = …`) failed with "module
 * is not defined", where Node's own `import()` loads it. Node runs the file
 * once per config load (`ConfigLoadTracker.requireCjs`); the module
 * re-exports `module.exports` as the default export plus each key that is a
 * valid binding name as a named export, like Node's CommonJS interop. The
 * module's own bindings are chosen so no export name can collide with them.
 *
 * @internal exported for the plugin + tests
 */
export function commonJsModule(file: string, tracker: ConfigLoadTracker): string {
  const exported = tracker.requireCjs(file)
  const names =
    exported !== null && (typeof exported === 'object' || typeof exported === 'function')
      ? Object.keys(exported).filter((k) => k !== 'default' && /^[A-Za-z_$][\w$]*$/.test(k) && !RESERVED_BINDING_WORDS.has(k))
      : []
  const taken = new Set(names)
  const requireBinding = jsIdentifier('__createRequire', taken)
  const moduleBinding = jsIdentifier('__cjs', taken)
  const lines = [
    `import { createRequire as ${requireBinding} } from 'node:module'`,
    `const ${moduleBinding} = ${requireBinding}(${JSON.stringify(pathToFileURL(file).href)})(${JSON.stringify(file)})`,
    `export default ${moduleBinding}`,
  ]
  if (names.length > 0) lines.push(`export const { ${names.join(', ')} } = ${moduleBinding}`)

  return lines.join('\n')
}

/**
 * The standalone runner's plugin: records every module the runner loads on
 * `tracker` (before it can fail, so a failed load still knows its files) and
 * serves `.cjs` files through `commonJsModule`.
 */
function configGraphPlugin(tracker: ConfigLoadTracker): Plugin {
  return {
    name: 'pyreon:zero-content-config-graph',
    enforce: 'pre',
    load(id) {
      const file = id.split('?')[0]!
      if (!path.isAbsolute(file)) return null
      tracker.addDependency(file)

      return file.endsWith('.cjs') ? commonJsModule(file, tracker) : null
    },
  }
}

/**
 * Load a config file outside a dev server (tests, scripts): the Vite module
 * runner rooted at the file's directory.
 *
 * @internal exported for testing
 */
export async function defaultLoader(
  file: string,
): Promise<{ default?: unknown }> {
  return viteRunnerLoader(path.dirname(file))(file)
}
