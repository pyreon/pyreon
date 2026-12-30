/**
 * One native name for each type of an app.
 *
 * In TypeScript each file has its types to itself, and a type can have the name of a value. The files of an app compile
 * into one Swift module and one Kotlin package, where types, components and functions have their names together. So before
 * anything reads a file, each type in it gets the name that the whole app has for it, at its declaration and at every use,
 * imports and re-exports included:
 *
 *   - the author's name, where native code can have it;
 *   - with `_` for a character that a native name cannot hold (`Book$`), and after a word of the language (`open`);
 *   - with the name of its file at the end where another type or a component has that name already (`Props_Card`). Of
 *     several types the only exported one keeps its name.
 *
 * A constant gives way to a type: `const Book = s.object({ … })` beside `type Book` is `BookValue`, wherever an import
 * names it. The type is what other files write down, and what a decoder takes.
 *
 * An import under another name (`import type { Item as Row }`) and a type of a namespace import (`models.Item`) read as the
 * import of the type itself: there is no second name for a type in native code. A message has the names of the file, as
 * after every other step that writes it anew (`source-trace.ts`).
 */
import { isAbsolute, resolve } from 'node:path'
import { isBuiltInTag } from './canonical-primitives'
import { kotlinIdent, localBase, swiftIdent } from './identifier-safety'
import { KOTLIN_RESERVED_NAMES } from './kotlin-reserved-names'
import { type ModuleIndex, pathKey } from './module-index'
import { parseModule } from './module-language'
import { applyEdits } from './source-trace'
import { isSwiftReservedName, type RenamedBindings, Renamer } from './swift-reserved-rename'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

interface DeclaredValue {
  /** Whether it is a constant and no function: one that gives way to a type of its name. */
  readonly isConstant: boolean
  readonly isExported: boolean
}

/** A name of a file that stands for one of the module `from`, or for one of the file itself. */
interface PassedOn {
  readonly name: string
  readonly from: string | undefined
}

/** What one file declares at its top level, as far as the names of types go, and what it takes from others and gives them. */
interface FileNames {
  /** Each type, and whether another file can import it. */
  readonly types: ReadonlyMap<string, boolean>
  /** The types that are values as well: an `enum`. */
  readonly enums: ReadonlySet<string>
  /** The types whose class in Kotlin a call with a block alone could make. */
  readonly takingBlocks: ReadonlySet<string>
  readonly values: ReadonlyMap<string, DeclaredValue>
  readonly imports: ReadonlyMap<string, PassedOn>
  readonly exports: ReadonlyMap<string, PassedOn>
  /** The modules of `export * from`. */
  readonly everythingOf: readonly string[]
}

/** What native code calls the types of an app, and the constants that share a name with one. */
export interface TypeNames {
  /** The name of the type `name` of the file at `path`; `undefined` when that file declares no such type. */
  readonly of: (path: string, name: string) => string | undefined
  /** The name of the value `name` of the file at `path`, where it is another one than the author's. */
  readonly ofValue: (path: string, name: string) => string | undefined
  /** What the author calls the type or the value that is `native` in the app. */
  readonly author: (native: string) => string
  /** Text with none of these, and with nothing imported under another name, has its native names already. */
  readonly others: ReadonlySet<string>
  /** Whether a file exports a type by default. */
  readonly hasDefault: boolean
}

/** A file of the app. */
interface AppFile {
  readonly path: string
  readonly source: string
}

const TYPE_DECLARATIONS: ReadonlySet<string> = new Set(['TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSEnumDeclaration'])

