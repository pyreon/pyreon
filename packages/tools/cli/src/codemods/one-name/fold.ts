import type ts from 'typescript'
import type { Args } from './declarations'
import { Imports } from './imports'
import type { RenameInput } from './places'

/** A part of the source that stays, and what is written before it. */
interface Piece {
  start: number
  end: number
  before: string
}

/** Functions whose positional settings became one options object: their calls, and where they are used as a value. */
export class Folding extends Imports {
  /** The local names of the functions in this file whose arguments are one object now. */
  protected folded = new Map<string, Args>()
  /** The names of all such functions; none in this repository, which reads its own calls. */
  protected readonly foldable: ReadonlySet<string>

  constructor(input: RenameInput) {
    super(input)
    this.foldable = new Set(input.link ? [] : [...this.args.values()].map((a) => a.fn))
  }

  protected foldArguments(call: ts.CallExpression, change: Args): void {
    const { ts } = this
    const first = call.arguments[change.at]
    if (first === undefined) return
    if (call.arguments.some((a) => ts.isSpreadElement(a))) return this.leave(call, `\`${change.fn}\` takes one options object now: \`{ ${change.names.join(', ')} }\``)
    const type = this.checker.getTypeAtLocation(first)
    const isOptions = change.into === undefined || change.into > change.at
    // The new form already: the setting is an object, not a number, a string or a flag.
    if (isOptions && this.isPlainObject(type)) return
    const pieces = change.names.flatMap((name, i): Piece[] => {
      const value = call.arguments[change.at + i]
      if (value === undefined || this.isUndefined(value)) return []

      return [{ start: value.getStart(this.file), end: value.getEnd(), before: value.getText(this.file) === name ? '' : `${name}: ` }]
    })
    const existing = change.into === undefined ? undefined : call.arguments[change.into]
    const options = existing && !this.isUndefined(existing) ? this.insideOf(existing) : []
    if (options === undefined) return this.leave(call, `\`${change.fn}\` takes one options object now: put \`${change.names.join('`, `')}\` into it`)
    pieces.push(...options)
    pieces.sort((a, b) => a.start - b.start)
    // The arguments stay where they are, only what is between them changes: a name inside one of them can have an edit too.
    let at = call.arguments[Math.min(change.at, change.into ?? change.at)]!.getStart(this.file)
    let open = '{ '
    for (const { start, end, before } of pieces) {
      this.edits.push({ start: at, end: start, text: this.between(at, start, open) + before })
      at = end
      open = ', '
    }
    const end = call.arguments[call.arguments.length - 1]!.getEnd()
    this.closing.push({ start: at, end, text: this.between(at, end, pieces.length === 0 ? '{ ' : '') + (pieces.length === 0 ? '}' : ' }') })
  }

  /** What goes between two arguments that become properties: `mark`, and the comments that were there, each on its side of the comma. */
  protected between(start: number, end: number, mark: string): string {
    const { ts } = this
    const scanner = ts.createScanner(ts.ScriptTarget.ESNext, false, ts.LanguageVariant.Standard, this.file.text.slice(start, end))
    let before = ''
    let after = ''
    let isBehind = false
    for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
      if (token === ts.SyntaxKind.CommaToken) isBehind = true
      if (token !== ts.SyntaxKind.SingleLineCommentTrivia && token !== ts.SyntaxKind.MultiLineCommentTrivia) continue
      const comment = scanner.getTokenText()
      // A `//` comment needs its line break, with the indentation behind it.
      const rest = this.file.text.slice(start + scanner.getTokenEnd(), end)
      const gap = token === ts.SyntaxKind.SingleLineCommentTrivia ? /^\s*/.exec(rest)![0] : ' '
      if (isBehind || mark === '{ ') after += comment + gap
      else before += ` ${comment}${gap === ' ' ? '' : gap}`
    }

