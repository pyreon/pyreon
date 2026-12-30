/**
 * A user type named like a Swift / SwiftUI / Foundation / Pyreon-runtime name is emitted with a trailing `_`.
 *
 * An iOS app compiles each dependency's `native/swift/*.swift` INTO the app target, next to the generated code. Swift
 * resolves a bare name to a type of the CURRENT module before an imported one, so an app type declared at module
 * scope shadows every bare use of that name in those runtime files. `examples/native-tasks` declares
 * `type Task = { … }`: `Task { … }` in `PyreonWebView.swift` became a call of the model's `init(from: Decoder)` and
 * the iOS build failed. `Error`, `Data`, `Color`, `State`, `Group`, `Binding`, `Button`, `Identifiable`, `URL` break
 * other runtime files the same way, and `View` / `Text` / `Date` break the generated file itself. Kotlin has no such
 * class: the generated code lives in its own package (`--kotlin-package`), which the runtime packages never import.
 *
 * The fix is a rename, not an error, because the name is not part of anything the app observes: Codable / JSON keys
 * are property names, a TS type name never reaches the wire, and every file of an app compiles into one Swift module,
 * so all that matters is that the declaring file and every file that names the type agree. The rename is a pure
 * function of the NAME, so they do without seeing each other: each file renames what it declares at top level and
 * what it imports from a sibling module.
 *
 * This is a source-to-source pass that runs before parsing, so every later pass (props destructuring, hook inlining,
 * plugins that slice the source) sees one consistent spelling. Namespaces are respected: `interface Error` renames
 * type positions only, so `new Error('x')` still constructs the global one.
 *
 * The reserved set is GENERATED from the runtime sources (`swift-reserved-names.ts`); the Swift primitive spellings
 * (`type Int = number`, a documented way to pick a native number type) are exempt.
 */

import { applyEdits } from './source-trace'
import { SWIFT_RESERVED_NAMES } from './swift-reserved-names'
import { swiftCode } from './swift-source'
import { parseModule } from './module-language'
import { looksLikeAppModule } from './module-resolve'

// The oxc AST is walked loosely, as everywhere else in this package.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

/** Names with a meaning the compiler gives them by spelling: a user alias `type Int = number` selects Swift's `Int`. */
const PRIMITIVE_SPELLINGS: ReadonlySet<string> = new Set(['Double', 'Float', 'Int', 'Bool', 'String'])

/**
 * Whether a user declaration named `name` must be renamed in Swift: a reserved name, or a reserved name followed by
 * underscores (`Task_`). The second half keeps the rename injective with no knowledge of other files: `Task` becomes
 * `Task_`, so a user's own `Task_` must become `Task__`, wherever each is declared.
 */
export function isSwiftReservedName(name: string | undefined): boolean {
  if (name === undefined) return false
  const stem = name.replace(/_+$/, '')

  return SWIFT_RESERVED_NAMES.has(stem) && !PRIMITIVE_SPELLINGS.has(stem)
}

/** The Swift spelling of a reserved user name: one more trailing underscore. */
export const swiftRenamed = (name: string): string => `${name}_`

/** What the author calls the top-level declaration that the renamed source spells `name`: every reserved one has its underscore more. */
export const swiftWritten = (name: string): string => (name.endsWith('_') && isSwiftReservedName(name) ? name.slice(0, -1) : name)

/**
 * Whether an import names an app module, for the rename in progress: its spelling, or what the app's `tsconfig` path
 * aliases resolve (`renameSwiftReservedNames`'s `isAppImport`, from the module index), so an alias such as `@app/x`
 * is renamed exactly like the relative import of the same file. A package import is never renamed.
 */
let isAppModule: (spec: string) => boolean = looksLikeAppModule

export interface SwiftReservedRename {
  /** The source with every reserved user name renamed. */
  readonly code: string
  /** The original names that were renamed, sorted. */
  readonly renamed: readonly string[]
}

/** Every binding identifier of a declaration pattern (`a`, `{ a, b: c }`, `[a, ...b]`, `a = 1`). */
function patternNames(p: Node, out: string[]): void {
  if (!p) return
  if (p.type === 'Identifier') out.push(p.name)
  else if (p.type === 'ObjectPattern') for (const prop of p.properties) patternNames(prop.type === 'RestElement' ? prop.argument : prop.value, out)
  else if (p.type === 'ArrayPattern') for (const el of p.elements) patternNames(el, out)
  else if (p.type === 'AssignmentPattern') patternNames(p.left, out)
  else if (p.type === 'RestElement') patternNames(p.argument, out)
}

