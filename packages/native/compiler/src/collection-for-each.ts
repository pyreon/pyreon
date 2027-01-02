// `m.forEach((value, key) => …)` on a `Map`, `s.forEach((value) => …)` on a `Set`.
//
// Swift and Kotlin walk a map by PAIRS with the key first; JavaScript calls with the value first. A set's callback gets
// its value twice.

import { madeIdentifier } from './binding'
import { unwrapOptionalType } from './infer-type'
import type { ExprIR, TypeIR } from './types'

type CallIR = Extract<ExprIR, { kind: 'call' }>
type ArrowIR = Extract<ExprIR, { kind: 'arrow' }>

/** What `m.forEach(callback)` on a `Map` binds. A parameter that the callback leaves out is `_`. */
export interface MapForEach {
  readonly callback: ArrowIR
  readonly key: string
  readonly value: string
  readonly locals: readonly (readonly [string, TypeIR])[]
}

const callbackOf = (call: CallIR): ArrowIR | undefined => {
  const [callback] = call.args
  if (call.callee.kind !== 'member' || call.callee.property !== 'forEach' || call.args.length !== 1) return undefined

  return callback?.kind === 'arrow' && callback.params.length <= 2 ? callback : undefined
}

export function mapForEach(call: CallIR, receiver: TypeIR): MapForEach | undefined {
  const map = unwrapOptionalType(receiver)
  const callback = callbackOf(call)
  if (map.kind !== 'map' || callback === undefined) return undefined

  const [value = '_', key = '_'] = callback.params
  const types: readonly (readonly [string, TypeIR])[] = [
    [value, map.value],
    [key, map.key],
  ]

  return { callback, key, value, locals: types.filter(([name]) => name !== '_') }
}

/** `s.forEach((value, key) => …)` on a `Set`, with the second name bound to the first: the call that lowers. */
export function setForEach(call: CallIR, receiver: TypeIR): CallIR | undefined {
  const callback = callbackOf(call)
  const [value, key] = callback?.params ?? []
  if (unwrapOptionalType(receiver).kind !== 'set' || callback === undefined || value === undefined || key === undefined) return undefined

  const body = callback.stmts?.length ? callback.stmts : [{ kind: 'expr' as const, expr: callback.body }]
  const once: ArrowIR = {
    ...callback,
    params: [value],
    ...(callback.paramTypes && { paramTypes: callback.paramTypes.slice(0, 1) }),
    stmts: [{ kind: 'let', name: key, expr: madeIdentifier(value) }, ...body],
  }

  return { ...call, args: [once] }
}