    return before + mark + after
  }

  // ---- a function whose arguments are one object now, used as a value ------------------------------------------------

  protected foldedNames(sf: ts.SourceFile): Map<string, Args> {
    const { ts } = this
    const out = new Map<string, Args>()
    if (this.input.link) return out
    for (const s of sf.statements) {
      const named = ts.isImportDeclaration(s) ? s.importClause?.namedBindings : undefined
      if (named === undefined || !ts.isNamedImports(named)) continue
      for (const spec of named.elements) {
        const change = this.argsOf(this.checker.getSymbolAtLocation(spec.name))
        if (change) out.set(spec.name.text, change)
      }
    }

    return out
  }

  /** `const later = useIdle`, `list.map(useIdle)`: the calls are somewhere else. */
  protected visitFoldedName(id: ts.Identifier, change: Args): void {
    const { ts } = this
    const p = id.parent
    // `ReturnType<typeof useIdle>` is what it was, `Parameters<…>` is not.
    const isParameters = ts.isTypeQueryNode(p) && ts.isTypeReferenceNode(p.parent) && p.parent.typeName.getText(this.file) === 'Parameters'
    if (ts.isImportSpecifier(p) || ts.isExportSpecifier(p) || (ts.isTypeQueryNode(p) && !isParameters) || (ts.isCallExpression(p) && p.expression === id)) return
    if (ts.isPropertyAccessExpression(p) && p.name === id) return
    if (this.argsOf(ts.isShorthandPropertyAssignment(p) ? this.checker.getShorthandAssignmentValueSymbol(p) : this.checker.getSymbolAtLocation(id)) !== change) return
    this.leaveFolded(id, change)
  }

  /** `const later = hooks.useIdle`, `const { useIdle } = await import('@pyreon/hooks')`. */
  protected visitFoldedMember(id: ts.Identifier): void {
    const { ts } = this
    const p = id.parent
    const isRead = ts.isPropertyAccessExpression(p) && p.name === id && !(ts.isCallExpression(p.parent) && p.parent.expression === p)
    const isBound = ts.isBindingElement(p) && ts.isObjectBindingPattern(p.parent) && (p.propertyName ?? p.name) === id
    if (!isRead && !isBound) return
    const change = this.argsOf(isBound ? this.checker.getPropertyOfType(this.checker.getTypeAtLocation(p.parent), id.text) : this.checker.getSymbolAtLocation(id))
    if (change) this.leaveFolded(id, change)
  }

  protected leaveFolded(id: ts.Identifier, change: Args): void {
    this.leave(id, `\`${change.fn}\` takes one options object now: \`{ ${change.names.join(', ')} }\`. Look at the calls of what is made from it here`)
  }

  protected argsOf(symbol: ts.Symbol | undefined): Args | undefined {
    const real = this.resolved(symbol)
    const name = real?.name.replace(/\$\d+$/, '')
    if (real === undefined || ![...this.args.values()].some((a) => a.fn === name)) return undefined

    return this.declared(real, (d) => this.args.get(`${this.rowsFor(d)}|${name}`))?.change
  }

  protected isUndefined(value: ts.Expression): boolean {
    return this.ts.isIdentifier(value) && value.text === 'undefined'
  }

  /** An object that is no function, or perhaps nothing at all: what a spread takes. */
  protected isPlainObject(type: ts.Type): boolean {
    const { TypeFlags } = this.ts
    const given = (type.isUnion() ? type.types : [type]).filter((t) => !(t.flags & (TypeFlags.Undefined | TypeFlags.Null)))

    return given.length > 0 && given.every((t) => (t.flags & TypeFlags.Object) !== 0 && t.getCallSignatures().length === 0)
  }

  /** An options argument as the inside of an object literal, or `undefined` when that is not sure. */
  protected insideOf(options: ts.Expression): Piece[] | undefined {
    const { ts } = this
    const whole = { start: options.getStart(this.file), end: options.getEnd() }
    if (ts.isObjectLiteralExpression(options)) {
      const { properties } = options

      return properties.length === 0 ? [] : [{ start: properties[0]!.getStart(this.file), end: properties[properties.length - 1]!.getEnd(), before: '' }]
    }
    if (options.kind === ts.SyntaxKind.TrueKeyword || options.kind === ts.SyntaxKind.FalseKeyword) return [{ ...whole, before: 'capture: ' }]

    return this.isPlainObject(this.checker.getTypeAtLocation(options)) ? [{ ...whole, before: '...' }] : undefined
  }
}
