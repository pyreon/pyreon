/**
 * The types of the parameters that a call of a function value gives its arguments to: `f('grid')` for a parameter
 * `f: (mode: Mode) => string`, `props.onPick('grid')` for a prop. `contextual-callbacks.ts` leaves them on the call, and
 * the emitters write each argument for its type, as they do for a function of the file.
 */

import type { ExprIR, TypeIR } from './types'

type Call = Extract<ExprIR, { kind: 'call' }>
type ArgumentTypes = readonly (TypeIR | undefined)[]

/** A copy of the call has it; a hash or a walk of its fields does not see it. */
const TYPES: unique symbol = Symbol.for('pyreon.native.argument-types')

export function recordArgumentTypes(call: Call, types: ArgumentTypes): void {
  ;(call as { [TYPES]?: ArgumentTypes })[TYPES] = types
}

/** The recorded types; undefined for a call whose callee is no function value. */
export const argumentTypes = (call: Call): ArgumentTypes | undefined => (call as { readonly [TYPES]?: ArgumentTypes })[TYPES]
