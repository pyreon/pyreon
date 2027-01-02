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
import type { AppDeclaration, Binding, Meaning } from './binding'
import { type ImportedFrom, type ImportResolution, renamedValue, resolveMember } from './module-index'
import { parseModule } from './module-language'
import { looksLikeAppModule } from './module-resolve'
import { type Declaration, FUNCTIONS, isComponentTag, type NameTable, nameTable } from './name-table'
import { declaredExport } from './package-exports'
import { type NamePlace, parsedBinding, PLACE, type Place, placeOf } from './parsed-binding'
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
      this.meanings.set(declaration, ofApp(this.home ?? this.path, declaration.as, 'value', this.siblings))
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
    if (!(isOnDisk ? siblings.index.isAppImport(home, module) : looksLikeAppModule(module))) return packageExport(module, name)
    const file = isOnDisk ? siblings.index.resolve(home, module)?.path : undefined

    return file === undefined ? ofApp(undefined, name, 'unknown', siblings) : exportOf(file, name, siblings!)
  }

  /** The declaration that `const load = getUser` holds, whatever that one is. */
  held(declaration: Declaration): Declaration | undefined {
    const named = declaration.kind === 'top' ? renamedBy(declaration)?.named : undefined

    return named && (this.table.at(named) ?? undefined)
  }

  /** What `.name` read off `object` stands for: an export of a namespace import, or a property. */
  member(object: Meaning, name: string): Meaning {
    if (object.kind !== 'package' && object.kind !== 'app') return object
    if (object.name !== '*') return object.kind === 'package' ? { ...object, name: `${object.name}.${name}` } : { ...object, name: `${object.name}.${name}`, is: object.is === 'unknown' ? 'unknown' : 'value' }
    const { from } = object
    if (object.kind === 'package') return { ...packageExport(object.module, name), from } as Meaning

    return { ...(object.file === undefined || this.siblings === undefined ? ofApp(undefined, name, 'unknown', this.siblings) : exportOf(object.file, name, this.siblings)), from } as Meaning
  }

  private own({ by, id, as: name, isDeclared }: TopDeclaration): AppMeaning {
    const file = this.home ?? this.path
    if (TYPES.has(by.type)) return ofApp(file, name, 'type', this.siblings)
    if (by.type === 'ClassDeclaration') return ofApp(file, name, 'class', this.siblings)
    // The first signature of an overloaded function of the file has no `declare`.
    if (isDeclared && (by.type === 'TSDeclareFunction' || by.type === 'VariableDeclarator')) return { ...ofApp(file, name, by.type === 'TSDeclareFunction' ? functionKind(name) : 'value', this.siblings), native: true }
    const value = by.type === 'VariableDeclarator' && by.id === id ? (unwrapTypeLayers(by.init) as Node) : by
    if (FUNCTIONS.has(value?.type)) return ofApp(file, name, functionKind(name), this.siblings)

    return ofApp(file, name, this.isStore(value) ? 'store' : 'value', this.siblings)
  }

  /** `defineStore(…)`, by the role its package gives the function. */
  isStore(value: Node): boolean {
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
  const found = resolveMember(siblings.index, path, name, siblings.view)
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

/** The names of the file that one compile parses. */
export class ParsedNames {
  private readonly file: FileNames
  /** The names that a step gave the file's declarations and members, and what they stand for. */
  private readonly given = new Map<string, () => Binding>()
  /** What the nodes that a step renamed were called. */
  private readonly parsedNames = new Map<object, string>()

  constructor(program: object, text: string, path: string | undefined, siblings: Siblings | undefined) {
    this.file = new FileNames(nameTable(program), text, path, siblings)
    for (const { node, name, declaration } of this.file.table.references) {
      const place: Place = { names: this, name, offset: node.start, declaration }
      ;(node as { [PLACE]?: Place })[PLACE] = place
    }
  }

  /** Whether `value` defines a store. */
  isStore(value: Node): boolean {
    return this.file.isStore(value)
  }

  /** Whether the name that the program has now is a request of an API client, which only the plugin that owns it can tell. The parser sets it when the plugins have read the file. */
  isRequest: ((name: string) => boolean) | undefined
  /** By declaration, the request it is, or `null`. */
  private readonly requests = new Map<Declaration, Meaning | null>()

  bindingAt({ name, offset, declaration }: NamePlace): Binding {
    return { ...(this.requestOf(declaration) ?? this.file.meaning(declaration)), written: writtenName(this.file.text, offset, name) } as Binding
  }

  /** The request that `declaration` is, or only gives another name (`const load = getUser`). */
  private requestOf(declaration: Declaration | null): Meaning | null {
    if (this.isRequest === undefined) return null
    const passed: Declaration[] = []
    let request: Meaning | null | undefined
    for (let at: Declaration | null | undefined = declaration; at && request === undefined; at = this.file.held(at)) {
      request = this.requests.get(at)
      if (request !== undefined) break
      const meaning = this.file.meaning(at)
      if (meaning.kind !== 'app' || meaning.is !== 'value') break
      if (this.isRequest(at.id.name)) request = { ...meaning, is: 'endpoint' }
      // It can lead back to itself: while it is followed, it is none.
      this.requests.set(at, null)
      passed.push(at)
    }
    for (const one of passed) this.requests.set(one, request ?? null)

    return request ?? null
  }

  /** What `.name` read off `object` stands for. */
  member(object: Binding, name: string): Binding {
    return { ...this.file.member(object, name), written: `${object.written}.${name}` }
  }

  /** What `name` stands for where the whole file sees it; `undefined` when nothing at its top level has the name. */
  named(name: string): Binding | undefined {
    const declaration = this.file.table.top(name, 'value')
    if (declaration === undefined || this.parsedNames.has(declaration.id)) return this.given.get(name)?.()

    return this.bindingAt({ names: this, name, offset: declaration.id.start, declaration })
  }

  /** What the name that `id` declares inside the file stands for: itself. */
  declaredBy(id: Node): Binding {
    const as = this.parsedNames.get(id) ?? id.name

    return this.bindingAt({ names: this, name: as, offset: id.start, declaration: { kind: 'local', id, as } })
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
    return writtenName(this.file.text, declaration.id.start, declaration.as)
  }

  /** Write `name` wherever the file has the name of `declaration`. The bindings keep what the author wrote. */
  rename(declaration: Declaration, name: string): void {
    const { table } = this.file
    if (declaration.kind !== 'local') this.give(name, () => this.bindingAt({ names: this, name: declaration.as, offset: declaration.id.start, declaration }))
    for (const id of table.declarations.get(declaration) ?? []) {
      this.parsedNames.set(id, declaration.as)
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
    this.give(name, () => binding)
  }

  private give(name: string, binding: () => Binding): void {
    if (!this.given.has(name)) this.given.set(name, binding)
  }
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

function rootOf(tag: Node): Node {
  let root = tag
  while (root.type === 'JSXMemberExpression') root = root.object

  return root
}