/** The quick pre-check: does the source spell any reserved name at all? Saves a parse on almost every file. */
function mentionsReserved(source: string): boolean {
  for (const m of source.matchAll(/\b[A-Z][A-Za-z0-9_]+\b/g)) if (isSwiftReservedName(m[0])) return true

  return false
}

/** What a file's top level binds under a name that is renamed, by namespace: each name with its new one. */
export interface RenamedBindings {
  /** Names bound in the type namespace (an interface, a type alias, a class, an enum, an import). */
  readonly types: Map<string, string>
  /** Names bound in the value namespace (a function, a variable, a class, an enum, a value import). */
  readonly values: Map<string, string>
}

interface Bindings extends RenamedBindings {
  /** Namespace imports of the app's own modules: `M.Task` names the sibling's `Task`. */
  readonly namespaces: Set<string>
  /**
   * Whether the file names a reserved export without binding it: a sibling's (`import { Task as Todo }`, a re-export)
   * or its own under another name (`export { local as Task }`).
   */
  siblingExports: boolean
}

function bind(b: Bindings, name: string | undefined, type: boolean, value: boolean): void {
  if (!isSwiftReservedName(name)) return
  if (type) b.types.set(name!, swiftRenamed(name!))
  if (value) b.values.set(name!, swiftRenamed(name!))
}

function bindImport(b: Bindings, top: Node): void {
  if (!isAppModule(top.source.value)) return
  for (const sp of top.specifiers ?? []) {
    if (sp.type === 'ImportNamespaceSpecifier') {
      b.namespaces.add(sp.local.name)
      continue
    }
    if (sp.type === 'ImportSpecifier' && isSwiftReservedName(sp.imported?.name)) b.siblingExports = true
    // An import may name either namespace, and TS does not fall back to the global for the other one.
    const typeOnly = top.importKind === 'type' || sp.importKind === 'type'
    bind(b, sp.local.name, true, !typeOnly)
  }
}

function bindDeclaration(b: Bindings, decl: Node): void {
  if (!decl || decl.declare === true) return
  if (decl.type === 'TSInterfaceDeclaration' || decl.type === 'TSTypeAliasDeclaration') bind(b, decl.id?.name, true, false)
  else if (decl.type === 'ClassDeclaration' || decl.type === 'TSEnumDeclaration') bind(b, decl.id?.name, true, true)
  else if (decl.type === 'FunctionDeclaration') bind(b, decl.id?.name, false, true)
  else if (decl.type === 'VariableDeclaration') {
    const names: string[] = []
    for (const d of decl.declarations) patternNames(d.id, names)
    for (const n of names) bind(b, n, false, true)
  }
}

/** The reserved names `body` binds at top level. */
function collectBindings(body: readonly Node[]): Bindings {
  const b: Bindings = { types: new Map(), values: new Map(), namespaces: new Set(), siblingExports: false }
  for (const top of body) {
    if (top.type === 'ImportDeclaration') bindImport(b, top)
    else if (top.type === 'ExportNamedDeclaration' && top.source) {
      // A re-export of a sibling's name binds nothing here, but is renamed like an import.
      if (!isAppModule(top.source.value)) continue
      for (const sp of top.specifiers ?? []) {
        if (isSwiftReservedName(sp.local?.name) || isSwiftReservedName(sp.exported?.name)) b.siblingExports = true
      }
    } else if (top.type === 'ExportNamedDeclaration' && !top.declaration) {
      // `export { local as Task }`: every importer spells the export `Task_`, so this file must too, even when it
      // binds no reserved name of its own.
      for (const sp of top.specifiers ?? []) if (isSwiftReservedName(sp.exported?.name)) b.siblingExports = true
    } else bindDeclaration(b, top.type === 'ExportNamedDeclaration' || top.type === 'ExportDefaultDeclaration' ? top.declaration : top)
  }

  return b
}

const AST_META_KEYS: ReadonlySet<string> = new Set(['type', 'start', 'end', 'range', 'loc'])

