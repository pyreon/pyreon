/**
 * What a library brings along stays its own in a server build.
 *
 * Vite leaves an import outside the bundle when the APP has a package of that
 * name. For a file of a library that is part of the bundle, that can be another
 * version: npm gives the library a folder of its own for the one it asks for,
 * and Node would look for the name from the bundle, not from there. Such an
 * import is bundled. One that the app has in the same version stays outside, and
 * one that the app does not have at all is bundled by Vite itself.
 */
import { isBuiltin } from 'node:module'
import { dirname, isAbsolute, join } from 'node:path'
import { createIdResolver, type Environment } from 'vite'
import { isInstalled, packageDir } from './installed-packages'
import { bareSpecifierPackage, noExternalMatches, readPackageJson } from './optional-peers'

export interface OwnVersions {
  /** The file for an import of `importer`, if the app has another version of the package. None: Vite's answer is right. */
  fileOf(environment: Environment, id: string, importer: string): Promise<string | undefined>
}

/** Not for the files of `@pyreon/*`: one of them names build tools that a server never runs, and those stay outside. */
const isOfPyreon = (file: string): boolean => /^.*[\\/]node_modules[\\/]@pyreon[\\/]/.exec(file)?.[0] === /^.*[\\/]node_modules[\\/]@?[^\\/]+[\\/]/.exec(file)?.[0]

const versionIn = (dir: string | undefined): unknown => dir && readPackageJson(join(dir, 'package.json'))?.version

/** One for each build: it remembers what it has looked up. */
export function ownVersions(): OwnVersions {
  const differs = new Map<string, boolean>()
  let resolver: ReturnType<typeof createIdResolver> | undefined

  /** Whether files in `folder` and the app have two versions of `name`. */
  const hasOther = (name: string, folder: string, root: string): boolean => {
    const key = `${name}\n${folder}`
    let known = differs.get(key)
    if (known === undefined) {
      const own = packageDir(name, folder)
      const app = packageDir(name, root)
      known = own !== undefined && app !== undefined && own !== app && versionIn(own) !== versionIn(app)
      differs.set(key, known)
    }

    return known
  }

  return {
    async fileOf(environment, id, importer) {
      const { config } = environment
      const { external, noExternal } = config.resolve
      const name = bareSpecifierPackage(id)
      const file = importer.split('?')[0]!
      if (!name || isBuiltin(id) || name.startsWith('@pyreon/') || !isAbsolute(file) || !isInstalled(file) || isOfPyreon(file)) return undefined
      if (external === true || external.includes(id) || external.includes(name) || noExternalMatches(noExternal, name)) return undefined
      if (!hasOther(name, dirname(file), config.root)) return undefined

      return (resolver ??= createIdResolver(config, {}))(environment, id, importer)
    },
  }
}
