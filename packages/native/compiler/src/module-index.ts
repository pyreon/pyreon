/**
 * The app's module graph, as far as one file's IMPORTS reach — built once per build and consulted by every file.
 *
 * PMTC compiles one `.tsx` file at a time, but an app's files compile into ONE Swift module and ONE Kotlin package, so
 * a declaration one file exports is a name every other file can use natively. What a file could NOT do was know what
 * that name is. Without it, a component imported from a sibling (`<Panel onDone={…} />`) lost its `on*` callbacks and
 * its argument order (#4969), an exported const was emitted file-private (#4968), and a store imported from a sibling
 * was read through a name that exists nowhere natively (#4953) — three faces of one missing fact.
 *
 * The index answers, for an import of the file being compiled, WHICH declaration it binds (`resolveExport`, through
 * aliased exports, named re-exports, an import a module re-exports, `export *` and default exports — so a barrel
 * `index.ts` resolves to the module that declares the binding) and WHAT that declaration is natively (`program`: the
 * sibling parsed by the same compiler, so its components' props, its consts' types and its module items are exactly
 * what the sibling's own emit declares). `importedDeclarations` folds both into the facts the emitters register.
 *
 * It is also the ONE place the build's other cross-file facts live, so every pass reads the same answers:
 *
 *   - import resolution (`resolve` / `isAppImport`): relative specifiers AND the app's `tsconfig` / `jsconfig` path
 *     aliases (`module-resolve.ts`), for every pass;
 *   - the build's real input set (`compiledModules` / `compiles`): which files THIS invocation compiles, so a file can
 *     tell a sibling the build declares from one it does not (a `.ts` module, a `.tsx` outside `--source`);
 *   - per-declaration ownership: which compiled file declares each type (`inline-hooks.ts`, through `memo`), and which
 *     exported values another compiled file actually imports (`importedNames`) — only those become module-visible.
 *
 * Lifetime: the index caches parsed modules, so it lives exactly as long as its creator wants — `pyreon-native build`
 * and `check` make one per run, and a lone `transform` call without one gets a fresh index that dies with the call. It
 * is never a module-level cache.
 */
import { platform } from 'node:os'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { freshDiskReader, isAppImport, isRelative, resolveJson, resolveModule, type ReadModule } from './module-resolve'
import { scanStateOf, type ImportedBinding } from './module-scan'
import { FUNCTIONS } from './name-table'
import { unwrapTypeLayers } from './plugin-ast'
import { namesBoundBy } from './request-scope'
import type { ComponentIR, DeclIR, EnumIR, ExtModuleItem, ModuleDeclIR, ParseResult, StructIR } from './types'
import { parseModule, type SyntaxTree } from './module-language'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

/** How many re-exports lead to a module at most. */
export const MAX_REEXPORT_DEPTH = 8

/** The modules a search for an export has read so far, and how many re-exports lead to the present one: a barrel can have many. */
export interface ReexportTrail {
  readonly seen: Set<string>
  readonly depth: number
}

const HOOK_NAME = /^use[A-Z0-9]/

/** Where an export is DECLARED: the module, and the name it is declared under there. */
export interface ResolvedExport {
  readonly path: string
  readonly name: string
}

/** An import, as the module at `path` writes it: `name` (`*` for the whole namespace) of `module`. */
export interface ImportedFrom {
  readonly path: string
  readonly module: string
  readonly name: string
}

/** Why an export has no declaration in the app; `standsFor`: the imports it can be, of a package or of a namespace. */
export interface UnresolvedExport {
  readonly reason: string
  readonly standsFor?: readonly ImportedFrom[]
  /** Where the app writes it, when it has no name of its own there: a destructured `const`, or a `default` expression. */
  readonly declaredAt?: ResolvedExport
}

/**
 * How one target reads the app's sources: Swift renames the names its runtime reserves (`DEBUG` → `DEBUG_`) in every
 * file, the importer's import specifiers included, so the siblings must be read renamed too. Cached per `key`.
 */
export interface SourceView {
  readonly key: string
  readonly rewrite: (source: string, path: string) => string
  /** What the author calls the top-level declaration that `rewrite` spells `name`. */
  readonly written: (name: string) => string
  /** What `rewrite` calls the top-level declaration that the author calls `name`. */
  readonly spelled: (name: string) => string
  /** Whether these are sources of a native runtime, which declare the names that an app steps aside for (`own-names.ts`). */
  readonly isRuntime: boolean
}

/** The files as written: what a package's name and a type's own name are is the same for every target. */
export const AS_WRITTEN: SourceView = { key: 'as-written', rewrite: (source) => source, written: (name) => name, spelled: (name) => name, isRuntime: false }

export interface ModuleIndex {
  /** Read a module by absolute path, once per build; `undefined` when it does not exist. */
  readonly readModule: ReadModule
  /**
   * The files this build compiles (absolute), or `undefined` when the caller did not say (a lone `transform`): then
   * every `.tsx` source but a test counts as compiled, and no export is made module-visible (`importedNames`).
   */
  readonly compiledModules: readonly string[] | undefined
  /**
   * The app's other scripts (absolute), which this build does not compile: its web entries, and `.ts` files. Nothing has
   * to import them. What they give the rest of the app (`onExpired(() => redirect('/login'))`) is missing natively, so
   * the search for what a route's code runs reads them too.
   */
  readonly otherModules: readonly string[]
  /** Whether this build compiles `path` itself, so the declarations its output makes exist natively. */
  compiles(path: string): boolean
  /** The app module `spec` names from `fromFile`: relative or a `tsconfig` path alias. `undefined` for a package. */
  resolve(fromFile: string, spec: string): { path: string; source: string } | undefined
  /** The `.json` file `spec` names from `fromFile`, with its text. */
  resolveJson(fromFile: string, spec: string): { path: string; source: string } | undefined
  /** Whether `spec` names an app module (relative, or claimed by a path alias), whether or not it is found. */
  isAppImport(fromFile: string, spec: string): boolean
  /** `path` as `view` reads it (Swift's reserved-name rename applied), once per view. */
  source(path: string, view: SourceView): string | undefined
  /**
   * The declaration `exportName` (`default` for a default export) of the module at `path` binds, following
   * re-exports; or why it cannot be found.
   */
  resolveExport(path: string, exportName: string, view: SourceView): ResolvedExport | UnresolvedExport
  /** `source` parsed as the file at `path`, once per text: for the steps that only read the tree, which they share. */
  parsed(path: string, source: string): SyntaxTree
  /** `path` as `view` reads it, parsed by `parse` — once per view. */
  program(path: string, view: SourceView, parse: (source: string) => ParseResult): ParseResult | undefined
  /**
   * The names declared in `path` (as `view` spells them) that ANOTHER compiled file imports, resolved through
   * re-exports, barrels, default exports and aliases. Natively only these must be module-visible; every other export
   * stays file-private, as before (#4968). Empty without an input set. `inlined` gives a compiled file's source after
   * hook inlining, so an import a hook from another module brings into it counts too.
   */
  importedNames(path: string, view: SourceView, inlined?: ((file: string) => string | undefined) | undefined): ReadonlySet<string>
  /** A per-build fact computed once (`key` names it, view included): the cache lives and dies with the index. */
  memo<T>(key: string, compute: () => T): T
}

