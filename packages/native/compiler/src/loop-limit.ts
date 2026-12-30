// Where does a counting loop end? The web asks its limit again before each turn, and a range of Swift and Kotlin reads it
// once. So a loop is written as a range only when it is certain that no turn changes the limit: a number, a name that
// nothing writes, the length of a list that the loop leaves as long as it is, or a sum of these. Every other loop is a
// `while`, which asks again. A new way to write a limit, or to change one, is a `while` by itself.

import { childrenOf, FUNCTIONS, isPropertyName, namesIn, someNode, targetsOf, TYPES, unwrapped, writesTo, type AnyNode } from './statement-tree'

/** What the file says about a name. */
export interface NamePlace {
  /** What gives `name` its value where `at` stands, when the file declares it: a declarator, a function, or `parameter`. `local`: inside of a function. */
  declared(name: string, at: AnyNode): { readonly node: AnyNode; readonly parameter: boolean; readonly local: boolean } | undefined
  /** The part of the file that sees the `name` of `at`. */
  seenFrom(name: string, at: AnyNode): AnyNode
  /** The whole file. */
  readonly program: AnyNode
}

/** Runs code of its own, or lets other code run. */
const RUNS = new Set(['AwaitExpression', 'CallExpression', 'ImportExpression', 'JSXElement', 'JSXFragment', 'NewExpression', 'TaggedTemplateExpression', 'YieldExpression'])
/** Methods of a list that only read it. */
const READS = new Set(['at', 'concat', 'entries', 'includes', 'indexOf', 'join', 'keys', 'lastIndexOf', 'slice', 'values'])
/** Methods that only read a list too, and hand it to their function as the third argument, or as the fourth. */
const WALKS = new Set(['every', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'flatMap', 'forEach', 'map', 'reduce', 'reduceRight', 'some'])
/** Methods that give the list they are called on. */
const GIVES_ITSELF = new Set(['copyWithin', 'fill', 'reverse', 'sort'])

const isInside = (at: AnyNode, around: AnyNode): boolean => at.start >= around.start && at.end <= around.end

/** The method that `call` calls, when that is one of the web's own `object`. */
function methodOf(object: string, call: AnyNode, place: NamePlace): string | undefined {
  const { callee } = call
  const isOwn = call.type === 'CallExpression' && callee.type === 'MemberExpression' && !callee.computed && callee.object.type === 'Identifier' && callee.object.name === object

  return isOwn && place.declared(object, call) === undefined ? (callee.property.name as string) : undefined
}

/** A `var` can be declared again anywhere in its function, so it does not count. */
function isNeverWritten(name: AnyNode, place: NamePlace): boolean {
  const declared = place.declared(name.name as string, name)
  if (declared === undefined || !(declared.parameter || declared.node.type === 'VariableDeclarator')) return false
  const isVar = (at: AnyNode): boolean => at.type === 'VariableDeclaration' && at.kind === 'var' && (at.declarations as AnyNode[]).some((d) => namesIn(d.id).includes(name.name as string))

  return !writesTo(place.seenFrom(name.name as string, name), name.name as string) && !someNode(place.program, isVar)
}

/** Does the body only read and count? Then no list and no object is another one after a turn. */
const setsOnlyVariables = (body: AnyNode, place: NamePlace): boolean =>
  !someNode(body, (at) => (RUNS.has(at.type as string) && methodOf('Math', at, place) === undefined) || targetsOf(at).some((target) => target.type !== 'Identifier'))

/** A list that is made here, so that nothing else has it. */
function isNewList(value: AnyNode, place: NamePlace): boolean {
  const made = unwrapped(value)

  return made?.type === 'ArrayExpression' || (made?.type === 'CallExpression' && (/^(?:from|of)$/.test(methodOf('Array', made, place) ?? '') || /^(?:entries|keys|values)$/.test(methodOf('Object', made, place) ?? '')))
}

/** Where a list is read. */
interface Use {
  /** What stands around the name, the nearest last, without parentheses and types. */
  readonly around: readonly AnyNode[]
  /** The field of the nearest that the name is in. */
  readonly key: string
  /** Outside of the loop, and in no function that something could call in a turn. */
  readonly isBefore: boolean
  /** The loop counts with this name, and stays below the end of the list. */
  readonly item: string | undefined
}

