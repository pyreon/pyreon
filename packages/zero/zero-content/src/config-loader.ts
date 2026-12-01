import { promises as fs } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { InlineConfig, ResolvedConfig } from 'vite'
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
    throw new Error(
      `[Pyreon] zero-content: Failed to load content config ${path.relative(root, configFile)}: ${describeLoadError(err)}\nFix the error above (or the module it names); until the config loads, every collection is empty and getCollection() / getEntry() find nothing.`,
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
  // No `collections` at all is a config that only sets `components` /
  // `mdxDir` (a site that renders markdown but never queries a collection):
  // it loads with no collections. Any other non-map value is a mistake.
  const collections = (config as { collections?: unknown }).collections ?? {}
  if (
    collections === null ||
    typeof collections !== 'object' ||
    Array.isArray(collections)
  ) {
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

/** The parts of the app's resolution a config load reuses. */
export type ConfigResolveOptions = Pick<
  ResolvedConfig['resolve'],
  'alias' | 'preserveSymlinks' | 'tsconfigPaths'
>

/**
 * A loader that evaluates the config through a Vite module runner
 * (`runnerImport`), for every load that has no dev server to use: the build,
 * and `.js` / `.mjs` configs at `configResolved`. Vite transforms the config
 * and its relative imports and resolves them like the app (extensionless,
 * index files, `.ts` / `.tsx` / `.mts`, plus the app's `alias` and
 * `tsconfigPaths` when passed); packages are loaded by Node, as Vite loads a
 * `vite.config.ts`.
 *
 * @internal exported for the plugin + tests
 */
export function viteRunnerLoader(
  root: string,
  resolve: Partial<ConfigResolveOptions> = {},
  onNodeFallback?: (message: string) => void,
): (file: string) => Promise<{ default?: unknown }> {
  return async (file) => {
    try {
      return await runnerImport(root, resolve, file)
    } catch (runnerError) {
      // A build used to load the config with Node's own `import()`. A
      // config that Node loads but the Vite runner cannot (a runner-specific
      // transform or resolution failure) keeps loading that way, with the
      // runner's error as a warning; when Node fails too, the RUNNER's error
      // is the one reported (it resolves like the app, so its message is the
      // relevant one).
      let mod: { default?: unknown }
      try {
        mod = (await import(/* @vite-ignore */ pathToFileURL(file).href)) as { default?: unknown }
      } catch {
        throw runnerError
      }
      onNodeFallback?.(
        `[Pyreon] zero-content: Vite could not load the content config ${path.relative(root, file)}, so it was loaded with Node's import() instead (imports resolve without the app's aliases or extensionless paths there). Vite's error: ${describeLoadError(runnerError)}`,
      )

      return mod
    }
  }
}

async function runnerImport(
  root: string,
  resolve: Partial<ConfigResolveOptions>,
  file: string,
): Promise<{ default?: unknown }> {
  const { runnerImport: viteRunnerImport } = await import('vite')
  const inline: InlineConfig = {
    root,
    logLevel: 'error',
    resolve: {
      ...(resolve.alias !== undefined ? { alias: resolve.alias } : {}),
      ...(resolve.preserveSymlinks !== undefined ? { preserveSymlinks: resolve.preserveSymlinks } : {}),
      ...(resolve.tsconfigPaths !== undefined ? { tsconfigPaths: resolve.tsconfigPaths } : {}),
    },
  }
  const { module } = await viteRunnerImport<{ default?: unknown }>(file, inline)

  return module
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
