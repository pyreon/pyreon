import { readFileSync } from 'node:fs'
import { dirname, extname, isAbsolute, join } from 'node:path'

/**
 * An optional peer of a `@pyreon/*` package is never BUNDLED into a node SSR
 * build just because it resolves from inside the linked package.
 *
 * `ssr.noExternal: [/@pyreon\//]` puts every `@pyreon/*` package through
 * Vite's pipeline, so a lazy `import('exceljs')` inside `@pyreon/document` is
 * resolved by Vite. Vite's own outcomes, which this rule keeps:
 *   - the peer resolves from the APP root (a consumer installed it) → external,
 *     with Vite's specifier rewrite (`pdfmake/build/vfs_fonts` → `….js` for a
 *     package without an `exports` map);
 *   - the peer is not installed → Vite's optional-peer stub, which throws on use;
 *   - the app's `noExternal` names the peer → bundled.
 * The one outcome it changes: the peer resolves only from the linked
 * package's own `node_modules` (its devDependency in a workspace, or a layout
 * that nests it there), where Vite BUNDLED its whole graph into the server: a
 * Node-only zip library inlined into `entry-server`, and a failed build when
 * that graph names a module nobody installed (unzipper 0.12's
 * `require('@aws-sdk/client-s3')` under exceljs). That case stays a runtime
 * import, specified the way Vite would specify an external.
 *
 * `@pyreon/*` peers are never touched: one module instance per package is
 * what `noExternal` exists for.
 */

/** Package name of a bare specifier (`exceljs`, `@scope/pkg/sub` → `@scope/pkg`); undefined otherwise. */
export function bareSpecifierPackage(id: string): string | undefined {
  if (id === '' || id.startsWith('.') || id.startsWith('/') || id.startsWith('\0') || id.startsWith('#')) {
    return undefined
  }
  // `node:fs`, `virtual:x`, `C:\…`, `data:…`
  if (id.includes(':')) return undefined
  const parts = id.split('/')
  if (id.startsWith('@')) return parts.length >= 2 && parts[1] ? `${parts[0]}/${parts[1]}` : undefined

  return parts[0]
}

const NONE: ReadonlySet<string> = new Set()

/**
 * The optional peer dependencies of the `@pyreon/*` package that owns
 * `importer` (nearest `package.json` with a `name`); empty for any other
 * importer. `cache` maps every directory walked to its answer; it is owned by
 * one plugin instance, so it lives as long as one build and is bounded by the
 * number of directories holding imported modules.
 */
export function pyreonOptionalPeersOf(
  importer: string,
  cache: Map<string, ReadonlySet<string>>,
): ReadonlySet<string> {
  const file = importer.split('?')[0] ?? importer
  if (!isAbsolute(file)) return NONE
  const walked: string[] = []
  let dir = dirname(file)
  let result: ReadonlySet<string> = NONE
  for (;;) {
    const known = cache.get(dir)
    if (known) {
      result = known
      break
    }
    walked.push(dir)
    const pkg = readPackageJson(join(dir, 'package.json'))
    if (pkg && typeof pkg.name === 'string') {
      result = pkg.name.startsWith('@pyreon/') ? optionalPeerNames(pkg) : NONE
      break
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  for (const d of walked) cache.set(d, result)

  return result
}

/** Whether a Vite `noExternal` value (`true`, a string, a RegExp, or a list of them) names `pkg`. */
export function noExternalMatches(noExternal: unknown, pkg: string): boolean {
  if (noExternal === true) return true
  const entries = Array.isArray(noExternal) ? noExternal : [noExternal]

  return entries.some((e) => (typeof e === 'string' ? e === pkg : e instanceof RegExp && e.test(pkg)))
}

/**
 * The specifier an external import of `id` must carry so NODE can load it —
 * Vite's own rule for an externalized deep import: into a package without an
 * `exports` map, Node's ESM loader adds no extension or `/index.js`, so
 * `pdfmake/build/vfs_fonts` (resolved to `…/pdfmake/build/vfs_fonts.js`) is
 * written as `pdfmake/build/vfs_fonts.js`. A package root import, a package
 * with `exports`, or a specifier that already names the file is left as is.
 */
export function externalSpecifier(id: string, pkgName: string, resolvedFile: string): string {
  if (id === pkgName || extname(id) === extname(resolvedFile)) return id
  if (packageHasExports(resolvedFile, pkgName)) return id
  const index = resolvedFile.indexOf(id)

  return index > -1 ? resolvedFile.slice(index) : id
}

function packageHasExports(file: string, pkgName: string): boolean {
  let dir = dirname(file)
  for (;;) {
    const pkg = readPackageJson(join(dir, 'package.json'))
    if (pkg?.name === pkgName) return pkg.exports !== undefined
    const parent = dirname(dir)
    if (parent === dir) return false
    dir = parent
  }
}

export interface PackageJsonShape {
  name?: unknown
  version?: unknown
  type?: unknown
  main?: unknown
  module?: unknown
  exports?: unknown
  imports?: unknown
  dependencies?: unknown
  devDependencies?: unknown
  optionalDependencies?: unknown
  peerDependencies?: unknown
  /** What the tools that build a native addon keep there. */
  binary?: unknown
  gypfile?: unknown
  napi?: unknown
  peerDependenciesMeta?: unknown
}

export function readPackageJson(path: string): PackageJsonShape | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as PackageJsonShape
  } catch {
    return undefined
  }
}

function optionalPeerNames(pkg: PackageJsonShape): ReadonlySet<string> {
  const meta = pkg.peerDependenciesMeta
  if (!meta || typeof meta !== 'object') return NONE
  const names = new Set<string>()
  for (const [name, value] of Object.entries(meta as Record<string, unknown>)) {
    if (name.startsWith('@pyreon/')) continue
    if (value && typeof value === 'object' && (value as { optional?: unknown }).optional === true) names.add(name)
  }

  return names.size > 0 ? names : NONE
}
