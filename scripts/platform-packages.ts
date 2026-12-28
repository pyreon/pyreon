/**
 * The `@pyreon/compiler-<platform>` packages, and whether npm can install them
 * at a version.
 *
 * `@pyreon/compiler` names them in its own exact version, as
 * `optionalDependencies`. Whoever installs it while one of them is missing gets
 * a lockfile without that package. It stays that way: Bun and pnpm keep the
 * JavaScript compiler, and npm stops on the lockfile with `Invalid Version`. So
 * nothing of a version is published before these packages are (`release.ts`
 * waits for them, `publish.ts` refuses without them).
 *
 * Usage: bun scripts/platform-packages.ts <version>
 * Exit:  0 all can be installed, 1 one is missing, 2 npm gave no answer
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSemver } from './release-channel'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const REGISTRY = 'https://registry.npmjs.org'
const LOOKUP_ATTEMPTS = 3
const LOOKUP_TIMEOUT_MS = 20_000

/** Read from the package that needs them, so a new platform cannot be forgotten. */
export function platformPackages(root: string = REPO_ROOT): string[] {
  const manifest = join(root, 'packages', 'core', 'compiler', 'package.json')
  const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { optionalDependencies?: Record<string, string> }
  const names = Object.keys(pkg.optionalDependencies ?? {}).filter((name) => name.startsWith('@pyreon/compiler-'))
  if (names.length === 0) throw new Error(`[Pyreon] no @pyreon/compiler-* optionalDependencies in ${manifest}`)

  return names.sort()
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

/**
 * Can npm install `pkg@version` now? Asked the way an install asks: the version
 * is in the document npm resolves from, and the file is there. "npm accepted
 * the publish" is not enough: 0.60.0 was accepted about two minutes before the
 * registry listed it. "Listed" is not enough either: the file of a listed
 * version can answer 404 for several minutes, as `@pyreon/compiler-darwin-x64`
 * 0.60.1 did. Throws when npm gives no clear answer.
 */
export async function canInstall(
  pkg: string,
  version: string,
  fetchFn: Fetch = fetch,
  signal: AbortSignal = AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
): Promise<boolean> {
  if (parseSemver(version) === null) throw new Error(`[Pyreon] not a version: ${version}`)

  const listed = await fetchFn(`${REGISTRY}/${encodeURIComponent(pkg)}`, {
    headers: { accept: 'application/vnd.npm.install-v1+json' },
    signal,
  })
  if (listed.status === 404) return false
  if (!listed.ok) throw new Error(`[Pyreon] npm answered ${listed.status} for ${pkg}`)
  const { versions } = (await listed.json()) as { versions?: Record<string, unknown> }
  if (!Object.hasOwn(versions ?? {}, version)) return false

  const file = await fetchFn(`${REGISTRY}/${pkg}/-/${pkg.split('/').pop()}-${version}.tgz`, { method: 'HEAD', signal })
  if (file.ok) return true
  if (file.status === 404) return false
  throw new Error(`[Pyreon] npm answered ${file.status} for the file of ${pkg}@${version}`)
}

/** Asks npm up to three times; throws the last error. */
export async function withRetries<T>(ask: () => Promise<T>, retryMs?: number): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await ask()
    } catch (error) {
      if (attempt === LOOKUP_ATTEMPTS) throw error
      await new Promise((resolve) => setTimeout(resolve, retryMs ?? 2000 * attempt))
    }
  }
}

/** The platform packages npm cannot install at `version`. Throws when npm gives no answer after three attempts. */
export async function missingPlatformPackages(
  version: string,
  options: { root?: string; fetch?: Fetch; retryMs?: number } = {},
): Promise<string[]> {
  const found = await Promise.all(
    platformPackages(options.root).map(async (pkg) => ({ pkg, there: await withRetries(() => canInstall(pkg, version, options.fetch), options.retryMs) })),
  )

  return found.filter(({ there }) => !there).map(({ pkg }) => pkg)
}

if (import.meta.main) {
  const version = process.argv[2]
  if (!version) {
    console.error('usage: bun scripts/platform-packages.ts <version>')
    process.exit(2)
  }
  try {
    const missing = await missingPlatformPackages(version)
    if (missing.length === 0) console.log(`npm can install every platform package of @pyreon/compiler@${version}`)
    else console.log(`npm cannot install yet, at ${version}: ${missing.join(', ')}`)
    process.exit(missing.length === 0 ? 0 : 1)
  } catch (error) {
    console.error((error as Error).message)
    process.exit(2)
  }
}
