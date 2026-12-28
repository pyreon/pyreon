/**
 * What the client build wrote for a module, read from Vite's manifest: which
 * file is its chunk, which scripts and stylesheets come with it, and at which
 * address the browser asks for them. The preloads (`ssg-modulepreload.ts`), the
 * stylesheet links of a page and the performance report all read it here.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ClientStyles } from '@pyreon/server'
import type { BuildOptions, Rolldown, UserConfig } from 'vite'
import { joinBase } from './join-base'

/** A single chunk record in Vite's `build.manifest` output. */
export interface ViteManifestChunk {
  /** The emitted asset path relative to outDir, e.g. `assets/about-Bx2.js`. */
  file: string
  /** The original source key, when present (mirrors the manifest key for source entries). */
  src?: string
  isEntry?: boolean
  isDynamicEntry?: boolean
  /** STATIC imports — manifest KEYS (not files). They load with the chunk. */
  imports?: string[]
  /** DYNAMIC imports — manifest KEYS: islands, `lazy()` components, what a handler loads. They do not load with the chunk. */
  dynamicImports?: string[]
  css?: string[]
}

export type ViteManifest = Record<string, ViteManifestChunk>

/**
 * The manifest of the build that wrote `outDir`; `option` is its
 * `build.manifest`. Undefined when there is none.
 *
 * Vite names a chunk by the module that it starts from. An app can put some of
 * its pages into one chunk (`codeSplitting.groups`), which starts from none of
 * them: each page in `chunks` gets the record of the chunk that has it.
 */
export async function readClientManifest(
  outDir: string,
  option: BuildOptions['manifest'],
  chunks: ChunksByModule = new Map(),
): Promise<ViteManifest | undefined> {
  if (!option) return undefined
  try {
    const manifest = JSON.parse(await readFile(join(outDir, typeof option === 'string' ? option : '.vite/manifest.json'), 'utf-8')) as ViteManifest
    const byFile = new Map(Object.values(manifest).map((chunk) => [chunk.file, chunk]))
    for (const [module, file] of chunks) {
      const chunk = byFile.get(file)
      if (chunk) manifest[module] ??= chunk
    }

    return manifest
  } catch {
    return undefined
  }
}

const toPosix = (p: string): string => p.replace(/\\/g, '/')

/** The file of the chunk that holds a route file, by the name that Vite's manifest would give the module. */
export type ChunksByModule = ReadonlyMap<string, string>

/** What the client build wrote, by the names in its folder. */
export interface ClientOutput {
  files: ReadonlySet<string>
  /** Where it has the files of `src/routes`. Not those in its entry, which every page loads. */
  routeChunks: ChunksByModule
}

export function clientOutput(bundle: Rolldown.OutputBundle): ClientOutput {
  const chunks = new Map<string, string>()
  for (const output of Object.values(bundle)) {
    if (output.type !== 'chunk' || output.isEntry) continue
    for (const id of output.moduleIds) {
      const module = /(?:^|\/)(src\/routes\/[^?]+)$/.exec(toPosix(id))?.[1]
      if (module !== undefined) chunks.set(module, output.fileName)
    }
  }

  return { files: new Set(Object.keys(bundle)), routeChunks: chunks }
}

/**
 * Map a route component's source module path (the router record's `_hmrId`,
 * an absolute `${routesDir}/${filePath}`) to its key in the Vite manifest.
 *
 * Primary lookup: `relative(root, hmrId)` in posix form — Vite keys source
 * entries by their root-relative posix path (`src/routes/about.tsx`). Robust
 * fallbacks cover manifest-key-format variance across Vite/Rolldown versions:
 * a `src`-field match, then a longest-suffix match on the route file path.
 *
 * @returns the manifest KEY, or null when no chunk corresponds: the module is
 *   part of another chunk, as a layout is part of the routes module.
 */
