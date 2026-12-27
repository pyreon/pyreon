import type ts from 'typescript'

type TS = typeof ts

/**
 * Values that were `null` and are `undefined` now can travel: through a variable, a function, a `computed`, a list. Only a
 * direct comparison is changed; every other comparison with `null` whose other side could hold such a value is listed. It is
 * decided by type, not by following the value, so the way it took does not matter.
 */
export class NullWatch {
  /** What the changed accessors give when it is not nothing, for each package that reads one. */
  private readonly given = new Map<string, Set<ts.Type>>()

  constructor(private readonly ts: TS, private readonly checker: ts.TypeChecker) {}

  /** A read of a changed accessor or field: remember the type of its value. */
  add(read: ts.Type, readBy: string): void {
    const type = this.checker.getNonNullableType(read)
    const calls = type.getCallSignatures()
    const given = this.given.get(readBy) ?? new Set()
    this.given.set(readBy, given)
    for (const value of calls.length === 0 ? [type] : calls.map((call) => call.getReturnType())) {
      for (const part of partsOf(this.checker.getNonNullableType(value))) given.add(part)
    }
  }

  /** Whether `value` could be one that a package of `among` read. In doubt: yes. */
  mayHold(value: ts.Expression, among: ReadonlySet<string>): boolean {
    // A cast says what the author wants the type to be, not what the value is.
    if (this.ts.isAsExpression(value) || this.ts.isParenthesizedExpression(value)) return this.mayHold(value.expression, among)
    const given = [...among].flatMap((name) => [...(this.given.get(name) ?? [])])
    if (given.length === 0 || this.isFromElsewhere(value)) return false
    const { TypeFlags } = this.ts
    const type = this.typeOf(value)
    if (type.flags & (TypeFlags.Any | TypeFlags.Unknown | TypeFlags.TypeParameter)) return true
    const parts = partsOf(type)
    // TypeScript is sure that it is never null here.
    if (!parts.some((p) => p.flags & TypeFlags.Null)) return false

    return parts.some((p) => !(p.flags & (TypeFlags.Null | TypeFlags.Undefined)) && given.some((g) => g === p || this.checker.isTypeAssignableTo(g, p)))
  }

  /** The declared type of a variable: after `let last = null` TypeScript would say `null` only. */
  private typeOf(value: ts.Expression): ts.Type {
    const symbol = this.ts.isIdentifier(value) ? this.checker.getSymbolAtLocation(value) : undefined

    return symbol ? this.checker.getTypeOfSymbol(symbol) : this.checker.getTypeAtLocation(value)
  }

  /** `localStorage.getItem(k)`, `node.textContent`: declared by the platform or another library, without a type parameter. */
  private isFromElsewhere(value: ts.Expression): boolean {
    const { ts } = this
    if (ts.isParenthesizedExpression(value) || ts.isNonNullExpression(value) || ts.isAwaitExpression(value)) return this.isFromElsewhere(value.expression)
    if (ts.isCallExpression(value)) return isForeign(ts, this.checker.getResolvedSignature(value)?.declaration)
    if (ts.isPropertyAccessExpression(value)) {
      const declarations = this.checker.getSymbolAtLocation(value.name)?.declarations ?? []

      return declarations.length > 0 && declarations.every((d) => isForeign(ts, d))
    }
    if (!ts.isIdentifier(value)) return false
    const declaration = this.checker.getSymbolAtLocation(value)?.valueDeclaration
    if (declaration === undefined || !ts.isVariableDeclaration(declaration) || declaration.initializer === undefined) return false

    return (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0 && this.isFromElsewhere(declaration.initializer)
  }
}

function partsOf(type: ts.Type): readonly ts.Type[] {
  return type.isUnion() ? type.types : [type]
}

function isForeign(ts: TS, declaration: ts.Node | undefined): boolean {
  if (declaration === undefined) return false
  const { fileName } = declaration.getSourceFile()
  if (!fileName.includes('/node_modules/') || /\/node_modules\/@pyreon\//.test(fileName)) return false

  return ts.findAncestor(declaration, (n) => ((n as { typeParameters?: readonly ts.Node[] }).typeParameters?.length ?? 0) > 0) === undefined
}
