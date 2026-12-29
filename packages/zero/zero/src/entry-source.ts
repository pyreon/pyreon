/**
 * The app's server entry: which file it is, and what it passes to
 * `createServer`, read from its source, so the build can say what the server
 * will say when it starts (`config-code.ts`). The source is not evaluated:
 * what it does not spell out is `unknown`.
 *
 * @internal
 */
import { existsSync, readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseSync } from 'oxc-parser'
import {
  type ConfigCode,
  configCode,
  consoleWarn,
  CREATE_SERVER_ONLY,
  DEFAULT_ENTRY,
  type EntryCode,
  GENERATED_ENTRY,
  ISR_HANDLER_ONLY,
  isrNames,
  judgeConfigCode,
  type MiddlewareKind,
  reportConfigCode,
  strongest,
  type Warn,
  warnMiddlewareElsewhere,
} from './config-code'
import { type DefinesByEnvironment, defineConstants } from './define-constants'
import { collectFileRouteModes } from './fs-router'
import { type PageKeeper, secondCacheProblem } from './page-cache-problem'
import type { ZeroConfig } from './types'

/** A server is made by zero, or by the package below it. */
const FROM_SERVER_PACKAGE = /^@pyreon\/(?:zero|server)(?:\/|$)/

/** The names and the package of an import that is not `import type`. It may be the statement with the syntax error. */
const SERVER_IMPORT = /(?:^|;)[^\S\n]*import\b(?!\s+type\b)([^'"`;]*)['"]@pyreon\/(zero|server)(?![\w-])/gm

/** Whether the text of a file that does not parse imports what makes a server. */
function importsFactory(source: string): boolean {
  const text = source.replace(/\/\*[^]*?\*\/|\/\/.*/g, '')

  return [...text.matchAll(SERVER_IMPORT)].some(([, names = '', from]) => {
    const [named, member] = from === 'zero' ? [/\bcreateServer\b/, /\.createServer\b/] : [/\bcreateHandler\b/, /\.createHandler\b/]

    return named.test(names) || (names.includes('*') && member.test(text))
  })
}

/**
 * Why the `.tsx` or `.js` file is not the server, or `undefined` when it is one:
 * it has a default export, and imports from a server package. One that does not
 * parse is the server when it imports `createServer` or `createHandler`: Vite
 * then stops at the error, and no server is built without what the file passes.
 */
function whyNotServer(root: string, file: string): string | undefined {
  const source = readFileSync(join(root, file), 'utf-8')
  const { errors, module } = parseSync(file, source, { sourceType: 'module' })
  // Vite cannot build it: a syntax error, or JSX or types in a .js file.
  if (errors.length > 0) return importsFactory(source) ? undefined : 'it does not parse'
  const hasDefault = module.staticExports.some(({ entries }) =>
    entries.some(({ exportName, isType }) => !isType && (exportName.kind === 'Default' || exportName.name === 'default')),
  )
  const importsServer = module.staticImports.some(({ entries, moduleRequest }) => FROM_SERVER_PACKAGE.test(moduleRequest.value) && entries.some(({ isType }) => !isType))

  return hasDefault && importsServer ? undefined : 'it does not look like a server entry'
}

const isStatic = (config: ZeroConfig): boolean => config.mode === 'ssg' || config.mode === 'spa'

/**
 * The app's own server entry, relative to `root`, for `zero dev` and the build
 * alike. `undefined`: zero generates it. `src/entry-server.ts` comes first. A
 * `.tsx` or `.js` file is the entry only when it certainly is a server: the
 * build ignored these names up to 0.59.0, and such a file may belong to another
 * setup. A second server is an error in an app with a server, because only one
 * can be it. `warn` hears about a file that is not used.
 */
export function findServerEntry(root: string, config: ZeroConfig, warn?: Warn): string | undefined {
  const others = ['src/entry-server.tsx', 'src/entry-server.js']
    .filter((file) => existsSync(join(root, file)))
    .map((file) => ({ file, reason: whyNotServer(root, file) }))
  const servers = [
    ...(existsSync(join(root, DEFAULT_ENTRY)) ? [DEFAULT_ENTRY] : []),
    ...others.filter(({ reason }) => reason === undefined).map(({ file }) => file),
  ]
  if (servers.length > 1) {
    const text = `[Pyreon] This app has ${servers.length} server entries: ${servers.join(', ')}. Only one can be the server: keep one and remove the rest.`
    if (!isStatic(config)) throw new Error(text)
    warn?.(text)
  }
  if (servers.length === 0) {
    for (const { file, reason } of others) {
      warn?.(
        `[Pyreon] ${file} is not used, because ${reason}: zero generates the server. For a server of your own, write ` +
          `\`export default createServer({ … })\` with createServer from '@pyreon/zero/server', or move the file to ${DEFAULT_ENTRY}.`,
      )
    }
  }

  return servers[0]
}

interface AstNode {
  type: string
  [key: string]: unknown
}

/** `(x)`, `x as T`, `x satisfies T`, `x!` and `<T>x`: the value is `x`. */
const WRAPPERS: ReadonlySet<string> = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
])