export interface ModuleIndexOptions {
  readonly readModule?: ReadModule | undefined
  /** The files this build compiles: see `ModuleIndex.compiledModules`. */
  readonly compiledModules?: readonly string[] | undefined
  /** The app's scripts that this build does not compile: see `ModuleIndex.otherModules`. */
  readonly otherModules?: readonly string[] | undefined
}

/** Case-insensitive filesystems (macOS, Windows) name one file several ways; a path is compared by this key. */
const CASE_INSENSITIVE = platform() === 'darwin' || platform() === 'win32'

/** `path` as one key per file: absolute, POSIX separators, case-folded where the filesystem folds case. */
export function pathKey(path: string): string {
  const posix = resolve(path).split(sep).join('/')

  return CASE_INSENSITIVE ? posix.toLowerCase() : posix
}

/**
 * The order a build ranks its files in when one of them must be chosen (the declaring file of a type several import):
 * case-insensitive POSIX path first, so the choice is the same on every platform and every run, then the exact path.
 */
export function compareBuildPaths(a: string, b: string): number {
  const ka = resolve(a).split(sep).join('/')
  const kb = resolve(b).split(sep).join('/')
  const la = ka.toLowerCase()
  const lb = kb.toLowerCase()
  if (la !== lb) return la < lb ? -1 : 1

  return ka < kb ? -1 : ka > kb ? 1 : 0
}

/** Where the file at `path` is among those of the build, the same on every machine. A file compiled alone has its name only. */
export function placeInBuild(path: string, index: ModuleIndex | undefined): string {
  const files = index?.compiledModules ?? []
  // As the build spells it: an import can write the letters of a path in another case.
  const file = files.find((one) => pathKey(one) === pathKey(path))

  return file === undefined ? basename(path) : relative(folderOf(files), file).split(sep).join('/')
}

/** The folder that holds all of `files`. */
function folderOf(files: readonly string[]): string {
  let folder = dirname(files[0]!)
  for (const file of files) while (relative(folder, file).split(sep)[0] === '..') folder = dirname(folder)

  return folder
}

/** `read`, asked once for each path: every step of a build looks its imports up, and sees the same text of a file. */
function readOnce(read: ReadModule): ReadModule {
  const texts = new Map<string, string | undefined>()

  return (path) => {
    if (!texts.has(path)) texts.set(path, read(path))

    return texts.get(path)
  }
}

/** A new, empty index. Its caches live as long as the returned object. */
export function createModuleIndex(options: ModuleIndexOptions = {}): ModuleIndex {
  // A reader of its own (not a shared module-level one): the alias table `module-resolve.ts` caches per reader then
  // lives exactly as long as this index.
  const readModule = readOnce(options.readModule ?? freshDiskReader())
  const compiledModules = options.compiledModules === undefined ? undefined : Object.freeze([...options.compiledModules].map((p) => resolve(p)).sort(compareBuildPaths))
  const compiledKeys = compiledModules === undefined ? undefined : new Set(compiledModules.map(pathKey))
  const memos = new Map<string, unknown>()
  const sources = new Map<string, string | null>()
  const asts = new Map<string, Node[] | null>()
  const trees = new Map<string, Map<string, SyntaxTree>>()
  const parsed = (path: string, source: string): SyntaxTree => {
    const ofFile = trees.get(path) ?? new Map<string, SyntaxTree>()
    trees.set(path, ofFile)
    const known = ofFile.get(source)
    if (known !== undefined) return known
    const tree = parseModule(path, source)
    ofFile.set(source, tree)

    return tree
  }
  const programs = new Map<string, ParseResult | null>()
  const read = (path: string, view: SourceView): string | undefined => {
    const cacheKey = `${view.key}\0${path}`
    const cached = sources.get(cacheKey)
    if (cached !== undefined) return cached ?? undefined
    const raw = readModule(path)
    // Only a script is renamed: a config (`tsconfig.json`) read through a view is data, read as written.
    const out = raw === undefined ? null : /\.[cm]?[jt]sx?$/.test(path) ? view.rewrite(raw, path) : raw
    sources.set(cacheKey, out)

    return out ?? undefined
  }
  const bodyIn = (view: SourceView) => (path: string): Node[] | undefined => {
    const cacheKey = `${view.key}\0${path}`
    const cached = asts.get(cacheKey)
    if (cached !== undefined) return cached ?? undefined
    const source = read(path, view)
    const tree = source === undefined ? undefined : parsed(path, source)
    const out = tree === undefined || tree.errors.length > 0 ? null : ((tree.program as Node).body as Node[])
    asts.set(cacheKey, out)

    return out ?? undefined
  }
  const index: ModuleIndex = {
    readModule,
    compiledModules,
    otherModules: Object.freeze((options.otherModules ?? []).map((p) => resolve(p))),
    compiles: (path) => (compiledKeys === undefined ? isCompiledModule(path) : compiledKeys.has(pathKey(path))),
    resolve: (fromFile, spec) => resolveModule(fromFile, spec, readModule),
    resolveJson: (fromFile, spec) => resolveJson(fromFile, spec, readModule),
    isAppImport: (fromFile, spec) => isAppImport(fromFile, spec, readModule),
    source: read,
    parsed,
    resolveExport: (path, exportName, view) => findExport(path, exportName, readModule, bodyIn(view)),
    program(path, view, parse) {
      const cacheKey = `${view.key}\0${path}`
      const cached = programs.get(cacheKey)
      if (cached !== undefined) return cached ?? undefined
      const source = read(path, view)
      let out: ParseResult | null = null
      // In progress: a sibling's parse that reaches back here (an import cycle) sees it as not known, and ends.
      programs.set(cacheKey, null)
      if (source !== undefined) {
        try {
          out = parse(source)
        } catch {
          // A sibling that does not parse is reported when the build compiles it; here it is simply not known.
          out = null
        }
      }
      programs.set(cacheKey, out)

      return out ?? undefined
    },
    importedNames(path, view, inlined) {
      const body = (file: string): Node[] | undefined => {
        const text = inlined?.(file)
        if (text === undefined) return bodyIn(view)(file)
        const tree = parseModule(file, text)

        return tree.errors.length > 0 ? bodyIn(view)(file) : ((tree.program as Node).body as Node[])
      }
      // Keyed by the reader too: a graph read without hook inlining must never answer a caller that reads through it.
      const graph = index.memo(`imports\0${inlined === undefined ? 'raw' : 'inlined'}\0${view.key}`, () => importGraph(index, view, body))

      return graph.get(pathKey(path)) ?? EMPTY_NAMES
    },
    memo<T>(key: string, compute: () => T): T {
      if (memos.has(key)) return memos.get(key) as T
      const value = compute()
      memos.set(key, value)

      return value
    },
  }

  return index
}

