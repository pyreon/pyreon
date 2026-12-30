// One source file of an app as the route search reads it: what it declares, imports, assigns to objects and hands to
// them, and what its imports are in the app's other files. `route-value.ts` says what an expression stands for, and
// `route-reach.ts` which code a route's function can run.

import type { ImportResolution } from './module-index'
import { declarationsAround, declarationsOf, declaredIn, isFunctionNode, namesBoundBy, scopesOf, walkFree, type Declared, type NameScope } from './request-scope'
import { parseModule } from './module-language'
import { writtenLocation } from './source-trace'

export type AnyNode = Parameters<typeof walkFree>[0]

export interface ImportedName {
  readonly module: string
  /** The exported name; `*` for the whole module, `a.b` for a member of an export. */
  readonly name: string
}

/** One source file: what its top level declares and imports. */
export interface RouteSource {
  readonly path: string | undefined
  readonly source: string
  readonly program: AnyNode
  readonly declared: ReadonlyMap<string, AnyNode>
  readonly imported: ReadonlyMap<string, ImportedName>
  readonly resolution: ImportResolution | undefined
  /** The answers already given. */
  readonly homes: Map<ImportedName, ExportHome>
  readonly values: Map<AnyNode, readonly Known[] | undefined>
  readonly scopes: readonly NameScope[] | undefined
  given?: ReadonlyMap<string, readonly Given[]>
  facts?: SourceFacts
}

/** A value a variable gets after its declaration, and the pattern or the name it is written to. */
export interface Given {
  readonly target: AnyNode
  readonly value: AnyNode
  /** A loop hands out what `value` holds, one by one. */
  readonly each: boolean
}

export interface Reached {
  readonly node: AnyNode
  readonly file: RouteSource
}

/** What the author wrote for `node`: the compiler renames some of the names it reads. */
export const textOf = ({ node, file }: Reached): string => file.source.slice(node.start ?? 0, node.end ?? 0)

/**
 * What an expression is: the node of a function, a class, an object, an array or a module, or what was `made` from one.
 * `package`: a value a package or the platform made, by the expression `node`. `instance`: `new` of the class `node`.
 * `hook`: what `defineStore(…)` returns, and `store`: what calling that returns.
 */
export interface Known extends Reached {
  readonly made?: 'package' | 'instance' | 'hook' | 'store'
  /** The package export it is. */
  readonly from?: ImportedName
  /** The calls that answered with it, or with what it was read from. */
  readonly origin?: Origin
}

/** A call that a value came out of, and those that the call's function and the answer came out of. */
export interface Origin {
  readonly call?: Reached
  readonly of: readonly Origin[]
}

export const list = (v: unknown): AnyNode[] => (Array.isArray(v) ? (v as AnyNode[]) : [])

export function routeSource(path: string | undefined, source: string, program: AnyNode, resolution: ImportResolution | undefined): RouteSource {
  const imported = new Map<string, ImportedName>()
  for (const st of list(program.body)) {
    if (st.type !== 'ImportDeclaration') continue
    const module = (st.source as { value: string }).value
    for (const sp of list(st.specifiers)) {
      const from = sp.imported as { name?: string; value?: string } | undefined
      const name = sp.type === 'ImportDefaultSpecifier' ? 'default' : sp.type === 'ImportNamespaceSpecifier' ? '*' : (from?.name ?? from?.value ?? '')
      imported.set((sp.local as { name: string }).name, { module, name })
    }
  }

  return { path, source, program, declared: declarationsOf(list(program.body)), imported, resolution, homes: new Map(), values: new Map(), scopes: scopesOf(program) }
}

/** The value inside parentheses, `await`, `as T` and an optional chain. */
export function plainValue(node: AnyNode | null | undefined): AnyNode | undefined {
  let at = node ?? undefined
  while (at !== undefined && /^(?:ParenthesizedExpression|ChainExpression|AwaitExpression|TS\w+)$/.test(at.type)) at = (at.expression ?? at.argument ?? undefined) as AnyNode | undefined

  return at
}

/** The property a member access names, dotted or as a text (`r['beforeEach']`); undefined for any other key. */
export function readName(node: AnyNode): string | undefined {
  const property = node.property as AnyNode
  if (node.computed !== true) return property.name as string
  if (property.type === 'Literal') return String(property.value)
  if (property.type !== 'TemplateLiteral' || list(property.expressions).length > 0) return undefined

  return (list(property.quasis)[0]?.value as { cooked?: string } | undefined)?.cooked
}

