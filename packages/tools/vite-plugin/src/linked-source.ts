import { realpathSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'
import { createIdResolver, type Environment, type Rollup } from 'vite'
import { isInstalled } from './installed-packages'
import { bareSpecifierPackage } from './optional-peers'
import { packageOwner, type PackageOwner } from './package-owner'

type Resolver = ReturnType<typeof createIdResolver>
type Options = Parameters<Rollup.PluginContext['resolve']>[2]
type Context = Pick<Rollup.PluginContext, 'resolve' | 'warn'> & { environment?: Environment | undefined }

/** Vite looks up the file of a `require()` by rules of its own. */
const RULES = {
  import: {},
  require: { isRequire: true },
}

type Kind = keyof typeof RULES

export interface LinkedSource {
  /** The answer to an import in a server bundle. None means that Vite resolves it as ever. */
  resolve(context: Context, id: string, importer: string | undefined, options?: Options): Promise<Rollup.ResolvedId | null | undefined>
  /** For each file that comes, changes or goes. */
  forget(): void
}

/**
 * A package that is linked from a workspace gives the file that it exports under `bun`, its source by convention:
 *
 *     "exports": { "bun": "./src/index.ts", "import": "./dist/index.js" }
 *
 * `bun` cannot be a condition of a whole server bundle. An installed package (its real path is in `node_modules`) keeps files
 * under it that need the Bun runtime, as `react-dom/server` does, and would give them to Node. So the bundle does not have the
 * condition, and only a linked package is asked a second time, with it. The browser has the condition, so both read one file.
 *
 * Two files under `bun` are no source, but for the Bun runtime: one with a `node` beside it, and one that the root package of
 * the build has under a name of its own (`"imports": { "#db": { "bun": … } }`), because the app is not a linked package.
 */
export function linkedSource(): LinkedSource {
  type Pair = { plain: Resolver; source: Resolver }
  let resolvers = new WeakMap<Environment, Partial<Record<Kind, Pair>>>()

  const resolversOf = (environment: Environment, kind: Kind): Pair => {
    const { config } = environment
    const known = resolvers.get(environment) ?? {}
    resolvers.set(environment, known)

    return (known[kind] ??= {
      plain: createIdResolver(config, RULES[kind]),
      source: createIdResolver(config, { ...RULES[kind], conditions: [...config.resolve.conditions, 'bun'] }),
    })
  }

  const owners = new Map<string, PackageOwner | undefined>()
  const ownerOf = (folder: string): PackageOwner | undefined => {
    if (!owners.has(folder)) owners.set(folder, packageOwner(folder))

    return owners.get(folder)
  }

  // Vite's resolvers remember what they have looked up, also what was not there.
  const forget = (): void => {
    resolvers = new WeakMap()
    owners.clear()
  }

  /**
   * What to ask for in place of a name that a package gives itself (`#db`): the other package that it leads to, or the name
   * itself, for a file of a linked package. Undefined where the package chooses by runtime, as the app always does.
   */
  const behindOwnName = ({ config }: Environment, id: string, importer: string | undefined, kind: Kind): string | undefined => {
    const owner = importer ? ownerOf(dirname(importer)) : undefined
    const name = withoutQuery(id)
    const always = [kind === 'require' ? 'require' : 'import', config.isProduction ? 'production' : 'development']
    const own = owner?.ownName(name, [...config.resolve.conditions, ...always])
    if (!own) return undefined
    if (own.target && bareSpecifierPackage(own.target)) return own.target + id.slice(name.length)

    return own.byRuntime || owner!.root === ownerOf(config.root)?.root ? undefined : id
  }

  /**
   * What a linked package gives: its source `file`, if it has one, and the `usual` one that Vite would take, if it is built.
   * Undefined for an installed package.
   */
  const sourceOf = async (environment: Environment, id: string, importer: string | undefined, kind: Kind) => {
    const name = id.startsWith('#') ? behindOwnName(environment, id, importer, kind) : id
    if (!name || !(name.startsWith('#') || bareSpecifierPackage(name))) return undefined
    const { plain, source } = resolversOf(environment, kind)
    // Vite throws for a file that is not there.
    const usual = await plain(environment, name, importer).catch(() => undefined)
    if (usual && !isLinked(usual, environment)) return undefined
    const found = await source(environment, name, importer).catch(() => undefined)
    // The file may be written later, and Vite does not watch for new ones outside its root.
    if (!found && !usual) forget()
    const isSource = found && found !== usual && isLinked(found, environment) && !ownerOf(dirname(found))?.isForBun(withoutQuery(found))

    return { file: isSource ? found : undefined, usual, found }
  }

  const named = new Set<string>()
  /** `usual` is taken because the look-up of the source found no file. */
  const warnOfMissing = (context: Context, usual: string): void => {
    const owner = ownerOf(dirname(usual))
    for (const file of owner?.missingSources() ?? []) {
      if (named.has(file)) continue
      named.add(file)
      context.warn(
        `[Pyreon] ${owner!.root}/package.json names ${file} under "bun", and there is no such file. The app gets the built file of the package instead, which can be older than its source. Correct the path under "bun", or write the file.`,
      )
    }
  }

  return {
    async resolve(context, id, importer, options) {
      const { environment } = context
      if (environment?.mode !== 'build' || environment.config.consumer !== 'server') return undefined
      const source = await sourceOf(environment, id, importer, kindOf(options?.kind))
      if (source?.usual && !source.found) warnOfMissing(context, source.usual)
      if (!source?.file) return undefined

      // An import that stays outside the bundle, or that another plugin answers, is not ours.
      const skipSelf = { ...options, skipSelf: true }
      const found = await context.resolve(id, importer, skipSelf).catch(() => null)

      return found && (found.external || found.id !== source.usual) ? found : context.resolve(source.file, importer, skipSelf)
    },

    forget,
  }
}

const withoutQuery = (file: string): string => file.split('?')[0]!

const kindOf = (kind: string | undefined): Kind => (kind === 'require-call' ? 'require' : 'import')

/** By the real path. With `resolve.preserveSymlinks`, Vite answers with the link, which is in `node_modules` for each package. */
function isLinked(file: string, { config }: Environment): boolean {
  if (!isAbsolute(file)) return false // a module of the runtime, as `fs`
  if (!config.resolve.preserveSymlinks) return !isInstalled(file)
  try {
    return !isInstalled(realpathSync(withoutQuery(file)))
  } catch {
    return false // An alias can name a file that is not there.
  }
}
