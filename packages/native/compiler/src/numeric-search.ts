// `xs.indexOf(v)` / `xs.lastIndexOf(v)` / `xs.includes(v)` on an array of numbers.
//
// The web has one `number` type, so `[1, 2.5].indexOf(1)` is 0. Natively a number is an integer or a Double: a typed
// Swift search cannot hold both kinds, and a Kotlin list the emit spells `listOf(1L, 2.5)` holds both, where
// `List.indexOf` compares by `equals` and never matches a `Long` with a `Double` (so converting the needle by the
// INFERRED element type found nothing when the list still held `1L`). Such a search goes through the runtimes'
// `pyreonNumIndexOf` / `pyreonNumLastIndexOf` / `pyreonNumIncludes`, which compare by value (`includes` with
// SameValueZero, so it finds `NaN`; the index searches never do, as on the web).
//
// When: Kotlin, for every numeric list (an integer element type does not prove the list holds only `Long`s:
// `const xs: number[] = [1, 2.5]` is typed integer and holds a Double). Swift, where the element type or the needle
// is fractional (a Swift array has one static element type, so an integer array searched for an integer is exact).

import { normalizeNumericAlias } from './infer-type'
import type { TypeIR } from './types'

export type NumericSearchMethod = 'indexOf' | 'lastIndexOf' | 'includes'

export const NUMERIC_SEARCH_HELPERS: Readonly<Record<NumericSearchMethod, string>> = {
  indexOf: 'pyreonNumIndexOf',
  lastIndexOf: 'pyreonNumLastIndexOf',
  includes: 'pyreonNumIncludes',
}

export function isNumericSearchMethod(m: string): m is NumericSearchMethod {
  return m === 'indexOf' || m === 'lastIndexOf' || m === 'includes'
}

/** Whether the search compares numbers by value through the runtime helper on `target`. */
export function searchesNumbersByValue(target: 'swift' | 'kotlin', receiver: TypeIR, needle: TypeIR): boolean {
  if (receiver.kind !== 'array') return false
  const el = normalizeNumericAlias(receiver.element)
  const v = normalizeNumericAlias(needle)
  if (el.kind !== 'number' || v.kind !== 'number') return false

  return target === 'kotlin' || el.float === true || v.float === true
}
