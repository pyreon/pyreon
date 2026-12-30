/** Where the packages of an app are installed, by Node's own rule. */
import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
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

/** The folder of the app's `package.json`: Vite's `root` may be one below it, as in `root: 'src'`. */
export function appFolder(root: string): string {
  for (let dir = root; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'package.json'))) return dir
    if (dirname(dir) === dir) return root
  }
}

export const appPackage = (root: string): ReturnType<typeof readPackageJson> => readPackageJson(join(appFolder(root), 'package.json'))

/** A package that is linked from a workspace is source, for Vite too: a pre-bundle would not see an edit. */
export const isInstalled = (dir: string): boolean => /[\\/]node_modules[\\/]/.test(dir)
