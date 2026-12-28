/**
 * From a name in a file of the app to what it stands for: through the scopes of the file (`name-table.ts`), its imports,
 * the re-exports of other files (`module-index.ts`) and of Pyreon's packages (`package-reexports.ts`), and a `const` that
 * only gives something another name (`const Card = MyCard`).
 *
 * `ParsedNames` leaves on each parsed name where it stands, and the parser puts the answer on the node it makes
 * (`binding.ts`).
 */
import { isAbsolute, resolve } from 'node:path'
import { JSX_AUTO_IMPORTS } from '@pyreon/compiler/jsx-auto-imports'
import { activeRegistries } from './active-registries'
import { type AppDeclaration, type Binding, BOUND, bindingOf, madeIdentifier, type Meaning } from './binding'
import { type ImportedFrom, type ImportResolution, renamedValue } from './module-index'
import { parseModule } from './module-language'
import { isRelative } from './module-resolve'
import { type Declaration, FUNCTIONS, isComponentTag, type NameTable, nameTable } from './name-table'
import { declaredExport } from './package-exports'
import { unwrapTypeLayers } from './plugin-ast'
import { writtenModule, writtenName } from './source-trace'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

/** How a file reads the others of the app. */
export interface Siblings {
  readonly index: ImportResolution['index']
  readonly view: ImportResolution['view']
  /** The source of a sibling as its own compile parses it: Plain Mode and the forms of a component are one form there. */
  readonly prepare: (source: string, path: string) => string
}

type AppMeaning = Extract<Meaning, { kind: 'app' }>
type TopDeclaration = Extract<Declaration, { kind: 'top' }>

const FREE: Meaning = { kind: 'free' }

/** A declaration of the app. `name` is as the target's view spells it, and the author's name is what the binding keeps. */
const ofApp = (file: string | undefined, name: string, is: AppDeclaration, siblings: Siblings | undefined): AppMeaning => ({
  kind: 'app',
  file,
  name: siblings?.view.written(name) ?? name,
  is,
})

// ─── Packages ────────────────────────────────────────────────────────────────

/** Tag → the package whose element it is where nothing in the file declares it. */
const AUTO_IMPORTED: ReadonlyMap<string, string> = new Map(JSX_AUTO_IMPORTS.flatMap(({ source, names }) => names.map((name) => [name, source])))

/** What `name` of the package entry `module` is. */
const packageExport = (module: string, name: string): Meaning => ({ kind: 'package', ...declaredExport(module, name) })

// ─── Declarations of the app ─────────────────────────────────────────────────

const TYPES = new Set(['TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSEnumDeclaration'])

/** What a function is by its name, as the web and the parser read it. */
function functionKind(name: string): AppDeclaration {
  if (/^use[A-Z0-9]/.test(name)) return 'hook'

  return /^[A-Z]/.test(name) ? 'component' : 'function'
}

/** What the constant only gives another name (`const Card = MyCard`), as written. */
const renamedBy = ({ by, id, isConst }: TopDeclaration): ReturnType<typeof renamedValue> => (isConst && by.id === id ? renamedValue(by) : undefined)

/** The names of one file. */
class FileNames {
  private readonly meanings = new Map<Declaration, Meaning>()
  /** The path of a file on disk. Only its imports can be followed. */
  private readonly home: string | undefined

  constructor(
    readonly table: NameTable,
    /** The text that was parsed: the offsets count in it. */
    readonly text: string,
    private readonly path: string | undefined,
    private readonly siblings: Siblings | undefined,
  ) {
    const absolute = path === undefined || isAbsolute(path) ? path : resolve(path)
    this.home = absolute !== undefined && siblings?.index.readModule(absolute) !== undefined ? absolute : undefined
  }

  meaning(declaration: Declaration | null): Meaning {
    if (declaration === null) return FREE
    if (declaration.kind === 'local') return { kind: 'local', at: declaration.id.start }
    const known = this.meanings.get(declaration)
    if (known !== undefined) return known
    if (declaration.kind === 'import') {
      const from = writtenModule(this.text, declaration.id.start, declaration.module)
      this.meanings.set(declaration, { ...this.imported(declaration.module, declaration.name), from } as Meaning)
    } else {
      // A constant can lead back to itself (`const a = a.b()`, two that name each other). While it is followed, it is a value.
      this.meanings.set(declaration, ofApp(this.home ?? this.path, declaration.id.name, 'value', this.siblings))
      const own = this.own(declaration)
      this.meanings.set(declaration, own)
      this.meanings.set(declaration, this.renamed(declaration) ?? own)
    }

    return this.meanings.get(declaration)!
  }

