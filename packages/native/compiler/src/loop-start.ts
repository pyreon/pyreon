// What does a counting loop start at? A range of Swift and Kotlin counts in whole numbers. So a loop that can start at a
// fraction is a `while`, which counts from there as the web does.

import type { NamePlace } from './loop-limit'
import { unwrapped, writesTo, type AnyNode } from './statement-tree'

/** `typed`: the source does not say it, and the type does. */
export type Start = 'whole' | 'fraction' | 'typed'

const ROUNDS = new Set(['ceil', 'floor', 'round', 'sign', 'trunc'])
const KEEPS_KIND = new Set(['abs', 'max', 'min'])
/** Methods that give a place, or a count. */
const COUNTS = new Set(['charCodeAt', 'codePointAt', 'findIndex', 'findLastIndex', 'indexOf', 'lastIndexOf', 'search'])

/** What a sum of `parts` is: a fraction as soon as one of them can be one. */
const together = (parts: readonly Start[]): Start => (parts.includes('fraction') ? 'fraction' : parts.includes('typed') ? 'typed' : 'whole')

export function startOf(value: AnyNode, place: NamePlace, seen: readonly AnyNode[] = []): Start {
  const at = unwrapped(value)
  const all = (...parts: readonly AnyNode[]): Start => together(parts.map((part) => startOf(part, place, seen)))
  switch (at?.type) {
    case 'Literal':
    case 'NumericLiteral':
      return typeof at.value !== 'number' ? 'typed' : Number.isInteger(at.value) ? 'whole' : 'fraction'
    case 'UnaryExpression':
      return at.operator === '~' ? 'whole' : all(at.argument)
    case 'BinaryExpression':
      if (/^(?:[&|^]|<<|>>>?)$/.test(at.operator as string)) return 'whole'

      return /^(?:[-+*%])$/.test(at.operator as string) ? all(at.left, at.right) : 'fraction'
    case 'ConditionalExpression':
      return all(at.consequent, at.alternate)
    case 'LogicalExpression':
      return all(at.left, at.right)
    case 'MemberExpression':
      return !at.computed && /^(?:length|size)$/.test(at.property.name as string) ? 'whole' : 'typed'
    case 'CallExpression':
      return startOfCall(at, place, all)
    case 'Identifier':
      return startOfName(at, place, seen)
    default:
      return 'typed'
  }
}

/** `half(n)` can give a fraction: what it gives is not looked into, and a `while` is right either way. */
function startOfCall(call: AnyNode, place: NamePlace, all: (...parts: readonly AnyNode[]) => Start): Start {
  const callee = unwrapped(call.callee)
  if (callee.type !== 'MemberExpression' || callee.computed) return callee.name === 'parseInt' ? 'whole' : 'fraction'
  const method = callee.property.name as string
  if (COUNTS.has(method)) return 'whole'
  if (callee.object.name !== 'Math' || place.declared('Math', call) !== undefined) return 'fraction'

  return ROUNDS.has(method) ? 'whole' : KEEPS_KIND.has(method) ? all(...(call.arguments as AnyNode[])) : 'fraction'
}

function startOfName(name: AnyNode, place: NamePlace, seen: readonly AnyNode[]): Start {
  const declared = place.declared(name.name as string, name)
  if (declared === undefined || seen.includes(declared.node)) return 'typed'
  const id = declared.parameter ? declared.node : declared.node.type === 'VariableDeclarator' ? declared.node.id : undefined
  if (id?.type !== 'Identifier') return 'typed'
  // `Double`, or another name of the file for a number.
  const isNamedType = id.typeAnnotation?.typeAnnotation?.type === 'TSTypeReference'
  const start = declared.parameter || declared.node.init == null ? 'typed' : startOf(declared.node.init, place, [...seen, declared.node])
  if (start === 'whole' && !writesTo(place.seenFrom(name.name as string, name), name.name as string)) return 'whole'

  return isNamedType ? 'fraction' : start === 'whole' ? 'typed' : start
}
