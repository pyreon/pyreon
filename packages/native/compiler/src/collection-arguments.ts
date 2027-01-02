/**
 * What the methods of a list, a Set and a Map take: `modes.push('grid')` gives an element, `byId.set(1, row)` a key and a
 * value. TypeScript reads it from its library; the compiler has it here.
 */

import type { ExprIR, TypeIR } from './types'

type Types = readonly (TypeIR | undefined)[]

export function isCollection(receiver: TypeIR): boolean {
  if (receiver.kind === 'union') return receiver.branches.some(isCollection)

  return receiver.kind === 'array' || receiver.kind === 'map' || receiver.kind === 'set'
}

/** The type of each argument of `receiver.method(…)`; undefined for a method that takes no part of the collection. */
export function collectionArguments(method: string, receiver: TypeIR, args: readonly ExprIR[], typeOf: (e: ExprIR) => TypeIR): Types | undefined {
  if (receiver.kind === 'array') return listArguments(method, receiver, args, typeOf)
  if (receiver.kind === 'set') return ['add', 'delete', 'has'].includes(method) ? [receiver.element] : undefined
  if (receiver.kind !== 'map') return undefined
  if (method === 'set') return [receiver.key, receiver.value]

  return ['delete', 'get', 'has'].includes(method) ? [receiver.key] : undefined
}

function listArguments(method: string, list: Extract<TypeIR, { kind: 'array' }>, args: readonly ExprIR[], typeOf: (e: ExprIR) => TypeIR): Types | undefined {
  switch (method) {
    case 'push':
    case 'unshift':
      return args.map(() => list.element)
    case 'concat':
      // An argument is a list to go on with, or one more element.
      return args.map((arg) => (arg.kind === 'array' || typeOf(arg).kind === 'array' ? list : list.element))
    case 'fill':
    case 'includes':
    case 'indexOf':
    case 'lastIndexOf':
      return [list.element]
    case 'splice':
      return args.map((_, i) => (i < 2 ? undefined : list.element))
    case 'with':
      return [undefined, list.element]
    default:
      return undefined
  }
}
