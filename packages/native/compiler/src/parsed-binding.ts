/**
 * What a name of the parsed file stands for, read off its node. The parser and the plugins ask here. `ParsedNames`
 * (`binding-resolve.ts`) left the place of each name, and it knows the other files; this module loads none of that, because
 * the entry for plugins (`plugin-api.ts`) works without Node.
 */
import { type Binding, BOUND, bindingOf, madeIdentifier } from './binding'
import type { ParsedNames } from './binding-resolve'
import type { Declaration } from './name-table'

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

/** What the parser is told about one name of the file. */
export interface NamePlace {
  readonly names: ParsedNames
  /** As the parsed text spells it: later steps rename the node itself. */
  readonly name: string
  readonly offset: number
  readonly declaration: Declaration | null
}

/** A name that a step of the compiler put into the parsed file has a binding and no place. */
export type Place = NamePlace | { readonly made: Binding }

/** The key of a parsed name's place. A copy of the node has it too. */
export const PLACE: unique symbol = Symbol.for('pyreon.native.place')

export const placeOf = (node: object | undefined): Place | undefined => (node as { [PLACE]?: Place } | undefined)?.[PLACE]

/** What the parsed name `node` stands for. It is `undefined` when a step of the compiler left a name without saying what it is. */
export function parsedBinding(node: object | undefined): Binding | undefined {
  const place = placeOf(node)
  if (place === undefined) return undefined

  return 'made' in place ? place.made : place.names.bindingAt(place)
}

/**
 * The tag of an element that the file writes as `<name>`. An export of a package has the name its package gives it also where
 * the file has something else under that name (`canonical-names.ts`), so a comparison with `Stack` means the element.
 */
export const elementTag = (name: string, binding: Binding | undefined): string =>
  binding?.kind === 'package' && binding.name !== 'default' && binding.name !== '*' ? binding.name : name

/** The tag of the elements that a factory makes, and what it stands for. */
export interface NamedTag {
  readonly tag: string
  readonly [BOUND]: Binding | undefined
}

const tagOf = (name: string, binding: Binding | undefined): NamedTag => ({ tag: elementTag(name, binding), [BOUND]: binding })

/**
 * The component that `component: Stack`, `component: P.Stack` or `styled(Stack)` names, as the tag of the elements made for
 * it. A string names an element of the compiler.
 */
export function namedTag(node: Node): NamedTag | undefined {
  if (node?.type === 'Literal' && typeof node.value === 'string') return { tag: node.value, [BOUND]: bindingOf(madeIdentifier(node.value)) }
  if (node?.type === 'Identifier') return tagOf(node.name, parsedBinding(node))
  if (node?.type !== 'MemberExpression' || node.computed || node.object.type !== 'Identifier') return undefined
  const place = placeOf(node.object)

  return tagOf(`${node.object.name}.${node.property.name}`, place && 'names' in place ? place.names.memberBinding(node) : undefined)
}

/** What the file calls the component `named`, for a message. */
export const writtenTag = (named: NamedTag): string => named[BOUND]?.written ?? named.tag

/** Give `node`, which a step of the compiler puts in the place of the name `from`, what that one stands for. */
export function inPlaceOf<T extends object>(node: T, from: object, name: string): T {
  const place = placeOf(from)

  return place === undefined ? node : { ...node, [PLACE]: 'made' in place ? place : { ...place, name } }
}

/** A name that a step of the compiler puts into the parsed file, for the parser to read. */
export const madeName = (name: string): Node => ({ type: 'Identifier', name, [PLACE]: { made: bindingOf(madeIdentifier(name)) } })
