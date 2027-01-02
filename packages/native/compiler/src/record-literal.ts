// An object literal where a `Record` stands, and the empty literal, which only its place can type. Without the type of the
// place the emitters take the type of the file with the same fields, or make one.

import { type InferenceCtx, inferType, unwrapOptionalType } from './infer-type'
import type { ExprIR, TypeIR } from './types'

/** `{}` with nothing around it that says what it is: Swift and Kotlin have no value for it. */
export const EMPTY_OBJECT_LITERAL_WARNING =
  'An EMPTY object literal `{}` has no native lowering — it emits `()` (Void on Swift), so the value is not an object on either target. Give the literal its fields (`{ name: "" }`), or model the state as separate signals.'

/**
 * The type that a literal takes from its place, when that is a `Record` (`counts = { a: 1 }`, `counts ?? {}`) or the literal
 * is `{}`. So do a list of them, a choice with one (`ok ? { a: 1 } : {}`) and one in parentheses. Undefined for any other
 * value: a literal with the fields of a type of the file is that type.
 */
export function writtenTypeAt(place: TypeIR, value: ExprIR): TypeIR | undefined {
  if (value.kind === 'paren') return writtenTypeAt(place, value.inner)
  if (value.kind === 'ternary') return writtenTypeAt(place, value.then) ?? writtenTypeAt(place, value.otherwise)
  const type = unwrapOptionalType(place)
  if (value.kind === 'array') return type.kind === 'array' && value.elements.some((item) => writtenTypeAt(type.element, item) !== undefined) ? type : undefined
  if (value.kind !== 'object' || (value.spreads?.length ?? 0) > 0) return undefined

  return type.kind === 'map' || (type.kind === 'typeRef' && value.fields.length === 0) ? type : undefined
}

/** Notes for the emitter what the object literals are that go into a list: `counts.push({})`, `counts.push(ok ? { a: 1 } : {})`. */
export function noteAddedLiterals({ callee, args }: Extract<ExprIR, { kind: 'call' }>, ctx: InferenceCtx, types: WeakMap<object, TypeIR>): void {
  if (callee.kind !== 'member' || (callee.property !== 'push' && callee.property !== 'unshift')) return
  const list = args.length === 0 ? undefined : unwrapOptionalType(inferType(callee.object, ctx))
  if (list?.kind !== 'array') return
  for (const arg of args) {
    const type = writtenTypeAt(list.element, arg)
    if (type !== undefined) noteLiterals(type, arg, types)
  }
}

/** Notes `type` at each object literal that `value` can be, and the one of its items in a list. */
function noteLiterals(type: TypeIR, value: ExprIR, types: WeakMap<object, TypeIR>): void {
  if (value.kind === 'paren') noteLiterals(type, value.inner, types)
  else if (value.kind === 'ternary') for (const side of [value.then, value.otherwise]) noteLiterals(type, side, types)
  else if (value.kind === 'object') types.set(value, type)
  else if (value.kind === 'array') {
    const list = unwrapOptionalType(type)
    if (list.kind === 'array') for (const item of value.elements) noteLiterals(list.element, item, types)
  }
}
