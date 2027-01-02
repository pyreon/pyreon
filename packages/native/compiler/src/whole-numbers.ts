// Where a whole number of Swift and Kotlin would lose a fraction that the web keeps: the build stops there.

import { numericKind } from './integer-arithmetic'
import { unparenExpr } from './render-slots'
import { memberPath } from './type-unify'
import type { ExprIR, StatementIR, TypeIR } from './types'

const nameOf = (e: ExprIR): string => memberPath(unparenExpr(e)) ?? 'it'

/** `x /= 2` and `x *= 0.5` of a whole number. A local that starts at a written number is a fraction by then (`widenFloatLocals`). `t` and `value`: what `x` and the other side are. */
export function cutsAFraction(s: Extract<StatementIR, { kind: 'assign' }>, t: TypeIR, value: TypeIR): Error | undefined {
  if (numericKind(t) !== 'int' || !(s.op === '/=' || (/^[-+*%]=$/.test(s.op) && numericKind(value) === 'double'))) return undefined
  const name = nameOf(s.target)

  return new Error(`[Pyreon] \`${name} ${s.op} …\` would cut the fraction off on iOS and Android, where \`${name}\` is a whole number. Declare \`type Double = number\`, and give \`${name}\` that type.`)
}

/** `for (let i = from; …)` as a range, where `from` can be a fraction: a range has whole numbers only. `t`: what `from` is. */
export function startsAtAFraction(s: Extract<StatementIR, { kind: 'for-range' }>, t: TypeIR): Error | undefined {
  if (s.isWholeStart === true || numericKind(t) !== 'double') return undefined
  const from = nameOf(s.from)

  return new Error(`[Pyreon] this \`for\` starts at \`${from}\`, which can be a fraction, and counts in whole numbers on iOS and Android. Start at \`Math.floor(${from})\`, or write it as a \`while\`.`)
}
