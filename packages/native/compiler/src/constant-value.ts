/**
 * What a `const` holds, for a call that is read at build time (`useGeolocation(FIND)`, `{ ...POST, body }`).
 *
 * A value from the top of the file is read inside a component, where a name in it can mean something else: with
 * `const ms = 7` and `const FIND = { timeout: ms }` in the file, a component that has its own `ms`, or a prop of that name,
 * would give its own to `timeout`. So a name of such a value that stands for a plain constant is replaced by it, and one that
 * the component has as well is reported.
 */
import { frozenLiteral } from './const-initializer'
import { staticPropKey, unwrapTypeLayers } from './plugin-ast'
import { placeOf } from './parsed-binding'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

export interface ConstantSource {
  /** The `const`s of the component, and those at the top of the file, by name. */
  readonly component: ReadonlyMap<string, Node> | undefined
  readonly file: ReadonlyMap<string, Node> | undefined
  /** The names that mean something of the component where the call is, its props included. */
  readonly ownNames: () => ReadonlySet<string>
  /** Stops the build: a value of the file reads `name`, which the component has as well. */
  readonly refuse: (name: string) => never
}

/** Where a name is declared: `undefined` for a global, and for a name that a step of the compiler put in. */
function declaredAt(node: Node): 'top' | 'local' | 'import' | undefined {
  const place = placeOf(node)

  return place === undefined || 'made' in place ? undefined : place.declaration?.kind
}

/** `node`, or what the constant that it names holds, with the names in it as they are meant where it is written. */
export function constantValue(node: Node, from: ConstantSource): Node {
  const { value, ofFile } = follow(node, from)

  return ofFile ? meantInFile(value, from) : value
}

function follow(node: Node, from: ConstantSource): { readonly value: Node; readonly ofFile: boolean } {
  let value = node
  let ofFile = false
  for (const seen = new Set<string>(); value?.type === 'Identifier' && !seen.has(value.name); ) {
    seen.add(value.name)
    const kind = declaredAt(value)
    const own = kind === 'top' ? undefined : from.component?.get(value.name)
    const next = own ?? (kind === 'local' ? undefined : from.file?.get(value.name))
    if (next === undefined) break
    ofFile ||= own === undefined
    value = frozenLiteral(next) ?? next
  }

  return { value, ofFile }
}

/**
 * The name of `{ [NAME]: … }` when `NAME` is a constant with a text, so that the object has the same fields for every
 * reader. `component` has the constants of the component by the place where they are declared.
 */
export function constantKey(prop: Node, component: ReadonlyMap<number, Node> | undefined): string | undefined {
  const place = placeOf(prop.key)
  if (place === undefined || 'made' in place) return staticPropKey(prop)
  const { declaration } = place
  if (declaration === null || declaration.kind === 'import') return undefined
  const isTop = declaration.kind === 'top'
  if (isTop && !declaration.isConst) return undefined
  const key = isTop ? unwrapTypeLayers(declaration.by.init) : component?.get(declaration.id.start)

  return key === undefined ? undefined : staticPropKey({ type: 'Property', computed: true, key })
}

/** The value of a plain constant: a string, a number, a boolean, `null`, `undefined`. */
function isPlain(node: Node): boolean {
  if (node?.type === 'UnaryExpression') return node.operator === '-' && isPlain(node.argument)
  if (node?.type === 'TemplateLiteral') return node.expressions.length === 0
  if (node?.type === 'Identifier') return node.name === 'undefined'

  return node?.type === 'Literal' && node.regex === undefined && node.bigint === undefined
}

/** The parts of a node that hold no value. */
const TYPES: ReadonlySet<string> = new Set(['typeAnnotation', 'typeArguments', 'typeParameters', 'returnType'])

function meantInFile(node: Node, from: ConstantSource): Node {
  if (Array.isArray(node)) {
    const next = node.map((one) => meantInFile(one, from))

    return next.some((one, i) => one !== node[i]) ? next : node
  }
  if (node === null || typeof node !== 'object') return node
  if (node.type === 'Identifier') return nameInFile(node, from)
  const changed: Record<string, unknown> = {}
  for (const [field, held] of Object.entries(node)) {
    if (TYPES.has(field) || (field === 'key' && node.computed !== true)) continue
    const next = meantInFile(held, from)
    if (next !== held) changed[field] = next
  }
  if (Object.keys(changed).length === 0) return node

  return node.shorthand === true ? { ...node, ...changed, shorthand: false } : { ...node, ...changed }
}

function nameInFile(node: Node, from: ConstantSource): Node {
  const place = placeOf(node)
  // A key or a member is no name of its own, and a parameter of a function in the value belongs to it.
  if (place === undefined || 'made' in place || declaredAt(node) === 'local') return node
  const value = unwrapTypeLayers(follow(node, { ...from, component: undefined }).value)
  if (value !== node && isPlain(value)) return value

  return from.ownNames().has(node.name) ? from.refuse(node.name) : node
}