/** Keys of a member-like node that are names, not bindings (`{ Task: 1 }`, `class { Task = 1 }`). */
const MEMBER_NODES: ReadonlySet<string> = new Set([
  'PropertyDefinition', 'MethodDefinition', 'TSPropertySignature', 'TSMethodSignature',
  'TSAbstractPropertyDefinition', 'TSAbstractMethodDefinition', 'AccessorProperty',
])

/** Nodes with nothing to rename inside: labels, ambient modules, `import('x').T`, `export * from`. */
const OPAQUE_NODES: ReadonlySet<string> = new Set([
  'BreakStatement', 'ContinueStatement', 'TSModuleDeclaration', 'ExportAllDeclaration',
])

/** One walk over a file, collecting the edits that rename some of its bindings. What an import, an export or a namespace names is left to the kind of rename. */
export abstract class Renamer {
  readonly edits = new Map<number, { end: number; text: string }>()
  readonly renamed = new Set<string>()
  private readonly handlers: Record<string, (n: Node) => void>

  constructor(protected readonly b: RenamedBindings) {
    const { types, values } = b
    this.handlers = {
      Identifier: (n) => {
        this.renameIf(n, values)
        this.visit(n.typeAnnotation)
      },
      JSXIdentifier: (n) => this.renameIf(n, values),
      TSTypeReference: (n) => {
        this.typePosition(n.typeName)
        this.visit(n.typeArguments)
      },
      TSInterfaceHeritage: (n) => this.heritage(n),
      TSClassImplements: (n) => this.heritage(n),
      TSTypeParameter: (n) => {
        this.renameIf(n.name, types)
        this.visit([n.constraint, n.default])
      },
      TSInterfaceDeclaration: (n) => {
        this.renameIf(n.id, types)
        this.visit([n.typeParameters, n.extends, n.body])
      },
      TSTypeAliasDeclaration: (n) => {
        this.renameIf(n.id, types)
        this.visit([n.typeParameters, n.typeAnnotation])
      },
      ClassDeclaration: (n) => this.typeAndValue(n),
      ClassExpression: (n) => this.typeAndValue(n),
      TSEnumDeclaration: (n) => this.typeAndValue(n),
      MemberExpression: (n) => {
        this.visit(n.object)
        if (n.computed) this.visit(n.property)
        else this.namespaceMember(n.object, n.property, false)
      },
      JSXMemberExpression: (n) => {
        this.visit(n.object)
        this.namespaceMember(n.object, n.property, false)
      },
      // `typeof M.x`: a value path whose members are not bindings of this file.
      TSQualifiedName: (n) => {
        this.visit(n.left)
        this.namespaceMember(n.left, n.right, false)
      },
      Property: (n) => this.property(n),
      TSImportType: (n) => this.importType(n),
      TSEnumMember: (n) => this.visit(n.initializer),
      JSXAttribute: (n) => this.visit(n.value),
      LabeledStatement: (n) => this.visit(n.body),
      ImportDeclaration: (n) => this.importDeclaration(n),
      ExportNamedDeclaration: (n) => this.exportNamed(n),
    }
  }

  visit(n: Node): void {
    if (Array.isArray(n)) {
      for (const c of n) this.visit(c)
      return
    }
    if (!n || typeof n !== 'object' || typeof n.type !== 'string' || OPAQUE_NODES.has(n.type)) return
    const handler = this.handlers[n.type]
    if (handler) handler(n)
    else if (MEMBER_NODES.has(n.type)) {
      for (const k of Object.keys(n)) if (k !== 'key' || n.computed) this.visit(n[k])
    } else for (const k of Object.keys(n)) if (!AST_META_KEYS.has(k)) this.visit(n[k])
  }

  // The edit covers the NAME only: oxc's span for a binding identifier includes its type annotation
  // (`NO_GRADIENT: SeriesGradient`), which has its own edits and must survive.
  protected edit(id: Node, name: string, text: string): void {
    this.renamed.add(name)
    this.edits.set(id.start, { end: id.start + name.length, text })
  }

  protected renameIf(id: Node, names: ReadonlyMap<string, string>): void {
    if ((id?.type === 'Identifier' || id?.type === 'JSXIdentifier') && names.has(id.name)) this.edit(id, id.name, names.get(id.name)!)
  }

