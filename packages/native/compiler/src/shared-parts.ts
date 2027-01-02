// An app makes its i18n instance (or a state machine) in one file and hands out the parts its pages use:
//
//   export const { t, locale } = createI18n({ … })      // i18n.tsx
//   import { t } from './i18n'                          // every page
//
// Natively there is one object, and a part is read from it. So a name that holds a part is read as that part of the
// object (`i18n.t`), in the file that takes it and in each file that imports it. This is a rewriting of the source, before
// anything else reads the file: a name keeps its meaning, whatever holds it (`const { t } = i18n`, `const say = i18n.t`,
// `import i18n from './i18n'`, a name passed on by another file).
//
// The object keeps the author's name where other files import it by that name, and where nothing outside its file reads it.
// Any other object gets a name of the compiler's own, which no other file of the build has: an effect in another file that
// calls `isOpen()` depends on the machine behind it, and has to find it.
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { activeRegistries } from './active-registries'
import { containsJsx } from './component-forms'
import { withJsonImports } from './json-imports'
import { placeInBuild, type ModuleIndex } from './module-index'
import { parseModule } from './module-language'
import { mayImportAppModule } from './module-resolve'
import { isComponentTag, nameTable, type Declaration, type NameTable, type Reference } from './name-table'
import { staticPropKey, unwrapTypeLayers } from './plugin-ast'
import { isFunctionNode, namesBoundBy } from './request-scope'
import { madeName } from './shared-name'
import { applyEdits, writtenLocation, type Edit } from './source-trace'

// oxlint-disable-next-line typescript/no-explicit-any -- a parser node
type Node = any

/** An instance the file `home` makes at its top level. */
interface SharedObject {
  readonly home: SharedFile
  /** The call that makes it. */
  readonly call: Node
  /** The author's name for it; `undefined` where its parts are taken at once, or it is the default export. */
  readonly own: string | undefined
  /** Its number among the file's. */
  readonly number: number
}

/** What a name stands for: the object, or what `path` reads from it. */
interface Part {
  readonly object: SharedObject
  readonly path: string
}

/** Every file of one build that a name leads to, each read once. */
class SharedApp {
  constructor(readonly index: ModuleIndex | undefined) {}

  file(path: string): SharedFile | undefined {
    const { index } = this
    if (index === undefined) return undefined

    return index.memo(`shared-parts\0${path}`, () => {
      const [original, source] = [index.readModule(path), index.source(path, withJsonImports(index))]
      if (original === undefined || source === undefined) return undefined
      const file = new SharedFile(path, source, original, this)

      return file.isRead ? file : undefined
    })
  }

  /** The part that `name` of the module `spec` holds, imported in the file at `from`. */
  imported(from: string, spec: string, name: string): Part | undefined {
    const at = this.home(from, spec, name)

    return at === undefined ? undefined : this.file(at.path)?.declared(at.name)
  }

  /** The names of the file at `path` that other files of the build import; `undefined` when the build's files are not known. */
  taken(path: string): ReadonlySet<string> | undefined {
    const { index } = this

    return index?.compiledModules === undefined ? undefined : index.importedNames(path, withJsonImports(index))
  }

  /** Whether the file at `path` becomes native code. One that does not makes no object natively: an import from it is refused. */
  isNative(path: string): boolean {
    return this.index?.compiles(path) ?? true
  }

  private home(from: string, spec: string, name: string): { readonly path: string; readonly name: string } | undefined {
    const { index } = this
    if (index === undefined || name === '*' || !index.isAppImport(from, spec)) return undefined
    const module = index.resolve(from, spec)
    const found = module === undefined ? undefined : index.resolveExport(module.path, name, withJsonImports(index))

    return found !== undefined && 'reason' in found ? found.declaredAt : found
  }

  /** Whether `name` of `spec` is a call that makes a shared instance: a package's, also one the app passes on. */
  makesShared(from: string, spec: string, name: string): boolean {
    const { index } = this
    const calls = activeRegistries().scan.sharedCalls
    const isOwner = (call: string, module: string): boolean => (calls.get(call) ?? []).some((own) => module === own || module.startsWith(`${own}/`))
    if (isOwner(name, spec)) return true
    const module = index === undefined || !index.isAppImport(from, spec) ? undefined : index.resolve(from, spec)
    const found = module === undefined ? undefined : index!.resolveExport(module.path, name, withJsonImports(index!))
    const sites = found !== undefined && 'reason' in found ? (found.standsFor ?? []) : []

    return sites.some((site) => isOwner(site.name, site.module))
  }
}

/** A top-level or inner `const`: the value its names come from. */
interface Bound {
  readonly init: Node
  readonly path: string
}