function unwrap(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(unwrap)
  if (!node || typeof node !== 'object') return node
  const { type, expression } = node as AstNode
  if (WRAPPERS.has(type)) return unwrap(expression)

  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, unwrap(value)]))
}

/** The statements of a module, without those wrappers. None when it does not parse. */
function statementsOf(source: string, file: string): AstNode[] {
  const { program, errors } = parseSync(file, source, { sourceType: 'module' })

  return errors.length > 0 ? [] : (unwrap(program.body) as AstNode[])
}

/** zero's own factories, as their brands say it (`shared-cache-gate.ts`). */
const KIND_OF_FACTORY: ReadonlyMap<string, 'harmless' | 'headers'> = new Map([
  ['securityHeaders', 'headers'],
  ['varyEncoding', 'harmless'],
  ['loggerMiddleware', 'harmless'],
  ['corsMiddleware', 'harmless'],
  ['compressionMiddleware', 'harmless'],
])

/**
 * zero's factories whose middleware lets every request for a page through: it
 * sets headers, reads or logs, or answers only URLs of its own. Not the same
 * question as `KIND_OF_FACTORY`: an app without its CSP is less protected, but
 * a page that is served as a file was not meant to be refused by one.
 * `middleware-factories.test.ts` fails for a new factory that is not sorted in.
 */
export const PASSES_ON: ReadonlySet<string> = new Set([
  ...KIND_OF_FACTORY.keys(),
  'cspMiddleware',
  'cacheMiddleware',
  'sessionMiddleware',
  'previewMiddleware',
  'createPreviewHandler',
  'seoMiddleware',
  'webVitalsEndpoint',
  'createActionMiddleware',
  'createApiMiddleware',
  'createOgImageMiddleware',
])

/** Their middleware does what the middleware in their arguments does. `oncePerRequest` is @pyreon/server's. */
const RUNS_ARGUMENTS: ReadonlySet<string> = new Set(['compose', 'oncePerRequest'])

/** The names a module imports from zero or @pyreon/server, by local name (`*`: all of them, as its members). Another function of the same name says nothing. */
type ZeroImports = ReadonlyMap<string, string>

function importsFromZero(body: readonly AstNode[]): ZeroImports {
  const names = new Map<string, string>()
  for (const node of body) {
    if (node.type !== 'ImportDeclaration' || !FROM_SERVER_PACKAGE.test((node.source as { value: string }).value)) continue
    for (const { type, imported, local } of node.specifiers as { type: string; imported?: { name?: string }; local: { name: string } }[]) {
      const name = type === 'ImportNamespaceSpecifier' ? '*' : imported?.name
      if (name) names.set(local.name, name)
    }
  }

  return names
}

/** The function of zero that `node` calls. */
function calledFromZero(node: AstNode | null, imports: ZeroImports): string | undefined {
  const callee = node?.type === 'CallExpression' ? (node.callee as AstNode) : undefined
  if (callee?.type === 'Identifier') return imports.get(callee.name as string)
  if (callee?.type !== 'MemberExpression' || callee.computed) return undefined
  const { object, property } = callee as unknown as Record<'object' | 'property', AstNode & { name: string }>

  return object.type === 'Identifier' && imports.get(object.name) === '*' ? property.name : undefined
}

/** Every call of zero's `factory` in the module. */
function callsOf(factory: string, node: unknown, imports: ZeroImports): AstNode[] {
  if (Array.isArray(node)) return node.flatMap((item) => callsOf(factory, item, imports))
  if (!node || typeof node !== 'object') return []
  const inside = Object.values(node).flatMap((value) => callsOf(factory, value, imports))

  return calledFromZero(node as AstNode, imports) === factory ? [node as AstNode, ...inside] : inside
}