/** `list.push(x)`, `list.map((x) => …)`: does the call leave the list alone, or stand where it may change it? */
function isCallFine(member: AnyNode, call: AnyNode, use: Use): boolean {
  const method = member.computed ? undefined : (member.property.name as string)
  if (method !== undefined && READS.has(method)) return true
  if (method !== undefined && WALKS.has(method)) {
    const f = call.arguments[0]

    return f?.type === 'ArrowFunctionExpression' && f.params.length <= 2 && (f.params as AnyNode[]).every((param) => param.type !== 'RestElement')
  }

  return use.isBefore && (method === undefined || !GIVES_ITSELF.has(method) || use.around.at(-3)?.type === 'ExpressionStatement')
}

/** Is this a read, or a change that no turn of the loop makes? The list as a value is neither: something else has it then. */
function isUseFine(use: Use): boolean {
  const parent = use.around.at(-1)!
  if (parent.type === 'VariableDeclarator') return use.key === 'id'
  if (parent.type === 'ForOfStatement') return use.key === 'right'
  if (parent.type !== 'MemberExpression') return parent.type === 'SpreadElement'
  if (use.key !== 'object') return false
  const outer = use.around.at(-2)!
  if (outer.type === 'CallExpression' && unwrapped(outer.callee) === parent) return isCallFine(parent, outer, use)
  const writes = use.around.some((at) => targetsOf(at).includes(parent))
  // `list[i] = x` is below the end. In a function, `i` can be another one.
  const isEntry = parent.computed && use.item !== undefined && unwrapped(parent.property).name === use.item

  return !writes || use.isBefore || isEntry
}

/** Is `list` made in this function, and as long after every turn as before? */
function staysAsLong(list: AnyNode, loop: AnyNode, item: string | undefined, place: NamePlace): boolean {
  const name = list.name as string
  const declared = place.declared(name, list)
  if (declared?.local !== true || declared.parameter || declared.node.id?.type !== 'Identifier' || !isNewList(declared.node.init, place)) return false
  const scope = place.seenFrom(name, list)
  const isFine = (at: AnyNode, key: string, around: readonly AnyNode[], isCalled: boolean): boolean => {
    if (at.type === 'Identifier') {
      return at.name !== name || isPropertyName(around.at(-1), key) || isUseFine({ around, key, isBefore: !isCalled && !isInside(at, loop.body), item: isCalled ? undefined : item })
    }
    const inner = unwrapped(at) === at ? [...around, at] : around

    return childrenOf(at).every(([childKey, child]) => TYPES.has(childKey) || isFine(child, inner === around ? key : childKey, inner, isCalled || (at !== scope && FUNCTIONS.has(at.type as string))))
  }

  return isFine(scope, '', [], false)
}

const isNumber = (value: AnyNode): boolean =>
  value.type === 'NumericLiteral' || (value.type === 'Literal' && typeof value.value === 'number') || (value.type === 'UnaryExpression' && value.operator === '-' && isNumber(unwrapped(value.argument)))

/** `end` is an operation with a list's length on its left: is what it gives never more than that length? */
function isAtMostLeft(end: AnyNode): boolean {
  const right = unwrapped(end.right)
  if (end.operator === '%') return true
  if (end.operator === '-' && right.type === 'MemberExpression') return true

  return isNumber(right) && right.type !== 'UnaryExpression' && (end.operator === '-' || (end.operator === '/' && right.value >= 1))
}

/** Is it certain that no turn of `loop` changes `limit`? `item`: its counter, when `list[item] = …` writes below the end of a list that is the limit. */
export function isFixedLimit(limit: AnyNode, loop: AnyNode, item: string | undefined, place: NamePlace): boolean {
  const end = unwrapped(limit)
  if (isNumber(end)) return true
  if (end.type === 'Identifier') return isNeverWritten(end, place)
  if (end.type === 'BinaryExpression' && /^[-+*/%]$/.test(end.operator as string)) {
    // `list[item]` can be past the end when the limit is more than the length (`list.length + 1`, `9 - list.length`).
    return isFixedLimit(end.left, loop, isAtMostLeft(end) ? item : undefined, place) && isFixedLimit(end.right, loop, undefined, place)
  }
  const list = end.type === 'MemberExpression' && !end.computed && end.property.name === 'length' ? unwrapped(end.object) : undefined
  if (list?.type !== 'Identifier' || !isNeverWritten(list, place)) return false

  return setsOnlyVariables(loop.body, place) || staysAsLong(list, loop, item, place)
}
