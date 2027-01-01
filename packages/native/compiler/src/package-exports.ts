// An export that a Pyreon package passes on from another one is that one's: `signal` of @pyreon/store is `signal` of
// @pyreon/reactivity. `package-reexports.ts` has the list.
import { PACKAGE_REEXPORTS } from './package-reexports'

export interface PackageExport {
  readonly module: string
  readonly name: string
}

/** Package entry → exported name → the export it passes on. */
const PASSED_ON: ReadonlyMap<string, ReadonlyMap<string, PackageExport>> = new Map(
  Object.entries(PACKAGE_REEXPORTS).map(([entry, homes]) => [entry, new Map(Object.entries(homes).flatMap(([module, names]) => exportsOf(module, names)))]),
)

/** `Interval h=createElement` of one line in the list. */
function exportsOf(module: string, names: string): [string, PackageExport][] {
  return names.split(' ').map((entry) => {
    const [name, declared] = entry.split('=')

    return [name!, { module, name: declared ?? name! }]
  })
}

/** The export that `name` of the package entry `module` is, by the package that declares it. */
export const declaredExport = (module: string, name: string): PackageExport => PASSED_ON.get(module)?.get(name) ?? { module, name }

/** Whether the package entry `module` passes exports of other packages on. */
export const passesPackagesOn = (module: string): boolean => PASSED_ON.has(module)

/** The package entries whose exports `module` passes on: an import of `module` can mean any of theirs. */
export const packagesBehind = (module: string): string[] => Object.keys(PACKAGE_REEXPORTS[module] ?? {})

/** `@acme/grid` for `@acme/grid/legacy`: a package owns its exports whatever subpath an app takes them from. */
export const packageRoot = (module: string): string => module.split('/').slice(0, module.startsWith('@') ? 2 : 1).join('/')
