/**
 * The compiler and its plugins know an export of the framework by its name (`calleeName === 'useOnline'`), in some hundred
 * places. A file can call it something else (`signal as cell`, `R.signal`, `const cell = signal`), and can have a function
 * of its own under the name. This step rewrites the parsed file, so that the comparison is right everywhere:
 *
 *   - an export of a Pyreon package, or of one whose plugin is loaded, has the name that its package gives it;
 *   - whatever the app declares under the name of an export or of a function of the native runtimes, in any scope, is an
 *     own name (`own-names.ts`);
 *   - a constant that only gives a component or a function another name (`const Tile = Card`) is gone.
 *
 * A name that nothing declares stays: a snippet without imports means the framework. What the author wrote stays in each
 * node's binding (`binding.ts`).
 */
import type { Binding, Meaning } from './binding'
import type { ParsedNames } from './binding-resolve'
import { exportedValueNames } from './module-index'
import type { Declaration } from './name-table'
import { ownName } from './own-names'
import type { PackageExport } from './package-exports'
import { WrittenNames } from './written-names'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

type TopDeclaration = Extract<Declaration, { kind: 'top' }>

export interface KnownFunctions {
  /** The functions that the compiler and the loaded plugins lower. */
  readonly names: ReadonlySet<string>
  /** Whether an app that declares `name` has an own name (`own-names.ts`): it is one of `names`, or the output can have it for something else. */
  isTaken(name: string): boolean
  /** Whether the known function `name` is an export of `module`. */
  isFrom(name: string, module: string): boolean
  /** Whether the exports of `module` mean something to the compiler: a Pyreon package, or one whose plugin is loaded. */
  isPackage(module: string): boolean
  /** The package of `module`, where it lowers through a native plugin that is not loaded. */
  unloadedOwner(module: string): string | undefined
}

export interface CanonicalResult {
  /** What the author should hear about: an import that has the name of a known function and is none. */
  readonly warnings: string[]
  /** What the file calls the names that the program has now. */
  readonly written: WrittenNames
  /** The author's names that the program has as `ownName`. */
  readonly ownNames: ReadonlySet<string>
}

/** Rewrite `program` in place. */
export function canonicalizeNames(program: Node, names: ParsedNames, known: KnownFunctions): CanonicalResult {
  return new CanonicalNames(program, names, known).run()
}

class CanonicalNames {
  private readonly warnings: string[] = []
  /** The package whose plugin is not loaded → what is imported from it. */
  private readonly unloaded = new Map<string, string[]>()
  /** What the app declares under a name that can mean something of the framework. */
  private readonly own = new Set<Declaration>()
  /** The exports that the file takes from Pyreon packages, by their own names. */
  private readonly taken = new Set<string>()
  /** The exports that no import of the file brings in under their own name. */
  private readonly missing = new Map<string, PackageExport>()
  private readonly written = new WrittenNames()

  constructor(
    private readonly program: Node,
    private readonly names: ParsedNames,
    private readonly known: KnownFunctions,
  ) {}

  run(): CanonicalResult {
    const { table } = this.names
    const declarations = [...table.declarations.keys()]
    // Read before anything is renamed: the nodes stay, and their names change.
    const constants = this.constants(declarations)
    const imports = new Map<Declaration, PackageExport>()
    for (const d of declarations) {
      const export_ = d.kind === 'import' ? this.exportOf(this.names.meaning(d)) : undefined
      if (export_ !== undefined) imports.set(d, export_)
    }
    for (const { name } of [...imports.values(), ...table.references.flatMap(({ node }) => this.member(node)?.export_ ?? [])]) this.taken.add(name)
    for (const d of declarations) if (this.isOwn(d)) this.own.add(d)
    for (const [owner, names] of this.unloaded) this.warnings.push(unloadedPluginWarning(owner, names))

    const renamed = new Map<Declaration, PackageExport>()
    for (const [d, export_] of imports) {
      if (export_.name === d.id.name) continue
      this.written.add(export_.name, this.names.written(d), this.names.meaning(d))
      if (this.isFree(export_)) renamed.set(d, export_)
    }
    // Before anything is renamed: what the file itself has under each name. An import has its name without a use of it.
    const inFile = new Set(
      table.references.filter(({ declaration: d }) => d === null || (d.kind !== 'local' && d.only === undefined && !this.own.has(d))).map(({ name }) => name),
    )
    for (const [d, { name }] of imports) if (d.id.name === name) inFile.add(name)
    const ownNames = new Set([...this.own].map((d) => d.id.name as string))
    const keys = this.storeKeys()
    for (const d of this.own) this.names.rename(d, ownName(d.id.name, keys.has(d.id) || this.isType(d)))
    for (const [d, { module, name }] of renamed) {
      this.names.rename(d, name)
      if (d.kind === 'import' && d.module !== module) this.missing.set(name, { module, name })
    }
    for (const { node } of table.references) this.replaceMember(node)
    for (const { d, target } of constants) this.constant(d, target)
    this.importMissing()
    this.written.leave(inFile)

    return { warnings: this.warnings, written: this.written, ownNames }
  }

