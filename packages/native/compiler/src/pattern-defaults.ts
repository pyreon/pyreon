// A name of a pattern is read off what the pattern takes apart, wherever the name stands, and its default is written there
// too. That is one value for `1` or `'a'`, as long as nothing writes to the name. Every other default is worked out once
// on the web, so the name is a variable of its own.

import { block, declare, nameNode, node, statement } from './statement-forms'
import { namesIn, unwrapped, writesTo, type AnyNode } from './statement-tree'

/** `1`, `-1`, `'a'`, `` `a` `` and `true`. */
function isPlain(value: AnyNode): boolean {
  if (value.type === 'Literal') return ['number', 'string', 'boolean'].includes(typeof value.value)
  if (value.type === 'TemplateLiteral') return value.expressions.length === 0

  return value.type === 'UnaryExpression' && value.operator !== 'delete' && isPlain(value.argument)
}

/** What `isPlain` says yes to, and a list of those. */
export const isConstantValue = (value: AnyNode): boolean =>
  isPlain(value) || (value.type === 'ArrayExpression' && value.elements.every((el: AnyNode | null) => el !== null && isConstantValue(el)))

/** Every `name = value` in a pattern. */
function defaultsIn(pattern: AnyNode | null): AnyNode[] {
  if (pattern === null) return []
  if (pattern.type === 'AssignmentPattern') return [pattern, ...defaultsIn(pattern.left)]
  if (pattern.type === 'ArrayPattern') return (pattern.elements as (AnyNode | null)[]).flatMap(defaultsIn)

  return pattern.type === 'ObjectPattern' ? (pattern.properties as AnyNode[]).flatMap((prop) => defaultsIn(prop.type === 'RestElement' ? null : prop.value)) : []
}

function bodyOf(arrow: AnyNode): AnyNode[] {
  if (arrow.body.type === 'BlockStatement') return arrow.body.body as AnyNode[]
  // `() => (a(), b())` gives its value to nobody.
  const isSequence = unwrapped(arrow.body).type === 'SequenceExpression'

  return [isSequence ? statement(arrow.body, arrow.body) : node(arrow.body, 'ReturnStatement', { argument: arrow.body })]
}

/** `({ tags = [] }) => …` as `(whole) => { let { tags = [] } = whole; … }`. `fresh`: a name that nothing in the file has. */
export function withOwnDefaults(arrow: AnyNode, fresh: () => string): AnyNode {
  const first: AnyNode[] = []
  const params = (arrow.params as AnyNode[]).map((param) => {
    const isOwn = defaultsIn(param).some((part) => !isPlain(part.right) || namesIn(part.left).some((name) => writesTo(arrow.body, name)))
    if (param.type !== 'ObjectPattern' || !isOwn) return param
    const whole = nameNode(param, fresh())
    first.push(declare(param, 'let', { ...param, typeAnnotation: undefined }, whole))

    return { ...whole, typeAnnotation: param.typeAnnotation }
  })

  return first.length === 0 ? arrow : { ...arrow, params, expression: false, body: block(arrow.body, [...first, ...bodyOf(arrow)]) }
}

/** What a function inside a function cannot take: neither platform can leave out an argument of a function value. */
export function refusedParameter(params: readonly AnyNode[]): { readonly why: string; readonly at: AnyNode } | undefined {
  const at = params.find((param) => param.type === 'AssignmentPattern' || param.type === 'RestElement')
  if (at === undefined) return undefined
  const names = namesIn(at).join('`, `')

  return at.type === 'RestElement'
    ? { why: `\`...${names}\` as a parameter has no form in a function inside a function. Take a list.`, at }
    : { why: `a parameter with a default (\`${names}\`) has no form in a function inside a function. Leave the default out, and give the argument in each call.`, at }
}