  /** What the file exports, by the name it has inside. */
  exported(name: string): Meaning {
    const declaration = this.table.top(name, 'value') ?? this.table.top(name, 'type')

    return declaration === undefined ? ofApp(this.home, name, 'unknown', this.siblings) : this.meaning(declaration)
  }

  /** What an import of `name` (`*` for everything) from `module` stands for in this file. */
  imported(module: string, name: string): Meaning {
    const { home, siblings } = this
    const isOnDisk = home !== undefined && siblings !== undefined
    if (!(isOnDisk ? siblings.index.isAppImport(home, module) : isRelative(module))) return packageExport(module, name)
    const file = isOnDisk ? siblings.index.resolve(home, module)?.path : undefined

    return file === undefined ? ofApp(undefined, name, 'unknown', siblings) : exportOf(file, name, siblings!)
  }

  /** What `.name` read off `object` stands for: an export of a namespace import, or a property. */
  member(object: Meaning, name: string): Meaning {
    if (object.kind !== 'package' && object.kind !== 'app') return object
    if (object.name !== '*') return object.kind === 'package' ? { ...object, name: `${object.name}.${name}` } : { ...object, name: `${object.name}.${name}`, is: object.is === 'unknown' ? 'unknown' : 'value' }
    const { from } = object
    if (object.kind === 'package') return { ...packageExport(object.module, name), from } as Meaning

    return { ...(object.file === undefined || this.siblings === undefined ? ofApp(undefined, name, 'unknown', this.siblings) : exportOf(object.file, name, this.siblings)), from } as Meaning
  }

  private own({ by, id }: TopDeclaration): AppMeaning {
    const { name } = id as { name: string }
    const file = this.home ?? this.path
    if (TYPES.has(by.type)) return ofApp(file, name, 'type', this.siblings)
    if (by.type === 'ClassDeclaration') return ofApp(file, name, 'class', this.siblings)
    const value = by.type === 'VariableDeclarator' && by.id === id ? (unwrapTypeLayers(by.init) as Node) : by
    if (FUNCTIONS.has(value?.type)) return ofApp(file, name, functionKind(name), this.siblings)

    return ofApp(file, name, this.isStore(value) ? 'store' : 'value', this.siblings)
  }

  /** `defineStore(…)`, by the role its package gives the function. */
  private isStore(value: Node): boolean {
    if (value?.type !== 'CallExpression') return false
    const maker = this.read(value.callee)

    return maker?.kind === 'package' && activeRegistries().exportRoles.get(maker.module)?.get(maker.name) === 'hook-definition'
  }

  /** What a name, or a member of one, in the file stands for. */
  private read(node: Node): Meaning | undefined {
    if (node?.type === 'MemberExpression' && !node.computed) {
      const object = this.read(node.object)

      return object === undefined ? undefined : this.member(object, node.property.name)
    }
    const declaration = this.table.at(node)

    return declaration === undefined ? undefined : this.meaning(declaration)
  }

  /** What `const Card = MyCard` stands for. A constant that holds a value is a declaration of its own. */
  private renamed(declaration: TopDeclaration): Meaning | undefined {
    const value = renamedBy(declaration)
    const meaning = this.read(value?.named)
    if (value?.isTyped === true) return meaning
    if (meaning?.kind === 'app') return meaning.is === 'value' || meaning.is === 'unknown' ? undefined : meaning

    return meaning?.kind === 'package' ? meaning : undefined
  }

  /** What `declaration` only gives another name (`const Tile = Card`), as the file has it: a name or a member. */
  behind(declaration: Declaration): Node | undefined {
    return declaration.kind === 'top' && this.renamed(declaration) !== undefined ? renamedBy(declaration)?.named : undefined
  }
}

/** What the app's file at `path` exports as `name`. */
function exportOf(path: string, name: string, siblings: Siblings): Meaning {
  if (name === '*') return ofApp(path, name, 'module', siblings)
  const found = siblings.index.resolveExport(path, name, siblings.view)
  if (!('reason' in found)) return fileNames(found.path, siblings)?.exported(found.name) ?? ofApp(found.path, found.name, 'unknown', siblings)
  if (found.declaredAt !== undefined) return ofApp(found.declaredAt.path, name, name === 'default' ? 'unknown' : 'value', siblings)
  // `export *` of several packages: the name can be any one's.
  const [site, other] = found.standsFor ?? []

  return site === undefined || other !== undefined ? ofApp(path, name, 'unknown', siblings) : passedOn(site, siblings)
}