/**
 * The properties an object literal spells out, or `undefined` when it is not
 * one. `open`: a spread or a computed key may add more, and may replace what
 * came before it.
 */
function literal(node: unknown): { props: Map<string, AstNode>; open: boolean } | undefined {
  const object = node as (AstNode & { properties?: AstNode[] }) | undefined
  if (object?.type !== 'ObjectExpression') return undefined
  const props = new Map<string, AstNode>()
  let open = false
  for (const property of object.properties ?? []) {
    const key = property.key as (AstNode & { name?: string; value?: unknown }) | undefined
    const name = key?.type === 'Identifier' ? key.name : key?.type === 'Literal' ? String(key.value) : undefined
    if (property.type === 'Property' && property.computed !== true && name !== undefined) props.set(name, property.value as AstNode)
    else {
      props.clear()
      open = true
    }
  }

  return { props, open }
}

/** Anything but a call of one of those factories may decide about a request. */
function kindOf(node: AstNode | undefined, open: boolean, imports: ZeroImports): MiddlewareKind {
  if (!node) return open ? 'unknown' : 'none'
  if (node.type !== 'ArrayExpression') return 'decides'
  const elements = node.elements as (AstNode | null)[]

  return strongest(elements.map((element) => KIND_OF_FACTORY.get(calledFromZero(element, imports) ?? '') ?? 'decides'))
}

/** Whether what is in the list depends on something its source does not say. */
const isConditional = (node: AstNode | undefined): boolean =>
  node !== undefined &&
  (node.type !== 'ArrayExpression' ||
    (node.elements as (AstNode | null)[]).some((element) => /^(?:Spread|Logical|Conditional)/.test(element?.type ?? '')))

/** The names in an options object; `unknown` when it is not spelled out. */
function namesIn(node: AstNode | undefined): readonly string[] | 'unknown' {
  const object = literal(node)

  return object && !object.open ? [...object.props.keys()] : 'unknown'
}

/** The ISR options in `createServer`'s config. One with a `mode` of its own may have no cache, or not here. */
function cacheOptionsIn(config: ReturnType<typeof literal>): readonly string[] | 'unknown' {
  if (!config || config.props.has('mode')) return 'unknown'
  const isr = config.props.get('isr')
  if (isr) return namesIn(isr)

  return config.open ? 'unknown' : []
}

/** `file` names the language: `.ts`, `.tsx` or `.js`. */
export function readEntrySource(source: string, file = DEFAULT_ENTRY): EntryCode {
  const body = statementsOf(source, file)
  const imports = importsFromZero(body)
  const [server, second] = callsOf('createServer', body, imports)
  const options = server && !second ? literal((server.arguments as AstNode[])[0]) : undefined
  if (!options) return { middleware: 'unknown', configMiddleware: 'unknown', isr: 'unknown' }

  const configNode = options.props.get('config')
  const config = configNode ? literal(configNode) : { props: new Map<string, AstNode>(), open: options.open }
  const middleware = options.props.get('middleware')

  return {
    middleware: kindOf(middleware, options.open, imports),
    configMiddleware: config && !isConditional(config.props.get('middleware')) ? kindOf(config.props.get('middleware'), config.open, imports) : 'unknown',
    isr: cacheOptionsIn(config),
    ...(isConditional(middleware) ? { conditional: true } : {}),
  }
}

/** The app-wide middleware of a server entry, as far as its source says. */
export interface EntryMiddleware {
  /** Something in it may refuse or redirect a request: anything but zero's own middleware that lets every request through. */
  mayRefuse: boolean
  /** `cspMiddleware()` is in it. */
  setsCsp: boolean
  /** There may be more: the options, the config or a list are not spelled out where `createServer` is called. */
  open: boolean
}

/** The values of the module's own `const` declarations, by name. */
function constantsIn(body: readonly AstNode[]): Map<string, AstNode> {
  const values = new Map<string, AstNode>()
  for (const statement of body) {
    const node = statement.type === 'ExportNamedDeclaration' ? (statement.declaration as AstNode | null) : statement
    if (node?.type !== 'VariableDeclaration' || node.kind !== 'const') continue
    for (const { id, init } of node.declarations as { id: AstNode & { name?: string }; init: AstNode | null }[]) {
      if (id.type === 'Identifier' && init) values.set(id.name as string, init)
    }
  }

  return values
}

