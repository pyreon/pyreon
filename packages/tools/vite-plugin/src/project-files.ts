/**
 * What the sources of a project, and of the packages it uses, have in them:
 * the search behind the build-time flags that leave a part of the framework
 * out of an app that does not use it. A wrong "no" would leave out something
 * the app needs, so every doubt answers `true`.
 */
import { type Dirent, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'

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
  let dir = fromDir
  for (;;) {
    const candidate = join(dir, 'node_modules', name)
    try {
      return realpathSync(candidate)
    } catch {
      // not installed here: try the parent
    }
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/**
 * Whether a package in the dependency tree that itself depends on one of
 * `providers` has a file that matches `pattern`. The providers themselves are
 * not looked at.
 */
export function dependencyMatches(root: string, providers: readonly string[], pattern: SourceMatch): boolean {
  const rootPkg = readPackageJson(root)
  if (!rootPkg) return false
  const seen = new Set<string>()
  const queue = dependencyNames(rootPkg).map((name) => ({ name, from: root }))
  while (queue.length > 0) {
    const { name, from } = queue.pop()!
    if (providers.includes(name)) continue
    const dir = packageDir(name, from)
    if (dir === null || seen.has(dir)) continue
    seen.add(dir)
    const pkg = readPackageJson(dir)
    if (!pkg) continue
    const deps = dependencyNames(pkg)
    if (!deps.some((dep) => providers.includes(dep))) continue
    if (treeMatches(dir, pattern)) return true
    for (const dep of deps) queue.push({ name: dep, from: dir })
  }

  return false
}
