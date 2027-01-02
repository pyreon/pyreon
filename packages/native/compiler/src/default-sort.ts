// `xs.sort()` and `xs.toSorted()` without a comparator.
//
// JavaScript compares the TEXT of the elements, by UTF-16 unit (`[10, 9, 1]` sorts to `[1, 10, 9]`), and puts
// `undefined` last without a look at its text. `null` sorts as the word.

import { normalizeNumericAlias, unwrapOptionalType } from './infer-type'
import type { ConcatTypes } from './method-shapes'
import type { TypeIR } from './types'

/** How the elements of a list compare without a comparator. */
export interface DefaultSort {
  /** The type of an element that is there. */
  readonly element: TypeIR
  /** Whether all of them have one text (`[object Object]`), so that the order stays. */
  readonly isAlike: boolean
  /** The nil that an element may be. */
  readonly nil: 'null' | 'undefined' | undefined
}

type Names = Pick<ConcatTypes, 'isDeclared' | 'isEnum'>

const isNil = (t: TypeIR): t is Extract<TypeIR, { kind: 'null' | 'undefined' }> => t.kind === 'null' || t.kind === 'undefined'

/** Whether the text of a value of type `t` is one that both targets can write as the web does. */
function hasText(t: TypeIR, names: Names): boolean {
  const n = normalizeNumericAlias(t)
  if (n.kind === 'array') return n.element.kind !== 'typeRef' && hasText(n.element, names)
  if (n.kind === 'typeRef') return names.isEnum(n.name)

  return n.kind === 'string' || n.kind === 'boolean' || (n.kind === 'number' && n.date !== true)
}

/** `undefined` where the element's type does not say what its text is. */
export function defaultSortOf(receiver: TypeIR, names: Names): DefaultSort | undefined {
  const list = unwrapOptionalType(receiver)
  if (list.kind !== 'array') return undefined
  const branches = list.element.kind === 'union' ? list.element.branches : [list.element]
  const nils = branches.filter(isNil)
  const [element, ...others] = branches.filter((b) => !isNil(b))
  // One `nil` of Swift and Kotlin cannot be both.
  if (element === undefined || others.length > 0 || nils.length > 1) return undefined
  const isAlike = element.kind === 'object' || (element.kind === 'typeRef' && names.isDeclared(element.name) && !names.isEnum(element.name))
  const nil = nils[0]?.kind
  if (!isAlike && !hasText(element, names)) return undefined
  // The word `null` stands among the texts, which only a value with a text of its own can be compared with.
  if (nil === 'null' && (isAlike || element.kind === 'array' || element.kind === 'typeRef')) return undefined

  return { element: normalizeNumericAlias(element), isAlike, nil }
}
