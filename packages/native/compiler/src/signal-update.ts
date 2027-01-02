// `signal.update(fn)`: natively a signal is a plain property, so the call becomes a write of what `fn` gives.

import { substituteIdentifier } from './expr-utils'
import { isToldType } from './type-unify'
import type { ExprIR, TypeIR } from './types'

/**
 * The value `update(fn)` writes, where `read` reads the signal and `type` is its type: the expression of `fn` with the
 * read in place of its parameter, or `fn` itself called with the read when its body has statements. Undefined when
 * `fn` has neither form (`updateWarning`).
 */
export function updatedValue(fn: ExprIR, read: ExprIR, type: TypeIR): ExprIR | undefined {
  if (fn.kind !== 'arrow' || fn.params.length !== 1) return undefined
  if (fn.stmts === undefined || fn.stmts.length === 0) return substituteIdentifier(fn.body, fn.params[0]!, read) ?? undefined

  return type.kind === 'unknown' ? undefined : { kind: 'call', callee: { ...fn, paramTypes: [type], returnAnnot: type }, args: [read] }
}

type TypedArrow = Extract<ExprIR, { kind: 'arrow' }> & { returnAnnot: TypeIR }

/** A function that states the type of each parameter and of its result. */
export const isTypedArrow = (e: ExprIR): e is TypedArrow =>
  e.kind === 'arrow' && e.returnAnnot !== undefined && e.returnAnnot.kind !== 'unknown' && e.params.length > 0 &&
  e.params.every((_, i) => isToldType(e.paramTypes?.[i] ?? { kind: 'unknown' }))

export const updateWarning = (target: 'swift' | 'kotlin'): string =>
  '`.update(fn)` lowering supports a single-param arrow written in the call, whose param is not shadowed by a nested arrow nor read in the statements of one, or one without a param, on a signal whose type is known. ' +
  `This call keeps the raw \`.update(\` emit (a ${target === 'swift' ? 'swiftc' : 'kotlinc'} error at the site). Use \`.set(read().…)\` or rename the colliding inner param.`
