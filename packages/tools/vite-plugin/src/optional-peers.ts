import { readFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'

/**
 * Optional peers of `@pyreon/*` packages stay EXTERNAL in a node SSR build.
 *
 * `ssr.noExternal: [/@pyreon\//]` puts every `@pyreon/*` package through
 * Vite's pipeline, so a lazy `import('exceljs')` inside `@pyreon/document` is
 * resolved by Vite, not by Node. Vite externalizes such a dependency only when
 * it resolves from the APP root. In a consumer install that is always the case
 * (the consumer installed the peer) or the peer is absent (Vite stubs it). In
 * a workspace, or any layout where the linked package's own `node_modules`
 * holds the peer (its devDependency), Vite BUNDLES the peer's whole module
 * graph into the server: a Node-only zip library inlined into `entry-server`,
 * and the build fails outright when that graph names a module nobody
 * installed (unzipper 0.12's `require('@aws-sdk/client-s3')` behind its S3
 * helper).
 *
 * An optional peer is by contract a lazy, may-be-absent import, so it stays a
 * runtime import: present → Node loads it on first use, absent → only that
 * feature fails, exactly what an npm consumer of the package gets.
 * `@pyreon/*` peers are never externalized (one module instance per package
 * is what `noExternal` exists for). Edge targets (`noExternal: true`,
 * webworker) bundle everything by design and are left alone.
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

interface PackageJsonShape {
  name?: unknown
  peerDependenciesMeta?: unknown
}

function readPackageJson(path: string): PackageJsonShape | undefined {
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