class SharedFile {
  readonly program: Node
  readonly names: NameTable
  readonly isRead: boolean
  /** Every `const` declaration, with the statement that is to go when all of it does. */
  readonly constants: { readonly declaration: Node; readonly statement: Node }[] = []
  /** Values written as `{ t }`: the text there stands for the key too. */
  readonly shorthand = new Set<Node>()
  private readonly bound = new Map<Node, Bound>()
  private readonly objects = new Map<Node, SharedObject>()
  private readonly parts = new Map<Node, Part | undefined>()
  private readonly called = new Map<SharedObject, string>()
  /** How many declarations the file has of a name. */
  private readonly declarations = new Map<string, number>()

  constructor(
    readonly path: string,
    readonly source: string,
    private readonly original: string,
    private readonly app: SharedApp,
  ) {
    const parsed = parseModule(path, source)
    this.isRead = parsed.errors.length === 0
    this.program = parsed.program
    this.names = nameTable(this.program)
    this.collect(this.program, undefined)
    if (app.isNative(path)) for (const stmt of this.program.body as Node[]) this.collectObjects(stmt)
  }

  // ─── What the file declares ────────────────────────────────────────────────

  private collect(node: Node, parent: Node): void {
    if (Array.isArray(node)) {
      for (const child of node) this.collect(child, parent)
      return
    }
    if (node === null || typeof node !== 'object') return
    if (typeof node.type === 'string') this.note(node, parent)
    for (const key of Object.keys(node)) if (key !== 'type' && key !== 'start' && key !== 'end') this.collect(node[key], typeof node.type === 'string' ? node : parent)
  }

  private note(node: Node, parent: Node): void {
    if (node.type === 'Property' && node.shorthand === true) this.shorthand.add(node.value)
    const patterns = node.type === 'VariableDeclarator' ? [node.id] : isFunctionNode(node) ? [node.id, ...node.params] : node.type === 'CatchClause' ? [node.param] : []
    if (node.type === 'ImportDeclaration') patterns.push(...node.specifiers.map((sp: Node) => sp.local))
    if (node.type === 'ClassDeclaration') patterns.push(node.id)
    for (const name of patterns.flatMap((p: Node) => [...namesBoundBy(p)])) this.declarations.set(name, (this.declarations.get(name) ?? 0) + 1)
    if (node.type !== 'VariableDeclaration' || node.kind !== 'const') return
    this.constants.push({ declaration: node, statement: parent?.type === 'ExportNamedDeclaration' ? parent : node })
    for (const { id, init } of node.declarations as Node[]) {
      if (init) for (const [name, path] of pathsIn(id) ?? []) this.bound.set(name, { init: unwrapTypeLayers(init), path })
    }
  }

  private collectObjects(stmt: Node): void {
    const add = (call: Node, own: string | undefined): void => {
      if (this.makesShared(call)) this.objects.set(call, { home: this, call, own, number: this.objects.size })
    }
    if (stmt.type === 'ExportDefaultDeclaration') return add(unwrapTypeLayers(stmt.declaration), undefined)
    const declaration = stmt.type === 'ExportNamedDeclaration' ? stmt.declaration : stmt
    if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') return
    for (const { id, init } of declaration.declarations as Node[]) if (pathsIn(id) !== undefined) add(unwrapTypeLayers(init), id.type === 'Identifier' ? id.name : undefined)
  }

  private makesShared(call: Node): boolean {
    if (call?.type !== 'CallExpression' || call.callee.type !== 'Identifier') return false
    const declaration = this.names.at(call.callee)
    // A name nothing declares stands for the package's, as everywhere in a snippet without imports.
    if (declaration == null) return activeRegistries().scan.sharedCalls.has(call.callee.name)

    return declaration.kind === 'import' && this.app.makesShared(this.path, declaration.module, declaration.name)
  }

  // ─── What a name stands for ────────────────────────────────────────────────

  partOf(declaration: Declaration | null | undefined): Part | undefined {
    if (declaration == null) return undefined
    if (declaration.kind === 'import') return this.app.imported(this.path, declaration.module, declaration.name)
    const { id } = declaration
    if (this.parts.has(id)) return this.parts.get(id)
    // Until it is known: a name that is read in its own value.
    this.parts.set(id, undefined)
    const bound = this.bound.get(id)
    const part = bound === undefined ? undefined : partAt(this.read(bound.init), bound.path)
    this.parts.set(id, part)

    return part
  }

