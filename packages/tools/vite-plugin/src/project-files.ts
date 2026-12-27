/**
 * What the sources of a project, and of the packages it uses, have in them:
 * the search behind the build-time flags that leave a part of the framework
 * out of an app that does not use it. A wrong "no" would leave out something
 * the app needs, so every doubt answers `true`.
 */
import { type Dirent, existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isInstalled } from './installed-packages'

/** What a source file is asked: a pattern, or a function that gets its text and its name. */
export type SourceMatch = RegExp | ((source: string, file: string) => boolean)

/** True when a source file under `dir` (a test is none) matches. Every doubt answers `true`. `skip`: directories not looked into. */
export function treeMatches(dir: string, pattern: SourceMatch, skip: readonly string[] = []): boolean {
  const matches = typeof pattern === 'function' ? pattern : (source: string): boolean => pattern.test(source)
  const stack = [dir]
  try {
    while (stack.length > 0) {
      const current = stack.pop()!
      let entries: Dirent[]
      try {
        entries = readdirSync(current, { withFileTypes: true })
      } catch (err) {
        if (current === dir && (err as NodeJS.ErrnoException).code === 'ENOENT') return false
        throw err
      }
      for (const entry of entries) {
        const full = join(current, entry.name)
        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules' && !entry.name.startsWith('.') && !skip.includes(full)) stack.push(full)
        } else if (entry.isSymbolicLink()) {
          if (!entry.name.endsWith('.md')) return true
        } else if (/(?<!\.(?:test|spec))\.[mc]?[jt]sx?$/.test(entry.name) && matches(readFileSync(full, 'utf-8'), entry.name)) return true
      }
    }
  } catch {
    return true
  }

  return false
}

export interface PackageJson {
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

/** A package of the tree: its real folder, its package.json, and the names of the packages its sources may use. */
export interface FoundPackage {
  dir: string
  pkg: PackageJson
  names: string[]
}

/**
 * Whether `matches` says yes to a package that `root` uses, at any depth:
 * `root` itself first, then each installed copy once. A package is followed
 * whatever it depends on: one that knows nothing of Pyreon may bring one that
 * does. `isKnown`: names that are not looked at and not followed. `null` stands
 * for one that has no readable package.json, or that is not installed where its
 * user needs it.
 *
 * `devDependencies` count for `root` and for a package of the workspace, whose
 * sources may use them. Those of an installed package are not installed.
 */
export function findInDependencies(root: string, isKnown: (name: string) => boolean, matches: (found: FoundPackage | null) => boolean): boolean {
  const seen = new Set<string>()
  const queue = [root]
  while (queue.length > 0) {
    const dir = queue.pop()!
    const pkg = readPackageJson(dir)
    const names = pkg ? dependencyNames(dir === root || !isInstalled(dir) ? pkg : { ...pkg, devDependencies: {} }) : []
    if (matches(pkg && { dir, pkg, names })) return true
    if (pkg === null) continue
    for (const name of names) {
      if (isKnown(name)) continue
      const next = packageDir(name, dir)
      if (next === null) {
        if (pkg.dependencies?.[name] !== undefined && pkg.optionalDependencies?.[name] === undefined && matches(null)) return true
      } else if (!seen.has(next)) {
        seen.add(next)
        queue.push(next)
      }
    }
  }

  return false
}

/**
 * Whether a package in the dependency tree of `root`, at any depth, that itself
 * depends on one of `providers` has a file that matches `pattern`. The
 * providers themselves are not looked at, and a package that is not installed
 * or not readable is no match.
 */
export function dependencyMatches(root: string, providers: readonly string[], pattern: SourceMatch): boolean {
  const isProvider = (name: string): boolean => providers.includes(name)

  return findInDependencies(root, isProvider, (found) => found !== null && found.dir !== root && dependencyNames(found.pkg).some(isProvider) && treeMatches(found.dir, pattern))
}