const EMPTY_NAMES: ReadonlySet<string> = new Set()

/**
 * Declaring file (by `pathKey`) → the names of it other compiled files import as VALUES (a type import declares
 * nothing natively). Each compiled file's imports are resolved to the declaration they bind.
 */
function importGraph(index: ModuleIndex, view: SourceView, body: (p: string) => Node[] | undefined): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const file of index.compiledModules ?? []) {
    const stmts = body(file) ?? []
    // Only an import the file USES makes the export it binds module-visible (as `importedDeclarations` collects only
    // used imports): an unused import must not turn a common name into a clash with another file's private one.
    const used = referencedNames({ body: stmts })
    for (const imp of stmts) {
      if (imp.type !== 'ImportDeclaration' || imp.importKind === 'type') continue
      const mod = index.resolve(file, imp.source.value as string)
      if (mod === undefined) continue
      for (const sp of imp.specifiers as Node[]) {
        if (sp.type === 'ImportNamespaceSpecifier' || sp.importKind === 'type' || !used.has(sp.local.name)) continue
        const exportName = sp.type === 'ImportDefaultSpecifier' ? 'default' : ((sp.imported.name ?? sp.imported.value) as string)
        const answer = index.resolveExport(mod.path, exportName, view)
        const found = 'reason' in answer ? answer.declaredAt : answer
        if (found === undefined || pathKey(found.path) === pathKey(file)) continue
        const names = out.get(pathKey(found.path)) ?? new Set<string>()
        names.add(found.name)
        out.set(pathKey(found.path), names)
      }
    }
  }

  return out
}

type Found = ResolvedExport | UnresolvedExport

/** One module's view while resolving an export: its statements, and how to follow a binding out of it. */
interface ExportScope {
  readonly path: string
  readonly stmts: readonly Node[]
  /** `name` as exported by the module `spec` names, relative to this one or to the one at `from`. */
  readonly follow: (spec: string, name: string, from?: string) => Found
  /** Run `find` for the constant `name`, and not again inside it: two constants can name each other. */
  readonly once: (name: string, find: () => Found | undefined) => Found | undefined
  /** Whether `found` is a component or a class. Natively a constant can hold a function of the app, and neither of these. */
  readonly isType: (found: ResolvedExport) => boolean
}

function findExport(
  path: string,
  exportName: string,
  readModule: (p: string) => string | undefined,
  body: (p: string) => Node[] | undefined,
  trail: ReexportTrail = { seen: new Set(), depth: 0 },
): Found {
  const key = `${path}#${exportName}`
  const { seen, depth } = trail
  if (seen.has(key) || depth > MAX_REEXPORT_DEPTH) return { reason: `re-exports \`${exportName}\` in a cycle` }
  seen.add(key)
  const stmts = body(path)
  if (stmts === undefined) return { reason: 'does not parse' }
  const scope: ExportScope = {
    path,
    stmts,
    follow: (spec, name, from = path) => {
      const next = resolveModule(from, spec, readModule)
      if (!next) {
        return isAppImport(from, spec, readModule)
          ? { reason: `re-exports \`${name}\` from '${spec}', which was not found` }
          : { reason: `re-exports \`${name}\` from the package '${spec}'`, standsFor: [{ path: from, module: spec, name }] }
      }

      return findExport(next.path, name, readModule, body, { seen, depth: depth + 1 })
    },
    once: (name, find) => {
      const constant = `${path}#const ${name}`
      if (seen.has(constant)) return undefined
      seen.add(constant)

      return find()
    },
    isType: (found) => {
      const declared = declarationOf(found.name, body(found.path) ?? [])
      const isFunction = FUNCTIONS.has((declared?.type === 'VariableDeclarator' ? (unwrapTypeLayers(declared.init) as Node) : declared)?.type)

      return declared?.type === 'ClassDeclaration' || (isFunction && /^[A-Z]/.test(found.name))
    },
  }
  for (const stmt of stmts) {
    const found = ownExport(stmt, exportName, scope)
    if (found !== undefined) return found
  }
  // `export * from './x'` never re-exports a default.
  const packages: ImportedFrom[] = []
  if (exportName !== 'default') {
    for (const stmt of stmts) {
      if (stmt.type !== 'ExportAllDeclaration' || stmt.exported) continue
      const found = scope.follow(stmt.source.value, exportName)
      // `export const { t } = …` in the file behind the star has no declaration of its own, and the star still passes it on.
      if (!('reason' in found) || found.declaredAt !== undefined) return found
      // A package's own exports are not read, so the name can be any of theirs.
      packages.push(...(found.standsFor ?? []))
    }
  }

  if (packages.length === 0) return { reason: `exports nothing named \`${exportName}\`` }

  return { reason: `passes it on from the package '${packages[0]!.module}' (\`export *\`)`, standsFor: packages }
}

function defaultExport(d: Node, scope: ExportScope): Found {
  if (d?.type === 'Identifier') return localBinding(d.name, scope)
  if (d?.id?.type === 'Identifier') return { path: scope.path, name: d.id.name }

  return { reason: 'default-exports an anonymous declaration, which has no name natively', declaredAt: { path: scope.path, name: 'default' } }
}

/** `export const { name } = value` */
const isDestructured = (stmt: Node, name: string): boolean => ((stmt.declaration?.declarations as Node[] | undefined) ?? []).some((d) => namesBoundBy(d.id).has(name))

