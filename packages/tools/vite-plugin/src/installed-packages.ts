/** Where the packages of an app are installed, by Node's own rule. */
import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { readPackageJson } from './optional-peers'

export type Names = Record<string, string> | undefined

/**
 * Where `name` lives for a file in `from`, by Node's own rule: the real folder,
 * because pnpm and Bun link a package, and what it brought along is next to the
 * real one.
 */
export function packageDir(name: string, from: string): string | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate)
    if (dirname(dir) === dir) return undefined
  }
}

/** The app's `package.json`: Vite's `root` may be a folder below it, as in `root: 'src'`. */
export function appPackage(root: string): ReturnType<typeof readPackageJson> {
  for (let dir = root; ; dir = dirname(dir)) {
    const file = join(dir, 'package.json')
    if (existsSync(file)) return readPackageJson(file)
    if (dirname(dir) === dir) return undefined
  }
}

/** A package that is linked from a workspace is source, for Vite too: a pre-bundle would not see an edit. */
export const isInstalled = (dir: string): boolean => /[\\/]node_modules[\\/]/.test(dir)

/**
 * The names of all `@pyreon/*` packages that are installed for `root`. An app in a monorepo can have some of its own and
 * find the others further up, also when only a package of the workspace asks for them. This plugin and Zero keep all of
 * them out of Vite's dep optimizer, so `client-commonjs.ts` has to start from the same ones. An app without a
 * `node_modules` folder (Yarn Plug'n'Play) has the names in its `package.json` only.
 */
export function installedPyreonPackages(root: string): string[] {
  const { dependencies, devDependencies, peerDependencies } = (appPackage(resolve(root)) ?? {}) as Record<string, Names>
  const listed = Object.keys({ ...dependencies, ...devDependencies, ...peerDependencies })
  const names = new Set(listed.filter((name) => name.startsWith('@pyreon/')))
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    try {
      for (const name of readdirSync(join(dir, 'node_modules/@pyreon'))) if (!name.startsWith('.')) names.add(`@pyreon/${name}`)
    } catch {
      // Nothing is installed here, or it may not be read: a folder further up can belong to someone else.
    }
    if (dirname(dir) === dir) return [...names]
  }
}
