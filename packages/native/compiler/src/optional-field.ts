// Can a field be not there? That of `a?: T` can, and then `Object.keys` does not name it. The key of `a: T | undefined` is
// always there. Both have one native type, and count as one type in every comparison, so which one it was stands beside it.

import { irSideTable } from './source-location'
import type { TypeIR } from './types'

const added = irSideTable(new WeakSet<object>())

/** The `undefined` that a `?` adds to the type of a field. */
export function addedUndefined(): TypeIR {
  const type: TypeIR = { kind: 'undefined' }
  added.add(type)

  return type
}

/** Is it `a?: T`? */
export const canBeAbsent = (field: { readonly type: TypeIR }): boolean => field.type.kind === 'union' && field.type.branches.some((b) => added.has(b) || (b.kind === 'undefined' && b.optionalMember === true))
