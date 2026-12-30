/** The packages that an app has: the ones it lists, the `@pyreon/*` ones it finds without that, and all that these bring along. */
import { readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { Environment } from 'vite'
import { appFolder } from './installed-packages'
import { bareSpecifierPackage } from './optional-peers'
import { dependencyNames, findInDependencies, type FoundPackage, packageDir, readPackageJson } from './project-files'

const isPyreon = (name: string): boolean => name.startsWith('@pyreon/')

/**
 * The names in each `node_modules/@pyreon` from `root` up. An app in a monorepo can have some of its own and find the others
 * further up, also when only a package of the workspace asks for them.
 */
function visiblePyreonPackages(root: string): string[] {
  const names = new Set<string>()
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    try {
      for (const name of readdirSync(join(dir, 'node_modules/@pyreon'))) if (!name.startsWith('.')) names.add(`@pyreon/${name}`)
    } catch {
      // Nothing is installed here, or it may not be read: a folder further up can belong to someone else.
    }
    if (dirname(dir) === dir) return [...names]
  }
}

/**
 * Each package of the app once, the nearest ones first, and `way`, the names that lead to it from the app (Vite's `a > b`).
 * With pnpm, and in an isolated install of Bun, that is how one is found that another package brought: there the app sees
 * only what it lists itself.
 */
export function appPackages(root: string): FoundPackage[] {
  const packages: FoundPackage[] = []
  const collect = (found: FoundPackage | null): boolean => {
    if (found && found.way.length > 0) packages.push(found)

    return false
  }
  findInDependencies(appFolder(resolve(root)), () => false, collect, visiblePyreonPackages(root))

  return packages
}

/**
 * The names of the `@pyreon/*` packages that are installed for `root`: the ones it finds itself, and those among `packages`.
 * This plugin and Zero keep them out of Vite's dep optimizer. Zero leaves out the second half, because this plugin is always
 * beside it. An app without a `node_modules` folder (Yarn Plug'n'Play) has the names in its `package.json` only.
 */
export function installedPyreonPackages(root: string, packages: readonly FoundPackage[] = []): string[] {
  const listed = dependencyNames(readPackageJson(appFolder(resolve(root))) ?? {})
  const names = [...visiblePyreonPackages(root), ...listed, ...packages.map(({ way }) => way.at(-1)!)]

  return [...new Set(names.filter(isPyreon))]
}

/** Where each `@pyreon/*` package is, the nearest copy when there are several. */
export function pyreonFolders(packages: readonly FoundPackage[]): Map<string, string> {
  const folders = new Map<string, string>()
  for (const { way, dir } of packages) {
    const name = way.at(-1)!
    if (isPyreon(name) && !folders.has(name)) folders.set(name, dir)
  }

  return folders
}

/** Whether `importer` is a file that Vite bundled ahead, or the library's own file that Vite made it from and asks for. */
function isBundledAhead(env: Environment | undefined, importer: string): boolean {
  const optimizer = env?.mode === 'dev' ? env.depsOptimizer : undefined

  return optimizer !== undefined && (optimizer.isOptimizedDepFile(importer) || optimizer.metadata.depInfoList.some(({ src }) => src === importer))
}

/**
 * The folder of the `@pyreon/*` package that `id` names, when a file that Vite bundled ahead does not find it. That file can
 * hold the code of a library that another library brought, or what two of them share. Vite looks its imports up from the
 * library that the app imports, or from its own cache folder, and with pnpm neither has to see the package.
 */
export function broughtAlong(env: Environment | undefined, id: string, importer: string, folders: ReadonlyMap<string, string>): string | undefined {
  const name = bareSpecifierPackage(id) ?? ''
  const dir = folders.get(name)

  // The name comes first: few imports have one, and each look at the bundled files goes through all of them.
  return dir && isBundledAhead(env, importer) && packageDir(name, dirname(importer)) === null ? dir : undefined
}
