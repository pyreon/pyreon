import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { type Argument, Visitor } from 'oxc-parser'
import { createIdResolver, type Environment, normalizePath, type Plugin, type Rollup } from 'vite'
import { isInstalled } from './installed-packages'
import { ModuleSyntax } from './module-syntax'
import { bareSpecifierPackage } from './optional-peers'
import { packageOwner, type PackageOwner } from './package-owner'
import { keepOutside, type PrebundlePlugin } from './prebundle-outside'
import { SourceMapChain, type TextEdit } from './source-map-chain'

type Resolver = ReturnType<typeof createIdResolver>
type Options = Parameters<Rollup.PluginContext['resolve']>[2]
type Context = Pick<Rollup.PluginContext, 'resolve' | 'warn'> & { environment?: Environment | undefined }

/** Vite looks up the file of a `require()`, and that of a `new URL()`, by rules of its own. */
const RULES = {
  import: {},
  require: { isRequire: true },
  url: { extensions: [], tryIndex: false, preferRelative: true },
}

type Kind = keyof typeof RULES

/** The answers that a pre-bundle of the dev server holds: a file next to it. */
interface Answers {
  /** A number that Vite hashes for the pre-bundle, or 0 for none. */
  key: number
  /** No `file` for a linked package that gave no source. */
  answers: { id: string; importer: string; kind: Kind; file?: string | undefined }[]
}

const ANSWERS = 'pyreon-linked-source.json'
/** A `define` that no code has. It carries `Answers.key` into what Vite hashes for the pre-bundle. */
const KEY = '__PYREON_LINKED_SOURCE__'

export interface LinkedSource {
  /** The answer to an import. None means that Vite resolves it as ever. */
  resolve(context: Context, id: string, importer: string | undefined, options?: Options): Promise<Rollup.ResolvedId | null | undefined>
  /** `new URL('@acme/ui/work', import.meta.url)`: Vite looks this file up without asking a plugin, so its path is written in. */
  urls(environment: Environment | undefined, syntax: ModuleSyntax): Promise<TextEdit[]>
  /** An installed package that imports a linked one reads the file that the app reads: the dev server does not bundle it ahead. */
  prebundle(environment: () => Environment | undefined): PrebundlePlugin
  /** Before the dev server takes the pre-bundle of its last start: one that holds an outdated answer is not taken. */
  checkPrebundle(environment: Environment): Promise<void>
  /** For each file that comes, changes or goes. */
  forget(): void
}

/** Finds the source of a linked package. It remembers what it has looked up until `forget`. */
function sourceLookup() {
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

  return { ownerOf, sourceOf, forget }
}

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
 * Two files under `bun` are no source, but for the Bun runtime: one with a `node` beside it, and one that the root package of
 * the build has under a name of its own (`"imports": { "#db": { "bun": … } }`), because the app is not a linked package.
 */