/** What one export statement of the module binds as `exportName`; `undefined` when it does not export that name. */
function ownExport(stmt: Node, exportName: string, scope: ExportScope): Found | undefined {
  if (stmt.type === 'ExportDefaultDeclaration') return exportName === 'default' ? defaultExport(stmt.declaration, scope) : undefined
  // `export * as x from './x'`
  if (stmt.type === 'ExportAllDeclaration' && (stmt.exported?.name ?? stmt.exported?.value) === exportName) return namespaceOf(exportName, stmt, scope)
  if (stmt.type !== 'ExportNamedDeclaration') return undefined
  if (exportName !== 'default' && declaredNames(stmt.declaration).includes(exportName)) return localBinding(exportName, scope)
  if (isDestructured(stmt, exportName)) return { reason: `declares \`${exportName}\` by destructuring, which is no declaration of its own natively`, declaredAt: { path: scope.path, name: exportName } }
  const sp = ((stmt.specifiers as Node[] | undefined) ?? []).find((x) => (x.exported.name ?? x.exported.value) === exportName)
  if (!sp) return undefined
  const name = (sp.local.name ?? sp.local.value) as string

  return stmt.source ? scope.follow(stmt.source.value, name) : localBinding(name, scope)
}

/** `name` is everything the module `stmt` names exports: no declaration of the app. */
const namespaceOf = (name: string, stmt: Node, scope: ExportScope): UnresolvedExport => ({
  reason: `re-exports the namespace import \`${name}\``,
  standsFor: [{ path: scope.path, module: stmt.source.value as string, name: '*' }],
})

/** The names a declaration binds (`function f`, `const a = …, b = …`, a type, a class, an enum). */
function declaredNames(d: Node): string[] {
  if (!d) return []
  if (d.type === 'VariableDeclaration') {
    return (d.declarations as Node[]).filter((x) => x.id?.type === 'Identifier').map((x) => x.id.name as string)
  }

  return d.id?.type === 'Identifier' ? [d.id.name as string] : []
}

/** The name or the member that the declarator of `const Card = MyCard` or `const Row = Table<Item>` gives another name. Only a component or a function can be `isTyped`. */
export function renamedValue(declarator: Node): { readonly named: Node; readonly isTyped: boolean } | undefined {
  const value = unwrapTypeLayers(declarator.init) as Node
  const isTyped = value?.type === 'TSInstantiationExpression'
  const named = isTyped ? unwrapTypeLayers(value.expression) : value

  return named?.type === 'Identifier' || (named?.type === 'MemberExpression' && !named.computed) ? { named, isTyped } : undefined
}

/** What declares `name` at the top of the module: a function, a class or the declarator of a constant. */
function declarationOf(name: string, stmts: readonly Node[]): Node | undefined {
  for (const stmt of stmts) {
    const d = stmt.declaration ?? stmt
    if (d.type === 'VariableDeclaration' && d.kind === 'const') {
      const declarator = (d.declarations as Node[]).find((x) => x.id?.type === 'Identifier' && x.id.name === name)
      if (declarator !== undefined) return declarator
    } else if (d.id?.name === name && (FUNCTIONS.has(d.type) || d.type === 'ClassDeclaration')) return d
  }

  return undefined
}

/**
 * What the constant `name` only gives another name (`const Tile = Card`): a component, a class, or an export of a package.
 * A constant that holds anything else is a declaration of its own.
 */
function renamedDeclaration(name: string, scope: ExportScope): Found | undefined {
  const declarator = declarationOf(name, scope.stmts)
  const named = declarator?.type === 'VariableDeclarator' ? renamedValue(declarator)?.named : undefined
  const found = named && scope.once(name, () => namedValue(named, scope))
  if (found === undefined) return undefined
  const isRenamed = 'reason' in found ? found.standsFor !== undefined : scope.isType(found)

  return isRenamed ? found : undefined
}

/** What the name `named`, or the member of a namespace import (`P.Stack`), leads to. */
function namedValue(named: Node, scope: ExportScope): Found | undefined {
  if (named.type === 'Identifier') return localBinding(named.name, scope)
  const object = named.object.type === 'Identifier' ? localBinding(named.object.name, scope) : undefined
  const [site] = (object !== undefined && 'reason' in object ? object.standsFor : undefined) ?? []

  return site?.name === '*' ? scope.follow(site.module, named.property.name, site.path) : undefined
}

/** A top-level name of the module: its own declaration, or an import it re-exports (followed). */
function localBinding(name: string, scope: ExportScope): Found {
  for (const stmt of scope.stmts) {
    if (stmt.type !== 'ImportDeclaration') continue
    const sp = (stmt.specifiers as Node[]).find((x) => x.local.name === name)
    if (!sp) continue
    if (sp.type === 'ImportNamespaceSpecifier') return namespaceOf(name, stmt, scope)

    return scope.follow(stmt.source.value, sp.type === 'ImportDefaultSpecifier' ? 'default' : ((sp.imported.name ?? sp.imported.value) as string))
  }

  return renamedDeclaration(name, scope) ?? { path: scope.path, name }
}

/** Whether the native build compiles `path` itself (every `.tsx` source but a test) — so its declarations exist natively. */
export function isCompiledModule(path: string): boolean {
  return path.endsWith('.tsx') && !/\.(test|spec)\.tsx$/.test(path)
}

/** The names a module EXPORTS as values, by the name each is declared under (`export { a as b }` exports `a`). */
export function exportedValueNames(program: Node): Set<string> {
  const out = new Set<string>()
  for (const stmt of program.body as Node[]) for (const name of exportedBy(stmt)) out.add(name)

  return out
}

/** The value names one top-level statement exports, by their declared name. */
function exportedBy(stmt: Node): string[] {
  if (stmt.type === 'ExportDefaultDeclaration') {
    const d = stmt.declaration
    if (d?.type === 'Identifier') return [d.name as string]

    return d?.id?.type === 'Identifier' ? [d.id.name as string] : []
  }
  if (stmt.type !== 'ExportNamedDeclaration' || stmt.exportKind === 'type') return []
  const d = stmt.declaration
  const declared = d?.type === 'FunctionDeclaration' || d?.type === 'VariableDeclaration' ? declaredNames(d) : []
  // `export { a }` / `export { a as b }` of this module's own binding; `export { a } from './x'` declares nothing here.
  const listed = stmt.source
    ? []
    : ((stmt.specifiers as Node[] | undefined) ?? [])
        .filter((sp) => sp.exportKind !== 'type' && sp.local?.type === 'Identifier')
        .map((sp) => sp.local.name as string)

  return [...declared, ...listed]
}

/**
 * The module items the file being parsed imports from the siblings that declare them (`external`), for the duration
 * of one parse (`withImportedItems`). The parse reads them where a same-file item would be seen before any recognizer
 * runs: the hook bindings (a sibling's store named like a framework hook is the app's own binding, not the framework
 * hook) and the plugins' module scans (`ModuleScan.importedItems`, so a store bound as `const auth = useAuth()`
 * lowers as it does in the declaring file).
 */