export function readEntryMiddleware(source: string, file: string): EntryMiddleware {
  const body = statementsOf(source, file)
  const imports = importsFromZero(body)
  const constants = constantsIn(body)
  const servers = callsOf('createServer', body, imports)
  const called: (string | undefined)[] = []
  let open = servers.length > 1
  // A `const` can be changed after its declaration: it shows what is in it, and not that this is all.
  const follow = (node: AstNode | undefined): AstNode | undefined => {
    const value = node?.type === 'Identifier' ? constants.get(node.name as string) : undefined
    if (value) open = true

    return value ?? node
  }
  const propsOf = (node: AstNode | undefined): Map<string, AstNode> | undefined => {
    const object = literal(follow(node))
    if (!object || object.open) open = true

    return object?.props
  }
  const readElement = (node: AstNode | null): void => {
    const name = calledFromZero(node, imports)
    if (node?.type === 'SpreadElement') open = true
    else if (node && RUNS_ARGUMENTS.has(name ?? '')) (node.arguments as AstNode[]).forEach(readElement)
    // `on && securityHeaders()`: what it adds, when it adds something.
    else if (node?.type === 'LogicalExpression' && node.operator === '&&') readElement(node.right as AstNode)
    else called.push(name)
  }
  const readList = (node: AstNode | undefined): void => {
    if (!node) return
    const list = follow(node)
    if (list?.type === 'ArrayExpression') (list.elements as (AstNode | null)[]).forEach(readElement)
    else open = true
  }
  for (const server of servers) {
    const options = propsOf((server.arguments as AstNode[])[0])
    const config = options?.get('config')
    readList(options?.get('middleware'))
    if (config) readList(propsOf(config)?.get('middleware'))
  }

  return { mayRefuse: called.some((name) => !PASSES_ON.has(name ?? '')), setsCsp: called.includes('cspMiddleware'), open }
}

/** `node` without the functions in it: what runs when the module is loaded. */
function outsideFunctions(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(outsideFunctions)
  if (!node || typeof node !== 'object') return node
  if (/Function/.test((node as AstNode).type)) return null

  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, outsideFunctions(value)]))
}

/**
 * Why the server that `source` spells out will not start: a `createISRHandler`
 * around a server that keeps pages itself, also one in a `const` or in
 * `wrapServer`. What the source does not say, the server says when it starts.
 */
export function readSecondCache(source: string, file: string): string | undefined {
  const body = statementsOf(source, file)
  const imports = importsFromZero(body)
  const constants = constantsIn(body)
  const keeperOf = (node: AstNode | undefined, seen: readonly AstNode[] = []): PageKeeper | undefined => {
    if (!node || seen.includes(node)) return undefined
    const follow = (next: AstNode | undefined): PageKeeper | undefined => keeperOf(next, [...seen, node])
    if (node.type === 'Identifier') return follow(constants.get(node.name as string))
    const name = calledFromZero(node, imports)
    if (name === 'createServer' || name === 'createISRHandler') return name

    return name === 'wrapServer' ? follow((node.arguments as AstNode[])[0]) : undefined
  }
  for (const { arguments: args } of callsOf('createISRHandler', outsideFunctions(body), imports)) {
    const [inner, options] = args as AstNode[]
    const keeper = keeperOf(inner)
    if (keeper) return secondCacheProblem(keeper, [...(literal(options)?.props.keys() ?? [])])
  }

  return undefined
}

/** What the build found out about the functions in `zero({ … })`. */
export interface EntryCheck {
  /** For `__ZERO_CONFIG_CODE__`. */
  code: ConfigCode
  /** What the server has to compare when it starts, by option. */
  unknown: readonly string[]
  /** `createServer` has an ISR cache in this app. */
  cached: boolean
}

/**
 * The build's check of the functions in `zero({ … })` against the server entry
 * `file` in `root` (`undefined`: the generated one). `cached`: `createServer` has
 * an ISR cache in this app. Throws when the entry certainly lacks one; what
 * the source does not say is left to the server's start. `dev` prints instead.
 */
