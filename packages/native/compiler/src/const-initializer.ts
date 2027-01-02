// The value that a constant starts with, without the layers around it that do not change it. A file of its own, because the
// native plugins of the packages reach it, and they also load where there is no `node:path`, which `const-type.ts` needs.

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

/** `init` without the layers that do not change its value, and whether one of them keeps its literal types. */
export function constInitializer(init: Node | undefined): { readonly node: Node | undefined; readonly literal: boolean } {
  let node = init
  let literal = false
  for (;;) {
    if (node?.type === 'ParenthesizedExpression' || node?.type === 'TSSatisfiesExpression') node = node.expression
    else if (node?.type === 'TSAsExpression') {
      if (node.typeAnnotation?.type !== 'TSTypeReference' || node.typeAnnotation.typeName?.name !== 'const') return { node: undefined, literal: false }
      literal = true
      node = node.expression
    } else if (frozenLiteral(node) !== undefined) node = frozenLiteral(node)
    else return { node, literal }
  }
}

/**
 * The argument of `Object.freeze(<a literal>)`. A frozen literal is the literal: nothing else holds it, and a write to
 * it throws on the web, where TypeScript already refuses it.
 */
export function frozenLiteral(call: Node | undefined): Node | undefined {
  if (call?.type !== 'CallExpression' || call.arguments?.length !== 1) return undefined
  const callee = call.callee
  if (callee?.type !== 'MemberExpression' || callee.computed === true) return undefined
  if (callee.object?.name !== 'Object' || callee.property?.name !== 'freeze') return undefined
  let inner = call.arguments[0] as Node
  while (['ParenthesizedExpression', 'TSAsExpression', 'TSSatisfiesExpression'].includes(inner?.type)) inner = inner.expression

  return inner?.type === 'ArrayExpression' || inner?.type === 'ObjectExpression' ? call.arguments[0] : undefined
}