let activeImportedItems: readonly ExtModuleItem[] = []
let activeImportedNames: ReadonlySet<string> = new Set()

/** Run `fn` (one parse) with `items` imported from siblings. Restored however `fn` ends. */
export function withImportedItems<T>(items: readonly ExtModuleItem[], fn: () => T): T {
  const saved = [activeImportedItems, activeImportedNames] as const
  activeImportedItems = items
  activeImportedNames = new Set(items.map((item) => item.name))
  try {
    return fn()
  } finally {
    ;[activeImportedItems, activeImportedNames] = saved
  }
}

/** The module items the file being parsed imports from siblings. */
export const importedItems = (): readonly ExtModuleItem[] => activeImportedItems
/** Their local names. */
export const importedItemNames = (): ReadonlySet<string> => activeImportedNames

/**
 * Every value import of an app module in `program` (the file being parsed, at `filename`), resolved through re-exports
 * and barrels to the module that declares it, `.ts` or `.tsx` alike: the `ModuleScan.importedBindings` a plugin reads
 * another module's per-file facts through. A binding that does not resolve is left out (`importedDeclarations` names
 * it). The declaring module is parsed only when a plugin asks for its state, once per build (the index caches it; a
 * module whose parse is still running, in an import cycle, reads as unknown, and so does one that does not parse).
 */
export function importedBindings(program: Node, filename: string | undefined, resolution: ImportResolution | undefined): ImportedBinding[] {
  if (resolution === undefined || filename === undefined) return []
  const callerPath = isAbsolute(filename) ? filename : resolve(filename)
  const { index, view } = resolution
  // As `importedDeclarations`: a file compiled from memory (an editor buffer, the CLI matrix) has no siblings on disk,
  // and resolving its package imports would read every config above it for nothing.
  if (index.readModule(callerPath) === undefined) return []
  const out: ImportedBinding[] = []
  for (const imp of (program.body as Node[] | undefined) ?? []) {
    if (imp.type !== 'ImportDeclaration' || imp.importKind === 'type') continue
    const spec = imp.source?.value as string | undefined
    if (spec === undefined || !index.isAppImport(callerPath, spec)) continue
    const mod = index.resolve(callerPath, spec)
    if (mod === undefined) continue
    for (const sp of (imp.specifiers as Node[] | undefined) ?? []) {
      if (sp.importKind === 'type' || sp.type === 'ImportNamespaceSpecifier') continue
      const exportName = sp.type === 'ImportDefaultSpecifier' ? 'default' : ((sp.imported.name ?? sp.imported.value) as string)
      const found = index.resolveExport(mod.path, exportName, view)
      if ('reason' in found) continue
      out.push({
        local: sp.local.name as string,
        name: found.name,
        path: found.path,
        state: <T>(key: string): T | undefined => {
          const parsed = index.program(found.path, view, (source) => resolution.parse(source, found.path))

          return parsed === undefined ? undefined : (scanStateOf(parsed)?.get(key) as T | undefined)
        },
      })
    }
  }

  return out
}

/** One import of the file being compiled, resolved to a declaration a compiled sibling makes natively. */
export interface ImportedDeclarations {
  /** Components declared by a sibling: typed at the call site exactly like a same-file one, never emitted here. */
  readonly components: ComponentIR[]
  /** Plain (non-reactive) module bindings a sibling exports: typed here, declared (module-visible) by the sibling. */
  readonly moduleDecls: ModuleDeclIR[]
  /** Helper functions a sibling exports: called here like a same-file helper, declared by the sibling. */
  readonly helperFns: Extract<DeclIR, { kind: 'function' }>[]
  /** Module items a sibling declares that its owner marks `shared`, `external` here (lowered, not declared). */
  readonly moduleItems: ExtModuleItem[]
  /**
   * The sibling's structs and enums the declarations above name (a component's props, a const's type, a helper's
   * signature — and what those name in turn), `external`: they TYPE this file (an object literal passed to a lifted
   * prop struct is that struct, a string literal passed to a union prop is its enum case) and the sibling declares them.
   */
  readonly structs: StructIR[]
  readonly enums: EnumIR[]
  /** The local names above — a parser must not treat them as unknown imports. */
  readonly names: ReadonlySet<string>
  /** Every used import of an app module by local name: the declaration it binds, or why native code cannot reach it. */
  readonly bindings: ReadonlyMap<string, ImportBinding>
  readonly warnings: string[]
}

/** What one import of an app module binds natively. */
export interface ImportBinding {
  readonly spec: string
  /** The declaration the import resolves to, in a file this build compiles or not. */
  readonly home: ResolvedExport | undefined
  /** The warning that says why native code cannot reach the import; undefined when it works. */
  readonly unreachable: string | undefined
  /**
   * Nothing declares the import natively, so a read of it left in the finished IR refuses the file (`compiler.ts`). Not
   * so for an unresolved path alias, which a compiled file may still declare, or for a namespace, where the code reads
   * its members.
   */
  readonly undeclared: boolean
}

export interface ImportResolution {
  readonly index: ModuleIndex
  /** How this target reads a sibling's source (the file being compiled was read the same way). */
  readonly view: SourceView
  /** Parse a sibling's source, as `view` read it, the way the file being compiled is parsed. */
  readonly parse: (source: string, path: string) => ParseResult
  /** Whether an item type's owner declares it visible to other files (`ModuleItemEmitter.shared`). */
  readonly isSharedItem: (item: ExtModuleItem) => boolean
}

const EMPTY: ImportedDeclarations = Object.freeze({
  components: [],
  moduleDecls: [],
  helperFns: [],
  moduleItems: [],
  structs: [],
  enums: [],
  names: new Set<string>(),
  bindings: new Map<string, ImportBinding>(),
  warnings: [],
})

/**
 * Resolve every value import of a relative module in `source` (the file being compiled, at `filename`) to the
 * declaration it binds, and collect what each one IS natively. An import that resolves to something native code
 * cannot reach from here is NAMED: an aliased import (natively, a declaration has one name across the app's files),
 * and a binding of a module the native build does not compile (a `.ts` file declares nothing natively).
 */