/** The name a property, a method or a class field is held under; undefined for a key only known at run time. */
export function keyName(node: AnyNode): string | undefined {
  const key = node.key as AnyNode

  return node.computed === true || key.type === 'Literal' ? readName({ type: 'MemberExpression', computed: true, property: key }) : (key.name as string | undefined)
}

/** What `fn` returns, its nested functions left out. */
export function returnedBy(fn: AnyNode): AnyNode[] {
  const body = fn.body as AnyNode | null
  if (body == null) return []
  if (body.type !== 'BlockStatement') return [body]
  const out: AnyNode[] = []
  walkFree(body, () => {}, (node) => {
    if (node.type === 'ReturnStatement' && node.argument != null) out.push(node.argument as AnyNode)

    return !isFunctionNode(node)
  })

  return out
}

/** The parts of an expression that are its value: `a ? b : c`, `a || b`, `(a, b)`, `a = b`. */
export function resultsOf(node: AnyNode): readonly AnyNode[] | undefined {
  switch (node.type) {
    case 'ConditionalExpression':
      return [node.consequent as AnyNode, node.alternate as AnyNode]
    case 'LogicalExpression':
      return [node.left as AnyNode, node.right as AnyNode]
    case 'SequenceExpression':
      return list(node.expressions).slice(-1)
    case 'AssignmentExpression':
      return [node.right as AnyNode]
    default:
      return undefined
  }
}

/** Where a name is declared as `node` reads it; undefined for one no scope of the file declares (an import, a global). */
export function declaredAt(name: string, node: AnyNode, file: RouteSource): Declared | undefined {
  const own = file.scopes === undefined || node.start === undefined ? declarationsAround(file.program, node).get(name) : declaredIn(file.scopes, name, node)
  const top = file.declared.get(name)

  return own ?? (top === undefined ? undefined : { node: top, parameter: false })
}

/** Everything the file gives a variable called `name` after its declaration: assigned to it, or handed out by a loop. */
export function givenLater(name: string, file: RouteSource): readonly Given[] {
  file.given ??= allGiven(file.program)

  return file.given.get(name) ?? []
}

function allGiven(program: AnyNode): Map<string, Given[]> {
  const out = new Map<string, Given[]>()
  const give = (target: AnyNode, value: AnyNode, each: boolean): void => {
    for (const name of namesBoundBy(target)) out.set(name, [...(out.get(name) ?? []), { target, value, each }])
  }
  const visit = (node: AnyNode): boolean => {
    if (node.type === 'AssignmentExpression') give(node.left as AnyNode, node.right as AnyNode, false)
    if (node.type === 'ForOfStatement') {
      const left = node.left as AnyNode
      for (const target of left.type === 'VariableDeclaration' ? list(left.declarations).map((d) => d.id as AnyNode) : [left]) give(target, node.right as AnyNode, true)
    }

    return true
  }
  for (const st of list(program.body)) walkFree(st, () => {}, visit)

  return out
}

/** The app's declaration an import binds, or the package exports it can stand for. */
export interface ExportHome {
  /** `name`: what the declaration calls it; a pattern declares several names. */
  readonly home?: Reached & { readonly name: string }
  readonly packages: readonly ImportedName[]
  /** Why the app's file that it comes from cannot be read. */
  readonly unread?: string
}