/** What an import that the file at `site.path` only passes on stands for. */
const passedOn = (site: ImportedFrom, siblings: Siblings): Meaning => fileNames(site.path, siblings)?.imported(site.module, site.name) ?? ofApp(site.path, site.name, 'unknown', siblings)

/** The names of the app's file at `path`, read once per build; `undefined` when it does not parse. */
function fileNames(path: string, siblings: Siblings): FileNames | undefined {
  const { index, view, prepare } = siblings

  return index.memo(`names\0${view.key}\0${path}`, () => {
    const source = index.source(path, view)
    if (source === undefined) return undefined
    const text = prepare(source, path)
    const parsed = parseModule(path, text)

    return parsed.errors.length > 0 ? undefined : new FileNames(nameTable(parsed.program), text, path, siblings)
  })
}

// ─── The parsed file ─────────────────────────────────────────────────────────

/** What the parser is told about one name of the file. */
interface NamePlace {
  readonly names: ParsedNames
  /** As the parsed text spells it: later steps rename the node itself. */
  readonly name: string
  readonly offset: number
  readonly declaration: Declaration | null
}

/** A name that a step of the compiler put into the parsed file has a binding and no place. */
type Place = NamePlace | { readonly made: Binding }

/** The key of a parsed name's place. A copy of the node has it too. */
const PLACE: unique symbol = Symbol.for('pyreon.native.place')

const placeOf = (node: object | undefined): Place | undefined => (node as { [PLACE]?: Place } | undefined)?.[PLACE]

/** The names of the file that one compile parses. */
export class ParsedNames {
  private readonly file: FileNames
  /** The names that a step gave the file's declarations and members, and what they stand for. */
  private readonly given = new Map<string, Binding>()
  private readonly parsedIds = new Map<object, string>()

  constructor(program: object, text: string, path: string | undefined, siblings: Siblings | undefined) {
    this.file = new FileNames(nameTable(program), text, path, siblings)
    for (const { node, name, declaration } of this.file.table.references) {
      const place: Place = { names: this, name, offset: node.start, declaration }
      ;(node as { [PLACE]?: Place })[PLACE] = place
    }
  }

  /** Whether `name` is a request of an API client, which only the plugin that owns it can tell. The parser sets it when the plugins have read the file. */
  isRequest: (name: string) => boolean = () => false

  bindingAt({ name, offset, declaration }: NamePlace): Binding {
    const meaning = this.file.meaning(declaration)
    const isRequest = meaning.kind === 'app' && meaning.is === 'value' && this.isRequest(name)

    return { ...meaning, ...(isRequest ? { is: 'endpoint' } : {}), written: writtenName(this.file.text, offset, name) } as Binding
  }

  /** What `.name` read off `object` stands for. */
  member(object: Binding, name: string): Binding {
    return { ...this.file.member(object, name), written: `${object.written}.${name}` }
  }

  /** What `name` stands for where the whole file sees it; `undefined` when nothing at its top level has the name. */
  named(name: string): Binding | undefined {
    const declaration = this.file.table.top(name, 'value')
    if (declaration === undefined || this.parsedIds.has(declaration.id)) return this.given.get(name)

    return this.bindingAt({ names: this, name, offset: declaration.id.start, declaration })
  }

  /** What the name that `id` declares inside the file stands for: itself. */
  declaredBy(id: Node): Binding {
    return this.bindingAt({ names: this, name: this.parsedIds.get(id) ?? id.name, offset: id.start, declaration: { kind: 'local', id } })
  }

  // ─── For the step that renames (`canonical-names.ts`) ──────────────────────

  get table(): NameTable {
    return this.file.table
  }

  meaning(declaration: Declaration): Meaning {
    return this.file.meaning(declaration)
  }

  /** What `declaration` only gives another name (`const Tile = Card`), as the file has it: a name or a member. */
  behind(declaration: Declaration): Node | undefined {
    return this.file.behind(declaration)
  }

  /** The name the author gave `declaration`. */
  written(declaration: Declaration): string {
    return writtenName(this.file.text, declaration.id.start, this.parsedIds.get(declaration.id) ?? declaration.id.name)
  }

  /** Write `name` wherever the file has the name of `declaration`. The bindings keep what the author wrote. */
  rename(declaration: Declaration, name: string): void {
    const { table } = this.file
    this.give(name, this.bindingAt({ names: this, name: this.parsedIds.get(declaration.id) ?? declaration.id.name, offset: declaration.id.start, declaration }))
    for (const id of table.declarations.get(declaration) ?? []) {
      if (!this.parsedIds.has(id)) this.parsedIds.set(id, id.name)
      this.write(id, name)
    }
    for (const reference of table.references) if (reference.declaration === declaration) this.write(reference.node, name)
  }

