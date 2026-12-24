/**
 * Is an element built where its JSX stands, and not at its mount?
 *
 * One with a key, and a direct child of an element, a fragment or a component, is always
 * built at its mount (`waitsForMount` in `jsx.ts`). This is about all others: an element in a
 * variable, a prop or a list, one that a function returns, one in braces.
 *
 *     const total = <p>{sum}</p>
 *     return <main><Load />{total}</main>
 *
 * `<Load />` can change `sum`, and so can a getter, a call or an iterator between the two. A
 * list of what is harmless there would never be complete, so what counts is what the element
 * SHOWS. It waits for its mount only when all of that is KNOWN, because then it shows the same
 * whenever it is built:
 *
 *  - fixed text, and what operators make of known values,
 *  - an element, or a component with props that are not live,
 *  - a signal that this file makes with `signal()`, read by a bare call: `{unit()}`.
 *
 * A handler and a `ref` with a name show nothing.
 *
 * This list is closed (`isKnown`). A shape that is not in it is unknown and the element is built
 * where it stands, as `h()` reads it and as in 0.59: any variable (`{rows}` can be emptied after
 * the JSX), a property, any other call, a `computed`, a signal of another file, a function.
 * Don't add to the list without a proof that nothing between the JSX and the mount changes it.
 *
 * Mirrored by `built_here.rs`, with the same result.
 */
import { FUNCTION_NODE_TYPES, isComponentElement, unwrapTypeLayers } from './ast'
import { CHANGES } from './read-once'
import { bare, has, parts, type TakenValues } from './taken-values'

type N = any
type EachChild = (n: N, cb: (child: N) => void) => void

/** One element of the file. */
interface Element {
  /** Where the first call in it stands. One in a handler runs when the user does something. */
  call: number | undefined
  /** Is there a variable in `{…}` that is a child: `<ul>{rows}</ul>`? */
  places: boolean
}

interface Place {
  /** The outermost function around it, or the program. */
  top: N
  /** Where the handler around it starts. */
  handler: number | null
  isInSlot: boolean
}

const RUNS = new Set([
  'NewExpression',
  'TaggedTemplateExpression',
  'AssignmentExpression',
  'UpdateExpression',
  'AwaitExpression',
  'YieldExpression',
  'ImportExpression',
])

/** What shows the same when all its parts do. One that is `null` is not known. */
const MADE_OF: Record<string, (e: N) => (N | null)[]> = {
  Literal: () => [],
  JSXText: () => [],
  JSXEmptyExpression: () => [],
  TemplateLiteral: (e) => e.expressions,
  BinaryExpression: (e) => [e.left, e.right],
  LogicalExpression: (e) => [e.left, e.right],
  ConditionalExpression: (e) => [e.test, e.consequent, e.alternate],
  UnaryExpression: (e) => [e.argument],
  ArrayExpression: (e) => e.elements,
  ObjectExpression: (e) => e.properties,
  Property: (e) => [e.computed ? null : e.value],
  JSXElement: (e) => e.children,
  JSXFragment: (e) => e.children,
  JSXExpressionContainer: (e) => [e.expression],
}

const isHandler = (attribute: N): boolean => attribute.name.type === 'JSXIdentifier' && /^on[A-Z]/.test(attribute.name.name)

/** `onClick={() => …}`: the function. */
function handlerOf(attribute: N): N | null {
  if (!isHandler(attribute)) return null
  const value = attribute.value?.type === 'JSXExpressionContainer' ? unwrapTypeLayers(attribute.value.expression) : null

  return value && FUNCTION_NODE_TYPES.has(value.type) ? value : null
}

export class BuiltHere {
  /** By where they start; found when the first one is asked for. */
  private elements: Map<number, Element> | null = null
  /** The outermost functions. */
  private tops: N[] = []
  /** In each of them: where the first element ends that has a call. */
  private firstEnds = new Map<N, number>()
  private calls: { at: number; handler: number | null }[] = []
  private placed = 0

  constructor(
    private program: N,
    private eachChild: EachChild,
    private variables: TakenValues,
    private ask: {
      isDynamic: (expr: N) => boolean
      /** A call that reads no signal and no property: `Math.max(1, 2)`, `String(x)`, `names.join()`. */
      isPlainCall: (call: N) => boolean
    },
  ) {}

  private isSignalRead(call: N): boolean {
    return call.callee.type === 'Identifier' && this.variables.isSignal(call.callee)
  }

