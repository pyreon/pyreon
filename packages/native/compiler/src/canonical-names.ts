/**
 * The compiler and its plugins know an export of the framework by its name (`calleeName === 'useOnline'`), in some hundred
 * places. A file can call it something else (`signal as cell`, `R.signal`, `const cell = signal`), and can have a function
 * of its own under the name. This step rewrites the parsed file, so that the comparison is right everywhere:
 *
 *   - an export of a Pyreon package has the name that its package gives it;
 *   - a function of the app that has the name of a known one gets another one (`useOnline_`);
 *   - a constant that only gives a component or a function another name (`const Tile = Card`) is gone.
 *
 * A name that nothing declares stays: a snippet without imports means the framework. What the author wrote stays in each
 * node's binding (`binding.ts`).
 */
import type { Meaning } from './binding'
import type { ParsedNames } from './binding-resolve'
import { exportedValueNames, importedItemNames } from './module-index'
import { type Declaration, FUNCTIONS } from './name-table'
import type { PackageExport } from './package-exports'
import { WrittenNames } from './written-names'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

type TopDeclaration = Extract<Declaration, { kind: 'top' }>

export interface KnownFunctions {
  /** The functions that the compiler and the loaded plugins know. */
  readonly names: ReadonlySet<string>
  /** Whether the known function `name` is an export of `module`. */
  isFrom(name: string, module: string): boolean
  /** The package of `module`, where it lowers through a native plugin that is not loaded. */
  unloadedOwner(module: string): string | undefined
}

/** What a function of the app with the name of a known one ends in. */
export const NOT_FRAMEWORK_SUFFIX = '_'

export interface CanonicalResult {
  /** What the author should hear about: an import that has the name of a known function and is none. */
  readonly warnings: string[]
  /** What the file calls the names that the program has now. */
  readonly written: WrittenNames
}

/** Rewrite `program` in place. */
export function canonicalizeNames(program: Node, names: ParsedNames, known: KnownFunctions): CanonicalResult {
  return new CanonicalNames(program, names, known).run()
}

class CanonicalNames {
  private readonly warnings: string[] = []
  /** The package whose plugin is not loaded → what is imported from it. */
  private readonly unloaded = new Map<string, string[]>()
  /** The names of the app that make room for a known function. */
  private readonly aside = new Set<Declaration>()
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
    // An item that a file of the app shares is read as if this one declared it, also under the name of a known function.
    const shared = importedItemNames()
    const declarations = [...table.declarations.keys()].filter((d) => !shared.has(d.id.name))
    for (const d of declarations) if (this.makesRoom(d)) this.aside.add(d)
    for (const [owner, names] of this.unloaded) this.warnings.push(unloadedPluginWarning(owner, names))

    // Read before anything is renamed: the nodes stay, and their names change.
    const constants = this.constants(declarations)
    const own = new Map<Declaration, PackageExport>()
    for (const d of declarations) {
      const export_ = d.kind === 'import' ? this.exportOf(this.names.meaning(d)) : undefined
      if (export_ === undefined || export_.name === d.id.name) continue
      this.written.add(export_.name, this.names.written(d), this.names.meaning(d))
      if (this.isFree(export_)) own.set(d, export_)
    }
    // Before anything is renamed: what the file itself has under each name. An import has its name without a use of it.
    const inFile = new Set(table.references.filter(({ declaration }) => declaration === null || declaration.kind !== 'local').map(({ name }) => name))
    for (const d of declarations) if (d.kind === 'import' && !this.aside.has(d) && this.exportOf(this.names.meaning(d))?.name === d.id.name) inFile.add(d.id.name)
    for (const d of this.aside) {
      const name = `${d.id.name}${NOT_FRAMEWORK_SUFFIX}`
      this.written.add(name, this.names.written(d), this.names.meaning(d))
      this.names.rename(d, name)
    }
    for (const [d, { module, name }] of own) {
      this.names.rename(d, name)
      if (d.kind === 'import' && d.module !== module) this.missing.set(name, { module, name })
    }
    for (const reference of table.references) this.member(reference.node)
    for (const { d, target } of constants) this.constant(d, target)
    this.importMissing()
    this.written.leave(inFile)

    return { warnings: this.warnings, written: this.written }
  }

  /** The export of a Pyreon package that something stands for. */
  private exportOf(meaning: Meaning): PackageExport | undefined {
    if (meaning.kind !== 'package' || meaning.name === 'default' || !/^[\w$]+$/.test(meaning.name)) return undefined
    const { module, name } = meaning
    const isOurs = this.known.names.has(name) ? this.known.isFrom(name, module) : module.startsWith('@pyreon/')

    return isOurs ? { module, name } : undefined
  }

  /** Whether the name of a known function is one of the app's own here. */
  private makesRoom(d: Declaration): boolean {
    const { name } = d.id as { name: string }
    if (!this.known.names.has(name)) return false
    if (d.kind === 'import') {
      const meaning = this.names.meaning(d)
      if (this.exportOf(meaning) !== undefined) return false
      if (meaning.kind !== 'app' || meaning.is === 'unknown') this.sayWhy(name, d)

      return true
    }
    if (d.kind === 'top') return FUNCTIONS.has(d.by.type) || FUNCTIONS.has(d.by.init?.type)

    // A local name matters where it is called: nothing takes a value of the name `signal` for the function.
    return this.names.table.references.some(({ node, declaration }) => declaration === d && this.names.table.around(node)?.type === 'CallExpression')
  }

  private sayWhy(name: string, { module, name: imported }: Extract<Declaration, { kind: 'import' }>): void {
    const owner = imported === name ? this.known.unloadedOwner(module) : undefined
    if (owner !== undefined) {
      this.unloaded.set(owner, [...(this.unloaded.get(owner) ?? []), name])
    } else if (module.startsWith('@pyreon/')) {
      this.warnings.push(`\`${name}\` is imported here as \`${imported}\` from \`${module}\`, not as the \`${name}\` hook, so it is NOT lowered as the framework hook of that name.`)
    } else {
      this.warnings.push(
        `\`${name}\` is imported from \`${module}\`, so it is NOT lowered as the framework hook of that name — PMTC has no module graph and cannot see what that file exports. Import it from its \`@pyreon/*\` package to use the native lowering.`,
      )
    }
  }

  /** Whether the file can have `export_` under its own name: nothing else at the top level has it, or that one makes room. */
  private isFree(export_: PackageExport): boolean {
    return (['value', 'type'] as const).every((space) => {
      const d = this.names.table.top(export_.name, space)
      if (d === undefined || this.aside.has(d)) return true
      const other = this.exportOf(this.names.meaning(d))

      return other?.module === export_.module && other.name === export_.name
    })
  }

  /** `R.signal` is `signal`, where `R` is a namespace import. */
  private member(object: Node): void {
    const node = this.names.table.around(object)
    if (node?.type !== 'MemberExpression' && node?.type !== 'JSXMemberExpression' && node?.type !== 'TSQualifiedName') return
    const binding = this.names.memberBinding(node)
    const export_ = binding && this.exportOf(binding)
    if (export_ === undefined) return
    this.written.add(export_.name, binding!.written, binding!)
    if (!this.isFree(export_)) return
    this.names.replaceMember(node, export_.name, binding!)
    if (this.names.table.top(export_.name, 'value') === undefined) this.missing.set(export_.name, export_)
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
    // The known functions are not looked up by scope: a parameter named `signal` hides none of them.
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
