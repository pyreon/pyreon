/**
 * Project-dependency detection for library-scoped best-practice rules.
 *
 * Library best-practice rules (`@pyreon/query`, `@pyreon/rx`,
 * `@pyreon/form`, …) should only run when the linted project actually
 * depends on that library — a project that doesn't use `@pyreon/query`
 * must never see query rules (zero noise, zero config required). This
 * walks up from the linted file to the nearest `package.json` and
 * checks `dependencies` + `devDependencies` + `peerDependencies`.
 *
 * Results are cached per resolved `package.json` path so a full-repo
 * lint doesn't re-stat/parse the manifest once per file.
 *
 * Auto-detection is a DEFAULT, not a lock: the user can always force a
 * rule on/off via `.pyreonlintrc.json` severity regardless of deps —
 * this util only governs the rule's *implicit* activation.
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { isPackageManifest } from '@pyreon/compiler/build-output'

const caches: { clear(): void }[] = []

/** Keep what was read about projects in `cache`, until {@link _resetProjectDepsCache}. */
export function aboutProjects<C extends { clear(): void }>(cache: C): C {
  caches.push(cache)

  return cache
}

/** dir → resolved package.json path (or null if none up the tree). */
const manifestPathCache = aboutProjects(new Map<string, string | null>())

/** The fields of a `package.json` that make it importable. */
export interface Manifest {
  main?: string
  module?: string
  browser?: unknown
  exports?: unknown
  publishConfig?: { main?: string; module?: string; exports?: unknown }
}

/** package.json path → Set of every declared dependency name. */
const depsCache = aboutProjects(new Map<string, Set<string>>())

function findNearestManifest(fromDir: string): string | null {
  let dir = resolve(fromDir)
  const seen: string[] = []
  for (;;) {
    const cached = manifestPathCache.get(dir)
    if (cached !== undefined) {
      // Backfill the walked dirs with the resolved answer.
      for (const d of seen) manifestPathCache.set(d, cached)
      return cached
    }
    seen.push(dir)
    const candidate = join(dir, 'package.json')
    if (existsSync(candidate)) {
      for (const d of seen) manifestPathCache.set(d, candidate)
      return candidate
    }
    const parent = dirname(dir)
    if (parent === dir) {
      for (const d of seen) manifestPathCache.set(d, null)
      return null
    }
    dir = parent
  }
}

/**
 * The `package.json` of the package that `filePath` belongs to: the nearest one
 * that describes one ({@link isPackageManifest}).
 */
function findPackageManifest(filePath: string): string | null {
  const nearest = findNearestManifest(dirname(resolve(filePath)))
  let manifest = nearest
  while (manifest && !describesPackage(manifest)) {
    const above = findNearestManifest(dirname(dirname(manifest)))
    manifest = above === manifest ? null : above
  }

  return manifest ?? nearest
}

/** The folder of the package that `filePath` belongs to, `null` without a `package.json` above it. */
export function packageFolder(filePath: string): string | null {
  const manifest = findPackageManifest(filePath)

  return manifest && dirname(manifest)
}

/** The names under which Vite looks for its config, in its order. */
const VITE_CONFIGS = ['js', 'mjs', 'ts', 'cjs', 'mts', 'cts'].map((ext) => `vite.config.${ext}`)

/** The Vite config of the package in `folder`, `undefined` without a readable one. */
export function viteConfig(folder: string): { file: string; source: string } | undefined {
  const file = VITE_CONFIGS.map((name) => join(folder, name)).find((path) => existsSync(path))
  if (!file) return undefined
  try {
    return { file, source: readFileSync(file, 'utf8') }
  } catch {
    return undefined
  }
}

/** package.json path → does it describe a package? */
const packageManifestCache = aboutProjects(new Map<string, boolean>())

function describesPackage(manifestPath: string): boolean {
  const is = packageManifestCache.get(manifestPath) ?? isPackageManifest(manifestPath)
  packageManifestCache.set(manifestPath, is)

  return is
}

const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
]