  private isCall(n: N): boolean {
    if (n.type === 'UnaryExpression') return n.operator === 'delete'
    if (n.type !== 'CallExpression') return RUNS.has(n.type)
    if (this.isSignalRead(n)) return false
    const callee = bare(n.callee)

    // `{path.pop()}` changes the list for everybody who reads it.
    return !this.ask.isPlainCall(n) || (callee.type === 'MemberExpression' && CHANGES.has(callee.property.name))
  }

  /** Is everything known that `n` shows? See above. */
  isKnown(n: N | null): boolean {
    const e = n && unwrapTypeLayers(n)
    if (!e) return false
    if (e.type === 'Identifier') return e.name === 'undefined' || this.variables.isSignal(e) || this.variables.isFixed(e)
    if (e.type === 'CallExpression') return this.isSignalRead(e) && !e.optional && e.arguments.length === 0
    if (e.type === 'JSXElement') {
      const isComponent = isComponentElement(e)
      if (!e.openingElement.attributes.every((a: N) => this.isKnownAttribute(a, isComponent))) return false
    }

    return MADE_OF[e.type]?.(e).every((part) => this.isKnown(part)) ?? false
  }

  private isKnownAttribute(attribute: N, ofComponent: boolean): boolean {
    if (attribute.type === 'JSXSpreadAttribute') return this.isKnown(attribute.argument)
    if (attribute.value?.type !== 'JSXExpressionContainer') return !attribute.value || this.isKnown(attribute.value)
    const value = unwrapTypeLayers(attribute.value.expression)
    // It is called later, whatever the element shows.
    if (handlerOf(attribute) || (value.type === 'Identifier' && (isHandler(attribute) || attribute.name.name === 'ref'))) return true

    return this.isKnown(value) || (ofComponent && this.isGiven(value))
  }

  /** A component gets `item` or `item.name` where the JSX stands, as from `h()`, when it is not live. */
  private isGiven(value: N): boolean {
    return (value.type === 'Identifier' || value.type === 'MemberExpression') && !this.ask.isDynamic(value)
  }

  // ── In the file ───────────────────────────────────────────────────────────

  private element(jsx: N): Element | undefined {
    if (!this.elements) {
      this.elements = new Map()
      this.visit(this.program, { top: this.program, handler: null, isInSlot: false })
    }

    return this.elements.get(jsx.start)
  }

  private visit(n: N, { top, handler, isInSlot }: Place): void {
    const before = { calls: this.calls.length, placed: this.placed }
    if (this.isCall(n)) this.calls.push({ at: n.start, handler })
    if (n.type === 'Identifier' && isInSlot && this.variables.resolve(n.name, n.start)?.isImported === false) this.placed++
    if (FUNCTION_NODE_TYPES.has(n.type) && top === this.program) {
      this.tops.push(n)
      top = n
    }
    const isAttribute = n.type === 'JSXAttribute'
    if (isAttribute) handler = handlerOf(n)?.start ?? handler
    // Names that are declared, and `format` in `{format(rows)}`, are not placed.
    const others = [n.id, n.param, ...(n.params ?? []), n.type === 'CallExpression' && n.callee.type === 'Identifier' ? n.callee : null]
    for (const child of parts(n, this.eachChild)) {
      const isSlot = isInSlot || child.type === 'JSXExpressionContainer'
      this.visit(child, { top, handler, isInSlot: isSlot && !isAttribute && !others.includes(child) })
    }
    if (n.type === 'JSXElement' || n.type === 'JSXFragment') this.noteElement(n, top, before)
  }

  /** `before`: how many calls and placed variables there were in front of it. */
  private noteElement(jsx: N, top: N, before: { calls: number; placed: number }): void {
    let call: number | undefined
    for (const { at, handler } of this.calls.slice(before.calls)) {
      if (handler === null || !has(jsx, handler)) call = Math.min(call ?? at, at)
    }
    this.elements!.set(jsx.start, { call, places: this.placed > before.placed })
    if (call !== undefined) this.firstEnds.set(top, Math.min(this.firstEnds.get(top) ?? jsx.end, jsx.end))
  }

  /** Where the first call in `jsx` stands, if it has one. */
  firstCall(jsx: N): number | undefined {
    return this.element(jsx)?.call
  }

  /**
   * Does `jsx` place a variable, and does an element with a call stand above it? When a page
   * is hydrated, such an element is built where it is placed, and its call runs then:
   * `const rows = items.map((i) => <li>{add(i)}</li>); return <ul title={format(sum)}>{rows}</ul>`.
   */
  placesCallsAbove(jsx: N): boolean {
    if (!this.element(jsx)?.places) return false
    const top = this.tops.find((fn) => has(fn, jsx.start)) ?? this.program

    return (this.firstEnds.get(top) ?? Infinity) <= jsx.start
  }
}
