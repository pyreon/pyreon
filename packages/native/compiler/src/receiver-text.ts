/**
 * The text of a receiver that can be absent or of several kinds: `price?.toString()`, `row()?.price.toFixed(2)`,
 * `cell.toString()`. It is absent where the receiver is, and else the text the web writes. A platform's own `toString`
 * writes `2.0` for a 2, so the receiver gets a name first and the call reads that name, which is a plain number.
 */

import { madeIdentifier } from './binding'
import { normalizeNumericAlias, typeIsOptional, unwrapOptionalType } from './infer-type'
import { hasWebText, isAny } from './type-unify'
import type { ExprIR, TypeIR } from './types'

type Call = Extract<ExprIR, { kind: 'call' }>

export interface ReceiverText {
  readonly text: ExprIR
  /** The name that `text` reads the present receiver by, and its type. Undefined where the receiver is always there. */
  readonly bound?: { readonly name: string; readonly type: TypeIR }
}

const RECEIVER = 'pyreonRecv'

/** `e` as the text of its receiver, or undefined for another call and for a receiver that the emitters read as it is. */
export function receiverText(e: Call, typeOf: (e: ExprIR) => TypeIR): ReceiverText | undefined {
  const { callee } = e
  if (callee.kind !== 'member') return undefined
  const isPlainText = callee.property === 'toString' && e.args.length === 0
  if (!isPlainText && callee.property !== 'toString' && callee.property !== 'toFixed') return undefined
  const type = typeOf(callee.object)
  const present = normalizeNumericAlias(unwrapOptionalType(type))
  if (isPlainText ? !hasWebText(present) : present.kind !== 'number') return undefined
  const canBeAbsent = callee.optional === true || typeIsOptional(type)
  if (!canBeAbsent && !isAny(present)) return undefined
  const object = canBeAbsent ? madeIdentifier(RECEIVER) : callee.object
  const text: ExprIR = isPlainText ? { kind: 'call', callee: madeIdentifier('String'), args: [object] } : { ...e, callee: { kind: 'member', object, property: callee.property } }

  return canBeAbsent ? { text, bound: { name: RECEIVER, type: present } } : { text }
}