export function importedDeclarations(source: string, filename: string | undefined, resolution: ImportResolution): ImportedDeclarations {
  if (filename === undefined || !/\bimport\b/.test(source)) return EMPTY
  const callerPath = isAbsolute(filename) ? filename : resolve(filename)
  const { index } = resolution
  if (index.readModule(callerPath) === undefined) return EMPTY
  const parsed = parseModule(callerPath, source)
  if (parsed.errors.length > 0) return EMPTY
  const out: Collected = {
    components: [],
    moduleDecls: [],
    helperFns: [],
    moduleItems: [],
    structs: [],
    enums: [],
    names: new Set<string>(),
    bindings: new Map<string, ImportBinding>(),
    warnings: [],
  }
  const used = referencedNames(parsed.program as Node)
  const members = namespaceMembers(parsed.program as Node)
  for (const imp of (parsed.program as Node).body as Node[]) {
    if (imp.type !== 'ImportDeclaration' || imp.importKind === 'type') continue
    const spec = imp.source.value as string
    if (!index.isAppImport(callerPath, spec)) continue
    const mod = index.resolve(callerPath, spec)
    for (const sp of imp.specifiers as Node[]) {
      if (sp.importKind === 'type' || !used.has(sp.local.name)) continue
      if (sp.type === 'ImportNamespaceSpecifier') {
        const ofApp = (members.get(sp.local.name) ?? []).filter((member) => !isMemberOfPackage({ path: callerPath, module: spec, name: '*' }, member, resolution))
        const warning = namespaceWarning(sp.local.name as string, spec, ofApp)
        if (warning !== undefined) out.warnings.push(warning)
        out.bindings.set(sp.local.name as string, { spec, home: undefined, unreachable: warning, undeclared: false })
        continue
      }
      const exportName = sp.type === 'ImportDefaultSpecifier' ? 'default' : ((sp.imported.name ?? sp.imported.value) as string)
      bindImport({ local: sp.local.name as string, exportName, spec, path: mod?.path, alias: !isRelative(spec), members: members.get(sp.local.name) ?? [] }, resolution, out)
    }
  }
  carryDeclaringModuleItems(parsed.program as Node, callerPath, resolution, out)

  return out
}

/**
 * The shared module items (a store) that the module DECLARING one of this file's value imports itself imports, carried
 * here `external`. An imported value can carry an expression of its declaring file into this one: an `@pyreon/http`
 * client's `bearer(() => useSession().store.token())` token is built into each request where the request is sent (#5162).
 * A shared item is one app-wide declaration natively (a store's singleton), so the expression lowers here exactly as in
 * its own file once the name it reads is known here. Only a name this file never mentions is carried (here it can then
 * mean nothing else), each under its declared name (the declaring module may import it under an alias), and a name two declaring modules
 * carry to different items is carried by neither. Whoever lowers such an expression still checks each name it reads
 * resolves to the same declaration (`ImportedBinding`), as the http plugin does.
 */
function carryDeclaringModuleItems(program: Node, callerPath: string, resolution: ImportResolution, out: Collected): void {
  const declaring = new Set(valueImportsIn(program, callerPath, resolution).flatMap(({ found }) => (found.path === callerPath ? [] : [found.path])))
  if (declaring.size === 0) return
  const mentioned = identifierNames(program)
  const carried = new Map<string, { readonly key: string; readonly item: ExtModuleItem } | null>()
  for (const path of declaring) {
    // Keyed by the DECLARED name, the one native name the item has in every file, however the declaring module
    // spells its import (`import { useSession as useS }` there carries `useSession`).
    for (const { found } of appImportsOf(path, resolution)) {
      const name = found.name
      if (mentioned.has(name) || out.names.has(name)) continue
      const item = sharedItem(found, resolution)
      if (item === undefined) continue
      const key = `${found.path}\0${name}`
      const prior = carried.get(name)
      carried.set(name, prior === undefined || prior?.key === key ? { key, item } : null)
    }
  }
  for (const [name, c] of carried) {
    if (c === null) continue
    out.moduleItems.push({ ...c.item, external: true })
    out.names.add(name)
  }
}

/** The module item a compiled module declares as `found`, or undefined. */
function sharedItem(found: ResolvedExport, resolution: ImportResolution): ExtModuleItem | undefined {
  if (!resolution.index.compiles(found.path)) return undefined
  const what = declarationIn(found, resolution)

  return what?.kind === 'item' ? what.item : undefined
}

/** Every value import of an app module in the module at `path`, resolved to its declaration (memoized on the index). */
function appImportsOf(path: string, resolution: ImportResolution): readonly { local: string; found: ResolvedExport }[] {
  // Once per module and view, as the index's other per-module facts: every file importing from `path` asks again.
  return resolution.index.memo(`carry-imports\0${resolution.view.key}\0${path}`, () => appImportsUncached(path, resolution))
}

function appImportsUncached(path: string, resolution: ImportResolution): { local: string; found: ResolvedExport }[] {
  const source = resolution.index.source(path, resolution.view)
  if (source === undefined || !/\bimport\b/.test(source)) return []
  const parsed = parseModule(path, source)
  if (parsed.errors.length > 0) return []

  return valueImportsIn(parsed.program as Node, path, resolution)
}

/** The value imports of app modules in `program` (the module at `path`), each resolved to its declaration. */
function valueImportsIn(program: Node, path: string, resolution: ImportResolution): { local: string; found: ResolvedExport }[] {
  const { index, view } = resolution
  const out: { local: string; found: ResolvedExport }[] = []
  for (const imp of program.body as Node[]) {
    if (imp.type !== 'ImportDeclaration' || imp.importKind === 'type' || !index.isAppImport(path, imp.source.value as string)) continue
    const mod = index.resolve(path, imp.source.value as string)
    for (const sp of mod === undefined ? [] : (imp.specifiers as Node[])) {
      if (sp.importKind === 'type' || sp.type === 'ImportNamespaceSpecifier') continue
      const found = index.resolveExport(mod!.path, sp.type === 'ImportDefaultSpecifier' ? 'default' : ((sp.imported.name ?? sp.imported.value) as string), view)
      if (!('reason' in found)) out.push({ local: sp.local.name as string, found })
    }
  }

  return out
}

/** Every identifier name anywhere in `program` (references, bindings, imports). */
function identifierNames(program: Node): Set<string> {
  const out = new Set<string>()
  const visit = (n: unknown): void => {
    if (n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const c of n) visit(c)
      return
    }
    const node = n as Node
    if ((node.type === 'Identifier' || node.type === 'JSXIdentifier') && typeof node.name === 'string') out.add(node.name)
    for (const k of Object.keys(node)) if (k !== 'type' && k !== 'start' && k !== 'end') visit(node[k])
  }
  visit(program.body)

  return out
}

