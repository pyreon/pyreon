/**
 * Which folders hold build output, for every tool that walks a project. It is an
 * entry of its own (`@pyreon/compiler/build-output`): it reads files, which
 * `/fs-route-convention` must not, and it loads no `typescript`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const BUILD_OUTPUT_DIRS = new Set(['lib', 'dist', 'build'])

/** One of these fields makes a `package.json` the one of a package or of a workspace. */
const PACKAGE_FIELDS = [
  'name',
  'workspaces',
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
]

/**
 * Is the folder `name` in `dir` build output? `lib`, `dist` and `build` are
 * beside the `package.json` of a package or a `src` folder. Anywhere else, like
 * `src/lib/`, they hold the project's own code.
 *
 * `siblings` are the names in `dir`.
 *
 * @example
 * isBuildOutput('/app', 'lib', ['lib', 'package.json', 'src']) // true
 * isBuildOutput('/app/src', 'lib', ['app.tsx', 'lib', 'routes']) // false: this is src/lib
 */
export function isBuildOutput(dir: string, name: string, siblings: readonly string[]): boolean {
  return BUILD_OUTPUT_DIRS.has(name) && (siblings.includes('src') || isPackageFolder(dir, siblings))
}

/** Is `dir`, with the names `siblings` in it, the folder of a package? */
export function isPackageFolder(dir: string, siblings: readonly string[]): boolean {
  return siblings.includes('package.json') && isPackageManifest(join(dir, 'package.json'))
}

/**
 * Does this `package.json` describe a package? One with only
 * `{ "type": "module" }`, like `src/package.json`, sets how Node loads a folder.
 */
export function isPackageManifest(path: string): boolean {
  try {
    const manifest = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>

    return PACKAGE_FIELDS.some((field) => field in manifest)
  } catch {
    // An unreadable manifest is still where the package is.
    return true
  }
}
