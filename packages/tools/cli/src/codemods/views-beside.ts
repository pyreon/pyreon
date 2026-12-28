/** The `<RouterView>`s of one component that stand beside each other. */
import type { Ctx } from './bindings'
import { walk } from './scope'

type Node = import('typescript').Node

const NAME = 'RouterView'
/** A tab shows its own stack and a provider its own router, so the view in one is no neighbour of another one. */
const OWN_CHAIN = new Set(['Tab', 'withTab', 'RouterProvider'])

/** `<RouterView …>` and `h(RouterView, …)`, without one that names its router. */
export function isView({ ts }: Ctx, node: Node): boolean {
  if (ts.isCallExpression(node)) return node.arguments[0] !== undefined && ts.isIdentifier(node.arguments[0]) && node.arguments[0].text === NAME && !/\brouter\s*:/.test(node.arguments[1]?.getText() ?? '')
  if (!ts.isJsxSelfClosingElement(node) && !ts.isJsxOpeningElement(node)) return false

  return ts.isIdentifier(node.tagName) && node.tagName.text === NAME && !node.attributes.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText() === 'router')
}

/** The nodes around `node`, innermost first, up to the component: a function that is no callback of another one. */
function around({ ts }: Ctx, node: Node): Node[] {
  const path = [node]
  for (let at = node.parent; at && !ts.isSourceFile(at); at = at.parent) {
    path.push(at)
    if (ts.isFunctionLike(at) && !ts.isJsxExpression(at.parent) && !ts.isCallExpression(at.parent)) break
  }

  return path
}

/** The component that `node` is in, as the function that it is written as. */
export const componentAround = (ctx: Ctx, node: Node): Node | undefined => around(ctx, node).at(-1)

/** `Tab` of `<Tab>` and of `h(Tab, …)`, `withTab` of `router.withTab(…)`. */
function tagOf({ ts }: Ctx, node: Node): string {
  if (ts.isJsxElement(node)) return node.openingElement.tagName.getText()
  if (!ts.isCallExpression(node)) return ''

  return ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : (node.arguments[0]?.getText() ?? '')
}

/** Only one of the two is on the page: `a ? <X /> : <Y />`, two `return`s, a `<Match>` each, a fallback and its content. */
function isOneOfThem(ctx: Ctx, a: Node[], b: Node[]): boolean {
  const { ts } = ctx
  const shared = a.find((node) => b.includes(node))
  if (!shared) return true
  if (ts.isConditionalExpression(shared) || ts.isIfStatement(shared) || ts.isBlock(shared) || ts.isCaseBlock(shared) || tagOf(ctx, shared) === 'Switch') return true

  return [a, b].some((path) => path.slice(0, path.indexOf(shared)).some((node) => (ts.isJsxAttribute(node) && node.name.getText() === 'fallback') || OWN_CHAIN.has(tagOf(ctx, node))))
}

/** The second and each further view of a component that shows another one beside it. */
export function viewsBeside(ctx: Ctx): Node[] {
  const views: Node[][] = []
  const beside: Node[] = []
  walk(ctx, (node) => {
    if (!isView(ctx, node)) return
    const path = around(ctx, node)
    const isBeside = views.some((other) => other.at(-1) === path.at(-1) && !isOneOfThem(ctx, other, path))
    if (isBeside) beside.push(node)
    views.push(path)
  })

  return beside
}