/** Collect what one import binds, and record where it is declared. */
function bindImport(site: ImportSite, resolution: ImportResolution, out: Collected): void {
  const warning = collectImport(site, resolution, out)
  if (warning !== undefined) out.warnings.push(warning)
  const home = site.path === undefined ? undefined : resolution.index.resolveExport(site.path, site.exportName, resolution.view)
  out.bindings.set(site.local, {
    spec: site.spec,
    home: home === undefined || 'reason' in home ? undefined : home,
    unreachable: warning,
    undeclared: warning !== undefined && (site.path !== undefined || !site.alias),
  })
}

/**
 * A namespace import of an app module read as `UI.Panel` / `<UI.Panel>` / `UI.helper()`: an app's files compile into
 * ONE Swift module / Kotlin package, where there are no module namespaces, so `UI` names nothing natively (the emit
 * spelled `UI_Panel(…)`, which does not compile). Named with the members it uses; a namespace used only in types
 * declares nothing and is not named.
 */
function namespaceWarning(local: string, spec: string, used: readonly string[]): string | undefined {
  if (used.length === 0) return undefined
  const names = [...new Set(used)].sort()

  return `\`${local}\` is a namespace import of the app module '${spec}' (\`import * as ${local}\`), read here as ${names.map((n) => `\`${local}.${n}\``).join(', ')}; an app's files compile into one Swift module / Kotlin package, which has no module namespaces, so the native emit cannot reach \`${local}.${names[0]}\` and the build fails. Import the names instead: \`import { ${names.join(', ')} } from '${spec}'\`.`
}

/** What the member `name` of everything that the module at `path` exports binds. A member is as the author wrote it, and a declaration as `view` spells it. */
export function resolveMember(index: ModuleIndex, path: string, name: string, view: SourceView): ResolvedExport | UnresolvedExport {
  const found = index.resolveExport(path, name, view)
  const spelled = view.spelled(name)

  return 'reason' in found && found.standsFor === undefined && spelled !== name ? index.resolveExport(path, spelled, view) : found
}

/** Whether `member`, read off everything that `space` names, is an export of a Pyreon package. The parser gives such a member the package's name, so nothing is left of the namespace. */
function isMemberOfPackage(space: ImportedFrom, member: string, { index, view }: ImportResolution): boolean {
  if (!index.isAppImport(space.path, space.module)) return space.module.startsWith('@pyreon/')
  const file = index.resolve(space.path, space.module)
  const found = file && resolveMember(index, file.path, member, view)
  const [site, other] = (found && 'reason' in found && found.standsFor) || []

  return site !== undefined && other === undefined && site.name !== '*' && site.module.startsWith('@pyreon/')
}

/** Whether `found` is a namespace, and all the `members` that the file reads off it are exports of a package. */
function isReadAsPackage({ standsFor: [space] = [] }: UnresolvedExport, members: readonly string[], resolution: ImportResolution): boolean {
  return space?.name === '*' && members.length > 0 && members.every((member) => isMemberOfPackage(space, member, resolution))
}

/** Namespace binding → the members read off it in VALUE positions (`ns.x`, `ns.x()`, `<ns.X>`); types are skipped. */
function namespaceMembers(program: Node): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const add = (ns: string, member: string): void => {
    const list = out.get(ns) ?? []
    list.push(member)
    out.set(ns, list)
  }
  const visit = (n: Node): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const c of n) visit(c)
      return
    }
    if (isTypeOrImportNode(n)) return
    const read = namespaceRead(n)
    if (read !== undefined) add(read[0], read[1])
    for (const k of Object.keys(n)) if (k !== 'type' && k !== 'start' && k !== 'end') visit(n[k])
  }
  visit(program.body)

  return out
}

/** A node whose subtree reads no value: an import, or a type (a cast's expression is still a value). */
function isTypeOrImportNode(n: Node): boolean {
  if (n.type === 'ImportDeclaration') return true
  if (typeof n.type !== 'string' || !n.type.startsWith('TS')) return false

  return n.type !== 'TSAsExpression' && n.type !== 'TSNonNullExpression' && n.type !== 'TSSatisfiesExpression'
}

/** `[namespace, member]` for a `ns.member` / `<ns.Member>` read, else `undefined`. */
function namespaceRead(n: Node): readonly [string, string] | undefined {
  if (n.type === 'MemberExpression' && n.object?.type === 'Identifier' && n.property?.type === 'Identifier' && n.computed !== true) {
    return [n.object.name as string, n.property.name as string]
  }
  if (n.type === 'JSXMemberExpression' && n.object?.type === 'JSXIdentifier') return [n.object.name as string, n.property.name as string]

  return undefined
}

type Collected = {
  -readonly [K in keyof ImportedDeclarations]: K extends 'names' ? Set<string> : K extends 'bindings' ? Map<string, ImportBinding> : ImportedDeclarations[K]
}

/** One imported binding: `local`, imported as `exportName` from `spec` (found at `path`, or not found). */
interface ImportSite {
  readonly local: string
  readonly exportName: string
  readonly spec: string
  readonly path: string | undefined
  /** `spec` is a path alias, not a relative specifier. */
  readonly alias: boolean
  /** The members the file reads off `local`. */
  readonly members: readonly string[]
}

/**
 * Why a relative import resolved to no module: an asset (`./logo.svg`) may well exist, but PMTC reads only TypeScript,
 * JavaScript and JSON, so saying it was not found would send the author looking for a file that is there.
 */
export function notFoundReason(spec: string): string {
  const ext = /\.([A-Za-z0-9]+)$/.exec(spec)?.[1]

  return ext !== undefined && !/^(?:[cm]?[jt]sx?|json)$/.test(ext)
    ? `is a \`.${ext}\` file, and native code reads only TypeScript, JavaScript and JSON (a \`.${ext}\` import has no native lowering)`
    : 'was not found next to this file'
}

/** The message for a declaration whose file, at `path`, native code is not made from. */
function notCompiled({ local, spec }: ImportSite, path: string, what: string): string {
  const why = isCompiledModule(path)
    ? `which this build does not compile (it is outside the build's source directory)`
    : `which the native build does not compile (only \`.tsx\` sources are emitted)`

  return `\`${local}\` is imported from '${spec}', ${why}, so no native file declares the ${what} and every use of it here fails to build. Move it into a \`.tsx\` module the build compiles.`
}

