/**
 * What the sources of a project, and of the packages it uses, have in them:
 * the search behind the build-time flags that leave a part of the framework
 * out of an app that does not use it. A wrong "no" would leave out something
 * the app needs, so every doubt answers `true`.
 */
import { type Dirent, existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { isInstalled } from './installed-packages'

/** What a source file is asked: a pattern, or a function that gets its text, its name and its path. */
export type SourceMatch = RegExp | ((source: string, file: string, path: string) => boolean)

/** Takes note of what a search could not look into: the path of the file or folder, and the reason. */
export type Doubt = (path: string, why: string) => void

/** A `Doubt` that adds each to `texts`, as the build log names it. */
export const noteDoubts =
  (root: string, texts: string[]): Doubt =>
  (path, why) => {
    const way = relative(root, path)
    // An installed package has its real path, also when `root` goes through a link (`/tmp` on a Mac).
    const inProject = way.startsWith('..') ? relative(realpathSync(root), path) : way
    texts.push(`${inProject.replaceAll('\\', '/') || 'the folder of the app'} ${why}`)
  }

/**
 * True when a source file under `dir` (a test is none) matches. Every doubt
 * answers `true`, or goes to `doubt`: then the search goes on, and only a match
 * answers `true`. `skip`: directories not looked into.
 */
export function treeMatches(dir: string, pattern: SourceMatch, skip: readonly string[] = [], doubt?: Doubt): boolean {
  const matches = typeof pattern === 'function' ? pattern : (source: string): boolean => pattern.test(source)
  const unsure = (path: string, why: string): boolean => {
    doubt?.(path, why)

    return doubt === undefined
  }
  const stack = [dir]
  while (stack.length > 0) {
    const current = stack.pop()!
    let entries: Dirent[] = []
    try {
      entries = readdirSync(current, { withFileTypes: true })
    } catch (err) {
      if (current === dir && (err as NodeJS.ErrnoException).code === 'ENOENT') return false
      if (unsure(current, 'cannot be read')) return true
    }
    for (const entry of entries) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && !entry.name.startsWith('.') && !skip.includes(full)) stack.push(full)
      } else if (entry.isSymbolicLink()) {
        if (!entry.name.endsWith('.md') && unsure(full, 'is a link, and the search does not follow links')) return true
      } else if (/(?<!\.(?:test|spec))\.[mc]?[jt]sx?$/.test(entry.name)) {
        try {
          if (matches(readFileSync(full, 'utf-8'), entry.name, full)) return true
        } catch {
          if (unsure(full, 'cannot be read')) return true
        }
      }
    }
  }

  return false
}

export interface PackageJson {
  type?: string
  main?: unknown
  module?: unknown
  exports?: unknown
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
}

export function readPackageJson(dir: string): PackageJson | null {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8')) as PackageJson
  } catch {
    return null
  }
}

export function dependencyNames(pkg: PackageJson): string[] {
  return [
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
    ...Object.keys(pkg.peerDependencies ?? {}),
    ...Object.keys(pkg.optionalDependencies ?? {}),
  ]
}

/** The installed directory of `name` as seen from `fromDir` (node resolution), or null. */
export function packageDir(name: string, fromDir: string): string | null {
  for (let dir = fromDir; ; dir = dirname(dir)) {
    // Most folders do not have it, and `realpathSync` alone would throw for each of them: a walk asks thousands of times.
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(candidate)) return realpathSync(candidate)
    if (dirname(dir) === dir) return null
  }
}

/** A package of the tree: the names that lead to it from the root, its real folder, its package.json, and the names of the packages its sources may use. */
export interface FoundPackage {
  way: readonly string[]
  dir: string
  pkg: PackageJson
  names: string[]
}

/**
 * Whether `matches` says yes to a package that `root` uses, at any depth:
 * `root` itself first, then each installed copy once, the nearest ones first. A
 * package is followed whatever it depends on: one that knows nothing of Pyreon
 * may bring one that does. `isKnown`: names that are not looked at and not
 * followed. `null` stands for one that has no readable package.json, or that is
 * not installed where its user needs it: `dir` is then the folder of that user,
 * and `missing` the name. `unlisted`: names that `root` uses without listing
 * them.
 *
 * `devDependencies` count for `root` and for a package of the workspace, whose
 * sources may use them. Those of an installed package are not installed.
 */
export function findInDependencies(
  root: string,
  isKnown: (name: string) => boolean,
  matches: (found: FoundPackage | null, dir: string, missing?: string) => boolean,
  unlisted: readonly string[] = [],
): boolean {
  const seen = new Set<string>()
  const queue: { dir: string; way: readonly string[] }[] = [{ dir: root, way: [] }]
  for (const { dir, way } of queue) {
    const pkg = readPackageJson(dir)
    const names = pkg ? dependencyNames(dir === root || !isInstalled(dir) ? pkg : { ...pkg, devDependencies: {} }) : []
    if (matches(pkg && { way, dir, pkg, names }, dir)) return true
    for (const name of way.length === 0 ? [...names, ...unlisted] : names) {
      if (isKnown(name)) continue
      const next = packageDir(name, dir)
      if (next === null) {
        if (pkg?.dependencies?.[name] !== undefined && pkg.optionalDependencies?.[name] === undefined && matches(null, dir, name)) return true
      } else if (!seen.has(next)) {
        seen.add(next)
        queue.push({ dir: next, way: [...way, name] })
      }
    }
  }

  return false
}

/**
 * Whether a package in the dependency tree of `root`, at any depth, that itself
 * depends on one of `providers` has a file that matches `pattern`. The
 * providers themselves are not looked at, and a package that is not installed
 * or not readable is no match. `doubt`: as in `treeMatches`.
 */
export function dependencyMatches(root: string, providers: readonly string[], pattern: SourceMatch, doubt?: Doubt): boolean {
  const isProvider = (name: string): boolean => providers.includes(name)

  return findInDependencies(root, isProvider, (found) => found !== null && found.dir !== root && dependencyNames(found.pkg).some(isProvider) && treeMatches(found.dir, pattern, [], doubt))
}