export function resolveManifestKey(
  manifest: ViteManifest,
  hmrId: string,
  root: string,
  relativeFn: (from: string, to: string) => string,
): string | null {
  const rel = toPosix(relativeFn(root, hmrId))
  if (rel && !rel.startsWith('..')) {
    if (manifest[rel]) return rel
    // Some setups key with a leading `./` or a normalized variant.
    const noDot = rel.replace(/^\.\//, '')
    if (manifest[noDot]) return noDot
  }
  // Fallback 1 — a chunk whose `src` field matches the relative path.
  for (const key of Object.keys(manifest)) {
    if (manifest[key]?.src && toPosix(manifest[key]!.src!) === rel) return key
  }
  // Fallback 2 — longest-suffix match on the absolute source path. Guards
  // against key formats that retain more (or less) of the path prefix.
  const absPosix = toPosix(hmrId)
  let best: string | null = null
  for (const key of Object.keys(manifest)) {
    const kPosix = toPosix(key)
    if (absPosix.endsWith('/' + kPosix) && (!best || kPosix.length > best.length)) {
      best = key
    }
  }

  return best
}

/** The key of the client entry: the chunk of `index.html`, also when a plugin emits entries of its own. */
export function entryKeyOf(manifest: ViteManifest): string | undefined {
  return manifest['index.html']?.isEntry ? 'index.html' : Object.keys(manifest).find((key) => manifest[key]?.isEntry)
}

/**
 * The files that load with the chunks `keys`: the chunks themselves and what
 * they import STATICALLY, each file once. Never what they import on demand: a
 * preload of an island or a `lazy()` component would put exactly what the
 * author deferred back on the critical path.
 *
 * The order is the one in which Vite's client adds the files of a chunk it is
 * about to import: what a chunk imports comes before the chunk, and its own
 * stylesheets come last, so its rules win over those of the parts it uses.
 */
export function staticFiles(manifest: ViteManifest, keys: readonly string[]): { js: string[]; css: string[] } {
  const js = new Set<string>()
  const css = new Set<string>()
  const seen = new Set<string>()

  const visit = (key: string): void => {
    const chunk = manifest[key]
    if (chunk === undefined || seen.has(key)) return
    seen.add(key)
    chunk.imports?.forEach(visit)
    if (chunk.file) js.add(chunk.file)
    for (const file of chunk.css ?? []) css.add(file)
  }
  keys.forEach(visit)

  return { js: [...js], css: [...css] }
}

/**
 * The chunks a page's client STARTS from that are not in the entry's static
 * graph (#4371). Both are dynamic imports of the entry, so without a preload
 * the browser discovers them only once the entry has run:
 *
 *   - `app`: with `startClientLazy` (an entry whose dynamic imports include
 *     `virtual:zero/routes`), the routes module and zero's app client. An
 *     app page preloads their static closure.
 *   - `islands`: zero's islands runtime (`client-islands`). An islands-only
 *     page with at least one island to hydrate preloads its closure.
 *
 * Matched by module path, as the manifest keys them (`…virtual:zero/routes`,
 * `…/zero/src/client.ts`, `node_modules/@pyreon/zero/lib/client.js`,
 * `…/_chunks/client-islands-<hash>.js`). A miss only loses the hint.
 */
export function computeClientStartKeys(manifest: ViteManifest): { app: string[]; islands: string[] } {
  const entryKey = entryKeyOf(manifest)
  const dynamic = (entryKey === undefined ? undefined : manifest[entryKey]?.dynamicImports) ?? []
  // `client-islands` by its module path, or the `islands-runtime` chunk zero
  // groups it into (client-flags-plugin.ts), which the manifest keys by file.
  const islands = dynamic.filter((k) =>
    /(?:^|\/)client-islands(?:-[\w-]+)?\.[cm]?[jt]s$|(?:^|\/)_islands-runtime-[\w-]+\.js$/.test(k),
  )
  // The virtual module's key can carry a relative prefix
  // (`../../virtual:zero/routes`), depending on the build root.
  const isRoutes = (k: string): boolean => /(?:^|\/)virtual:zero\/routes$/.test(k)
  const app = dynamic.some(isRoutes)
    ? dynamic.filter((k) => isRoutes(k) || /(?:^|\/)client\.[cm]?[jt]s$/.test(k))
    : []

  return { app, islands }
}

/** The address of a file of the client build, as the browser asks for it. */
export type FileAddress = (file: string) => string

/**
 * The address that Vite writes into `index.html` for a file: Vite's
 * `experimental.renderBuiltUrl` decides, else the asset base (a path, `./` or
 * another host). A link with another address than Vite's own loads the file twice.
 */
export function fileAddress(base: string, renderBuiltUrl?: NonNullable<UserConfig['experimental']>['renderBuiltUrl']): FileAddress {
  return (file) => {
    const own = renderBuiltUrl?.(file, { type: 'asset', hostId: 'index.html', hostType: 'html', ssr: false })
    if (typeof own === 'string' && own !== '') return own

    return joinBase(typeof own === 'object' && own.relative === true ? './' : base, file)
  }
}

/**
 * The stylesheets that a page brings and `index.html` does not link yet, for
 * the server that renders the pages. `routeFiles` are the ids that the routes
 * module gives its routes (absolute paths). Undefined when the entry links
 * everything: an app without route styles, or `build.cssCodeSplit: false`.
 */
export function computeClientStyles(args: {
  manifest: ViteManifest
  routeFiles: readonly string[]
  root: string
  address: FileAddress
  /** Vite's `html.cspNonce`. */
  nonce: string | undefined
  relativeFn: (from: string, to: string) => string
}): ClientStyles | undefined {
  const { manifest, routeFiles, root, address, nonce, relativeFn } = args
  const entryKey = entryKeyOf(manifest)
  const linked = new Set(entryKey === undefined ? [] : staticFiles(manifest, [entryKey]).css)
  const stylesheets = (keys: readonly string[]): string[] => staticFiles(manifest, keys).css.filter((file) => !linked.has(file))
  const shared = stylesheets(computeClientStartKeys(manifest).app)
  for (const file of shared) linked.add(file)

  return clientStyles(
    shared.map(address),
    routeFiles.map((file) => {
      const key = resolveManifestKey(manifest, file, root, relativeFn)

      return [file, key === null ? [] : stylesheets([key]).map(address)]
    }),
    nonce,
  )
}

/** {@link ClientStyles} without what is empty, because every server answer reads it. */
export function clientStyles(
  shared: readonly string[],
  routes: readonly (readonly [file: string, stylesheets: readonly string[]])[],
  nonce: string | undefined,
): ClientStyles | undefined {
  const own = routes.filter(([, stylesheets]) => stylesheets.length > 0)
  if (shared.length === 0 && own.length === 0) return undefined

  return { shared, routes: Object.fromEntries(own), ...(nonce ? { nonce } : {}) }
}
