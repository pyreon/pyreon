import { realpathSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { createIdResolver, type Environment, type Rollup } from 'vite'
import { isInstalled } from './installed-packages'
import { bareSpecifierPackage } from './optional-peers'

type Resolver = ReturnType<typeof createIdResolver>
type Options = Parameters<Rollup.PluginContext['resolve']>[2]
type Context = Pick<Rollup.PluginContext, 'resolve'> & { environment?: Environment | undefined }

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

  // Vite's resolvers remember what they have looked up, also what was not there.
  const forget = (): void => {
    resolvers = new WeakMap()
  }

  /**
   * What a linked package gives: its source `file`, if it has one, and the `usual` one that Vite would take, if it is built.
   * Undefined for an installed package.
   */
  const sourceOf = async (environment: Environment, id: string, importer: string | undefined, kind: Kind) => {
    if (!(id.startsWith('#') || bareSpecifierPackage(id))) return undefined
    const { plain, source } = resolversOf(environment, kind)
    // Vite throws for a file that is not there.
    const usual = await plain(environment, id, importer).catch(() => undefined)
    if (usual && !isLinked(usual, environment)) return undefined
    const found = await source(environment, id, importer).catch(() => undefined)
    // The file may be written later, and Vite does not watch for new ones outside its root.
    if (!found && !usual) forget()

    return { file: found && found !== usual && isLinked(found, environment) ? found : undefined, usual }
  }

  return {
    async resolve(context, id, importer, options) {
      const { environment } = context
      if (environment?.mode !== 'build' || environment.config.consumer !== 'server') return undefined
      const source = await sourceOf(environment, id, importer, kindOf(options?.kind))
      if (!source?.file) return undefined

      // An import that stays outside the bundle, or that another plugin answers, is not ours.
      const skipSelf = { ...options, skipSelf: true }
      const found = await context.resolve(id, importer, skipSelf).catch(() => null)

      return found && (found.external || found.id !== source.usual) ? found : context.resolve(source.file, importer, skipSelf)
    },

    forget,
  }
}

const kindOf = (kind: string | undefined): Kind => (kind === 'require-call' ? 'require' : 'import')

/** By the real path. With `resolve.preserveSymlinks`, Vite answers with the link, which is in `node_modules` for each package. */
function isLinked(file: string, { config }: Environment): boolean {
  if (!isAbsolute(file)) return false // a module of the runtime, as `fs`
  if (!config.resolve.preserveSymlinks) return !isInstalled(file)
  try {
    return !isInstalled(realpathSync(file.split('?')[0]!))
  } catch {
    return false // An alias can name a file that is not there.
  }
}
