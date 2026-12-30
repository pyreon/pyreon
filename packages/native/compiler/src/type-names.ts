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
 * An import under another name (`import type { Item as Row }`) reads as the import of the type itself: there is no second
 * name for a type in native code. A message has the names of the file, as after every other step that writes it anew
 * (`source-trace.ts`).
 */
import { isAbsolute, resolve } from 'node:path'
import { kotlinIdent, localBase, swiftIdent } from './identifier-safety'
import { AS_WRITTEN, type ModuleIndex, pathKey } from './module-index'
import { parseModule } from './module-language'
import { applyEdits } from './source-trace'
import { type RenamedBindings, Renamer } from './swift-reserved-rename'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

/** What one file declares at its top level, as far as the names of types go. */
interface FileNames {
  /** Each type, and whether another file can import it. */
  readonly types: ReadonlyMap<string, boolean>
  /** The types that are values as well: an `enum`. */
  readonly enums: ReadonlySet<string>
  readonly values: ReadonlySet<string>
}

/** What native code calls the types of an app. */
export interface TypeNames {
  /** The name of the type `name` of the file at `path`; `undefined` when that file declares no such type. */
  readonly of: (path: string, name: string) => string | undefined
  /** Text with none of these, and with nothing imported under another name, has its native names already. */
  readonly others: ReadonlySet<string>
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
const EXPORT_LISTS = /\bexport\s*(?:type\s*)?\{([^{}'"]*)\}/g

const namesIn = (source: string, declaration: RegExp): string[] => [...source.matchAll(declaration)].map((m) => m[1]!)

function statementsOf({ path, source }: AppFile): readonly Node[] {
  const parsed = parseModule(path, source)

  return parsed.errors.some((e: Node) => e.severity !== 'Warning') ? [] : ((parsed.program as Node).body as Node[])
}

const nameOf = (id: Node): string => (id.name ?? id.value) as string

function declaredBy(body: readonly Node[]): FileNames {
  const types = new Map<string, boolean>()
  const enums = new Set<string>()
  const values = new Set<string>()
  const exported = new Set<string>()
  for (const stmt of body) {
    const d = stmt.declaration ?? stmt
    if (stmt.type === 'ExportNamedDeclaration' && !stmt.source) for (const sp of stmt.specifiers as Node[]) exported.add(nameOf(sp.local))
    if (TYPE_DECLARATIONS.has(d.type)) {
      types.set(d.id.name, stmt.declaration !== undefined || types.get(d.id.name) === true)
      if (d.type === 'TSEnumDeclaration') enums.add(d.id.name)
    } else for (const { id } of d.type === 'VariableDeclaration' ? (d.declarations as Node[]) : [d]) if (id?.type === 'Identifier') values.add(id.name)
  }
  for (const name of exported) if (types.has(name)) types.set(name, true)

  return { types, enums, values }
}

/** The name native code would have for a type `name` if the app had no other: no character it cannot hold, and no word of the language. */
function nativeName(name: string, target: string): string {
  const base = localBase(name)

  return (target === 'swift' ? swiftIdent(base) : kotlinIdent(base)) === base ? base : `${base}_`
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
function namedByFile(shared: string, types: readonly OneType[], isTaken: (name: string) => boolean): Map<OneType, string> {
  const stem = shared.replace(/_+$/, '')
  for (let count = 1; count <= 8; count++) {
    const names = new Map(types.map((type) => [type, `${stem}_${fileName(type.path, count)}`]))
    if (new Set(names.values()).size === types.length && ![...names.values()].some(isTaken)) return names
  }
  const names = new Map<OneType, string>()
  let number = 2
  for (const type of types) {
    while (isTaken(`${stem}_${number}`)) number++
    names.set(type, `${stem}_${number++}`)
  }

  return names
}

function typeNames(files: readonly AppFile[], target: string): TypeNames {
  // The text answers for almost every app. Only a type whose name comes twice, or is no native one, takes the parser.
  const texts = files.map((file) => ({ file, types: new Set(namesIn(file.source, DECLARES_TYPE)), values: new Set(namesIn(file.source, DECLARES_VALUE)) }))
  const times = new Map<string, number>()
  for (const { types } of texts) for (const name of types) times.set(nativeName(name, target), (times.get(nativeName(name, target)) ?? 0) + 1)
  const inValues = new Set(texts.flatMap(({ values }) => [...values]).filter((name) => times.has(name)))
  const isShared = (native: string): boolean => times.get(native)! > 1 || inValues.has(native)
  const parsed = texts
    .filter(({ types, values }) => [...types].some((name) => nativeName(name, target) !== name || isShared(nativeName(name, target))) || [...values].some((name) => inValues.has(name)))
    .map(({ file }) => ({ path: file.path, names: declaredBy(statementsOf(file)) }))

  const values = new Set(parsed.flatMap(({ names }) => [...names.values]))
  const byName = new Map<string, OneType[]>()
  for (const { path, names } of parsed) {
    for (const [name, isExported] of names.types) {
      const native = nativeName(name, target)
      byName.set(native, [...(byName.get(native) ?? []), { path, name, isExported }])
    }
  }
  const isTaken = (name: string): boolean => times.has(name) || texts.some((text) => text.values.has(name))
  const nativeOf = new Map<string, string>()
  const others = new Set(files.flatMap(({ source }) => namesIn(source, EXPORT_LISTS).flatMap((list) => namesIn(list, /\bas\s+([\p{ID_Continue}$]+)/gu))))
  for (const [native, types] of byName) {
    const keeper = values.has(native) ? undefined : types.length === 1 ? types[0] : keeperOf(native, types)
    const byFile = namedByFile(native, types.filter((type) => type !== keeper), isTaken)
    for (const type of types) {
      const name = byFile.get(type) ?? native
      nativeOf.set(`${pathKey(type.path)}#${type.name}`, name)
      if (name !== type.name) others.add(type.name)
    }
  }
  const inTexts = new Map(texts.map(({ file, types }) => [pathKey(file.path), types]))

  return { others, of: (path, name) => nativeOf.get(`${pathKey(path)}#${name}`) ?? (inTexts.get(pathKey(path))?.has(name) === true ? name : undefined) }
}

/**
 * What native code calls the types of the app that `source` belongs to. A build has one answer for all its files. A file
 * that is compiled alone has the types it reaches.
 */
export function typeNamesOfApp(source: string, filename: string | undefined, target: string, index: ModuleIndex): TypeNames {
  const file = fileAt(source, filename)
  const compiled = index.compiledModules
  if (compiled === undefined) return typeNames(filesFrom([file], index), target)
  const isOfBuild = index.compiles(file.path)

  return index.memo(`type-names\0${target}${isOfBuild ? '' : `\0${pathKey(file.path)}`}`, () => {
    const roots = compiled.flatMap((path) => {
      const text = index.readModule(path)

      return text === undefined ? [] : [{ path, source: text }]
    })

    return typeNames(filesFrom(isOfBuild ? roots : [...roots, file], index), target)
  })
}

const fileAt = (source: string, filename = 'input.tsx'): AppFile => ({ path: isAbsolute(filename) ? filename : resolve(filename), source })

/** A type that an export leads to: its native name, and whether a value has the same export. */
interface ExportedType {
  readonly native: string
  readonly isValueToo: boolean
}

type ExportOf = (spec: string, name: string) => ExportedType | undefined

/** What a file calls the types it can name. */
interface FileTypes extends RenamedBindings {
  /** Each type that has a name in the file, its own ones and the imported ones. */
  readonly all: ReadonlyMap<string, ExportedType>
  /** The namespace imports, each with its module. */
  readonly spaces: ReadonlyMap<string, string>
  /** The new names of the types that it declares. */
  readonly declared: readonly string[]
}

function typesOf(path: string, body: readonly Node[], names: TypeNames, exportOf: ExportOf): FileTypes {
  const own = declaredBy(body)
  const all = new Map<string, ExportedType>()
  const spaces = new Map<string, string>()
  const types = new Map<string, string>()
  const values = new Map<string, string>()
  const add = (name: string, type: ExportedType, isEnum: boolean): void => {
    all.set(name, type)
    if (type.native === name) return
    types.set(name, type.native)
    if (isEnum) values.set(name, type.native)
  }
  for (const name of own.types.keys()) add(name, { native: names.of(path, name) ?? name, isValueToo: own.values.has(name) }, own.enums.has(name))
  const declared = [...types.values()]
  for (const stmt of body) {
    if (stmt.type !== 'ImportDeclaration') continue
    for (const sp of stmt.specifiers as Node[]) {
      if (sp.type === 'ImportNamespaceSpecifier') spaces.set(sp.local.name, stmt.source.value)
      const found = sp.type === 'ImportSpecifier' ? exportOf(stmt.source.value, nameOf(sp.imported)) : undefined
      // A type that is no value is named in no value, so this is about an `enum`.
      if (found !== undefined) add(sp.local.name, found, !found.isValueToo && stmt.importKind !== 'type' && sp.importKind !== 'type')
    }
  }

  return { all, spaces, declared, types, values }
}

class TypeRenamer extends Renamer {
  /** What the file imports and exports by its native name so far: a type that came in under two names has one now. */
  private readonly listed = new Set<string>()

  constructor(
    private readonly file: FileTypes,
    private readonly exportOf: ExportOf,
  ) {
    super(file)
  }

  protected namespaceMember(object: Node, member: Node): void {
    const spec = object?.type === 'Identifier' ? this.file.spaces.get(object.name) : undefined
    if (spec !== undefined && member?.type === 'Identifier') this.importTypeName(spec, member)
  }

  protected importTypeName(spec: string, head: Node): void {
    const found = this.exportOf(spec, head.name)
    if (found !== undefined && found.native !== head.name) this.edit(head, head.name, found.native)
  }

  protected importDeclaration(n: Node): void {
    this.list(n, (sp) => (sp.type === 'ImportSpecifier' ? this.exportOf(n.source.value, nameOf(sp.imported)) : undefined))
  }

  protected exportList(n: Node): void {
    this.list(n, (sp) => (n.source ? this.exportOf(n.source.value, nameOf(sp.local)) : this.file.all.get(nameOf(sp.local))))
  }

  /** The names in the braces of an import or an export: a type has its native name on both sides, and a value of that name stays beside it. */
  private list(n: Node, typeOf: (sp: Node) => ExportedType | undefined): void {
    const isOfTypes = (n.importKind ?? n.exportKind) === 'type'
    const all = (n.specifiers ?? []) as Node[]
    for (const [i, sp] of all.entries()) {
      const found = typeOf(sp)
      if (found === undefined) continue
      const { native } = found
      const key = `${n.type} ${native}`
      const isListed = this.listed.has(key)
      this.listed.add(key)
      if (!isListed && [sp.imported ?? sp.local, sp.exported ?? sp.local].every((id) => nameOf(id) === native)) continue
      const isType = isOfTypes || (sp.importKind ?? sp.exportKind) === 'type'
      const written = isType && !isOfTypes ? `type ${native}` : native
      if (found.isValueToo && !isType) {
        if (!isListed) this.edits.set(sp.end, { end: sp.end, text: `, type ${native}` })
      } else if (!isListed) this.edits.set(sp.start, { end: sp.end, text: written })
      else if (i > 0) this.edits.set(all[i - 1].end, { end: sp.end, text: '' })
      else this.edits.set(sp.start, { end: all[1]?.start ?? sp.end, text: '' })
    }
  }
}

/** A source with the native name of each type, and what the author calls the types that have another one there. */
export interface TypeRename {
  readonly code: string
  /** Each native name in the file with the author's one. */
  readonly authors: ReadonlyMap<string, string>
  /** The native names that the file declares itself. */
  readonly declared: readonly string[]
}

/** `source` with the native name of each type of the app; `undefined` when it has them all already. */
export function withNativeTypeNames(source: string, filename: string | undefined, names: TypeNames, index: ModuleIndex): TypeRename | undefined {
  if (!RENAMES.test(source) && (names.others.size === 0 || !mentions(source, names.others))) return undefined
  const file = fileAt(source, filename)
  const body = statementsOf(file)
  const isOnDisk = index.readModule(file.path) !== undefined
  const exportOf: ExportOf = (spec, name) => {
    const home = isOnDisk && index.isAppImport(file.path, spec) ? index.resolve(file.path, spec) : undefined
    const found = home && index.resolveExport(home.path, name, AS_WRITTEN)
    if (found === undefined || 'reason' in found) return undefined
    const native = names.of(found.path, found.name)
    const isValueToo = (): boolean => declaredBy(statementsOf({ path: found.path, source: index.readModule(found.path) ?? '' })).values.has(found.name)

    return native === undefined ? undefined : { native, isValueToo: index.memo(`is-value\0${pathKey(found.path)}#${found.name}`, isValueToo) }
  }
  const types = typesOf(file.path, body, names, exportOf)
  const renamer = new TypeRenamer(types, exportOf)
  renamer.visit(body)
  if (renamer.edits.size === 0) return undefined

  return {
    code: applyEdits(source, [...renamer.edits].map(([start, e]) => ({ start, ...e }))),
    authors: new Map([...types.types].map(([author, native]) => [native, author])),
    declared: types.declared,
  }
}

const WORDS = /[\p{ID_Start}$_][\p{ID_Continue}$]*/gu

function mentions(source: string, names: ReadonlySet<string>): boolean {
  for (const [word] of source.matchAll(WORDS)) if (names.has(word)) return true

  return false
}

/** The comment at the top of the code of a file whose types have other names there, for a caller written by hand. */
export function typeNamesNote({ authors, declared }: TypeRename): string {
  if (declared.length === 0) return ''

  return `// Pyreon: ${declared.map((native) => `\`${authors.get(native)}\` → \`${native}\``).join(', ')}: a native app has each name once, and only names that Swift or Kotlin can have (type-names.ts).\n`
}

/** `message` with the author's names. */
export function withAuthorsTypeNames(message: string, authors: ReadonlyMap<string, string>): string {
  return authors.size === 0 ? message : message.replace(WORDS, (word) => authors.get(word) ?? word)
}