export function linkedSource(): LinkedSource {
  const { ownerOf, sourceOf, forget } = sourceLookup()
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
      if (!environment) return undefined
      const source = await sourceOf(environment, id, importer, kindOf(options?.kind))
      if (source?.usual && !source.found) warnOfMissing(context, source.usual)
      if (!source?.file) return undefined

      // An import that stays outside the bundle, or that another plugin answers, is not ours. What the dev server bundled
      // ahead (`optimizeDeps.include`) comes from the built files, so it is no answer.
      const skipSelf = { ...options, skipSelf: true }
      const found = await context.resolve(id, importer, skipSelf).catch(() => null)
      const ahead = environment.mode === 'dev' && found && environment.depsOptimizer?.isOptimizedDepFile(found.id)

      return found && !ahead && (found.external || found.id !== source.usual) ? found : context.resolve(source.file, importer, skipSelf)
    },

    async urls(environment, syntax) {
      // Vite leaves these URLs alone on a server.
      if (environment?.config.consumer !== 'client') return []
      const importer = withoutQuery(syntax.id)
      const edits: TextEdit[] = []
      for (const { url, start, end } of moduleUrls(syntax)) {
        const source = await sourceOf(environment, url, importer, 'url')
        if (source?.file) edits.push({ start, end, text: JSON.stringify(`./${normalizePath(relative(dirname(importer), source.file))}`) })
      }

      return edits
    },

    prebundle(environment) {
      const answers = new Map<string, Answers['answers'][number]>()
      const exported = `Object.defineProperty({ ...all }, '__esModule', { value: true })`

      return {
        ...keepOutside('pyreon-linked-source', exported, async (id, importer, importKind) => {
          const own = environment()
          if (!own || !importer || !isInstalled(importer)) return undefined
          const kind = kindOf(importKind)
          const source = await sourceOf(own, id, importer, kind)
          if (source) answers.set(`${kind} ${id} ${importer}`, { id, importer, kind, file: source.file })

          return source?.file
        }),
        generateBundle() {
          const key = Number(environment()?.config.optimizeDeps.rolldownOptions?.transform?.define?.[KEY] ?? 0)
          const source = JSON.stringify({ key, answers: [...answers.values()] } satisfies Answers)
          if (answers.size > 0 || key) this.emitFile({ type: 'asset', fileName: ANSWERS, source })
        },
      }
    },

    // Vite keeps the pre-bundle, by the lockfile and the config, and the browser keeps its files by the same hash. The name
    // of a source file is in neither of the two, so a new answer gets a new key, and the key is part of the config.
    async checkPrebundle(environment) {
      const { cacheDir, optimizeDeps } = environment.config
      const kept = join(cacheDir, environment.name === 'client' ? 'deps' : `deps_${environment.name}`, ANSWERS)
      if (!existsSync(kept)) return
      let key = Date.now()
      try {
        const last = JSON.parse(readFileSync(kept, 'utf8')) as Answers
        const sources = await Promise.all(last.answers.map(({ id, importer, kind }) => sourceOf(environment, id, importer, kind)))
        const same = sources.every((source, i) => source?.file === last.answers[i]!.file)
        if (same && typeof last.key === 'number') key = last.key
      } catch {
        // Not readable, so nobody knows what the pre-bundle holds. Vite builds it anew too when its own file there is damaged.
      }
      if (!key) return
      const options = (optimizeDeps.rolldownOptions ??= {})
      options.transform = { ...options.transform, define: { ...options.transform?.define, [KEY]: String(key) } }
    },

    forget,
  }
}

/** The same for the bundle of a web worker, which has plugins of its own. */
export function linkedSourcePlugin(linked: LinkedSource): Plugin {
  return {
    name: 'pyreon-linked-source',
    enforce: 'pre',
    resolveId(id, importer, options) {
      return linked.resolve(this, id, importer, options)
    },
    async transform(code, id) {
      if (!mayHaveModuleUrl(code)) return undefined
      const chain = new SourceMapChain(code, id)
      chain.edit(await linked.urls(this.environment, new ModuleSyntax(code, id)))

      return chain.code === code ? undefined : { code: chain.code, map: chain.map() }
    },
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

/** Whether `moduleUrls` can find something: a `new URL()` whose text starts like the name of a package. */
export const mayHaveModuleUrl = (code: string): boolean => /\bnew\s+URL\s*\([^'"`]*['"`][^./'"`]/.test(code)

/** The text of each `new URL('…', import.meta.url)`, but for the ones that `@vite-ignore` keeps as they are. */
function moduleUrls({ code, program }: ModuleSyntax): { url: string; start: number; end: number }[] {
  const urls: { url: string; start: number; end: number }[] = []
  if (!program) return urls
  new Visitor({
    NewExpression({ callee, arguments: [first, base], start }) {
      if (callee.type !== 'Identifier' || callee.name !== 'URL' || !first || !base) return
      if (code.slice(base.start, base.end) !== 'import.meta.url' || code.slice(start, first.start).includes('@vite-ignore')) return
      const url = textOf(first)
      if (url) urls.push({ url, start: first.start, end: first.end })
    },
  }).visit(program)

  return urls
}

function textOf(node: Argument): string | undefined {
  if (node.type === 'Literal') return typeof node.value === 'string' ? node.value : undefined

  return node.type === 'TemplateLiteral' && node.expressions.length === 0 ? (node.quasis[0]?.value.cooked ?? undefined) : undefined
}