  /** `M.Task` where `M` is a namespace import of an app module: the member is the sibling's (renamed) name, of a type or of a value. */
  protected abstract namespaceMember(object: Node, member: Node, isType: boolean): void

  /** `import('./models').Task`: the sibling's export, renamed as an import of it is. `head` is the name after the import. */
  protected abstract importTypeName(spec: string, head: Node): void

  protected abstract importDeclaration(n: Node): void

  /** `export { … }`, with or without a module: an export of a declaration is a declaration. */
  protected abstract exportList(n: Node): void

  /**
   * A type position: the leftmost name of a (qualified) type reference. An `extends` / `implements` clause holds an
   * EXPRESSION (`M.Data` is a `MemberExpression` there, a `TSQualifiedName` in a type reference), read the same way.
   */
  private typePosition(n: Node): void {
    if (n?.type === 'Identifier') this.renameIf(n, this.b.types)
    else if (n?.type === 'TSQualifiedName') {
      this.typePosition(n.left)
      this.namespaceMember(n.left, n.right, true)
    } else if (n?.type === 'MemberExpression' && !n.computed) {
      this.typePosition(n.object)
      this.namespaceMember(n.object, n.property, true)
    }
  }

  private heritage(n: Node): void {
    this.typePosition(n.expression)
    this.visit(n.typeArguments)
  }

  private typeAndValue(n: Node): void {
    this.renameIf(n.id, this.b.types.has(n.id?.name) ? this.b.types : this.b.values)
    for (const k of Object.keys(n)) if (k !== 'id' && !AST_META_KEYS.has(k)) this.visit(n[k])
  }

  private property(n: Node): void {
    if (n.computed) this.visit(n.key)
    // `{ Task }` / `{ Task = x }`: key and value share one span, so the edit spells both.
    const id = n.value?.type === 'AssignmentPattern' ? n.value.left : n.value
    if (n.shorthand && id?.type === 'Identifier' && this.b.values.has(id.name)) {
      this.edit(id, id.name, `${id.name}: ${this.b.values.get(id.name)}`)
      if (n.value.type === 'AssignmentPattern') this.visit(n.value.right)
      return
    }
    this.visit(n.value)
  }

  private importType(n: Node): void {
    if (typeof n.source?.value === 'string') {
      let head = n.qualifier
      while (head?.type === 'TSQualifiedName') head = head.left
      if (head?.type === 'Identifier') this.importTypeName(n.source.value, head)
    }
    this.visit(n.typeArguments)
  }

  private exportNamed(n: Node): void {
    if (n.declaration) this.visit(n.declaration)
    else this.exportList(n)
  }
}

/** Every reserved name with one more underscore, whichever file declares it. */
class ReservedRenamer extends Renamer {
  constructor(private readonly reserved: Bindings) {
    super(reserved)
  }

  private renameReserved(id: Node): void {
    if (id?.type === 'Identifier' && isSwiftReservedName(id.name)) this.edit(id, id.name, swiftRenamed(id.name))
  }

  protected namespaceMember(object: Node, member: Node): void {
    if (object?.type === 'Identifier' && this.reserved.namespaces.has(object.name)) this.renameReserved(member)
  }

  protected importTypeName(spec: string, head: Node): void {
    if (isAppModule(spec)) this.renameReserved(head)
  }

  protected importDeclaration(n: Node): void {
    if (!isAppModule(n.source.value)) return
    for (const sp of n.specifiers ?? []) {
      if (sp.type === 'ImportNamespaceSpecifier') continue
      // The sibling's export is renamed by the sibling, whatever this file calls it.
      if (sp.type === 'ImportSpecifier') this.renameReserved(sp.imported)
      this.renameIf(sp.local, this.b.types.has(sp.local.name) ? this.b.types : this.b.values)
    }
  }

  protected exportList(n: Node): void {
    const fromSibling = n.source !== null && n.source !== undefined
    if (fromSibling && !isAppModule(n.source.value)) return
    for (const sp of n.specifiers ?? []) {
      const local = sp.local
      const own = this.b.types.has(local?.name) || this.b.values.has(local?.name)
      if (fromSibling || own) this.renameReserved(local)
      // An `as Task` export name: every importer spells it `Task_`, so the export must too.
      const exported = sp.exported
      if (exported?.start !== local?.start) this.renameReserved(exported)
    }
  }
}

