// An object literal where a `Record` stands, and the empty literal, which only its place can type.

import { holdsRecords, type InferenceCtx, inferType, unwrapOptionalType } from './infer-type'
import type { ExprIR, TypeIR } from './types'

/** `{}` with nothing around it that says what it is: Swift and Kotlin have no value for it. */
export const EMPTY_OBJECT_LITERAL_WARNING =
  'An EMPTY object literal `{}` has no native lowering — it emits `()` (Void on Swift), so the value is not an object on either target. Give the literal its fields (`{ name: "" }`), or model the state as separate signals.'

/** The type of the place that `value` goes to (`counts = {}`, `counts ?? {}`), when it is a record and `value` a literal for it, or `value` is `{}`. */
export function literalTypeAt(place: TypeIR, value: ExprIR): TypeIR | undefined {
  if (value.kind !== 'object' || (value.spreads?.length ?? 0) > 0) return undefined
  const type = unwrapOptionalType(place)

  return type.kind === 'map' || (type.kind === 'typeRef' && value.fields.length === 0) ? type : undefined
}

/** The same for a choice: `const counts: Record<string, number> = ok ? { a: 1 } : {}`, and one between lists of them. */
export function choiceTypeAt(place: TypeIR, value: ExprIR): TypeIR | undefined {
  if (value.kind === 'paren') return choiceTypeAt(place, value.inner)
  const takes = (one: ExprIR): boolean => literalTypeAt(place, one) !== undefined || (one.kind === 'array' && holdsRecords(place)) || choiceTypeAt(place, one) !== undefined

  return value.kind === 'ternary' && (takes(value.then) || takes(value.otherwise)) ? place : undefined
}

/** Notes for the emitter what a `{}` is that goes into a list: `counts.push({})`. */
export function noteAddedEmpties({ callee, args }: Extract<ExprIR, { kind: 'call' }>, ctx: InferenceCtx, types: WeakMap<object, TypeIR>): void {
  if (callee.kind !== 'member' || (callee.property !== 'push' && callee.property !== 'unshift')) return
  const empties = args.filter((arg) => arg.kind === 'object' && arg.fields.length === 0 && (arg.spreads?.length ?? 0) === 0)
  const list = empties.length === 0 ? undefined : unwrapOptionalType(inferType(callee.object, ctx))
  if (list?.kind === 'array') for (const empty of empties) types.set(empty, list.element)
}
