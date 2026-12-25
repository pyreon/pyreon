import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type ts from 'typescript'
import type { NameChange } from './names'

type TS = typeof ts
export type ByType = Extract<NameChange, { owners: readonly string[] }>
export type Exported = Extract<NameChange, { op: 'export' }>
export type Args = Extract<NameChange, { op: 'args' }>

/** What a symbol is in the table: the change, and whether EVERY place that declares it is in the table. */
export interface Hit<C> {
  change: C
  whole: boolean
}

/** The table by name, and which row a symbol belongs to: the answer to "who declared this name?". */
export class Declarations {
  protected readonly ts: TS
  protected readonly checker: ts.TypeChecker
  /** `package|owner|name` → its change. */
  protected readonly members = new Map<string, ByType>()
  protected readonly exports = new Map<string, Exported>()
  protected readonly args = new Map<string, Args>()
  protected readonly modules = new Map<string, string>()
  protected readonly words = new Set<string>()
  /** Which packages have a row for a member word: an untyped `x.word` is listed only in a file that imports one of them. */
  protected readonly packagesOf = new Map<string, Set<string>>()
  protected readonly linked = new Map<ts.Node, ByType>()
  private readonly packageNames = new Map<string, string>()

  constructor(ts: TS, checker: ts.TypeChecker, changes: readonly NameChange[], private readonly isExport: (declaration: ts.Declaration) => boolean = () => true, private readonly isNew: (fileName: string) => boolean = () => false) {
    this.ts = ts
    this.checker = checker
    for (const c of changes) this.index(c)
  }

  private index(c: NameChange): void {
    if (c.op === 'css') return
    if (c.op === 'module') return void this.modules.set(c.from, c.to)
    if (c.op === 'args') return void this.args.set(`${c.pkg}|${c.fn}`, c)
    this.words.add(c.from)
    if (c.op === 'export') return void this.exports.set(`${c.pkg}|${c.from}`, c)
    for (const owner of c.owners) this.members.set(`${c.pkg}|${owner}|${c.from}`, c)
    const pkgs = this.packagesOf.get(c.from) ?? new Set()
    this.packagesOf.set(c.from, pkgs.add(c.pkg))
  }

  protected packageOf(fileName: string): string {
    const dir = dirname(fileName)
    const known = this.packageNames.get(dir)
    if (known !== undefined) return known
    const manifest = join(dir, 'package.json')
    let name = ''
    if (existsSync(manifest)) name = (JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string }).name ?? ''
    // A `package.json` without a name (`{ "type": "module" }`) belongs to the package above it.
    if (name === '' && dirname(dir) !== dir) name = this.packageOf(dir)
    this.packageNames.set(dir, name)

    return name
  }

  /** The package whose rows of the table a declaration can be in: none when that copy has the new names. */
  protected rowsFor(declaration: ts.Declaration): string {
    const { fileName } = declaration.getSourceFile()

    return this.isNew(fileName) ? '' : this.packageOf(fileName)
  }

  /** The type, class or function that declares a member; `Outer.prop` for a member of an inline type of `prop`. */
  private ownerOf(declaration: ts.Declaration): string {
    const { ts } = this
    let inside = ''
    for (let n: ts.Node = declaration.parent; n !== undefined && !ts.isSourceFile(n); n = n.parent) {
      if (ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isClassDeclaration(n) || ts.isFunctionDeclaration(n)) {
        // The bundler of the type files numbers a name it has twice: `FormState$1`.
        return (n.name?.text ?? '').replace(/\$\d+$/, '') + inside
      }
      if ((ts.isPropertySignature(n) || ts.isMethodSignature(n) || ts.isPropertyDeclaration(n)) && ts.isIdentifier(n.name)) {
        inside = `.${n.name.text}${inside}`
      }
    }

    return ''
  }

  protected declared<C>(symbol: ts.Symbol | undefined, look: (d: ts.Declaration) => C | undefined): Hit<C> | undefined {
    const declarations = symbol?.declarations ?? []
    let change: C | undefined
    let hits = 0
    for (const d of declarations) {
      const found = look(d)
      if (found === undefined) continue
      change = found
      hits++
    }

    return change === undefined ? undefined : { change, whole: hits === declarations.length }
  }

  protected memberHit(symbol: ts.Symbol | undefined): Hit<ByType> | undefined {
    if (symbol === undefined) return undefined
    const name = symbol.name

    return this.declared(symbol, (d) => {
      const linked = this.linked.get(d)
      if (linked) return linked
      const owner = this.ownerOf(d)

      return owner === '' ? undefined : this.members.get(`${this.rowsFor(d)}|${owner}|${name}`)
    })
  }

  protected resolved(symbol: ts.Symbol | undefined): ts.Symbol | undefined {
    if (symbol === undefined || (symbol.flags & this.ts.SymbolFlags.Alias) === 0) return symbol

    return this.checker.getAliasedSymbol(symbol)
  }

  protected exportHit(symbol: ts.Symbol | undefined): Exported | undefined {
    const real = this.resolved(symbol)
    const name = real?.name.replace(/\$\d+$/, '')

    return this.declared(real, (d) => (this.isTopLevel(d) ? this.exportOf(d, name) : undefined))?.change
  }

  protected exportOf(d: ts.Declaration, name: string | undefined): Exported | undefined {
    if (!this.isExport(d)) return undefined

    return this.exports.get(`${this.rowsFor(d)}|${name}`)
  }

  private isTopLevel(d: ts.Declaration): boolean {
    const { ts } = this
    const statement = ts.isVariableDeclaration(d) ? d.parent.parent : d

    return statement.parent !== undefined && ts.isSourceFile(statement.parent)
  }

  /** The property `name` of a type, looked up in every member of a union too. */
  protected propertiesOf(type: ts.Type | undefined, name: string): ts.Symbol[] {
    if (type === undefined) return []
    const whole = this.checker.getPropertyOfType(type, name)
    if (whole) return [whole]
    if (!type.isUnion()) return []

    return type.types.flatMap((t) => this.propertiesOf(t, name))
  }

  protected hitIn(type: ts.Type | undefined, name: string): Hit<ByType> | undefined {
    return this.hitOf(this.propertiesOf(type, name))
  }

  protected hitOf(properties: readonly ts.Symbol[]): Hit<ByType> | undefined {
    const hits = properties.map((s) => this.memberHit(s))
    const first = hits.find((h) => h !== undefined)

    return first && { change: first.change, whole: hits.every((h) => h?.whole === true) }
  }

  protected isUnknown(type: ts.Type): boolean {
    return (type.flags & this.ts.TypeFlags.Any) !== 0
  }
}