  /** The part the expression `node` reads. */
  private read(node: Node): Part | undefined {
    const n = unwrapTypeLayers(node)
    if (n?.type === 'CallExpression') {
      const object = this.objectOf(n)

      return object === undefined ? undefined : { object, path: '' }
    }
    if (n?.type === 'Identifier') return this.partOf(this.names.at(n))
    if (n?.type !== 'MemberExpression' || n.optional === true) return undefined
    const key = n.computed === true ? n.property?.value : n.property?.name

    return typeof key === 'string' ? partAt(this.read(n.object), key) : undefined
  }

  /** The part the file declares as `name`, `default` for its default export. */
  declared(name: string): Part | undefined {
    if (name !== 'default') return this.partOf(this.names.top(name, 'value'))
    const stmt = (this.program.body as Node[]).find((s) => s.type === 'ExportDefaultDeclaration')

    return stmt === undefined ? undefined : this.read(stmt.declaration)
  }

  /** The object the call `node` makes. */
  objectOf(node: Node): SharedObject | undefined {
    return this.objects.get(node)
  }

  // ─── What the object is called ─────────────────────────────────────────────

  nameOf(object: SharedObject): string {
    const known = this.called.get(object)
    if (known !== undefined) return known
    const name = this.keepsName(object) ? object.own! : madeName(placeInBuild(this.path, this.app.index), this.original, object.number)
    this.called.set(object, name)

    return name
  }

  private keepsName(object: SharedObject): boolean {
    const { own } = object
    if (own === undefined) return false
    const isOwn = ({ as, part }: { readonly as: string; readonly part: Part }): boolean => as === own && part.path === ''
    const [taken, handedOut] = [this.app.taken(this.path), this.exports().filter(({ part }) => part.object === object)]
    if (handedOut.some(isOwn) && (taken === undefined || taken.has(own))) return true

    return handedOut.every(isOwn) && !this.isHidden(own) && ![...(taken ?? [])].some((name) => this.canRead(name))
  }

  /** Whether a file that imports `name` can read an instance through it. Through a type and a component it cannot. */
  private canRead(name: string): boolean {
    const declaration = this.names.top(name, 'value')
    if (declaration === undefined) return this.names.top(name, 'type') === undefined

    return declaration.kind !== 'top' || !isComponentTag(name) || !containsJsx(declaration.by)
  }

  /** Whether some part of the file calls something else `name`. */
  isHidden(name: string): boolean {
    return (this.declarations.get(name) ?? 0) > 1
  }

  declares(name: string): boolean {
    return this.declarations.has(name)
  }

  /** The parts the file exports, by the name each is exported under. */
  private exports(): { readonly as: string; readonly part: Part }[] {
    const ids = (stmt: Node): Node[] => (stmt.declaration?.type === 'VariableDeclaration' ? stmt.declaration.declarations.flatMap((d: Node) => [...(pathsIn(d.id) ?? [])].map(([id]) => id)) : [])
    const out: { as: string; part: Part | undefined }[] = []
    for (const stmt of this.program.body as Node[]) {
      if (stmt.type === 'ExportDefaultDeclaration') out.push({ as: 'default', part: this.read(stmt.declaration) })
      if (stmt.type !== 'ExportNamedDeclaration' || stmt.source) continue
      for (const id of ids(stmt)) out.push({ as: id.name, part: this.partOf(this.names.top(id.name, 'value')) })
      for (const sp of stmt.specifiers as Node[]) out.push({ as: sp.exported.name ?? sp.exported.value, part: this.partOf(this.names.at(sp.local)) })
    }

    return out.flatMap(({ as, part }) => (part === undefined ? [] : [{ as, part }]))
  }
}

/** `path` of what `part` holds. */
function partAt(part: Part | undefined, path: string): Part | undefined {
  if (part === undefined || path === '') return part

  return { object: part.object, path: part.path === '' ? path : `${part.path}.${path}` }
}

/** Each name of a pattern with the path it reads (`t`: `t`, `say` in `{ t: say }`: `t`); `undefined` for a rest, a list or a computed key. */
function pathsIn(pattern: Node, path = ''): Map<Node, string> | undefined {
  if (pattern?.type === 'Identifier') return new Map([[pattern, path]])
  // An instance has each of its parts, so a default is never read.
  if (pattern?.type === 'AssignmentPattern') return path === '' ? undefined : pathsIn(pattern.left, path)
  if (pattern?.type !== 'ObjectPattern') return undefined
  const out = new Map<Node, string>()
  for (const property of pattern.properties as Node[]) {
    const key = staticPropKey(property)
    const inner = key === undefined || !/^[\w$]+$/.test(key) ? undefined : pathsIn(property.value, path === '' ? key : `${path}.${key}`)
    if (inner === undefined) return undefined
    for (const [id, at] of inner) out.set(id, at)
  }

  return out
}