  /** The export of a package the compiler knows that something stands for. */
  private exportOf(meaning: Meaning): PackageExport | undefined {
    if (meaning.kind !== 'package' || meaning.name === 'default' || !/^[\w$]+$/.test(meaning.name)) return undefined
    const { module, name } = meaning
    const isOurs = this.known.names.has(name) ? this.known.isFrom(name, module) : this.known.isPackage(module)

    return isOurs ? { module, name } : undefined
  }

  /** Whether `name` can mean something of the framework in the compiled file. An element is found by what it stands for (`element-lowering.ts`). */
  private isLookedUp(name: string): boolean {
    return this.known.isTaken(name) || (this.taken.has(name) && !/^[A-Z]/.test(name))
  }

  /** Whether the app declares `d` under a name that can mean something of the framework. */
  private isOwn(d: Declaration): boolean {
    const { name } = d.id as { name: string }
    if (d.only !== undefined || !this.isLookedUp(name)) return false
    const meaning = this.names.meaning(d)
    if (this.exportOf(meaning) !== undefined) return false
    if (d.kind === 'import' && this.known.names.has(name) && (meaning.kind !== 'app' || meaning.is === 'unknown')) this.sayWhy(d)

    return true
  }

  /** Whether `d` is a type, of this file or of another one. Another file knows it by the author's name. */
  private isType(d: Declaration): boolean {
    const meaning = this.names.meaning(d)

    return meaning.kind === 'app' && meaning.is === 'type'
  }

  /** What the setup of each store of the file declares: the keys of the store. */
  private storeKeys(): ReadonlySet<Node> {
    const inits: Node[] = this.program.body.flatMap((statement: Node) => (statement.declaration ?? statement).declarations?.map(({ init }: Node) => init) ?? [])
    const statements: Node[] = inits.filter((init) => this.names.isStore(init)).flatMap(({ arguments: [, setup] }) => setup?.body?.body ?? [])

    return new Set(statements.flatMap((statement) => [statement.id, ...(statement.declarations ?? []).map(({ id }: Node) => id)]))
  }

  private sayWhy({ id, module, name: imported }: Extract<Declaration, { kind: 'import' }>): void {
    const name = ownName(id.name)
    const owner = imported === id.name ? this.known.unloadedOwner(module) : undefined
    if (owner !== undefined) {
      this.unloaded.set(owner, [...(this.unloaded.get(owner) ?? []), name])
    } else if (module.startsWith('@pyreon/')) {
      this.warnings.push(`\`${name}\` is imported here as \`${imported === id.name ? name : imported}\` from \`${module}\`, not as the \`${name}\` hook, so it is NOT lowered as the framework hook of that name.`)
    } else {
      this.warnings.push(
        `\`${name}\` is imported from \`${module}\`, so it is NOT lowered as the framework hook of that name — PMTC has no module graph and cannot see what that file exports. Import it from its \`@pyreon/*\` package to use the native lowering.`,
      )
    }
  }

  /** Whether the file can have `export_` under its own name: what the app declares under it is an own name, or nothing is. */
  private isFree(export_: PackageExport): boolean {
    if (this.isLookedUp(export_.name)) return true

    return (['value', 'type'] as const).every((space) => {
      const d = this.names.table.top(export_.name, space)
      if (d === undefined) return true
      const other = this.exportOf(this.names.meaning(d))

      return other?.module === export_.module && other.name === export_.name
    })
  }

  /** What `R.signal` reads, where `object` is the namespace import `R`. */
  private member(object: Node): { readonly node: Node; readonly binding: Binding; readonly export_: PackageExport } | undefined {
    const node = this.names.table.around(object)
    if (node?.type !== 'MemberExpression' && node?.type !== 'JSXMemberExpression' && node?.type !== 'TSQualifiedName') return undefined
    const binding = this.names.memberBinding(node)
    const export_ = binding && this.exportOf(binding)

    return export_ === undefined ? undefined : { node, binding: binding!, export_ }
  }

