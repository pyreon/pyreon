// A list pattern as the parameter of a callback: `lists.map(([first, second]) => …)`.
//
// The parse gives the parameter a name and reads the parts by position (`__items0[0]`). Swift and Kotlin have such a read
// for a list whose elements have one type. The pair that the web makes of an entry of a `Map` is no such list.

import { inferType, type InferenceCtx, unwrapOptionalType } from './infer-type'
import { isFold } from './method-shapes'
import type { ExprIR, TypeIR } from './types'

const NAME = '__items'

/** The name of the parameter that stands for the list pattern number `seq` of the file. */
export const listPatternName = (seq: number): string => `${NAME}${seq}`

/** The types of what `method` gives its callback, in this order. `call.args[1]` is the start value of a fold. */
function givenTypes(method: string, call: Extract<ExprIR, { kind: 'call' }>, receiver: TypeIR, ctx: InferenceCtx): readonly TypeIR[] {
  const own = unwrapOptionalType(receiver)
  if (own.kind === 'map') return [own.value, own.key]
  if (own.kind !== 'array') return []
  if (isFold(method)) return [call.args[1] === undefined ? own.element : inferType(call.args[1], ctx), own.element]

  return method === 'sort' || method === 'toSorted' ? [own.element, own.element] : [own.element]
}

const isListOfOneType = (t: TypeIR | undefined): boolean => {
  const list = t === undefined ? undefined : unwrapOptionalType(t)
  if (list?.kind !== 'array') return false
  const element = unwrapOptionalType(list.element)

  return element.kind !== 'unknown' && element.kind !== 'union'
}

/** Why the list pattern of a callback of `call` has nothing to read by position. */
export function listPatternWarning(call: Extract<ExprIR, { kind: 'call' }>, ctx: InferenceCtx): string | undefined {
  const [callback] = call.args
  if (call.callee.kind !== 'member' || callback?.kind !== 'arrow' || !callback.params.some((name) => name.startsWith(NAME))) return undefined

  const { object, property } = call.callee
  const given = givenTypes(property, call, inferType(object, ctx), ctx)
  if (callback.params.every((name, i) => !name.startsWith(NAME) || isListOfOneType(given[i]))) return undefined

  return (
    `The callback of \`.${property}(…)\` takes a list pattern (\`([a, b]) => …\`), which on iOS and Android needs an item that is a list with one ` +
    'type for its elements, and the compiler sees no such list here. The emitted code does not compile. For the entries of a `Map` walk its keys ' +
    '(`[...m.keys()].map((key) => … m.get(key) …)`) or use `m.forEach((value, key) => …)`; for other pairs use objects with names (`{ key: string; value: number }`).'
  )
}