/**
 * Rename every reserved name `source` binds at top level (a declaration, or an import from one of the app's own
 * modules). `undefined` when there is nothing to rename or the source does not parse (the parser reports that).
 */
export function renameSwiftReservedNames(
  source: string,
  filename = 'input.tsx',
  isAppImport?: ((spec: string) => boolean) | undefined,
): SwiftReservedRename | undefined {
  if (!mentionsReserved(source)) return undefined
  const saved = isAppModule
  isAppModule = isAppImport === undefined ? looksLikeAppModule : (spec) => looksLikeAppModule(spec) || isAppImport(spec)
  try {
    return renameReserved(source, filename)
  } finally {
    isAppModule = saved
  }
}

function renameReserved(source: string, filename: string): SwiftReservedRename | undefined {
  const ast = parseModule(filename, source)
  if (ast.errors.some((e: Node) => e.severity !== 'Warning')) return undefined
  const body = (ast.program as Node).body as Node[]
  const b = collectBindings(body)
  // An import type (`import('./models').Task`) binds nothing either, so only the walk can find it.
  const importTypes = /\bimport\s*\(/.test(source)
  if (b.types.size === 0 && b.values.size === 0 && b.namespaces.size === 0 && !b.siblingExports && !importTypes) return undefined
  const renamer = new ReservedRenamer(b)
  renamer.visit(body)
  if (renamer.edits.size === 0) return undefined

  return { code: applyEdits(source, [...renamer.edits].map(([start, e]) => ({ start, ...e }))), renamed: [...renamer.renamed].sort() }
}

/** The comment an emit carries when it renamed something, so a hand-written Swift caller can find the new spelling. */
export function swiftRenameNote(renames: readonly (readonly [string, string])[]): string {
  const list = renames.map(([from, to]) => `\`${from}\` → \`${to}\``).join(', ')
  const one = renames.length === 1
  return `// Pyreon: ${list} — the Swift runtime sources compiled into this app spell ${one ? 'that name' : 'those names'} bare, and an app type would shadow ${one ? 'it' : 'them'} (swift-reserved-rename.ts).\n`
}

/** Top-level type declarations of an emit (`struct X`, `final class X`, `enum X`, …), by name. */
function declaredSwiftTypes(code: string): Set<string> {
  const names = new Set<string>()
  const decl = /^(?:(?:public|private|fileprivate|internal|final|indirect)\s+)*(?:struct|enum|class|protocol|typealias|actor)\s+([A-Z]\w*)/gm
  for (const m of swiftCode(code).matchAll(decl)) names.add(m[1]!)

  return names
}

/**
 * The second half of the class: a type the COMPILER names. A struct lifted from an inline object field is named
 * owner + field (`interface Video { player: { … } }` → `VideoPlayer`, which `PyreonVideoPlayer.swift` calls bare), and
 * the same holds for every other synthesized name. Rather than guard each synthesis site, this reads what the emit
 * DECLARES — the one place every such name passes through — and renames each reserved one that is not the user's
 * (already renamed in the source) or merged in by a plugin (the chart engine's own types). With a module suffix (a
 * multi-file build) the new name carries it, so two files cannot collide; it never ends in bare underscores, which are
 * how a user's own names are renamed.
 */
export function synthesizedReservedRenames(code: string, keep: ReadonlySet<string>, suffix: string): Map<string, string> {
  const declared = declaredSwiftTypes(code)
  const renames = new Map<string, string>()
  // A name an earlier rename took is taken too: `Task` and `Task_` must not both become `Task___`.
  const taken = new Set<string>()
  for (const name of declared) {
    if (!isSwiftReservedName(name) || keep.has(name)) continue
    let to = suffix === '' ? `${name}_` : `${name}${suffix}`
    while (declared.has(to) || keep.has(to) || taken.has(to)) to += '_'
    renames.set(name, to)
    taken.add(to)
  }

  return renames
}

/** `text` (a diagnostic) with each renamed name spelled as the source spells it. */
export function sourceSpelling(text: string, renamed: readonly string[]): string {
  if (renamed.length === 0) return text
  // One pass, longest name first, so `Task__` (from a user's `Task_`) is not read as `Task_` + `_`.
  const names = [...renamed].sort((a, b) => b.length - a.length)

  return text.replace(new RegExp(`\\b(${names.join('|')})_(?!\\w)`, 'g'), '$1')
}