  /** `R.signal` is `signal`, where `R` is a namespace import. */
  private replaceMember(object: Node): void {
    const read = this.member(object)
    if (read === undefined) return
    const { node, binding, export_ } = read
    this.written.add(export_.name, binding.written, binding)
    if (!this.isFree(export_)) return
    this.names.replaceMember(node, export_.name, binding)
    const top = this.names.table.top(export_.name, 'value')
    if (top === undefined || this.own.has(top)) this.missing.set(export_.name, export_)
  }

  /** The constants that only give something another name, each with that name as the file has it, and after the one it names. */
  private constants(declarations: readonly Declaration[]): { readonly d: TopDeclaration; readonly target: Node }[] {
    const { names } = this
    const exported = exportedValueNames(this.program)
    const found = declarations.flatMap((d) => {
      const target = d.kind === 'top' ? names.behind(d) : undefined
      const meaning = target && names.meaning(d)
      // Another file can call `export const add = sum` as it stands: a native constant holds a function of the app.
      const staysForOthers = meaning?.kind === 'app' && (meaning.is === 'function' || meaning.is === 'hook') && exported.has(d.id.name)

      return target === undefined || staysForOthers ? [] : [{ d: d as TopDeclaration, target }]
    })
    const constants = new Map<Declaration, (typeof found)[number]>(found.map((constant) => [constant.d, constant]))
    const ordered = new Set<(typeof found)[number]>()
    for (const constant of found) {
      const passed = new Set<(typeof found)[number]>()
      let at: (typeof found)[number] | undefined = constant
      while (at && !ordered.has(at) && !passed.has(at)) {
        passed.add(at)
        const named = names.table.at(at.target)
        at = named ? constants.get(named) : undefined
      }
      // `const A = B<string>` beside `const B = A<string>` names nothing: they stay as written.
      if (at === undefined || ordered.has(at)) for (const one of [...passed].reverse()) ordered.add(one)
    }

    return [...ordered]
  }

  /** `const Tile = Card`: every `Tile` is written `Card`, and the constant goes. */
  private constant(d: TopDeclaration, target: Node): void {
    if (target.type !== 'Identifier') return
    // Nothing hides an export: what the app declares under its name is an own name by now.
    if (this.exportOf(this.names.meaning(d)) === undefined && !this.isSeenFromEverywhere(target.name)) return
    this.written.add(target.name, this.names.written(d), this.names.meaning(d))
    this.names.rename(d, target.name)
    for (const statement of this.program.body) {
      const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
      if (declaration?.type === 'VariableDeclaration') declaration.declarations = declaration.declarations.filter((declarator: Node) => declarator !== d.by)
    }
    this.program.body = this.program.body.filter((statement: Node) => (statement.declaration ?? statement).declarations?.length !== 0)
  }

  /** Whether no scope inside the file has something else under `name`. */
  private isSeenFromEverywhere(name: string): boolean {
    return ![...this.names.table.declarations.keys()].some((d) => d.kind === 'local' && d.id.name === name)
  }

  private importMissing(): void {
    for (const { module, name } of this.missing.values()) {
      const id = (): Node => ({ type: 'Identifier', name, start: 0, end: 0 })
      this.program.body.unshift({
        type: 'ImportDeclaration',
        source: { type: 'Literal', value: module, raw: `'${module}'`, start: 0, end: 0 },
        specifiers: [{ type: 'ImportSpecifier', imported: id(), local: id(), importKind: 'value', start: 0, end: 0 }],
        importKind: 'value',
        attributes: [],
        start: 0,
        end: 0,
      })
    }
  }
}

/** One message for a package, with everything that is imported from it. */
function unloadedPluginWarning(owner: string, names: readonly string[]): string {
  const list = names.map((n) => `\`${n}\``).join(', ')
  const [has, them, are] = names.length === 1 ? ['has', 'it', 'it is'] : ['have', 'them', 'they are']

  return `${list} (from ${owner}) ${has} NO native lowering in this compile: ${owner} lowers ${them} through its own native compiler plugin, and that plugin is not loaded, so ${are} NOT lowered and the native build fails. Declare ${owner} in the app's package.json dependencies (the native CLI loads plugins only from declared dependencies), or pass its plugin to createCompiler({ plugins }).`
}
