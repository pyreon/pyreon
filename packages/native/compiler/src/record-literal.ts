// An object literal where a `Record` stands, and the empty literal, which only its place can type.

import { unwrapOptionalType } from './infer-type'
import type { ExprIR, TypeIR } from './types'

/** `{}` with nothing around it that says what it is: Swift and Kotlin have no value for it. */
export const EMPTY_OBJECT_LITERAL_WARNING =
  'An EMPTY object literal `{}` has no native lowering — it emits `()` (Void on Swift), so the value is not an object on either target. Give the literal its fields (`{ name: "" }`), or model the state as separate signals.'

/** The type of the place that `value` goes to (`counts = {}`, `counts ?? {}`), when it is a record and `value` a literal for it. */
export function recordTypeAt(place: TypeIR, value: ExprIR): TypeIR | undefined {
  const type = unwrapOptionalType(place)

  return type.kind === 'map' && value.kind === 'object' && (value.spreads?.length ?? 0) === 0 ? type : undefined
}