  private write(node: Node, name: string): void {
    node.name = name
    const around = this.file.table.around(node)
    if (around?.shorthand) around.shorthand = false
  }

  /** What the member `node` (`P.Stack`, `P.Stack` in `<P.Stack>`) reads off the name at its start. */
  memberBinding(node: Node): Binding | undefined {
    const object = parsedBinding(node.object ?? node.left)

    return object && this.member(object, (node.property ?? node.right).name)
  }

  /** Write the name `name` in the place of the member `node`. */
  replaceMember(node: Node, name: string, binding: Binding): void {
    const { start, end } = node
    const type = node.type === 'JSXMemberExpression' ? 'JSXIdentifier' : 'Identifier'
    for (const key of Object.keys(node)) delete node[key]
    Object.assign(node, { type, name, start, end, [PLACE]: { made: binding } })
    this.give(name, binding)
  }

  private give(name: string, binding: Binding): void {
    if (!this.given.has(name)) this.given.set(name, binding)
  }
}

/** What the parsed name `node` stands for. It is `undefined` when a step of the compiler left a name without saying what it is. */
export function parsedBinding(node: object | undefined): Binding | undefined {
  const place = placeOf(node)
  if (place === undefined) return undefined

  return 'made' in place ? place.made : place.names.bindingAt(place)
}

/** What an element's tag stands for, `P.Stack` included. */
export function tagBinding(tag: Node): Binding | undefined {
  if (tag.type === 'ThisExpression') return { kind: 'local', written: 'this' }
  if (tag.type === 'JSXMemberExpression') {
    const object = tagBinding(tag.object)
    const place = placeOf(rootOf(tag))

    return object === undefined || place === undefined || 'made' in place ? object : place.names.member(object, tag.property.name)
  }
  const name = tag.type === 'JSXNamespacedName' ? `${tag.namespace.name}:${tag.name.name}` : (tag.name as string)
  const binding = parsedBinding(tag)
  if (binding === undefined) return tag.type === 'JSXNamespacedName' || !isComponentTag(name) ? { kind: 'tag', written: name } : undefined
  const source = binding.kind === 'free' ? AUTO_IMPORTED.get(binding.written) : undefined

  return source === undefined ? binding : { kind: 'package', module: source, name: binding.written, written: binding.written }
}

/**
 * The tag of an element that the file writes as `<name>`. An export of a package has the name its package gives it also where
 * the file has something else under that name (`canonical-names.ts`), so a comparison with `Stack` means the element.
 */
export const elementTag = (name: string, binding: Binding | undefined): string =>
  binding?.kind === 'package' && binding.name !== 'default' && binding.name !== '*' ? binding.name : name

/** The tag of the elements that a factory makes, and what it stands for. */
export interface NamedTag {
  readonly tag: string
  readonly [BOUND]: Binding | undefined
}

const tagOf = (name: string, binding: Binding | undefined): NamedTag => ({ tag: elementTag(name, binding), [BOUND]: binding })

/**
 * The component that `component: Stack`, `component: P.Stack` or `styled(Stack)` names, as the tag of the elements made for
 * it. A string names an element of the compiler.
 */
export function namedTag(node: Node): NamedTag | undefined {
  if (node?.type === 'Literal' && typeof node.value === 'string') return { tag: node.value, [BOUND]: bindingOf(madeIdentifier(node.value)) }
  if (node?.type === 'Identifier') return tagOf(node.name, parsedBinding(node))
  if (node?.type !== 'MemberExpression' || node.computed || node.object.type !== 'Identifier') return undefined
  const place = placeOf(node.object)

  return tagOf(`${node.object.name}.${node.property.name}`, place && 'names' in place ? place.names.memberBinding(node) : undefined)
}

function rootOf(tag: Node): Node {
  let root = tag
  while (root.type === 'JSXMemberExpression') root = root.object

  return root
}

/** Give `node`, which a step of the compiler puts in the place of the name `from`, what that one stands for. */
export function inPlaceOf<T extends object>(node: T, from: object, name: string): T {
  const place = placeOf(from)

  return place === undefined ? node : { ...node, [PLACE]: 'made' in place ? place : { ...place, name } }
}

/** A name that a step of the compiler puts into the parsed file, for the parser to read. */
export const madeName = (name: string): Node => ({ type: 'Identifier', name, [PLACE]: { made: bindingOf(madeIdentifier(name)) } })
