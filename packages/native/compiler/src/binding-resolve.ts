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
import type { ImportedFrom, ImportResolution } from './module-index'
import { parseModule } from './module-language'
import { looksLikeAppModule } from './module-resolve'
import { type Declaration, isComponentTag, type NameTable, nameTable } from './name-table'
import { PACKAGE_REEXPORTS } from './package-reexports'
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
const LOCAL: Meaning = { kind: 'local' }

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

type Export = readonly [module: string, name: string]

/** Package entry → exported name → the export it passes on. */
const REEXPORTED: ReadonlyMap<string, ReadonlyMap<string, Export>> = new Map(
  Object.entries(PACKAGE_REEXPORTS).map(([module, homes]) => [module, new Map(Object.entries(homes).flatMap(([home, names]) => passedOnBy(home, names)))]),
)

/** `Interval h=createElement` of one line in the table. */
function passedOnBy(home: string, names: string): [string, Export][] {
  return names.split(' ').map((entry) => {
    const [name, declared] = entry.split('=')

    return [name!, [home, declared ?? name!]]
  })
}

/** What `name` of the package entry `module` is. */
function packageExport(module: string, name: string): Meaning {
  const [home, declared] = REEXPORTED.get(module)?.get(name) ?? [module, name]

  return { kind: 'package', module: home, name: declared }
}

// ─── Declarations of the app ─────────────────────────────────────────────────

const FUNCTIONS = new Set(['FunctionDeclaration', 'TSDeclareFunction', 'FunctionExpression', 'ArrowFunctionExpression'])
const TYPES = new Set(['TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSEnumDeclaration'])

/** What a function is by its name, as the web and the parser read it. */
function functionKind(name: string): AppDeclaration {
  if (/^use[A-Z0-9]/.test(name)) return 'hook'

  return /^[A-Z]/.test(name) ? 'component' : 'function'
}

/** The name or the member that `const Card = MyCard` or `const Row = Table<Item>` only gives another name. */
function renamedValue({ by, id, isConst }: TopDeclaration): Node | undefined {
  if (!isConst || by.id !== id) return undefined
  const value = unwrapTypeLayers(by.init) as Node
  const named = value?.type === 'TSInstantiationExpression' ? unwrapTypeLayers(value.expression) : value

  return named?.type === 'Identifier' || (named?.type === 'MemberExpression' && !named.computed) ? named : undefined
}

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
    if (declaration.kind === 'local') return LOCAL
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

  /** The declaration that `const load = getUser` only gives another name. */
  behind(declaration: Declaration): Declaration | undefined {
    return declaration.kind === 'top' ? (this.table.at(renamedValue(declaration)) ?? undefined) : undefined
  }

  /** What `.name` read off `object` stands for: an export of a namespace import, or a property. */
  member(object: Meaning, name: string): Meaning {
    if (object.kind !== 'package' && object.kind !== 'app') return object
    if (object.name !== '*') return object.kind === 'package' ? { ...object, name: `${object.name}.${name}` } : { ...object, name: `${object.name}.${name}`, is: object.is === 'unknown' ? 'unknown' : 'value' }
    const { from } = object
    if (object.kind === 'package') return { ...packageExport(object.module, name), from } as Meaning

    return { ...(object.file === undefined || this.siblings === undefined ? ofApp(undefined, name, 'unknown', this.siblings) : exportOf(object.file, name, this.siblings)), from } as Meaning
  }

  private own({ by, id, as: name }: TopDeclaration): AppMeaning {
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
    const meaning = this.read(renamedValue(declaration))
    if (meaning?.kind === 'app') return meaning.is === 'value' || meaning.is === 'unknown' ? undefined : meaning

    return meaning?.kind === 'package' ? meaning : undefined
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

/** The names of the file that one compile parses. */
export class ParsedNames {
  private readonly file: FileNames

  constructor(program: object, text: string, path: string | undefined, siblings: Siblings | undefined) {
    this.file = new FileNames(nameTable(program), text, path, siblings)
    for (const { node, name, declaration } of this.file.table.references) {
      const place: Place = { names: this, name, offset: node.start, declaration }
      ;(node as { [PLACE]?: Place })[PLACE] = place
    }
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
    for (let at: Declaration | null | undefined = declaration; at && request === undefined; at = this.file.behind(at)) {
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

    return declaration === undefined ? undefined : this.bindingAt({ names: this, name, offset: declaration.id.start, declaration })
  }

  /** What the name that `id` declares inside the file stands for: itself. */
  declaredBy(id: Node): Binding {
    return this.bindingAt({ names: this, name: id.name, offset: id.start, declaration: { kind: 'local', id, as: id.name } })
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
