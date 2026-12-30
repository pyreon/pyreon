// Reading the source tree of statements: what is in it, which names it reads, and what a write changes.

// oxlint-disable-next-line typescript/no-explicit-any -- ESTree nodes are read structurally, as in the parser.
export type AnyNode = any

export const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
/** A label is no variable. */
export const NOT_A_CHILD = new Set(['type', 'loc', 'range', 'span', 'start', 'end', 'label'])
/** Where the names are types. */
export const TYPES = new Set(['typeAnnotation', 'returnType', 'typeArguments', 'typeParameters'])

export function childrenOf(node: AnyNode): [key: string, child: AnyNode][] {
  return Object.keys(node).flatMap((key): [string, AnyNode][] => {
    if (NOT_A_CHILD.has(key)) return []
    const value = node[key]

    return (Array.isArray(value) ? value : [value]).filter((child) => child !== null && typeof child === 'object').map((child) => [key, child])
  })
}

/** Is there a node in `root`, `root` included, that `holds` is true for? `into`: whether to look inside of a node. */
export function someNode(root: AnyNode, holds: (node: AnyNode) => boolean, into: (node: AnyNode) => boolean = () => true): boolean {
  if (root === null || typeof root !== 'object') return false
  if (Array.isArray(root)) return root.some((node) => someNode(node, holds, into))

  return holds(root) || (into(root) && childrenOf(root).some(([, child]) => someNode(child, holds, into)))
}

/** The innermost function of `program` around `node`, or `program`. */
export function functionAround(program: AnyNode, node: AnyNode): AnyNode {
  let around = program
  const holds = (at: AnyNode): boolean => at.start <= node.start && at.end >= node.end
  someNode(program, (at) => {
    if (FUNCTIONS.has(at.type as string) && holds(at)) around = at

    return false
  }, (at) => at.start === undefined || holds(at))

  return around
}

/** `a.name`, `{ name: … }`: a name, and no read of a variable. */
export const isPropertyName = (parent: AnyNode | undefined, key: string | undefined): boolean =>
  parent !== undefined &&
  !parent.computed &&
  ((parent.type === 'MemberExpression' && key === 'property') || ((parent.type === 'Property' || parent.type === 'ObjectProperty') && key === 'key'))

/** The names READ (or written) in a subtree. A type has no variables. */
export function identifiersRead(root: AnyNode): string[] {
  const out: string[] = []
  const visit = (node: AnyNode, key?: string, parent?: AnyNode): void => {
    if (node.type === 'Identifier') {
      if (!isPropertyName(parent, key)) out.push(node.name as string)

      return
    }
    for (const [childKey, child] of childrenOf(node)) if (!TYPES.has(childKey)) visit(child, childKey, node)
  }
  for (const node of Array.isArray(root) ? root : [root]) if (node !== null && typeof node === 'object') visit(node)

  return out
}

/** What an assignment, a `++` or an in-place method changes: `xs` of `xs[0].n = 1`. */
export function rootNameOf(target: AnyNode): string | undefined {
  let node = target
  while (node?.type === 'MemberExpression' || node?.type === 'TSNonNullExpression' || node?.type === 'CallExpression' || node?.type === 'ParenthesizedExpression') {
    node = node.type === 'MemberExpression' ? node.object : node.type === 'CallExpression' ? node.callee : node.expression
  }

  return node?.type === 'Identifier' ? (node.name as string) : undefined
}

/** Around an expression, and the same value. */
const WRAPPED = new Set(['ParenthesizedExpression', 'TSAsExpression', 'TSNonNullExpression', 'TSSatisfiesExpression', 'TSTypeAssertion'])

/** A value without the type or the parentheses around it. */
export const unwrapped = (value: AnyNode): AnyNode => (WRAPPED.has(value?.type as string) ? unwrapped(value.expression) : value)

/** The variables and the places in an object that a target (`x`, `p.x`, `[a, xs[0]]`, `{ a: p.x }`) stands for. */
function placesIn(target: AnyNode): AnyNode[] {
  const at = unwrapped(target)
  if (at == null) return []
  if (at.type === 'AssignmentPattern') return placesIn(at.left)
  if (at.type === 'RestElement') return placesIn(at.argument)
  if (at.type === 'ArrayPattern') return (at.elements as AnyNode[]).flatMap(placesIn)

  return at.type === 'ObjectPattern' ? (at.properties as AnyNode[]).flatMap((prop) => placesIn(prop.type === 'RestElement' ? prop : prop.value)) : [at]
}

/** What `node` itself writes to: `x = 1`, `p.x++`, `[a, b] = [b, a]`, `for (x of xs)`. */
export function targetsOf(node: AnyNode): AnyNode[] {
  if (node.type === 'AssignmentExpression') return placesIn(node.left)
  if (node.type === 'UpdateExpression') return placesIn(node.argument)

  return /^For(?:In|Of)Statement$/.test(node.type as string) && node.left.type !== 'VariableDeclaration' ? placesIn(node.left) : []
}

/** Does anything in `root` write to the variable `name` itself, after its declaration? */
export const writesTo = (root: AnyNode, name: string): boolean => someNode(root, (node) => targetsOf(node).some((target) => target.type === 'Identifier' && target.name === name))

/** The names that a pattern (`x`, `{ a, b: c }`, `[d]`) declares. */
export function namesIn(pattern: AnyNode): string[] {
  if (pattern == null) return []
  if (pattern.type === 'Identifier') return [pattern.name as string]
  if (pattern.type === 'AssignmentPattern') return namesIn(pattern.left)
  if (pattern.type === 'RestElement') return namesIn(pattern.argument)
  if (pattern.type === 'ArrayPattern') return (pattern.elements as AnyNode[]).flatMap(namesIn)
  if (pattern.type === 'ObjectPattern') return (pattern.properties as AnyNode[]).flatMap((prop) => namesIn(prop.type === 'RestElement' ? prop : prop.value))

  return []
}