/** Resolve one import into `out`; returns the warning that names it when native code cannot reach it. */
function collectImport(site: ImportSite, resolution: ImportResolution, out: Collected): string | undefined {
  const { local, spec } = site
  // A hook that does not resolve is named by `inline-hooks.ts`, which inlines the ones that do.
  const quiet = HOOK_NAME.test(local)
  const unresolved = (why: string): string | undefined =>
    quiet ? undefined : `\`${local}\` is imported from '${spec}', which ${why}, so nothing declares it natively and every use of it here fails to build.`
  if (site.path === undefined) {
    // An alias the config claims but no file answers: PMTC cannot see what it binds, which is not the same as knowing
    // nothing declares it — so say what is known, and what follows if no compiled file declares it.
    if (site.alias) {
      return quiet
        ? undefined
        : `\`${local}\` is imported from '${spec}', a path alias PMTC could not resolve to a file (it reads tsconfig.json / jsconfig.json \`paths\`, \`baseUrl\`, \`extends\` and \`references\`, not a bundler-only alias such as Vite's \`resolve.alias\`), so nothing about \`${local}\` could be checked: each use is emitted by that name, untyped. If no compiled \`.tsx\` file declares \`${local}\`, the native build fails there; if it is an app component, its call site is lowered without its declared props (an \`on*\` callback or a render prop is dropped, and Swift's argument order is not known), which fails to build too. Declare the alias in tsconfig.json \`paths\`, or import it relatively.`
    }

    return unresolved(notFoundReason(spec))
  }
  const found = resolution.index.resolveExport(site.path, site.exportName, resolution.view)
  const isCompiled = (path: string): boolean => resolution.index.compiles(path)
  if ('reason' in found) {
    if (isReadAsPackage(found, site.members, resolution)) return undefined
    const { declaredAt } = found

    return declaredAt === undefined || quiet || isCompiled(declaredAt.path) ? unresolved(found.reason) : notCompiled(site, declaredAt.path, `value \`${local}\``)
  }
  const what = declarationIn(found, resolution)
  if (what === undefined) return undefined
  // A hook from a file the build does not compile is inlined where its call is a whole statement; a call that survives
  // inlining is named by `inline-hooks.ts` (`remainingImportedHookCalls`), never here.
  if (!isCompiled(found.path)) return quiet ? undefined : notCompiled(site, found.path, `${what.kind} \`${found.name}\``)
  if (local !== found.name) {
    return `\`${local}\` is imported from '${spec}' under another name than the ${what.kind} \`${found.name}\` it binds; an app's files compile into one Swift module / Kotlin package, where a declaration has ONE name, so the native emit cannot reach it as \`${local}\`. Import it under its declared name \`${found.name}\` (through any \`export { … as … }\` or default export on the way, too).`
  }
  if (what.kind === 'component') out.components.push(what.component)
  else if (what.kind === 'const') out.moduleDecls.push(what.decl)
  else if (what.kind === 'helper') out.helperFns.push(what.fn)
  else out.moduleItems.push({ ...what.item, external: true })
  if (what.kind !== 'item') addNamedTypes(what.kind === 'component' ? what.component.props : what.kind === 'const' ? what.decl.type : what.fn, what.program, out)
  out.names.add(local)

  return undefined
}

type Declaration = { readonly program: ParseResult } & (
  | { readonly kind: 'component'; readonly component: ComponentIR }
  | { readonly kind: 'const'; readonly decl: ModuleDeclIR }
  | { readonly kind: 'helper'; readonly fn: Extract<DeclIR, { kind: 'function' }> }
  | { readonly kind: 'item'; readonly item: ExtModuleItem }
)

/** Add the structs / enums of `program` that `value` names (by `typeRef`), and those they name, as `external`. */
function addNamedTypes(value: unknown, program: ParseResult, out: { structs: StructIR[]; enums: EnumIR[] }): void {
  const pending: unknown[] = [value]
  while (pending.length > 0) {
    const n = pending.pop()
    if (n === null || typeof n !== 'object') continue
    if (Array.isArray(n)) {
      pending.push(...n)
      continue
    }
    const node = n as { kind?: unknown; name?: unknown }
    if (node.kind === 'typeRef' && typeof node.name === 'string') {
      const name = node.name
      const struct = program.structs.find((st) => st.name === name)
      if (struct !== undefined && !struct.external && !out.structs.some((st) => st.name === name)) {
        out.structs.push({ ...struct, external: true })
        pending.push(struct.fields)
      }
      const en = program.enums.find((e) => e.name === name)
      if (en !== undefined && !en.external && !out.enums.some((e) => e.name === name)) out.enums.push({ ...en, external: true })
    }
    pending.push(...Object.values(node))
  }
}

/** What the declaration `found` is natively, read from its module's own parse; `undefined` for anything else. */
function declarationIn(found: ResolvedExport, resolution: ImportResolution): Declaration | undefined {
  const program = resolution.index.program(found.path, resolution.view, (source) => resolution.parse(source, found.path))
  if (program === undefined) return undefined
  // A `use*` export is a HOOK: JSX cannot render a lowercase tag as a component, so the parser's component reading of a
  // zero-parameter `useX()` is never how it is used. Hooks are `inline-hooks.ts`'s (inlined, or named when a call
  // survives), so they are not declarations of the sibling here.
  if (HOOK_NAME.test(found.name)) {
    const fn = program.helperFns.find((h) => h.name === found.name)
    if (fn !== undefined) return { kind: 'helper', fn, program }
    // A store (`export const useAuth = defineStore(…)`) is a module item, named like a hook.
    const item = program.moduleItems.find((it) => it.name === found.name)

    return item !== undefined && resolution.isSharedItem(item) ? { kind: 'item', item, program } : undefined
  }
  const component = program.components.find((c) => c.name === found.name)
  if (component !== undefined) return { kind: 'component', component, program }
  const fn = program.helperFns.find((h) => h.name === found.name)
  if (fn !== undefined) return { kind: 'helper', fn, program }
  const decl = program.moduleDecls.find((md) => md.name === found.name)
  // Module state is named by `imported-module-state.ts`; it has no cross-file lowering.
  if (decl !== undefined) return decl.reactive === undefined ? { kind: 'const', decl, program } : undefined
  const item = program.moduleItems.find((it) => it.name === found.name)
  if (item !== undefined && resolution.isSharedItem(item)) return { kind: 'item', item, program }

  return undefined
}

/** Every identifier the program READS or renders (JSX tags included) outside its import declarations. */
function referencedNames(program: Node): Set<string> {
  const out = new Set<string>()
  const visit = (n: Node): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const c of n) visit(c)
      return
    }
    // `typeof X` as a TYPE reads no value: an import used only there needs nothing declared natively.
    if (n.type === 'ImportDeclaration' || n.type === 'TSTypeQuery') return
    if ((n.type === 'Identifier' || n.type === 'JSXIdentifier') && typeof n.name === 'string') out.add(n.name)
    for (const k of Object.keys(n)) if (k !== 'type' && k !== 'start' && k !== 'end') visit(n[k])
  }
  visit(program.body)

  return out
}
