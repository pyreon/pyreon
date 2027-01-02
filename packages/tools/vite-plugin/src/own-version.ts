/**
 * What a library needs beside Pyreon, in a server build.
 *
 * The library itself is part of the bundle. Vite leaves an import outside when
 * the APP has a package of that name, and Node then looks for it from the
 * bundle. That is right when the app has the version that the library finds. It
 * can have another one: npm then gives the library a folder of its own for its
 * version, which Node would not see from the bundle. So that one is bundled. One
 * that the app does not have at all, as often with pnpm, is bundled by Vite.
 *
 * A package with a native addon cannot be bundled: its code looks for the addon
 * beside its own file. The build stops and says what to install, when a library
 * on Pyreon needs it. Behind Pyreon's own packages there can be one too, such as
 * the bundler of Vite, in code that a server never runs.
 */
import { isBuiltin } from 'node:module'
import { dirname, isAbsolute, join } from 'node:path'
import { createIdResolver, type Environment, type Rollup } from 'vite'
import type { packageDir } from './installed-packages'
import type { isPyreon } from './libraries'
import type { noExternalMatches, readPackageJson } from './optional-peers'

type CanStop = Pick<Rollup.PluginContext, 'error'>

/** What the plugin gives to this file, which loads late and alone: an import of them here would cut the plugin itself in two. */
export interface Lookups {
  /** Whether a package is in the bundle because it is built on Pyreon. */
  isLibrary: (name: string) => boolean
  isPyreon: typeof isPyreon
  packageDir: typeof packageDir
  readPackageJson: typeof readPackageJson
  noExternalMatches: typeof noExternalMatches
}

export interface OwnVersions {
  /** The file for `id`, which a library imports from the package `name`, when the app has another version of it. None: Vite's answer is right. */
  fileOf(environment: Environment, name: string, id: string, importer: string): Promise<string | undefined>
  /** Stops the build for a native addon that Vite is about to read. */
  checkFile(context: CanStop, file: string): void
  /** Stops the build when a package that loads a native addon is in the finished files. */
  checkBundle(context: CanStop, bundle: Rollup.OutputBundle): void
}

/** The folder of the installed package that a file belongs to, and its name. */
function installedPackage(file: string): { dir: string; name: string } | undefined {
  const [dir, name] = /^.*[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(file) ?? []

  return dir && name ? { dir, name: name.replaceAll('\\', '/') } : undefined
}

/** With the app's own settings the answer for a package that stays outside would be its name, and not the file. */
const HOLDS_ALL = { external: [], noExternal: true as const }

/** The packages that find and load the addon of another one. */
const ADDON_LOADERS = ['bindings', 'node-gyp-build', 'node-gyp-build-optional-packages', '@mapbox/node-pre-gyp', 'prebuild-install']

/** One for each build: it remembers what it has looked up. */
export function ownVersions({ isLibrary, isPyreon, packageDir, readPackageJson, noExternalMatches }: Lookups): OwnVersions {
  const known = new Map<string, { dir: string | undefined; isInApp: boolean; isOther: boolean }>()
  /** The folder of each package that is bundled for a library, and the name of the library. */
  const bundledFor = new Map<string, string>()
  let resolver: ReturnType<typeof createIdResolver> | undefined

  const manifestIn = (dir: string) => readPackageJson(join(dir, 'package.json')) ?? {}

  function hasAddon(dir: string): boolean {
    const { binary, dependencies, gypfile, napi } = manifestIn(dir)

    return Boolean(binary || gypfile || napi) || ADDON_LOADERS.some((name) => name in ((dependencies as object | undefined) ?? {}))
  }

  /** Which `name` files in `folder` find, compared with the one that the app has. */
  const compare = (name: string, folder: string, root: string) => {
    const key = `${name}\n${folder}`
    let answer = known.get(key)
    if (!answer) {
      const dir = packageDir(name, folder)
      const app = packageDir(name, root)
      answer = { dir, isInApp: app !== undefined, isOther: !!dir && !!app && dir !== app && manifestIn(dir).version !== manifestIn(app).version }
      known.set(key, answer)
    }

    return answer
  }

  const stop = (context: CanStop, dir: string, library: string): never => {
    const { name, version } = manifestIn(dir)

    return context.error(
      `[Pyreon] "${library}" needs "${String(name)}", which has a native addon, and a server bundle cannot hold that. ` +
        `Install ${String(name)}@${String(version)} in your app: Node then loads it from there. ` +
        `If your app needs another version of it, name "${String(name)}" in \`ssr.external\` of your Vite config, and "${library}" gets the one of your app.`,
    )
  }

  return {
    async fileOf(environment, name, id, importer) {
      const { config } = environment
      const { external, noExternal } = config.resolve
      const file = importer.split('?')[0]!
      const library = installedPackage(file)
      // One of Pyreon names build tools that a server never runs, and those stay outside.
      if (!library || isPyreon(library.name) || isPyreon(name) || isBuiltin(id) || !isAbsolute(file)) return undefined
      if (external === true || external.includes(id) || external.includes(name) || noExternal === true) return undefined
      const { dir, isInApp, isOther } = compare(name, dirname(file), config.root)
      if (!dir || (isInApp && !isOther)) return undefined
      const user = bundledFor.get(library.dir) ?? (isLibrary(library.name) ? library.name : undefined)
      if (user) bundledFor.set(dir, user)

      return isOther && !noExternalMatches(noExternal, name) ? (resolver ??= createIdResolver(config, HOLDS_ALL))(environment, id, importer) : undefined
    },

    checkFile(context, file) {
      const { dir } = (file.endsWith('.node') && installedPackage(file)) || {}
      const library = dir && bundledFor.get(dir)
      if (library) stop(context, dir, library)
    },

    checkBundle(context, bundle) {
      const written = new Set<string>()
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue
        for (const [id, { renderedLength }] of Object.entries(file.modules)) {
          const dir = renderedLength > 0 ? installedPackage(id)?.dir : undefined
          if (dir) written.add(dir)
        }
      }
      for (const [dir, library] of bundledFor) if (written.has(dir) && hasAddon(dir)) stop(context, dir, library)
    },
  }
}
