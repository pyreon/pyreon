// A function of the app that the runtime of a package calls with values of its own: the `accessor` of a table column.
//
// An arrow with an expression as its body can stand in the closure as it is. A name, a member and an arrow with
// statements become a CALL there, whose result then has a type like any other expression.

import { madeIdentifier } from './binding'
import { argumentsTaken, type HandlerScope, plainFunction } from './handler-call'
import { inferReturnType, type InferenceCtx } from './infer-type'
import type { ExprIR, TypeIR } from './types'

export interface TypedName {
  readonly name: string
  readonly type: TypeIR
}

export interface CalledFunction {
  readonly expr: ExprIR
  /** The type of what the call gives. */
  readonly type: TypeIR
}

/** The type of a result that nobody knows: anything, or nothing. */
const ANYTHING: TypeIR = { kind: 'union', branches: [{ kind: 'unknown' }, { kind: 'null' }] }

const isKnown = (t: TypeIR | undefined): t is TypeIR => t !== undefined && t.kind !== 'unknown'

/** `fn` called with `args`, see `EmitContext.called`. */
export function calledFunction(fn: ExprIR, args: readonly TypedName[], scope: HandlerScope, ctx: InferenceCtx): CalledFunction {
  const given = plainFunction(fn)
  const names = args.map((a) => madeIdentifier(a.name))
  if (given.kind !== 'arrow') {
    const expr: ExprIR = { kind: 'call', callee: given, args: names.slice(0, argumentsTaken(given, args.length, scope)) }

    return { expr, type: scope.infer(expr) }
  }
  const params = given.params.map((name, i): TypedName => ({ name, type: args[i]?.type ?? given.paramTypes?.[i] ?? { kind: 'unknown' } }))
  const body = given.stmts ?? [{ kind: 'return' as const, expr: given.body }]
  const result = isKnown(given.returnAnnot) ? given.returnAnnot : inferReturnType(params, body, ctx)
  const type = isKnown(result) ? result : ANYTHING
  const callee: ExprIR = { ...given, paramTypes: params.map((p) => p.type), returnAnnot: type }

  return { expr: { kind: 'call', callee, args: names.slice(0, params.length) }, type }
}
