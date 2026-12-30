/**
 * The packages of an app that are built on a framework: on Pyreon, or on the
 * one that a compat layer stands in for.
 *
 * Vite leaves a package to Node before it asks any plugin, on a dev server and
 * in a server build. One that imports the framework then gets a copy of its own,
 * beside the one that the app has: its elements, signals and contexts are not
 * those of the app. So a server takes every such package through Vite, as it
 * does with `@pyreon/*`. A browser build has no such border.
 */
import type { PackageJsonShape } from './optional-peers'
import type { FoundPackage } from './project-files'

export const isPyreon = (name: string): boolean => name.startsWith('@pyreon/')

export const nameOf = ({ way }: FoundPackage): string => way.at(-1)!

const hasModule = (entry: unknown): boolean =>
  typeof entry === 'string'
    ? entry.endsWith('.mjs')
    : typeof entry === 'object' &&
      entry !== null &&
      Object.entries(entry).some(([key, value]) => key === 'import' || key === 'module' || hasModule(value))

/** Whether a package has an ES module to import. */
export const isModule = ({ type, module, main, exports }: PackageJsonShape): boolean =>
  type === 'module' || typeof module === 'string' || hasModule(main) || hasModule(exports)

/**
 * Those of `packages` that name the framework in their `package.json`, and the
 * modules that need one of these: Node would load the library for them. A
 * CommonJS package that only needs one stays with Node, because Vite's dev
 * server cannot run it, and so does what only such a package brings along.
 */
export function librariesOn(isFramework: (name: string) => boolean, packages: readonly FoundPackage[]): FoundPackage[] {
  const libraries = new Set<FoundPackage>()
  const names = new Set<string>()
  const isOne = (found: FoundPackage): boolean =>
    found.names.some(isFramework) || (isModule(found.pkg) && found.names.some((name) => names.has(name)))
  let left = packages.filter((found) => !isFramework(nameOf(found)) && !isPyreon(nameOf(found)))
  // Each round can find what needs a library of the round before.
  for (let found = left.filter(isOne); found.length > 0; found = left.filter(isOne)) {
    for (const library of found) {
      libraries.add(library)
      names.add(nameOf(library))
    }
    left = left.filter((other) => !libraries.has(other))
  }

  // What Vite runs, and so what it asks for. The set grows while it is walked.
  const runs = packages.filter((found) => isFramework(nameOf(found)) || libraries.has(found))
  const asked = new Set(packages.filter(({ way }) => way.length === 1).map(nameOf))
  for (const name of asked) for (const found of runs) if (nameOf(found) === name) for (const next of found.names) asked.add(next)

  return [...libraries].filter((library) => asked.has(nameOf(library)))
}