export function checkEntry(config: ZeroConfig, root: string, file: string | undefined, cached: boolean, dev?: Warn): EntryCheck | undefined {
  const code = configCode(config)
  if (!code) return undefined
  const entry = file === undefined ? GENERATED_ENTRY : readEntrySource(readFileSync(join(root, file), 'utf-8'), file)
  const verdict = judgeConfigCode(code, cached ? entry : { ...entry, isr: 'unknown' })
  reportConfigCode(verdict, file === undefined ? 'new file' : 'createServer', file, dev && { warn: dev, more: 'The build stops until this is done.' })
  if (verdict.elsewhere) {
    warnMiddlewareElsewhere(file, dev, entry.conditional ? ' The server does not start when this list is weaker than the one in zero({ … }).' : '')
  }
  const unused = isrNames(code.options)
  if (file === undefined && !cached && unused.length > 0) {
    const warn = dev ?? consoleWarn
    warn(`[Pyreon] isr: { ${unused.join(', ')} } in zero({ … }) does nothing, because this app has no ISR cache. Remove it, or use \`mode: 'isr'\`.`)
  }

  return { code: { ...code, ...(file === undefined ? {} : { entry: file }) }, unknown: verdict.unknown, cached }
}

/** Which of `texts` the scripts of a bundle contain. */
async function textsIn(serverDir: string, texts: readonly string[]): Promise<boolean[]> {
  const scripts = (await readdir(serverDir, { recursive: true })).filter((file) => /\.m?js$/.test(file))
  const sources = await Promise.all(scripts.map((file) => readFile(join(serverDir, file), 'utf-8')))

  return texts.map((text) => sources.some((source) => source.includes(text)))
}

/**
 * What only the server bundle in `serverDir` shows: whether the entry uses
 * `createServer` and `createISRHandler`, which compare when the server starts.
 * A handler of its own does not.
 */
export async function reportBundle({ code, unknown, cached }: EntryCheck, serverDir: string, logInfo: (text: string) => void): Promise<void> {
  const [hasServer, hasIsrHandler] = await textsIn(serverDir, [CREATE_SERVER_ONLY, ISR_HANDLER_ONLY])
  const leftOpen = (what: string): void =>
    logInfo(`[Pyreon] The build cannot tell from ${code.entry} whether ${what} of zero({ … }). The server compares when it starts, and does not start without it.`)
  if (hasServer && unknown.includes('middleware')) leftOpen('createServer gets the middleware')
  const options = isrNames(unknown).map((name) => `\`${name}\``)
  if (options.length > 0 && ((hasServer && cached) || hasIsrHandler)) leftOpen(`the ISR cache gets the ${options.join(', ')}`)
  if (hasServer || !code.options.includes('middleware')) return
  consoleWarn(
    `[Pyreon] zero({ middleware }) in vite.config.ts does not reach the server, and ${code.entry} does not use createServer from ` +
      '@pyreon/zero/server, so zero cannot tell whether your handler runs it. Check that it does, then remove it from zero({ … }).',
  )
}

/** `mode: 'ssg'` and `'spa'`: no server stands in front of static files. */
function warnStaticFiles(config: ZeroConfig, warn: Warn): void {
  if (!configCode(config)?.options.includes('middleware')) return
  warn(
    `[Pyreon] zero({ middleware }) does not run: \`mode: '${config.mode}'\` writes static files, and they are served without middleware. ` +
      "For a rule that every request has to pass, use `mode: 'ssr'` or `'isr'` and pass the middleware to createServer in src/entry-server.ts, " +
      'or set the rule where the files are hosted. Then remove it from zero({ … }).',
  )
}

/** `zero dev` says once, when it starts, what the build will say about the functions in `zero({ … })`. */
export async function warnInDev(config: ZeroConfig, root: string, file: string | undefined, warn: Warn): Promise<void> {
  if (isStatic(config)) return warnStaticFiles(config, warn)
  if (!configCode(config)) return
  // A route that cannot be read has an error of its own.
  const modes = await collectFileRouteModes(join(root, 'src', 'routes'), config._autoMode ? 'auto' : config.mode, config.routeRules).catch(() => [])
  checkEntry(config, root, file, config.mode === 'isr' || modes.some(({ mode }) => mode === 'isr'), warn)
}

/**
 * The builds that end without the SSR post-step: static files, which no server
 * stands in front of, and `vite build --ssr <entry>`, whose `createServer`
 * compares when it starts.
 */
export function checkOtherBuild(config: ZeroConfig, build: DefinesByEnvironment & { build: { ssr?: unknown } }): void {
  const code = configCode(config)
  if (!code) return
  if (build.build.ssr) {
    defineConstants(build, { __ZERO_CONFIG_CODE__: code })
  } else if (isStatic(config)) warnStaticFiles(config, consoleWarn)
}
