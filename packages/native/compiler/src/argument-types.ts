/**
 * What `contextual-callbacks.ts` leaves on the expressions for the emitters: the types of the parameters that a call of a
 * function value or of a collection's method gives its arguments to (`f('grid')` for a parameter
 * `f: (mode: Mode) => string`, `props.onPick('grid')` for a prop, `modes.push('grid')`), which write each argument for its
 * type, as they do for a function of the file; and the type of the place an object literal is written for.
 */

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

export function recordPlaceType(literal: ObjectLiteral, type: TypeIR): void {
  ;(literal as { [PLACE]?: TypeIR })[PLACE] = type
}

/** The recorded type; undefined for a literal in a place that has none. */
export const placeType = (literal: ObjectLiteral): TypeIR | undefined => (literal as { readonly [PLACE]?: TypeIR })[PLACE]
