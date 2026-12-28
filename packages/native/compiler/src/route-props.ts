// What a component's props are: a component is not called, the elements of the app give it its values.

import { walkFree } from './request-scope'
import { appOf, isSame, list, plainValue, type AnyNode, type Reached, type RouteSource } from './route-source'
import { valueOf } from './route-value'

/** Something that gives a component props: an attribute, or an object that is spread or passed (`{...rest}`, `h(Row, rest)`). */
interface GivenProps {
  readonly given: AnyNode
  readonly from: RouteSource
  readonly element?: AnyNode
}

/** The expression in an attribute or a child; undefined for a text and an element. */
export function attributeValue(attribute: AnyNode): AnyNode | undefined {
  const value = attribute.value as AnyNode | null

  return value?.type === 'JSXExpressionContainer' ? (value.expression as AnyNode) : undefined
}

/** An element's name as the expression it stands for: `Row`, `ui.Row`; undefined for `div`. */
export function nameValue(tag: AnyNode): AnyNode | undefined {
  if (tag.type === 'JSXMemberExpression') {
    const object = nameValue(tag.object as AnyNode) ?? { ...(tag.object as AnyNode), type: 'Identifier' }

    return { type: 'MemberExpression', object, property: { type: 'Identifier', name: (tag.property as AnyNode).name }, computed: false, start: tag.start!, end: tag.end! }
  }

  return tag.type === 'JSXIdentifier' && !/^[a-z]/.test(tag.name as string) ? { ...tag, type: 'Identifier' } : undefined
}

/** Whether `value` can be `component`: it is, it is not known, or a package made it out of it (`styled(Row)`). */
function canBe(value: AnyNode, file: RouteSource, component: Reached): boolean {
  const values = valueOf(value, file)

  return values === undefined || values.some((it) => (it.made === 'package' ? isMadeOf(it, component, 0) : isSame(it, component)))
}

/** Whether the expression a package's value comes from names `component`, or loads its file. */
function isMadeOf({ node, file }: Reached, component: Reached, depth: number): boolean {
  let named = false
  if (depth > 4 || node.type === 'Identifier') return false
  walkFree(node, () => {}, (at) => {
    if (at.type === 'ImportExpression') named ||= valueOf(at, file)?.some((it) => it.file.path === component.file.path) !== false
    if (at.type === 'Identifier' && /^[A-Z]/.test(at.name as string)) {
      const values = valueOf(at, file)
      named ||= values === undefined || values.some((it) => (it.made === 'package' ? it.node !== node && isMadeOf(it, component, depth + 1) : isSame(it, component)))
    }

    return !named
  })

  return named
}

/** What a component is given; an entry goes with its function. */
const known = new WeakMap<AnyNode, readonly GivenProps[]>()
const components = new WeakMap<AnyNode, boolean>()

/** What the elements that can be `fn`, and the calls that create one, give it. */
export function propsGiven(fn: AnyNode, file: RouteSource): readonly GivenProps[] {
  let props = known.get(fn)
  if (props === undefined) known.set(fn, (props = findProps(fn, file)))

  return props
}

function findProps(fn: AnyNode, file: RouteSource): readonly GivenProps[] {
  const component = { node: fn, file }
  const { elements, calls } = appOf(file)
  const out: GivenProps[] = []
  for (const { node: element, file: from } of elements) {
    const opening = element.openingElement as AnyNode
    const tag = nameValue(opening.name as AnyNode)
    if (tag === undefined || !canBe(tag, from, component)) continue
    for (const attribute of list(opening.attributes)) out.push({ given: attribute.type === 'JSXSpreadAttribute' ? (attribute.argument as AnyNode) : attribute, from, element })
    if (list(opening.attributes).length === 0) out.push({ given: { type: 'JSXAttribute', name: {}, value: null }, from, element })
  }
  for (const { node: call, file: from } of calls) {
    const [first, second] = list(call.arguments)
    if (first !== undefined && second !== undefined && valueOf(first, from)?.some((it) => it.made === undefined && isSame(it, component)) === true) out.push({ given: second, from })
  }

  return out
}

/** Whether elements give a function its parameter: it has a component's name, or an element is it. */
export function isComponent(fn: AnyNode, file: RouteSource): boolean {
  let answer = components.get(fn)
  if (answer === undefined) components.set(fn, (answer = findComponent(fn, file)))

  return answer
}

function findComponent(fn: AnyNode, file: RouteSource): boolean {
  const own = (fn.id as AnyNode | null | undefined)?.name as string | undefined
  const name = own ?? [...file.declared].find(([, node]) => plainValue(node.init as AnyNode | undefined) === fn)?.[0]
  if (name !== undefined) return /^[A-Z]/.test(name)

  return appOf(file).elements.some(({ node, file: from }) => {
    const tag = nameValue((node.openingElement as AnyNode).name as AnyNode)

    return tag !== undefined && valueOf(tag, from)?.some((it) => isSame(it, { node: fn, file })) === true
  })
}