/** Files that hold no code of the app: a bundler gives their content or their address, or makes a module of them. */
export const HOLDS_DATA = /\?|\.(?:json5?|mdx?|css|s[ac]ss|less|styl|svg|png|jpe?g|gif|webp|avif|ico|bmp|woff2?|[ot]tf|eot|mp[34]|webm|ogg|wav|pdf|txt|html|csv|ya?ml|toml|wasm)(?:#|$)/i

const unread = (why: string): ExportHome => ({ packages: [], unread: why })

/** What `from`, imported by `file`, is: followed through the app's own re-exports to its declaration or to a package. */
export function exportHome(from: ImportedName, file: RouteSource): ExportHome {
  let home = file.homes.get(from)
  if (home === undefined) file.homes.set(from, (home = homeOf(from, file)))

  return home
}

function homeOf(from: ImportedName, { resolution, path }: RouteSource): ExportHome {
  if (resolution !== undefined && path !== undefined) return exportNamed(from, path, resolution, 0)

  return /^\.{0,2}\//.test(from.module) && !HOLDS_DATA.test(from.module) ? unread(`'${from.module}' is another file, and this one is compiled alone`) : { packages: [from] }
}

/** What `from`, as the module at `path` writes it, is: of a file of the app, or of a package. */
function exportNamed(from: ImportedName, path: string, resolution: ImportResolution, depth: number): ExportHome {
  if (HOLDS_DATA.test(from.module)) return { packages: [from] }
  const module = pathOf(from.module, path, resolution)
  if (module !== undefined) return exportFrom(module, from.name, resolution, depth)

  return isMissing(from.module, path, resolution) ? notFound(from.module) : { packages: [from] }
}

const notFound = (module: string): ExportHome => unread(`'${module}' was not found (a path alias has to be in the \`paths\` of tsconfig.json)`)

/** The file of the app that `module` names in the one at `path`; looked up once per build. */
const pathOf = (module: string, path: string, { index }: ImportResolution): string | undefined => index.memo(`route-module\0${path}\0${module}`, () => index.resolve(path, module)?.path)

/** Whether `module` names a file of the app that is not there. */
const isMissing = (module: string, path: string, resolution: ImportResolution): boolean =>
  !HOLDS_DATA.test(module) && pathOf(module, path, resolution) === undefined && resolution.index.isAppImport(path, module)

const wholeModule = (file: RouteSource): ExportHome => ({ home: { node: file.program, file, name: '*' }, packages: [] })

/** What the module of the app at `path` exports as `name` (`*`: the module). */
function exportFrom(path: string, name: string, resolution: ImportResolution, depth: number): ExportHome {
  const { index, view } = resolution
  const whole = sourceAt(path, resolution)
  if (whole === undefined || depth > 8) return unread(`'${path}' cannot be read`)
  if (name === '*') return wholeModule(whole)
  const found = index.resolveExport(path, name, view)
  const at = 'reason' in found ? found.declaredAt : found
  if (at !== undefined) return declarationIn(sourceAt(at.path, resolution), at.name)
  const { reason, standsFor } = found as Extract<typeof found, { reason: string }>
  if (standsFor === undefined) {
    const all = list(whole.program.body).flatMap((st) => (st.type === 'ExportAllDeclaration' ? [(st.source as { value: string }).value] : []))
    const gone = all.find((module) => isMissing(module, path, resolution))

    return gone === undefined ? unread(`'${path}' ${reason}`) : notFound(gone)
  }
  const each = standsFor.map((site) => exportNamed({ module: site.module, name: site.name }, site.path, resolution, depth + 1))
  const first = each.find((one) => one.home !== undefined || one.unread !== undefined)

  return { ...first, packages: each.flatMap((one) => one.packages) }
}

/** The declaration of `name` in `file`; `default`: the expression a module exports without a name. */
function declarationIn(file: RouteSource | undefined, name: string): ExportHome {
  const anonymous = name === 'default' ? list(file?.program.body).find((st) => st.type === 'ExportDefaultDeclaration') : undefined
  const node = (anonymous?.declaration as AnyNode | undefined) ?? file?.declared.get(name)

  return node === undefined ? unread(`'${file?.path}' declares no \`${name}\``) : { home: { node, file: file!, name }, packages: [] }
}

/** A module of the app, read once per build. */
function sourceAt(path: string, resolution: ImportResolution): RouteSource | undefined {
  const { index, view } = resolution

  return index.memo(`route-source\0${view.key}\0${path}`, () => {
    const source = index.source(path, view)
    const parsed = source === undefined ? undefined : parseModule(path, source)
    const program = parsed?.program as unknown as AnyNode | undefined
    // A file with an error can come back empty: that is not a file without code.
    if (program === undefined || (parsed!.errors.length > 0 && list(program.body).length === 0)) return undefined

    return routeSource(path, source!, program, resolution)
  })
}

/** The names of what a file declares at its top level, by the value. */
const topNames = new WeakMap<RouteSource, ReadonlyMap<AnyNode, string>>()

function topNameOf(node: AnyNode, file: RouteSource): string | undefined {
  let names = topNames.get(file)
  if (names === undefined) {
    names = new Map([...file.declared].map(([name, own]) => [own.type === 'VariableDeclarator' && (own.id as AnyNode).type === 'Identifier' ? (plainValue(own.init as AnyNode | null) ?? own) : own, name]))
    topNames.set(file, names)
  }

  return names.get(node)
}

/**
 * What a value is known by wherever its file is read. The file being compiled is also read as another file's import, and
 * the build can compile another text of it, with the app's hooks put in. So a place says nothing: what the file declares
 * is known by its name, and what is inside by its own text.
 */
export function identityOf({ node, file }: Reached): string {
  let identity = identities.get(node)
  if (identity === undefined) identities.set(node, (identity = `${file.path ?? ''}\0${node.type}\0${topNameOf(node, file) ?? `=${file.source.slice(node.start ?? 0, node.end ?? 0)}`}`))

  return identity
}

/** A node is of one file, and its entry goes with it. */
const identities = new WeakMap<AnyNode, string>()

export const isSame = (a: Reached, b: Reached): boolean => a.node === b.node || (a.file.path === b.file.path && a.node.type === b.node.type && identityOf(a) === identityOf(b))

/** What a module of the app, given whole, exports as `name`. */
export function exportOf(module: Reached, name: string): ExportHome {
  const { path, resolution } = module.file

  return path === undefined || resolution === undefined ? unread('the file is compiled alone') : exportFrom(path, name, resolution, 0)
}

/** Something held under a name: a member of an object or a class, an assignment to a member, an attribute. */
export interface Held {
  /** Undefined for a key only known at run time. */
  readonly name: string | undefined
  readonly value: AnyNode
  readonly getter: boolean
  /** Given to an object that exists, which changes what the object holds. */
  readonly assigned: boolean
  /** That object. */
  readonly to?: AnyNode
}

interface SourceFacts {
  readonly held: readonly Held[]
  readonly calls: readonly AnyNode[]
  readonly elements: readonly AnyNode[]
  /** For the function `f` of `promise.then(f)`: the promise. */
  readonly settled: ReadonlyMap<AnyNode, AnyNode>
  /** The modules it names, and those of them it takes whole. */
  readonly modules: ReadonlySet<string>
  readonly whole: ReadonlySet<string>
}

/** `Object.assign(…)`, `Object.defineProperty(…)`: the name of a function of `Object`. */
function objectFunction(node: AnyNode): string | undefined {
  const callee = node.type === 'CallExpression' ? plainValue(node.callee as AnyNode) : undefined
  const object = callee?.type === 'MemberExpression' ? (callee.object as AnyNode) : undefined

  return object?.type === 'Identifier' && object.name === 'Object' ? readName(callee!) : undefined
}

/** What a call of a function of `Object` gives an object that exists. Whatever holds a copy, its members keep their names. */
function heldByCall(node: AnyNode): Held[] {
  const [to, second, third] = list(node.arguments)
  const called = objectFunction(node)
  if (to === undefined || (called !== 'assign' && (called !== 'defineProperty' || third === undefined))) return []
  if (called === 'assign') return list(node.arguments).slice(1).flatMap((value) => copied(value, to))
  const name = readName({ type: 'MemberExpression', computed: true, property: second })

  return list(third!.properties).flatMap((p) => (/^(?:get|value)$/.test(keyName(p) ?? '') ? [{ name, value: p.value as AnyNode, getter: keyName(p) === 'get', assigned: true, to }] : []))
}

/** What copying `value` gives `to`: each member of a literal, and all of anything else. */
function copied(value: AnyNode, to: AnyNode): Held[] {
  const all = { name: undefined, value, getter: false, assigned: true, to }
  if (value.type !== 'ObjectExpression') return [all]

  return list(value.properties).map((p) => (p.type === 'SpreadElement' ? { ...all, value: p.argument as AnyNode } : { ...all, name: keyName(p), value: p.value as AnyNode, getter: p.kind === 'get' }))
}

function heldBy(node: AnyNode): Held[] {
  switch (node.type) {
    case 'Property':
    case 'MethodDefinition':
    case 'PropertyDefinition':
      return node.value == null || node.kind === 'constructor' ? [] : [{ name: keyName(node), value: node.value as AnyNode, getter: node.kind === 'get', assigned: false }]
    case 'AssignmentExpression': {
      const left = node.left as AnyNode

      return left.type === 'MemberExpression' ? [{ name: readName(left), value: node.right as AnyNode, getter: false, assigned: true, to: left.object as AnyNode }] : []
    }
    case 'JSXAttribute': {
      const value = node.value as AnyNode | null

      return value?.type === 'JSXExpressionContainer' ? [{ name: (node.name as { name?: string }).name, value: value.expression as AnyNode, getter: false, assigned: false }] : []
    }
    case 'CallExpression':
      return heldByCall(node)
    default:
      // `constructor(private readonly expired: () => void)`
      return isFunctionNode(node)
        ? list(node.params).flatMap((p) => {
            const own = p.type === 'TSParameterProperty' ? [...namesBoundBy(p)][0] : undefined
            const id = plainParameter(p)

            return own === undefined || id === undefined ? [] : [{ name: own, value: id, getter: false, assigned: true }]
          })
        : []
  }
}

/** The name a parameter binds, without `private` and without its default. */
export function plainParameter(p: AnyNode): AnyNode | undefined {
  const inner = p.type === 'TSParameterProperty' ? (p.parameter as AnyNode) : p.type === 'AssignmentPattern' ? (p.left as AnyNode) : undefined
  if (inner !== undefined) return plainParameter(inner)

  return p.type === 'Identifier' ? p : undefined
}

function moduleNamed(node: AnyNode): { readonly module: string; readonly whole: boolean } | undefined {
  const module = (node.source as { value?: unknown } | null | undefined)?.value
  if (typeof module !== 'string' || node.importKind === 'type' || node.exportKind === 'type') return undefined
  const whole = node.type === 'ImportExpression' || node.type === 'ExportAllDeclaration' || list(node.specifiers).some((sp) => sp.type === 'ImportNamespaceSpecifier')

  return { module, whole }
}

/** What a file gives its objects, and the modules it names; read once. */
export function factsOf(file: RouteSource): SourceFacts {
  if (file.facts !== undefined) return file.facts
  const held: Held[] = []
  const calls: AnyNode[] = []
  const elements: AnyNode[] = []
  const settled = new Map<AnyNode, AnyNode>()
  const modules = new Set<string>()
  const whole = new Set<string>()
  for (const st of list(file.program.body)) {
    walkFree(st, () => {}, (node) => {
      held.push(...heldBy(node))
      if (node.type === 'CallExpression' || node.type === 'NewExpression') calls.push(node)
      const callee = node.type === 'CallExpression' ? plainValue(node.callee as AnyNode) : undefined
      const done = callee?.type === 'MemberExpression' && readName(callee) === 'then' ? plainValue(list(node.arguments)[0]) : undefined
      if (done !== undefined) settled.set(done, callee!.object as AnyNode)
      if (node.type === 'JSXElement') elements.push(node)
      const named = moduleNamed(node)
      if (named !== undefined) modules.add(named.module)
      if (named?.whole === true) whole.add(named.module)

      return true
    })
  }

  return (file.facts = { held, calls, elements, settled, modules, whole })
}

/** What an app gives its objects, over all its files. */
export interface AppFacts {
  /** Whether the build says which files the app has: a function that none of their calls runs is not known to run. */
  readonly complete: boolean
  /** The files of the app that are there and cannot be read: they have a syntax error. */
  readonly broken: readonly string[]
  /** The modules of the app that a file imports and that are not there. */
  readonly missing: readonly string[]
  readonly files: readonly RouteSource[]
  readonly held: Lists<string, Held & Reached>
  /** What is given under a key only known at run time. */
  readonly unnamed: readonly (Held & Reached)[]
  readonly calls: readonly Reached[]
  readonly elements: readonly Reached[]
  /** The packages that some file takes whole. */
  readonly whole: ReadonlySet<string>
  /** For a file that the build compiles another text of: the facts of its own, and those of the app. */
  readonly parts?: readonly [AppFacts, AppFacts]
}

/** What is found under a key, in the order of the files. */
export interface Lists<K, T> {
  get(key: K): readonly T[] | undefined
  has(key: K): boolean
}

/** The lists of two parts of an app as those of one. */
export const both = <K, T>(first: Lists<K, T>, second: Lists<K, T>): Lists<K, T> => ({
  has: (key) => first.has(key) || second.has(key),
  get(key) {
    const [a, b] = [first.get(key), second.get(key)]

    return a === undefined ? b : b === undefined ? a : [...a, ...b]
  },
})

/** `import.meta.glob`, whose modules only the bundler knows. */
export const isGlob = (node: AnyNode): boolean => node.type === 'MemberExpression' && (node.object as AnyNode).type === 'MetaProperty' && readName(node) === 'glob'

/** Whether a call of `import.meta.glob` asks for files that hold no code. */
export function holdsDataOnly(call: AnyNode): boolean {
  const [asked] = list(call.arguments)
  const patterns = asked?.type === 'ArrayExpression' ? list(asked.elements) : [asked]

  return patterns.every((one) => one?.type === 'Literal' && HOLDS_DATA.test(String(one.value)))
}

/** Whether `node` imports files that only the bundler, or the running app, knows. */
export const importsUnknown = (node: AnyNode): boolean =>
  (node.type === 'ImportExpression' && importedModule(node) === undefined) || (node.type === 'CallExpression' && isGlob(plainValue(node.callee as AnyNode)!) && !holdsDataOnly(node))

/** The module `import('./x')` names, as a namespace import of it. */
export function importedModule(node: AnyNode): ImportedName | undefined {
  const source = node.source as AnyNode | undefined

  return source?.type === 'Literal' && typeof source.value === 'string' ? { module: source.value, name: '*' } : undefined
}

/** A module of Node: a page that imports it does not load. */
const needsNode = ({ program }: RouteSource): boolean =>
  list(program.body).some((st) => st.type === 'ImportDeclaration' && st.importKind !== 'type' && ((st.source as { value: string }).value).startsWith('node:'))

/** What the language has itself, which a script uses without giving anything to other scripts. */
const OF_THE_LANGUAGE = /^(?:undefined|NaN|Infinity|Array|Object|String|Number|Boolean|BigInt|Symbol|Map|Set|WeakMap|WeakSet|Date|RegExp|Math|JSON|Intl|Promise|\w*Error|parseInt|parseFloat|isNaN|isFinite|structuredClone|(?:en|de)codeURI(?:Component)?)$/

const isPrototype = (node: AnyNode): boolean => /^(?:prototype|__proto__)$/.test(readName(node) ?? '')

/** `@pyreon/http` of `@pyreon/http/schema` */
const packageName = (module: string): string => module.split('/', module.startsWith('@') ? 2 : 1).join('/')

/** The modules a file imports that are no file the build knows: a package, `virtual:routes`, an alias of the bundler. */
const notFiles = (file: RouteSource, resolution: ImportResolution): string[] => [...factsOf(file).modules].filter((module) => pathOf(module, file.path!, resolution) === undefined)

const FIRST_PARTY = '@pyreon/'

/** The files an import can mean when its name is an alias: `@app/bus` and `src/bus` end like `/app/src/bus.ts`. */
const asAlias = (module: string): string[] => (module.startsWith(FIRST_PARTY) ? [] : [module, module.slice(module.indexOf('/') + 1)].map((name) => name.replace(/\.\w+$/, '')))

/** The ends of a file's path, without its extension: `bus`, `src/bus`, … */
function endsOf(path: string): string[] {
  const parts = path.replace(/(?:\/index)?\.\w+$/, '').split('/').filter((part) => part !== '')

  return parts.map((_, i) => parts.slice(i).join('/'))
}

/** Whether a file takes modules that only the bundler, or the running app, knows: any script can be one. */
function findsAtRunTime(file: RouteSource): boolean {
  let finds = false
  for (const st of list(file.program.body)) {
    walkFree(st, () => {}, (node) => {
      finds ||= importsUnknown(node)

      return !finds
    })
  }

  return finds
}

/** Whether a script names something global, which code that it does not import can name too. */
function namesGlobals(file: RouteSource): boolean {
  let reaches = false
  const isGlobal = (name: string): boolean => !file.declared.has(name) && !file.imported.has(name)
  const free = (name: string): void => {
    reaches ||= isGlobal(name) && !OF_THE_LANGUAGE.test(name)
  }
  // `Object.prototype.hasOwnProperty`: what a prototype has is read, and nothing is given to it.
  const read = new Set<AnyNode>()
  const isGiven = (node: AnyNode): boolean => {
    if (node.type === 'MetaProperty' || node.type === 'ImportExpression') return true
    if (node.type === 'AssignmentExpression') {
      let to = node.left as AnyNode
      for (; to.type === 'MemberExpression'; to = to.object as AnyNode) if (isPrototype(to)) return true

      return to !== node.left && to.type === 'Identifier' && OF_THE_LANGUAGE.test(to.name as string) && isGlobal(to.name as string)
    }
    // `Object.getPrototypeOf(x) === Object.prototype`
    if (node.type === 'BinaryExpression') read.add(node.left as AnyNode).add(node.right as AnyNode)
    if (node.type !== 'MemberExpression') return false
    read.add(node.object as AnyNode)

    return isPrototype(node) && !read.has(node)
  }
  for (const st of list(file.program.body)) {
    walkFree(st, free, (node) => {
      reaches ||= isGiven(node)

      return !reaches
    })
  }

  return reaches
}

/**
 * The scripts of `others` that are part of the app. One that imports nothing that is compiled, there or in what it imports, is
 * none of it when only Node can load it (a tool that imports `node:fs`), or when nothing connects it with the app: no
 * package that both import, no import that can be an alias, nothing global, and no file of the app that finds modules
 * while it runs. A script that another one imports runs where that one does.
 */
function scriptsOfApp(others: readonly string[], compiled: readonly string[], resolution: ImportResolution): readonly string[] {
  const own = new Set(importedBy(compiled, resolution))
  const app = new Set<RouteSource>()
  const packages = new Set<string>()
  const aliases = new Set<string>()
  const ends = new Set<string>()
  let findsAny = false
  const add = (files: readonly RouteSource[]): void => {
    for (const file of files) {
      if (app.has(file)) continue
      app.add(file)
      findsAny ||= findsAtRunTime(file)
      for (const end of endsOf(file.path!)) ends.add(end)
      for (const module of notFiles(file, resolution)) {
        packages.add(packageName(module))
        for (const name of asAlias(module)) aliases.add(name)
      }
    }
  }
  const closures = new Map(others.map((path) => [path, importedBy([path], resolution)] as const))
  const importers = new Map<string | undefined, Set<string>>()
  for (const [path, files] of closures) {
    for (const file of files) importers.set(file.path, (importers.get(file.path) ?? new Set()).add(path))
  }
  // In a circle of imports every script is imported by another one: then each counts for itself.
  const isEntry = (path: string): boolean => [...(importers.get(path) ?? [])].every((by) => importers.get(by)?.has(path) === true)
  const connects = (module: string): boolean => {
    const name = packageName(module)

    return packages.has(name) || !/^@?\w[^:]*$/.test(name) || asAlias(module).some((alias) => ends.has(alias))
  }
  const isPart = (path: string): boolean => {
    const files = closures.get(path)!
    if (files.length === 0 || files.some((file) => own.has(file))) return true
    if (!isEntry(path) || files.some(needsNode)) return false
    if (findsAny || files.some((file) => app.has(file))) return true

    return files.some((file) => notFiles(file, resolution).some(connects) || endsOf(file.path!).some((end) => aliases.has(end)) || namesGlobals(file))
  }
  add([...own])
  const parts = new Set<string>()
  // A script that is part of the app connects others with it.
  for (let known = -1; known < parts.size; ) {
    known = parts.size
    for (const path of others) if (!parts.has(path) && isPart(path)) add(closures.get(parts.add(path) && path)!)
  }

  return [...parts]
}

/** The files of the app `file` belongs to: those the build compiles, its other scripts, and what they import. */
export function appOf(file: RouteSource): AppFacts {
  const { path, resolution } = file
  if (path === undefined || resolution === undefined) return loneApp(file, () => appFacts([file], false, []))
  const { index, view } = resolution
  const roots = index.memo(`route-roots\0${view.key}`, () => new Set<string>([...(index.compiledModules ?? []), ...scriptsOfApp(index.otherModules, index.compiledModules ?? [], resolution)]))
  roots.add(path)
  const known = sourceAt(path, resolution)
  const app = index.memo(`route-app\0${view.key}\0${roots.size}`, () => appFacts(importedBy([...roots], resolution), index.compiledModules !== undefined, [...roots]))

  // The build compiles another text than the file has, or there is no such file.
  return known?.source === file.source ? app : loneApp(file, () => withFile(file, app))
}

/** The facts of an app and of a file that is no part of it: those of the app are not read again. */
function withFile(file: RouteSource, app: AppFacts): AppFacts {
  const known = new Set(app.files.map(({ path }) => path))
  const added = importsOf(file).filter((path) => !known.has(path))
  const own = appFacts([file, ...importedBy(added, file.resolution!).filter(({ path }) => !known.has(path))], true, [])

  return {
    complete: own.complete && app.complete,
    broken: [...own.broken, ...app.broken],
    missing: [...own.missing, ...app.missing],
    files: [...own.files, ...app.files],
    held: both(own.held, app.held),
    unnamed: [...own.unnamed, ...app.unnamed],
    calls: [...own.calls, ...app.calls],
    elements: [...own.elements, ...app.elements],
    whole: new Set([...own.whole, ...app.whole]),
    parts: [own, app],
  }
}

/** The facts of an app for one file; an entry goes with its file. */
const loneApps = new WeakMap<RouteSource, AppFacts>()

function loneApp(file: RouteSource, read: () => AppFacts): AppFacts {
  let app = loneApps.get(file)
  if (app === undefined) loneApps.set(file, (app = read()))

  return app
}

/** The files of the app that `file` imports. */
function importsOf(file: RouteSource): readonly string[] {
  const { path, resolution } = file

  return path === undefined || resolution === undefined ? [] : [...factsOf(file).modules].flatMap((name) => pathOf(name, path, resolution) ?? [])
}

function importedBy(roots: readonly string[], resolution: ImportResolution): RouteSource[] {
  const files = new Map<string, RouteSource>()
  for (const waiting = [...roots]; waiting.length > 0; ) {
    const path = waiting.pop()!
    const file = files.has(path) ? undefined : sourceAt(path, resolution)
    if (file === undefined) continue
    files.set(path, file)
    waiting.push(...importsOf(file))
  }

  return [...files.values()]
}

/** The modules of the app that `file` imports and that are not there. */
const missingFrom = (file: RouteSource): string[] =>
  file.path === undefined || file.resolution === undefined ? [] : [...factsOf(file).modules].filter((name) => isMissing(name, file.path!, file.resolution!)).map((name) => `'${name}' (imported by ${file.path})`)

/** The files of `paths` that are there and hold a syntax error. */
const brokenOf = (paths: readonly string[], resolution: ImportResolution | undefined): string[] =>
  resolution === undefined ? [] : [...new Set(paths)].filter((path) => sourceAt(path, resolution) === undefined && resolution.index.source(path, resolution.view) !== undefined)

function appFacts(files: readonly RouteSource[], complete: boolean, roots: readonly string[]): AppFacts {
  const held = new Map<string, (Held & Reached)[]>()
  for (const file of files) {
    for (const one of factsOf(file).held) {
      if (one.name === undefined) continue
      const same = held.get(one.name)
      const reached = { ...one, node: one.value, file }
      if (same === undefined) held.set(one.name, [reached])
      else same.push(reached)
    }
  }

  return {
    complete,
    broken: brokenOf([...roots, ...files.flatMap(importsOf)], files[0]?.resolution),
    missing: files.flatMap(missingFrom),
    files,
    held,
    unnamed: files.flatMap((file) => factsOf(file).held.flatMap((one) => (one.name === undefined && one.assigned ? [{ ...one, node: one.value, file }] : []))),
    calls: files.flatMap((file) => factsOf(file).calls.map((node) => ({ node, file }))),
    elements: files.flatMap((file) => factsOf(file).elements.map((node) => ({ node, file }))),
    whole: new Set(files.flatMap((file) => [...factsOf(file).whole])),
  }
}

/** `file.tsx:line:column` of a node in the file as written, for a message. */
export const placeOf = ({ node, file }: Reached): string => `${file.path ?? 'input.tsx'}:${writtenLocation(file.source, node.start ?? 0)}`
