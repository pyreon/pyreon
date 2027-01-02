/**
 * What `contextual-callbacks.ts` leaves on the expressions for the emitters: the types of the parameters that a call of a
 * function value or of a collection's method gives its arguments to (`f('grid')` for a parameter
 * `f: (mode: Mode) => string`, `props.onPick('grid')` for a prop, `modes.push('grid')`), which write each argument for its
 * type, as they do for a function of the file; and the type of the place an object literal is written for.
 * `parse.ts` leaves the type that the app writes on a value itself.
 */

import { thrownIn } from './source-location'
import type { ExprIR, TypeIR } from './types'

type Call = Extract<ExprIR, { kind: 'call' }>
type ObjectLiteral = Extract<ExprIR, { kind: 'object' }>
type ArgumentTypes = readonly (TypeIR | undefined)[]

/** A copy of the call has it; a hash or a walk of its fields does not see it. */
const TYPES: unique symbol = Symbol.for('pyreon.native.argument-types')

export function recordArgumentTypes(call: Call, types: ArgumentTypes): void {
  ;(call as { [TYPES]?: ArgumentTypes })[TYPES] = types
}

/** The recorded types; undefined for a call whose callee is no function value. */
export const argumentTypes = (call: Call): ArgumentTypes | undefined => (call as { readonly [TYPES]?: ArgumentTypes })[TYPES]

/** The declared type of the place an object literal is written for: `xs.push({ … })`, `return ok ? { … } : { … }`. */
const PLACE: unique symbol = Symbol.for('pyreon.native.place-type')

export function recordPlaceType(literal: ObjectLiteral, type: TypeIR | undefined): void {
  ;(literal as { [PLACE]?: TypeIR | undefined })[PLACE] = type
}

/** The recorded type; undefined for a literal in a place that has none. */
export const placeType = (literal: ObjectLiteral): TypeIR | undefined => (literal as { readonly [PLACE]?: TypeIR })[PLACE]

/** The type written on a value itself: `{ … } as Team`, `[{ … }] satisfies Team[]`. */
const WRITTEN: unique symbol = Symbol.for('pyreon.native.written-type')

export function recordWrittenType(value: ExprIR, type: TypeIR): void {
  if (value.kind === 'object' || value.kind === 'array') (value as { [WRITTEN]?: TypeIR })[WRITTEN] = type
}

export const writtenType = (value: ExprIR): TypeIR | undefined => (value as { readonly [WRITTEN]?: TypeIR })[WRITTEN]

/** The name of the recorded type. */
export function placeTypeName(literal: ObjectLiteral): string | undefined {
  const type = placeType(literal)

  return type?.kind === 'typeRef' ? type.name : undefined
}

/** What the build says of a literal whose type nobody can tell (`literal-type.ts`). */
const REFUSED: unique symbol = Symbol.for('pyreon.native.refused-literal')

export function refuseLiteral(literal: ObjectLiteral, message: string): void {
  ;(literal as { [REFUSED]?: string })[REFUSED] = message
}

/** Ends the build where the emit reaches such a literal. */
export function checkLiteral(literal: ObjectLiteral): void {
  const message = (literal as { readonly [REFUSED]?: string })[REFUSED]
  if (message !== undefined) throw thrownIn(literal, new Error(message))
}
