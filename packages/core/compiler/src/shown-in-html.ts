/**
 * Is an element in a variable shown in HTML only, though the component stands in an `<svg>`?
 *
 *     const link = <a href={url(row)}>{row.name}</a>
 *     return <foreignObject><div>{link}</div></foreignObject>
 *
 * An `<a>` belongs to the namespace of the place it goes into (`SHARED_TAGS` in `jsx.ts`).
 * One with a call or a property in it is built where its JSX stands (`built-here.ts`), before
 * that place is there, so it takes the place of the component: SVG here. Then no browser
 * shows it in the `<div>`. When every use of the variable is in a `<foreignObject>`, or in a
 * tag of MathML with HTML in it, the element is HTML. A `<div>` is HTML wherever it stands,
 * so what is in one is too. A condition that asks about the variable (`link && ...`) shows
 * nothing, so it is no use of it.
 *
 * Only for a variable that keeps its first value, in this file. One that is also used
 * elsewhere stays with the place of the component, and the runtime warns.
 *
 * Mirrored by `shown_in_html.rs`, with the same result.
 */
import { FUNCTION_NODE_TYPES } from './ast'
import { bare, type Binding, parts, type TakenValues } from './taken-values'

type N = any
type EachChild = (n: N, cb: (child: N) => void) => void

/** Where the elements start that `value` can be: one, those of a condition or a list, the rows of `.map()`. */
function elementsOf(value: N | null | undefined): number[] {
  const e = value && bare(value)
  switch (e?.type) {
    case 'JSXElement':
      return [e.start]
    case 'ArrayExpression':
      return e.elements.flatMap((item: N | null) => elementsOf(item))
    case 'ConditionalExpression':
      return [...elementsOf(e.consequent), ...elementsOf(e.alternate)]
    case 'LogicalExpression':
      return [...elementsOf(e.left), ...elementsOf(e.right)]
    case 'CallExpression':
      return rowsOf(e)
  }

  return []
}

function rowsOf(call: N): number[] {
  const callee = bare(call.callee)
  const row = call.arguments[0]
  if (callee.type !== 'MemberExpression' || callee.computed || callee.property.name !== 'map') return []
  if (!row || !FUNCTION_NODE_TYPES.has(row.type)) return []
  if (row.body.type !== 'BlockStatement') return elementsOf(row.body)

  return row.body.body.flatMap((line: N) => (line.type === 'ReturnStatement' ? elementsOf(line.argument) : []))
}

/** The part of `n` that is only asked whether it is there. */
function conditionOf(n: N): N | null {
  switch (n.type) {
    case 'LogicalExpression':
      return n.operator === '&&' ? n.left : null
    case 'ConditionalExpression':
    case 'IfStatement':
      return n.test
    case 'UnaryExpression':
      return n.operator === '!' ? n.argument : null
  }

  return null
}

export class ShownInHtml {
  /** The variable of an element, by where the element starts. */
  private kept = new Map<number, Binding>()
  private inHtml = new Set<Binding>()
  private elsewhere = new Set<Binding>()

  constructor(
    program: N,
    private eachChild: EachChild,
    private variables: TakenValues,
    /** Is the content of `element` SVG or MathML, when `element` itself is in such content or not? */
    private isContentForeign: (element: N, isForeign: boolean) => boolean,
  ) {
    this.walk(program, true)
  }

  /** `isForeign`: `n` is not known to be in HTML. */
  private walk(n: N, isForeign: boolean): void {
    if (n.type === 'VariableDeclarator') this.keep(n)
    if (n.type === 'Identifier') this.use(n, isForeign)
    const content = n.type === 'JSXElement' ? this.isContentForeign(n, isForeign) : isForeign
    const condition = conditionOf(n)
    for (const child of parts(n, this.eachChild)) {
      // The name of a class in an expression is a variable only inside of it.
      if (n.type === 'ClassExpression' && child === n.id) continue
      if (child === condition) this.walkCondition(child, isForeign)
      else this.walk(child, child === n.openingElement ? isForeign : content)
    }
  }

  private walkCondition(n: N, isForeign: boolean): void {
    const e = bare(n)
    if (e.type === 'LogicalExpression') {
      this.walkCondition(e.left, isForeign)
      this.walkCondition(e.right, isForeign)
    } else if (e.type !== 'Identifier') this.walk(e, isForeign)
  }

  private keep({ id, init }: N): void {
    const elements = id.type === 'Identifier' ? elementsOf(init) : []
    const variable = elements.length > 0 ? this.variables.keepsValue(id) : undefined
    if (variable) for (const start of elements) this.kept.set(start, variable)
  }

  private use(id: N, isForeign: boolean): void {
    const variable = this.variables.resolve(id.name, id.start)
    if (variable && variable.at !== id.start) (isForeign ? this.elsewhere : this.inHtml).add(variable)
  }

  has(element: N): boolean {
    const variable = this.kept.get(element.start)

    return variable !== undefined && this.inHtml.has(variable) && !this.elsewhere.has(variable)
  }
}