/** What the text of a file can declare or import: the parser decides where it matters. */
const DECLARES_TYPE = /\b(?:interface|type|enum)\s+([\p{ID_Start}$_][\p{ID_Continue}$]*)/gu
const DECLARES_VALUE = /\b(?:function\*?|const|let|var|class)\s+([\p{ID_Start}$_][\p{ID_Continue}$]*)/gu
const IMPORTS = /\b(?:from|import)\s*\(?\s*['"]([^'"\n]+)['"]/g
/** An import or an export of a name as another one. */
const RENAMES = /\b(?:import|export)\b[^{;'"]*\{[^{}'"]*\bas\b/
/** `import * as models`, whose types native code has without the `models.`. */
const NAMESPACE_IMPORTS = /\bimport\s+(?:type\s+)?(?:[\p{ID_Start}$_][\p{ID_Continue}$]*\s*,\s*)?\*\s*as\b/u
/** An import of what a file exports by default: the name is the importing file's own. */
const DEFAULT_IMPORTS = /\bimport\s+(?:type\s+)?[\p{ID_Start}$_][\p{ID_Continue}$]*\s*(?:,|from\b)/u
const DEFAULT_EXPORTS = /\bexport\s+default\s+(?:interface\s+)?([\p{ID_Start}$_][\p{ID_Continue}$]*)|\b([\p{ID_Start}$_][\p{ID_Continue}$]*)\s+as\s+default\b/gu
const EXPORT_LISTS = /\bexport\s*(?:type\s*)?\{([^{}'"]*)\}/g

const namesIn = (source: string, declaration: RegExp): string[] => [...source.matchAll(declaration)].map((m) => m[1]!)

function statementsOf({ path, source }: AppFile): readonly Node[] {
  const parsed = parseModule(path, source)

  return parsed.errors.some((e: Node) => e.severity !== 'Warning') ? [] : ((parsed.program as Node).body as Node[])
}

const nameOf = (id: Node): string => (id.name ?? id.value) as string

/** What an import takes from its module. */
const importedName = (sp: Node): string => (sp.type === 'ImportDefaultSpecifier' ? 'default' : nameOf(sp.imported))

const FUNCTIONS: ReadonlySet<string> = new Set(['ArrowFunctionExpression', 'FunctionExpression'])

/** What a declaration sets a name to, without the marks that only TypeScript reads. */
function withoutMarks(init: Node): Node {
  let value = init
  while (value?.expression !== undefined && /^(?:TS|Parenthesized)/.test(value.type)) value = value.expression

  return value
}

/** What the imports and the exports of a file pass on, and the names of its own that it exports in a list or by default (`listed`). */
function passedOnBy(body: readonly Node[]) {
  const imports = new Map<string, PassedOn>()
  const exports = new Map<string, PassedOn>()
  const everythingOf: string[] = []
  const listed: { name: string; isType: boolean }[] = []
  for (const stmt of body) {
    const from = stmt.source?.value as string | undefined
    if (stmt.type === 'ImportDeclaration') {
      for (const sp of stmt.specifiers as Node[]) if (sp.type !== 'ImportNamespaceSpecifier') imports.set(sp.local.name, { name: importedName(sp), from })
    } else if (stmt.type === 'ExportAllDeclaration' && !stmt.exported) everythingOf.push(from!)
    else if (stmt.type === 'ExportNamedDeclaration') {
      for (const sp of stmt.specifiers as Node[]) {
        exports.set(nameOf(sp.exported), { name: nameOf(sp.local), from })
        if (from === undefined) listed.push({ name: nameOf(sp.local), isType: stmt.exportKind === 'type' || sp.exportKind === 'type' })
      }
    } else if (stmt.type === 'ExportDefaultDeclaration') {
      const name = (stmt.declaration.id ?? stmt.declaration).name as string | undefined
      if (name === undefined) continue
      exports.set('default', { name, from })
      listed.push({ name, isType: false })
    }
  }

  return { imports, exports, everythingOf, listed }
}

function declaredBy(body: readonly Node[]): FileNames {
  const { listed, ...passedOn } = passedOnBy(body)
  const types = new Map<string, boolean>()
  const enums = new Set<string>()
  const takingBlocks = new Set<string>()
  const values = new Map<string, DeclaredValue>()
  for (const stmt of body) {
    const d = stmt.declaration ?? stmt
    const isExported = stmt.type === 'ExportNamedDeclaration' && Boolean(stmt.declaration)
    const own: string[] = []
    if (TYPE_DECLARATIONS.has(d.type)) {
      own.push(d.id.name)
      types.set(d.id.name, isExported || types.get(d.id.name) === true)
      if (d.type === 'TSEnumDeclaration') enums.add(d.id.name)
      if (takesBlock(d)) takingBlocks.add(d.id.name)
    } else {
      for (const { id, init } of d.type === 'VariableDeclaration' ? (d.declarations as Node[]) : [d]) {
        if (id?.type !== 'Identifier') continue
        own.push(id.name)
        values.set(id.name, { isConstant: d.type === 'VariableDeclaration' && !FUNCTIONS.has(withoutMarks(init)?.type), isExported })
      }
    }
    if (isExported) for (const name of own) passedOn.exports.set(name, { name, from: undefined })
  }
  for (const { name, isType } of listed) {
    if (types.has(name)) types.set(name, true)
    if (values.has(name) && !isType) values.set(name, { ...values.get(name)!, isExported: true })
  }

  return { types, enums, takingBlocks, values, ...passedOn }
}

/** One declaration of the app. */
const keyOf = (path: string, name: string): string => `${pathKey(path)}#${name}`

/** The names of the app's file at `path`. */
const namesAt = (path: string, index: ModuleIndex): FileNames => index.memo(`names-at\0${pathKey(path)}`, () => declaredBy(statementsOf({ path, source: index.readModule(path) ?? '' })))

/**
 * The declaration that the file at `path` exports as `name`. A constant that only gives something another name
 * (`export const Row = Card`) is a declaration here, unlike in what the index resolves.
 */
function declarationOf(path: string, name: string, index: ModuleIndex, seen = new Set<string>()): { path: string; name: string } | undefined {
  const key = keyOf(path, name)
  if (seen.has(key)) return undefined
  seen.add(key)
  const file = namesAt(path, index)
  const follow = ({ from, name: imported }: PassedOn): { path: string; name: string } | undefined => {
    const next = from !== undefined && index.isAppImport(path, from) ? index.resolve(path, from) : undefined

    return next && declarationOf(next.path, imported, index, seen)
  }
  const found = file.exports.get(name)
  if (found === undefined) {
    for (const from of name === 'default' ? [] : file.everythingOf) {
      const other = follow({ from, name })
      if (other !== undefined) return other
    }

    return undefined
  }
  if (found.from !== undefined) return follow(found)
  if (file.types.has(found.name) || file.values.has(found.name)) return { path, name: found.name }
  const imported = file.imports.get(found.name)

  return imported && follow(imported)
}

/** The layouts of Compose that a model of an app can share its name with: a call of the one is no call of the other, but for `takesBlock`. */
const KOTLIN_LAYOUTS: ReadonlySet<string> = new Set(['Box', 'Column', 'Row'])

const isKotlinName = (name: string): boolean => KOTLIN_RESERVED_NAMES.has(name) || /^P(?:yreon|YREON_)/.test(name)

/**
 * The name native code would have for a type `name` if the app had no other: no character it cannot hold, no word of the
 * language, and in Kotlin no name of the platform and its runtimes. Swift's own names come after (`swift-reserved-rename.ts`).
 * A type whose call can be one of a layout (`isLayout`) has another name than that.
 */
function nativeName(name: string, target: string, isLayout = false): string {
  const base = localBase(name)
  const isFree = target === 'swift' ? swiftIdent(base) === base : kotlinIdent(base) === base && (!isKotlinName(base) || (KOTLIN_LAYOUTS.has(base) && !isLayout))

  return isFree ? base : `${base}_`
}

/** Whether a component, a function or a constant cannot be called `name`: the compiler writes an element of that name, or Kotlin has it. */
const isReservedValue = (name: string, target: string): boolean => (target === 'kotlin' ? isKotlinName(name) || isBuiltInTag(name) : isBuiltInTag(name) && !isSwiftReservedName(name))

const FUNCTION_TYPES: ReadonlySet<string> = new Set(['TSFunctionType', 'TSMethodSignature'])

/** Whether `Row { … }` can be a call of the class that a type is in Kotlin: its last member is a function, and it has no other that a call must give. */
function takesBlock(d: Node): boolean {
  const members = (d.body?.body ?? withoutMarks(d.typeAnnotation)?.members) as Node[] | undefined
  if (members === undefined || d.type === 'TSEnumDeclaration') return false
  const last = members.at(-1)
  if (last === undefined) return (d.extends?.length ?? 0) > 0

  return FUNCTION_TYPES.has((last.typeAnnotation?.typeAnnotation ?? last).type) && members.slice(0, -1).every((member) => member.optional === true)
}

/** `roots`, and every file of the app that one of them reaches. */
function filesFrom(roots: readonly AppFile[], index: ModuleIndex): AppFile[] {
  const files = new Map(roots.map((file) => [pathKey(file.path), file]))
  // A map gives back in turn what it takes in while it is read.
  for (const { path, source } of files.values()) {
    // A file compiled from memory has none beside it, and each of its packages would be looked up in every `tsconfig` above.
    if (index.readModule(path) === undefined) continue
    for (const spec of new Set(namesIn(source, IMPORTS))) {
      const next = index.isAppImport(path, spec) ? index.resolve(path, spec) : undefined
      if (next !== undefined && /\.[cm]?tsx?$/.test(next.path) && !files.has(pathKey(next.path))) files.set(pathKey(next.path), { path: next.path, source: next.source })
    }
  }

  return [...files.values()]
}

/** The last `count` parts of a file's path as the end of a name: `routes/index.tsx` is `index`, then `routes_index`. */
function fileName(path: string, count: number): string {
  const parts = path.replace(/\.[^./\\]+$/, '').split(/[/\\]/).map((part) => part.replace(/\W+/g, ''))

  return parts.filter((part) => part !== '').slice(-count).join('_')
}

interface OneType {
  readonly path: string
  readonly name: string
  readonly isExported: boolean
}

/** Which of several types keeps the native name they share: the only one written that way, or the only exported one of those. */
function keeperOf(shared: string, types: readonly OneType[]): OneType | undefined {
  const asWritten = types.filter(({ name }) => name === shared)
  const candidates = asWritten.length === 1 ? asWritten : asWritten.filter(({ isExported }) => isExported)

  return candidates.length === 1 ? candidates[0] : undefined
}

/** A name for each of `types`, which cannot be called `shared`: with the shortest part of its path that tells them apart. */
function namedByFile(shared: string, types: readonly OneType[], taken: ReadonlySet<string>): Map<OneType, string> {
  const stem = shared.replace(/_+$/, '')
  for (let count = 1; count <= 8; count++) {
    const names = new Map(types.map((type) => [type, `${stem}_${fileName(type.path, count)}`]))
    if (new Set(names.values()).size === types.length && ![...names.values()].some((name) => taken.has(name))) return names
  }
  const names = new Map<OneType, string>()
  let number = 2
  for (const type of types) {
    while (taken.has(`${stem}_${number}`)) number++
    names.set(type, `${stem}_${number++}`)
  }

  return names
}

/** The app's names in native code, while they are given: each type and value by `keyOf`. */
class NamesGiven {
  readonly types = new Map<string, string>()
  readonly values = new Map<string, string>()
  /** What the author calls whatever has another name in native code, by that name. */
  readonly authors = new Map<string, string>()

  /** `taken`: what a new name cannot be. `others`: the names that native code has another one for. */
  constructor(
    private readonly taken: Set<string>,
    readonly others: Set<string>,
  ) {}

  /** Give `types`, which would all be `native`, a name each. A component or a function can have it already (`isTaken`). */
  addTypes(native: string, types: readonly OneType[], isTaken: boolean): void {
    const only = types.length === 1 ? types[0] : keeperOf(native, types)
    const keeper = isTaken ? undefined : only
    const byFile = namedByFile(native, types.filter((type) => type !== keeper), this.taken)
    for (const type of types) {
      const name = byFile.get(type) ?? native
      this.types.set(keyOf(type.path, type.name), name)
      this.add(type.name, name)
    }
  }

  /** Give the value `name` of the file at `path` its name with `end`, and a number where that one is taken. */
  addValue(path: string, name: string, end: string): string {
    const wanted = `${localBase(name)}${end}`
    let native = wanted
    for (let number = 2; this.taken.has(native); number++) native = `${wanted}${number}`
    this.values.set(keyOf(path, name), native)
    this.add(name, native)

    return native
  }

  private add(name: string, native: string): void {
    this.taken.add(native)
    if (native === name) return
    this.authors.set(native, name)
    this.others.add(name)
  }
}

interface FileText {
  readonly file: AppFile
  readonly types: ReadonlySet<string>
  readonly values: ReadonlySet<string>
}

/**
 * The files in which something has a name that comes twice in the app or is no native one, parsed. The text answers for
 * almost every app.
 */
function filesToName(texts: readonly FileText[], target: string): { readonly path: string; readonly names: FileNames }[] {
  const times = new Map<string, number>()
  for (const { types } of texts) for (const name of types) times.set(nativeName(name, target), (times.get(nativeName(name, target)) ?? 0) + 1)
  const isType = (name: string): boolean => times.has(nativeName(name, target))
  const inValues = new Set(texts.flatMap(({ values }) => [...values].filter(isType).map((name) => nativeName(name, target))))
  const isShared = (native: string): boolean => times.get(native)! > 1 || inValues.has(native)
  const isOther = (type: string): boolean => nativeName(type, target, true) !== type || isShared(nativeName(type, target))

  return texts
    .filter(({ types, values }) => [...types].some(isOther) || [...values].some((name) => isType(name) || isReservedValue(name, target)))
    .map(({ file }) => ({ path: file.path, names: declaredBy(statementsOf(file)) }))
}

function typeNames(files: readonly AppFile[], target: string): TypeNames {
  const texts = files.map((file) => ({ file, types: new Set(namesIn(file.source, DECLARES_TYPE)), values: new Set(namesIn(file.source, DECLARES_VALUE)) }))
  const parsed = filesToName(texts, target)
  const byName = new Map<string, OneType[]>()
  for (const { path, names } of parsed) {
    for (const [name, isExported] of names.types) {
      const native = nativeName(name, target, names.takingBlocks.has(name))
      byName.set(native, [...(byName.get(native) ?? []), { path, name, isExported }])
    }
  }
  const taken = new Set(parsed.length === 0 ? [] : files.flatMap(({ source }) => source.match(WORDS) ?? []))
  const others = files.flatMap(({ source }) => namesIn(source, EXPORT_LISTS).flatMap((list) => namesIn(list, /\bas\s+([\p{ID_Continue}$]+)/gu)))
  const given = new NamesGiven(taken, new Set(others))
  const values = parsed.flatMap(({ path, names }) => [...names.values].map(([name, { isConstant }]) => ({ path, name, isConstant })))
  // Components and functions keep a type from their name. A constant does not.
  const inFront = new Set(values.flatMap(({ path, name, isConstant }) => (isConstant ? [] : [isReservedValue(name, target) ? given.addValue(path, name, '_') : name])))
  for (const native of byName.keys()) taken.add(native)
  for (const [native, types] of byName) given.addTypes(native, types, inFront.has(native))
  for (const { path, name, isConstant } of values) {
    if (!isConstant) continue
    if (byName.has(nativeName(name, target)) || byName.has(nativeName(name, target, true))) given.addValue(path, name, 'Value')
    else if (isReservedValue(name, target)) given.addValue(path, name, '_')
  }
  const inTexts = new Map(texts.map(({ file, types }) => [pathKey(file.path), types]))

  return {
    others: given.others,
    author: (native) => given.authors.get(native) ?? native,
    hasDefault: texts.some(({ file, types }) => [...file.source.matchAll(DEFAULT_EXPORTS)].some(([, name, listed]) => types.has((name ?? listed)!))),
    ofValue: (path, name) => given.values.get(keyOf(path, name)),
    of: (path, name) => given.types.get(keyOf(path, name)) ?? (inTexts.get(pathKey(path))?.has(name) === true ? name : undefined),
  }
}

/**
 * What native code calls the types of the app that `source` belongs to. A build has one answer for all its files. A file
 * that is compiled alone has the types it reaches.
 */
export function typeNamesOfApp(source: string, filename: string | undefined, target: string, index: ModuleIndex): TypeNames {
  const file = fileAt(source, filename)
  const compiled = index.compiledModules
  if (compiled === undefined) return typeNames(filesFrom([file], index), target)
  // A caller can count a file to the build that only it has the text of.
  const isOfBuild = index.compiles(file.path) && index.readModule(file.path) !== undefined

  return index.memo(`type-names\0${target}${isOfBuild ? '' : `\0${pathKey(file.path)}`}`, () => {
    const roots = compiled.flatMap((path) => {
      const text = index.readModule(path)

      return text === undefined ? [] : [{ path, source: text }]
    })

    return typeNames(filesFrom(isOfBuild ? roots : [...roots, file], index), target)
  })
}

const fileAt = (source: string, filename = 'input.tsx'): AppFile => ({ path: isAbsolute(filename) ? filename : resolve(filename), source })

/** What an export of the app leads to, each half with its native name. */
interface Exported {
  /** The name the declaration has in its file. */
  readonly name: string
  readonly type: string | undefined
  readonly value: string | undefined
  /** An `enum`: a type and a value in one. */
  readonly isEnum: boolean
}

type ExportOf = (spec: string, name: string) => Exported | undefined

/** What a file calls the types and constants that it can name. */
interface FileTypes extends RenamedBindings {
  /** Each name of the file that means something of the app, its own ones and the imported ones. */
  readonly all: ReadonlyMap<string, Exported>
  /** The namespace imports, each with its module. */
  readonly spaces: ReadonlyMap<string, string>
  /** The names that a type reads the type of (`typeof Book`): an import of types alone can name a value for that. */
  readonly typeofs: ReadonlySet<string>
  /** The new names of what it declares. */
  readonly declared: readonly string[]
}

/** The name for a value that an import or an export calls `name`: one that it has from the author alone stays. */
const valueName = (name: string, { name: declared, value }: Exported): string => (name === declared ? (value ?? name) : name)

/** `found` for an import or an export of types alone: its value only where nothing else has the name, or `typeof` reads it. */
const inTypes = (found: Exported, name: string, typeofs: ReadonlySet<string>): Exported => (found.type === undefined || typeofs.has(name) ? found : { ...found, value: undefined })

function typesOf({ path, source }: AppFile, body: readonly Node[], names: TypeNames, exportOf: ExportOf): FileTypes {
  const own = declaredBy(body)
  const all = new Map<string, Exported>()
  const spaces = new Map<string, string>()
  const types = new Map<string, string>()
  const values = new Map<string, string>()
  const typeofs = new Set(namesIn(source, /\btypeof\s+([\p{ID_Start}$_][\p{ID_Continue}$]*)/gu))
  const add = (name: string, found: Exported): void => {
    all.set(name, found)
    if (found.type !== undefined && found.type !== name) types.set(name, found.type)
    const value = found.isEnum ? found.type! : valueName(name, found)
    if (value !== name) values.set(name, value)
  }
  for (const name of new Set([...own.types.keys(), ...own.values.keys()])) add(name, declaredAs(path, name, own, names))
  const declared = [...new Set([...types.values(), ...values.values()])]
  for (const stmt of body) {
    if (stmt.type !== 'ImportDeclaration') continue
    for (const sp of stmt.specifiers as Node[]) {
      if (sp.type === 'ImportNamespaceSpecifier') spaces.set(sp.local.name, stmt.source.value)
      const found = sp.type === 'ImportNamespaceSpecifier' ? undefined : exportOf(stmt.source.value, importedName(sp))
      if (found !== undefined) add(sp.local.name, stmt.importKind === 'type' || sp.importKind === 'type' ? inTypes(found, sp.local.name, typeofs) : found)
    }
  }

  return { all, spaces, typeofs, declared, types, values }
}

/** What the name `name` of the file at `path` means, which declares `own`. */
function declaredAs(path: string, name: string, own: FileNames, names: TypeNames): Exported {
  const isEnum = own.enums.has(name)
  const value = own.values.has(name) ? (names.ofValue(path, name) ?? name) : undefined

  return { name, type: own.types.has(name) ? (names.of(path, name) ?? name) : undefined, value, isEnum }
}

class TypeRenamer extends Renamer {
  /** What the file imports and exports by its native name so far: a type that came in under two names has one now. */
  private readonly listed = new Set<string>()
  /** The types that the file reads through each of its namespace imports, by their native names. */
  private readonly ofSpaces = new Map<string, Set<string>>()

  constructor(
    private readonly file: FileTypes,
    private readonly exportOf: ExportOf,
    private readonly source: string,
  ) {
    super(file)
  }

  protected namespaceMember(object: Node, member: Node, isType: boolean): void {
    const spec = this.file.spaces.get(object?.name)
    if (spec === undefined || typeof member?.name !== 'string') return
    const type = isType ? this.exportOf(spec, member.name)?.type : undefined
    if (type === undefined) return this.memberOf(spec, member, isType)
    this.edits.set(object.start, { end: member.start + member.name.length, text: type })
    this.ofSpaces.set(object.name, (this.ofSpaces.get(object.name) ?? new Set()).add(type))
  }

  /** Beside `import type * as models`, an import of each type that the file reads through it and has no other import of. */
  importTypesOfSpaces(body: readonly Node[]): void {
    const has = new Set([...this.file.all.values()].map(({ type }) => type))
    for (const n of body) {
      const space = n.type === 'ImportDeclaration' ? (n.specifiers as Node[]).find((sp) => sp.type === 'ImportNamespaceSpecifier') : undefined
      const types = [...(this.ofSpaces.get(space?.local.name) ?? [])].filter((type) => !has.has(type))
      if (types.length === 0) continue
      for (const type of types) has.add(type)
      const other = this.edits.get(n.start)
      this.edits.set(n.start, { end: other?.end ?? n.start, text: `import type { ${types.join(', ')} } from ${n.source.raw}; ${other?.text ?? ''}` })
    }
  }

  protected importTypeName(spec: string, head: Node): void {
    this.memberOf(spec, head, true)
  }

  private memberOf(spec: string, member: Node, isType: boolean): void {
    const found = this.exportOf(spec, member.name)
    if (found === undefined) return
    const name = isType || found.isEnum ? found.type : valueName(member.name, found)
    if (name !== undefined && name !== member.name) this.edit(member, member.name, name)
  }

  protected importDeclaration(n: Node): void {
    const [first] = n.specifiers as Node[]
    if (first?.type === 'ImportDefaultSpecifier') this.defaultImport(n, first)
    this.list(n, (sp) => (sp.type === 'ImportSpecifier' ? this.exportOf(n.source.value, nameOf(sp.imported)) : undefined))
  }

  /** `import Entry from './row'`: a type comes in by its own name, `import type { Row } from './row'`, and a value beside it stays the default. An `enum` is copied in as a type is. */
  private defaultImport(n: Node, first: Node): void {
    const { name } = first.local
    const exported = this.exportOf(n.source.value, 'default')
    const found = exported && (n.importKind === 'type' ? inTypes(exported, name, this.file.typeofs) : exported)
    if (found?.type === undefined) return this.renameIf(first.local, this.b.values)
    const key = `ImportDeclaration ${found.type}`
    const type = this.listed.has(key) ? '' : `import type { ${found.type} } from ${n.source.raw}`
    this.listed.add(key)
    const [next] = (n.specifiers as Node[]).slice(1)
    if (found.value === undefined && next === undefined) return void this.edits.set(n.start, { end: n.end, text: type })
    if (type !== '') this.edits.set(n.start, { end: n.start, text: `${type}; ` })
    if (found.value !== undefined) this.renameIf(first.local, this.b.values)
    else this.edits.set(first.start, { end: next.type === 'ImportSpecifier' ? this.source.lastIndexOf('{', next.start) : next.start, text: '' })
  }

  protected exportList(n: Node): void {
    this.list(n, (sp) => (n.source ? this.exportOf(n.source.value, nameOf(sp.local)) : this.file.all.get(nameOf(sp.local))))
  }

  /** The names in the braces of an import or an export: a type has its native name on both sides, and a value of that name stays beside it. */
  private list(n: Node, meant: (sp: Node) => Exported | undefined): void {
    const isOfTypes = (n.importKind ?? n.exportKind) === 'type'
    const named = ((n.specifiers ?? []) as Node[]).filter((sp) => sp.type !== 'ImportDefaultSpecifier' && sp.type !== 'ImportNamespaceSpecifier')
    let hasOne = false
    for (const [i, sp] of named.entries()) {
      const text = this.specifier(n, sp, isOfTypes, meant(sp))
      if (text !== '') {
        hasOne = true
        if (text !== undefined) this.edits.set(sp.start, { end: sp.end, text })
      } else if (hasOne) this.edits.set(named[i - 1].end, { end: sp.end, text })
      else this.edits.set(sp.start, { end: named[i + 1]?.start ?? sp.end, text })
    }
  }

  /** What stands for `sp` in the braces of `n`; `undefined` when it stays as it is. */
  private specifier(n: Node, sp: Node, isOfTypes: boolean, meant: Exported | undefined): string | undefined {
    if (meant === undefined) return undefined
    const isType = isOfTypes || (sp.importKind ?? sp.exportKind) === 'type'
    const mark = isType && !isOfTypes ? 'type ' : ''
    const [first, second] = [sp.imported ?? sp.local, sp.exported ?? sp.local].map(nameOf) as [string, string]
    const found = isType ? inTypes(meant, second, this.file.typeofs) : meant
    const named = (from: string, to: string): string => mark + (from === to ? from : `${from} as ${to}`)
    const parts = found.value === undefined ? [] : [named(valueName(first, found), valueName(second, found))]
    const key = `${n.type} ${found.type}`
    if (found.type !== undefined && !this.listed.has(key)) {
      this.listed.add(key)
      parts.push((parts.length > 0 && !isOfTypes ? 'type ' : mark) + found.type)
    }
    const text = parts.join(', ')

    return text === named(first, second) ? undefined : text
  }
}

/** What the app's file at `path` exports as `name`: a type and a value that no name was given for are `undefined`. */
function exportedFrom(path: string, name: string, names: TypeNames, index: ModuleIndex): Exported | undefined {
  const found = declarationOf(path, name, index)
  if (found === undefined || (names.of(found.path, found.name) === undefined && names.ofValue(found.path, found.name) === undefined)) return undefined
  const own = namesAt(found.path, index)
  const declared = declaredAs(found.path, found.name, own, names)
  const type = own.types.get(found.name) === true ? declared.type : undefined
  const value = own.values.get(found.name)?.isExported === true ? declared.value : undefined

  return type === undefined && value === undefined ? undefined : { ...declared, type, value }
}

/** What the app's file at `path` exports for the value that the author exports as `name`. */
export function nativeExport(path: string, name: string, names: TypeNames, index: ModuleIndex): string {
  const found = names.others.size === 0 ? undefined : exportedFrom(path, name, names, index)

  return found === undefined ? name : found.isEnum ? found.type! : valueName(name, found)
}

/** A source with the native name of each type, and what the author calls whatever has another one there. */
export interface TypeRename {
  readonly code: string
  /** Each native name in the file with the author's one. */
  readonly authors: ReadonlyMap<string, string>
  /** The native names that the file declares itself. */
  readonly declared: readonly string[]
}

/** `source` with the native name of each type of the app; `undefined` when it has them all already. */
export function withNativeTypeNames(source: string, filename: string | undefined, names: TypeNames, index: ModuleIndex): TypeRename | undefined {
  if (!RENAMES.test(source) && !NAMESPACE_IMPORTS.test(source) && !(names.hasDefault && DEFAULT_IMPORTS.test(source)) && (names.others.size === 0 || !mentions(source, names.others))) return undefined
  const file = fileAt(source, filename)
  const body = statementsOf(file)
  const isOnDisk = index.readModule(file.path) !== undefined
  const exportOf: ExportOf = (spec, name) => {
    const home = isOnDisk && index.isAppImport(file.path, spec) ? index.resolve(file.path, spec) : undefined

    return home && exportedFrom(home.path, name, names, index)
  }
  const types = typesOf(file, body, names, exportOf)
  const renamer = new TypeRenamer(types, exportOf, source)
  renamer.visit(body)
  renamer.importTypesOfSpaces(body)
  if (renamer.edits.size === 0) return undefined

  return {
    code: applyEdits(source, [...renamer.edits].map(([start, e]) => ({ start, ...e }))),
    authors: authorsNames(types),
    declared: types.declared,
  }
}

/** Each native name that code or a message of the file can have, with the author's one: the name in the file, or else the one of the declaration. */
function authorsNames({ all, types, values }: FileTypes): Map<string, string> {
  const declared = [...all.values()].flatMap(({ name, value }): [string, string][] => (value === undefined || value === name ? [] : [[value, name]]))

  return new Map([...declared, ...[...values, ...types].map(([author, native]): [string, string] => [native, author])])
}

const WORDS = /[\p{ID_Start}$_][\p{ID_Continue}$]*/gu

function mentions(source: string, names: ReadonlySet<string>): boolean {
  for (const [word] of source.matchAll(WORDS)) if (names.has(word)) return true

  return false
}

/** The comment at the top of `code`, the native one of a file in which something has another name, for a caller written by hand. */
export function typeNamesNote({ authors, declared }: TypeRename, code: string): string {
  // A component made by a factory can leave no name in the code.
  const words = new Set(declared.length === 0 ? [] : code.match(WORDS))
  const shown = declared.filter((native) => words.has(native))
  if (shown.length === 0) return ''

  return `// Pyreon: ${shown.map((native) => `\`${authors.get(native)}\` → \`${native}\``).join(', ')}: a native app has each name once, and only names that Swift or Kotlin can have (type-names.ts).\n`
}

/** `message` with the author's names. */
export function withAuthorsTypeNames(message: string, authors: ReadonlyMap<string, string>): string {
  return authors.size === 0 ? message : message.replace(WORDS, (word) => authors.get(word) ?? word)
}
