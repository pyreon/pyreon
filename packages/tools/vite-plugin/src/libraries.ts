/**
 * The installed packages that are built on a framework: on Pyreon, or on the
 * one that a compat layer stands in for.
 *
 * Vite leaves a package to Node before it asks any plugin, on a dev server and
 * in a server build. One that imports the framework then gets a copy of its own,
 * beside the one that the app has: its elements, signals and contexts are not
 * those of the app. So a server takes every such package through Vite, as it
 * does with `@pyreon/*`. A browser build has no such border.
 */
import { join, resolve } from 'node:path'
import { appPackage, type Names, packageDir } from './installed-packages'
import { type PackageJsonShape, readPackageJson } from './optional-peers'

export interface Library {
  name: string
  /** Its real folder. */
  dir: string
  /** The way to it from the app, in Vite's form `a > b`. */
  way: string
  pkg: PackageJsonShape
  isModule: boolean
}

interface Package extends Library {
  /** What asks for it. */
  usedBy: Package[]
}

const hasModule = (entry: unknown): boolean =>
  typeof entry === 'string'
    ? entry.endsWith('.mjs')
    : typeof entry === 'object' &&
      entry !== null &&
      Object.entries(entry).some(([key, value]) => key === 'import' || key === 'module' || hasModule(value))

const isModule = ({ type, module, main, exports }: PackageJsonShape): boolean =>
  type === 'module' || typeof module === 'string' || hasModule(main) || hasModule(exports)

/** What a package needs to run. A peer may be a library that brings the framework, too. */
const needs = ({ dependencies, optionalDependencies, peerDependencies }: PackageJsonShape): string[] =>
  Object.keys({ ...(dependencies as Names), ...(optionalDependencies as Names), ...(peerDependencies as Names) })

/**
 * The packages of the app in `root` that name the framework in their
 * `package.json`, and the modules that need one of these: Node would load the
 * library for them. A CommonJS package that only needs one stays with Node, as
 * Vite's dev server cannot run it.
 */
export function librariesOn(isFramework: (name: string) => boolean, root: string): Library[] {
  const packages = new Map<string, Package>()
  const onFramework = new Set<Package>()

  const visit = (names: readonly string[], from: string, by?: Package): void => {
    for (const name of names) {
      if (isFramework(name) && by) onFramework.add(by)
      if (isFramework(name) || name.startsWith('@pyreon/')) continue
      const dir = packageDir(name, from)
      const known = dir === undefined ? undefined : packages.get(dir)
      if (by) known?.usedBy.push(by)
      const pkg = dir === undefined || known ? undefined : readPackageJson(join(dir, 'package.json'))
      if (dir === undefined || !pkg) continue
      const found = { name, dir, way: by ? `${by.way} > ${name}` : name, pkg, isModule: isModule(pkg), usedBy: by ? [by] : [] }
      packages.set(dir, found)
      visit(needs(pkg), dir, found)
    }
  }
  const app = appPackage(resolve(root))
  visit([...Object.keys((app?.dependencies as Names) ?? {}), ...Object.keys((app?.devDependencies as Names) ?? {})], resolve(root))

  // The set grows while it is walked.
  for (const { usedBy } of onFramework) for (const user of usedBy) if (user.isModule) onFramework.add(user)

  return [...packages.values()].filter((found) => onFramework.has(found))
}