/** `source`, with each name that holds a part of a shared instance read as that part of it. */
export function readSharedParts(source: string, original: string, filename: string | undefined, index: ModuleIndex | undefined): string {
  const { sharedCalls } = activeRegistries().scan
  if (sharedCalls.size === 0) return source
  const path = filename === undefined || isAbsolute(filename) ? filename : resolve(filename)
  const makesOne = [...sharedCalls.keys()].some((call) => source.includes(call))
  const onDisk = path !== undefined && index?.readModule(path) !== undefined ? index : undefined
  if (!makesOne && (onDisk === undefined || !mayImportAppModule(source, (spec) => onDisk.isAppImport(path!, spec)))) return source
  const file = new SharedFile(path ?? 'input.tsx', source, original, new SharedApp(onDisk))
  if (!file.isRead) return source
  const edits = new PartEdits(file).all()

  return edits.length === 0 ? source : applyEdits(source, edits)
}

/** The edits that read each part of one file from its object. */
class PartEdits {
  private readonly edits: Edit[] = []
  /** The ranges that go: nothing inside them is edited. */
  private readonly gone: { readonly start: number; readonly end: number }[] = []
  /** The objects that need an export statement: other files read them by the compiler's name. */
  private readonly toExport = new Set<string>()

  constructor(private readonly file: SharedFile) {}

  all(): readonly Edit[] {
    const { file } = this
    for (const constant of file.constants) this.constant(constant)
    for (const stmt of file.program.body as Node[]) {
      if (stmt.type === 'ExportNamedDeclaration' && !stmt.source && !stmt.declaration) this.exported(stmt)
      if (stmt.type === 'ExportDefaultDeclaration') this.defaultExport(stmt)
    }
    this.imports()
    for (const reference of file.names.references) this.reference(reference)
    if (this.toExport.size > 0) this.replace(file.source.length, file.source.length, `\nexport { ${[...this.toExport].join(', ')} };\n`)

    return this.edits
  }

  private replace(start: number, end: number, text: string, more: Pick<Edit, 'names' | 'module'> = {}): void {
    this.edits.push({ start, end, text, ...more })
  }

  private remove(start: number, end: number, text = '', more: Pick<Edit, 'names' | 'module'> = {}): void {
    this.gone.push({ start, end })
    this.replace(start, end, text, more)
  }

  /** `const { t } = i18n` goes; `const { t } = createI18n(…)` declares the object. */
  private constant({ declaration, statement }: { readonly declaration: Node; readonly statement: Node }): void {
    const { file } = this
    const all = declaration.declarations as Node[]
    const taken = all.filter((d) => this.isTaken(d))
    if (taken.length === all.length) this.remove(statement.start, statement.end)
    else for (const d of taken) this.removeFrom(all, taken, d)
    for (const d of all) {
      if (taken.includes(d)) continue
      const object = d.init ? file.objectOf(unwrapTypeLayers(d.init)) : undefined
      if (object === undefined) continue
      const [name, written] = [file.nameOf(object), file.source.slice(d.id.start, d.id.end)]
      if (object.own === undefined) this.remove(d.id.start, Math.max(d.id.end, d.id.typeAnnotation?.end ?? 0), name, { names: new Map([[name, written]]) })
      else if (object.own !== name) this.replace(d.id.start, d.id.start + object.own.length, name)
      if (object.own !== name && statement.type !== 'ExportNamedDeclaration') this.toExport.add(name)
    }
  }

  /** Whether `d` only gives another name to a part, or to the object. */
  private isTaken(d: Node): boolean {
    const { file } = this
    if (!d.init || file.objectOf(unwrapTypeLayers(d.init)) !== undefined) return false
    const ids = [...(pathsIn(d.id) ?? [])].map(([id]) => id)

    return ids.length > 0 && ids.every((id) => file.partOf({ kind: 'local', id, as: id.name }) !== undefined)
  }

  /** One declarator of several, with its comma. */
  private removeFrom(all: readonly Node[], taken: readonly Node[], d: Node): void {
    const next = all.slice(all.indexOf(d) + 1).find((other) => !taken.includes(other))
    const before = all.slice(0, all.indexOf(d)).findLast((other) => !taken.includes(other))
    if (next !== undefined) this.remove(d.start, all[all.indexOf(d) + 1].start)
    else if (before === all[all.indexOf(d) - 1]) this.remove(before.end, all.at(-1).end)
  }

