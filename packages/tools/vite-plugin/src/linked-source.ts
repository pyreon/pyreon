import { createIdResolver, type Environment, type Plugin, type Rollup } from 'vite'
import { _isTruthyEnv } from './env'
import { isInstalled } from './installed-packages'
import { bareSpecifierPackage } from './optional-peers'

type Resolver = ReturnType<typeof createIdResolver>
type Options = Parameters<Rollup.PluginContext['resolve']>[2]
type Context = Pick<Rollup.PluginContext, 'resolve'> & { environment?: Environment | undefined }
type Resolve = (context: Context, id: string, importer: string | undefined, options?: Options) => Promise<Rollup.ResolvedId | null | undefined>

/**
 * A package that is linked from a workspace gives the file that it exports under `bun`, its source by convention:
 *
 *     "exports": { "bun": "./src/index.ts", "import": "./dist/index.js" }
 *
 * `bun` cannot be a condition of the whole app. An installed package (its real path is in `node_modules`) keeps files under
 * it that need the Bun runtime, as `react-dom/server` does, and would give them to a browser or to Node. So no environment
 * has the condition, and only a linked package is asked a second time, with it. That holds for the browser, the dev server
 * and each server bundle alike: all of them read one and the same file.
 *
 * No answer means that Vite resolves the import as ever. With `PYREON_DISABLE_LINKED_SOURCE` set, that is every import: a check
 * of what a workspace publishes reads the built files.
 */
export function linkedSource(): Resolve {
  const resolvers = new WeakMap<Environment, { plain: Resolver; source: Resolver }>()
  const resolversOf = (environment: Environment) => {
    let found = resolvers.get(environment)
    if (!found) {
      const { config } = environment
      const conditions = [...config.resolve.conditions, 'bun']
      found = { plain: createIdResolver(config), source: createIdResolver(config, { conditions }) }
      resolvers.set(environment, found)
    }

    return found
  }

  return async (context, id, importer, options) => {
    const { environment } = context
    if (!environment || !(id.startsWith('#') || bareSpecifierPackage(id))) return undefined
    // pyreon-lint-disable-next-line pyreon/no-secret-in-shared-module -- a Vite plugin runs only in Node; this file is never bundled for a client
    if (_isTruthyEnv(process.env.PYREON_DISABLE_LINKED_SOURCE)) return undefined
    const { plain, source } = resolversOf(environment)
    // Vite throws for a file that is not there: a linked package need not be built.
    const usual = await plain(environment, id, importer).catch(() => undefined)
    if (usual && isInstalled(usual)) return undefined
    const file = await source(environment, id, importer).catch(() => undefined)
    if (!file || file === usual || isInstalled(file)) return undefined

    // An import that stays outside the bundle, or that another plugin answers, is not ours. What the dev server bundled ahead
    // (`optimizeDeps.include`) comes from the built files, so it is no answer.
    const skipSelf = { ...options, skipSelf: true }
    const found = await context.resolve(id, importer, skipSelf).catch(() => null)
    const ahead = environment.mode === 'dev' && found && environment.depsOptimizer?.isOptimizedDepFile(found.id)

    return found && !ahead && (found.external || found.id !== usual) ? found : context.resolve(file, importer, skipSelf)
  }
}

/** The same for the bundle of a web worker, which has plugins of its own. */
export function linkedSourcePlugin(): Plugin {
  const resolve = linkedSource()

  return {
    name: 'pyreon-linked-source',
    enforce: 'pre',
    resolveId(id, importer, options) {
      return resolve(this, id, importer, options)
    },
  }
}
