/** Which values of a type are functions, or hold functions. */

import { isAny } from './type-unify'
import type { TypeIR } from './types'

export type FunctionType = Extract<TypeIR, { kind: 'function' }>

/** The function types a value of type `t` can have. */
export function functionTypes(t: TypeIR | undefined): readonly FunctionType[] {
  if (t?.kind === 'function') return [t]

  return t?.kind === 'union' ? t.branches.flatMap(functionTypes) : []
}

/**
 * Whether a value of this type is a list or a record of functions. Neither Swift nor Kotlin can tell the type of a
 * variable from closures without parameter types, so its declared type is written on it.
 */
export function holdsFunctions(t: TypeIR | undefined): boolean {
  switch (t?.kind) {
    case 'union':
      return t.branches.some(holdsFunctions)
    case 'array':
    case 'set':
      return givesFunctions(t.element)
    case 'map':
      return givesFunctions(t.value)
    default:
      return false
  }
}

/** Whether a value of this type is a function or holds functions. */
export const givesFunctions = (type: TypeIR | undefined): boolean => functionTypes(type).length > 0 || holdsFunctions(type)

/** The native type of a value nothing is known of. A source that says so (`v: unknown`) takes `null` and `undefined` too. */
export const anyType = (t: TypeIR): string => (isAny(t) ? 'Any?' : 'Any')

/** The type of the elements of a list. A list of several kinds (`(string | number)[]`, `unknown[]`) is a list of `Any?`. */
export function listElementType(t: TypeIR, rendered: string): string {
  return rendered === 'Any' && t.kind === 'union' ? 'Any?' : rendered
}