  /** `export { t }`: the files that import it read the object. */
  private exported(stmt: Node): void {
    const { file } = this
    const stays = (stmt.specifiers as Node[]).filter((sp) => {
      const part = file.partOf(file.names.at(sp.local))
      if (part === undefined) return true
      const name = part.object.home.nameOf(part.object)

      return part.path === '' && sp.local.name === name && (sp.exported.name ?? sp.exported.value) === name
    })
    if (stays.length === stmt.specifiers.length) return
    const { source } = file
    this.remove(stmt.start, stmt.end, stays.length === 0 ? '' : `export { ${stays.map((sp) => source.slice(sp.start, sp.end)).join(', ')} };`)
  }

  private defaultExport(stmt: Node): void {
    const { file } = this
    const call = unwrapTypeLayers(stmt.declaration)
    const object = file.objectOf(call)
    if (object !== undefined) {
      this.replace(stmt.start, call.start, `export const ${file.nameOf(object)} = `, { names: new Map([[file.nameOf(object), 'default']]) })
      this.replace(call.end, stmt.end, ';')
      return
    }
    if (file.declared('default') !== undefined) this.remove(stmt.start, stmt.end)
  }

  /** Each import of a part becomes the import of its object. */
  private imports(): void {
    const { file } = this
    const statements = (file.program.body as Node[]).filter((stmt) => stmt.type === 'ImportDeclaration' && stmt.importKind !== 'type')
    const parts = new Map<Node, Part>()
    for (const stmt of statements) {
      for (const sp of stmt.specifiers as Node[]) {
        const part = sp.importKind === 'type' ? undefined : file.partOf(file.names.top(sp.local.name, 'value'))
        if (part !== undefined) parts.set(sp, part)
      }
    }
    const isObject = (sp: Node): boolean => {
      const part = parts.get(sp)

      return part?.path === '' && sp.imported?.name === sp.local.name && part.object.home.nameOf(part.object) === sp.local.name
    }
    const present = new Set([...parts].filter(([sp]) => isObject(sp)).map(([, part]) => part.object))
    for (const stmt of statements) {
      const taken = (stmt.specifiers as Node[]).filter((sp) => parts.has(sp) && !isObject(sp))
      if (taken.length === 0) continue
      const added = [...new Set(taken.map((sp) => parts.get(sp)!.object))].filter((object) => !present.has(object))
      for (const object of added) present.add(object)
      this.remove(stmt.start, stmt.end, this.importText(stmt, taken, added), { module: stmt.source.value })
    }
  }

  private importText(stmt: Node, taken: readonly Node[], added: readonly SharedObject[]): string {
    const { file } = this
    const stays = (stmt.specifiers as Node[]).filter((sp) => !taken.includes(sp))
    const whole = stays.find((sp) => sp.type === 'ImportDefaultSpecifier')
    const named = stays.filter((sp) => sp !== whole).map((sp) => file.source.slice(sp.start, sp.end))
    const clause = [whole?.local.name, named.length > 0 ? `{ ${named.join(', ')} }` : undefined].filter((part) => part !== undefined).join(', ')
    const objects = added.map((object) => {
      const name = object.home.nameOf(object)
      if (file.declares(name)) this.refuseClash(taken[0], name)

      return `import { ${name} } from '${pathFrom(file.path, object.home.path)}'`
    })

    // It ends in a semicolon: the next statement can start on the same line.
    return `${[`import ${clause === '' ? '' : `${clause} from `}'${stmt.source.value}'`, ...objects].join('; ')};`
  }

  private refuseClash(at: Node, name: string): never {
    const { file } = this
    throw new Error(
      `[Pyreon] ${file.path}:${writtenLocation(file.source, at.start)}: \`${at.local?.name ?? at.name}\` is a part of the instance \`${name}\`, which iOS and Android read it from, and this file calls something else \`${name}\`. Give one of the two another name.`,
    )
  }

  private reference({ node, name, declaration }: Reference): void {
    const { file } = this
    if (this.gone.some((range) => node.start >= range.start && node.end <= range.end)) return
    const part = file.partOf(declaration)
    if (part === undefined) return
    const object = part.object.home.nameOf(part.object)
    if (part.path === '' && object === name) return
    // Something nearer can hide the author's name for it, and none the compiler gave it.
    if (file.isHidden(object)) this.refuseClash(node, object)
    const text = part.path === '' ? object : `${object}.${part.path}`
    this.replace(node.start, node.start + name.length, file.shorthand.has(node) ? `${name}: ${text}` : text)
  }
}

/** The file `to` as an import in the file `from` spells it. */
function pathFrom(from: string, to: string): string {
  const path = relative(dirname(from), to).split(sep).join('/')

  return path.startsWith('.') ? path : `./${path}`
}