function readDeclaredDeps(manifestPath: string): Set<string> {
  const cached = depsCache.get(manifestPath)
  if (cached) return cached
  const names = new Set<string>()
  try {
    const pkg = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<
      string,
      unknown
    >
    for (const field of DEPENDENCY_FIELDS) {
      const block = pkg[field]
      if (block && typeof block === 'object') {
        for (const name of Object.keys(block as Record<string, unknown>)) {
          names.add(name)
        }
      }
    }
    // A workspace package depends on itself implicitly (its own
    // source uses its own APIs) — treat `pkg.name` as present so the
    // library's own source is covered by its best-practice rules.
    if (typeof pkg.name === 'string') names.add(pkg.name)
  } catch {
    // Unparseable/missing manifest → treat as "no deps known"; the
    // rule simply stays inactive (safe default — never false-fire).
  }
  depsCache.set(manifestPath, names)

  return names
}

/**
 * True when the project owning `filePath` declares a dependency on
 * `pkgName` (in deps / devDeps / peerDeps / optionalDeps), or `filePath`
 * lives inside that package's own source tree. Returns `false` when no
 * manifest is found (conservative: a rule that can't prove the dep
 * stays silent rather than false-firing).
 */
export function isProjectDependency(
  filePath: string,
  pkgName: string,
): boolean {
  const manifest = findPackageManifest(filePath)
  if (!manifest) return false
  return readDeclaredDeps(manifest).has(pkgName)
}

/**
 * The `name` of the nearest `package.json` above `filePath`, or `null` when
 * none is found / unparseable. Used to scope framework-internal-convention
 * rules (e.g. the `[Pyreon]` error-prefix) to `@pyreon/*` packages so they
 * never fire in a consumer app.
 */
export function getNearestPackageName(filePath: string): string | null {
  const manifest = findPackageManifest(filePath)
  if (!manifest) return null
  try {
    const pkg = JSON.parse(readFileSync(manifest, 'utf-8')) as { name?: unknown }
    return typeof pkg.name === 'string' ? pkg.name : null
  } catch {
    return null
  }
}

/** Does a `package.json` name a file that another package can import, now or once published? */
export function hasEntryPoint(pkg: Manifest): boolean {
  return [pkg, pkg.publishConfig].some((from) => from?.main || from?.module || from?.exports) || Boolean(pkg.browser)
}

/**
 * Is `filePath` part of an application, i.e. does no other package import it? A
 * `private` workspace package with an entry point is a library: another package
 * builds it with its own bundler. `false` without a manifest.
 */
export function isApplicationFile(filePath: string): boolean {
  const manifest = findPackageManifest(filePath)
  if (!manifest) return false
  try {
    return !hasEntryPoint(JSON.parse(readFileSync(manifest, 'utf-8')) as Manifest)
  } catch {
    return false
  }
}

/** Test-only: forget everything that was read about projects. */
export function _resetProjectDepsCache(): void {
  for (const cache of caches) cache.clear()
}

/**
 * True when the package owning `filePath` is ESM (`"type": "module"`).
 *
 * Returns `false` when there is no manifest or no `type` field, which is the
 * conservative answer: Node treats a missing `type` as CommonJS, so a rule
 * gated on this stays silent rather than flagging a file where `require` is
 * legal. `.cjs` is CommonJS by EXTENSION regardless of the field, and `.mjs`
 * is ESM regardless — both beat the manifest, which is why they are decided
 * here rather than by each caller.
 */
export function isEsmFile(filePath: string): boolean {
  const p = resolve(filePath)
  if (p.endsWith('.cjs') || p.endsWith('.cts')) return false
  if (p.endsWith('.mjs') || p.endsWith('.mts')) return true
  const manifest = findNearestManifest(dirname(p))
  if (!manifest) return false

  return readModuleType(manifest) === 'module'
}

/** package.json path → its `type` field (or null when absent/unparseable). */
const moduleTypeCache = aboutProjects(new Map<string, string | null>())

function readModuleType(manifestPath: string): string | null {
  const cached = moduleTypeCache.get(manifestPath)
  if (cached !== undefined) return cached
  let type: string | null = null
  try {
    const pkg = JSON.parse(readFileSync(manifestPath, 'utf8')) as { type?: unknown }
    if (typeof pkg.type === 'string') type = pkg.type
  } catch {
    // Unparseable manifest → "not provably ESM", same conservative default.
  }
  moduleTypeCache.set(manifestPath, type)

  return type
}
