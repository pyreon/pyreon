/**
 * `ready() && load()` where nobody reads the value: `&&`, `||`, `??` and `? :` then only decide whether something runs. In
 * Swift and Kotlin they join values, and a call that gives none (or a write) cannot stand in one, so it is the `if` that
 * the operator stands for.
 *
 * A statement is written as that `if` before the parse, and so is the body of an arrow that gives what `count.set(…)`
 * gives: nothing. The body of a handler (`onPress={() => ready() && load()}`) follows when its place is known
 * (contextual-callbacks.ts).
 */

import { placeOf } from './parsed-binding'
import type { AnyNode } from './ts-enum-shape'
import type { ExprIR, StatementIR } from './types'

const isOperator = (node: AnyNode): boolean => node.type === 'LogicalExpression' || node.type === 'ConditionalExpression'

function unwrapped(node: AnyNode): AnyNode {
  let inner = node
  while (inner.type === 'ParenthesizedExpression') inner = inner.expression as AnyNode

  return inner
}

/** Every node below `root`, and `root`. */
function forEachNode(root: unknown, visit: (node: AnyNode) => void): void {
  if (Array.isArray(root)) {
    for (const child of root) forEachNode(child, visit)

    return
  }
  if (root === null || typeof root !== 'object') return
  if (typeof (root as AnyNode).type === 'string') visit(root as AnyNode)
  for (const child of Object.values(root)) if (child !== null && typeof child === 'object') forEachNode(child, visit)
}

/** Whether evaluating `root` can do something: `a || b` as a statement marks two names as used and nothing more. */
function runsSomething(root: AnyNode): boolean {
  let runs = false
  forEachNode(root, (node) => {
    runs ||= /^(?:Call|New|Update|Assignment|Await)Expression$/.test(node.type as string)
  })

  return runs
}

/** `!a` needs no parentheses around `a`. */
const isPlain = (node: AnyNode): boolean => /^(?:Identifier|CallExpression|MemberExpression|ParenthesizedExpression)$/.test(node.type as string)

/** `e`, whose value nobody reads, as a statement. */
function asStatement(e: AnyNode): AnyNode {
  const x = unwrapped(e)
  const at = { start: e.start, end: e.end }
  if (x.type === 'ConditionalExpression') {
    return { ...at, type: 'IfStatement', test: x.test, consequent: asStatement(x.consequent as AnyNode), alternate: asStatement(x.alternate as AnyNode) }
  }
  if (x.type !== 'LogicalExpression') return { ...at, type: 'ExpressionStatement', expression: e }
  const left = x.left as AnyNode
  const place = { start: left.start, end: left.end }
  const test =
    x.operator === '&&'
      ? left
      : x.operator === '||'
        ? { ...place, type: 'UnaryExpression', operator: '!', prefix: true, argument: isPlain(left) ? left : { ...place, type: 'ParenthesizedExpression', expression: left } }
        : { ...place, type: 'BinaryExpression', operator: '==', left, right: { ...place, type: 'Literal', value: null, raw: 'null' } }

  return { ...at, type: 'IfStatement', test, consequent: asStatement(x.right as AnyNode), alternate: null }
}

/** What the file says about functions that give nothing, by the place that declares each: two can have one name. */
interface GivesNothing {
  readonly signals: ReadonlySet<object>
  readonly functions: ReadonlySet<object>
}

function declarationsThatGiveNothing(program: AnyNode): GivesNothing {
  const signals = new Set<object>()
  const functions = new Set<object>()
  const isVoid = (fn: AnyNode): boolean => ((fn.returnType as AnyNode | undefined)?.typeAnnotation as AnyNode | undefined)?.type === 'TSVoidKeyword'
  forEachNode(program, (node) => {
    if (node.type === 'FunctionDeclaration' && isVoid(node)) functions.add(node.id as AnyNode)
    if (node.type !== 'VariableDeclarator' || (node.id as AnyNode).type !== 'Identifier') return
    const init = node.init as AnyNode | null
    if (init?.type === 'CallExpression' && (init.callee as AnyNode).name === 'signal') signals.add(node.id as AnyNode)
    else if (init?.type === 'ArrowFunctionExpression' && isVoid(init)) functions.add(node.id as AnyNode)
  })

  return { signals, functions }
}

/** Where the name `node` is declared, as the file's scopes have it. */
function declarationOf(node: AnyNode): object | undefined {
  const place = placeOf(node)

  return place !== undefined && 'declaration' in place ? (place.declaration?.id as object | undefined) : undefined
}

const isOneOf = (declarations: ReadonlySet<object>, node: AnyNode): boolean => declarations.has(declarationOf(node) ?? node)

/** Whether every operand that ends `e` is a call that gives nothing: `on() && s.set(1)`, `on() ? s.set(1) : reset()`. */
function givesNothing(e: AnyNode, known: GivesNothing): boolean {
  const x = unwrapped(e)
  if (x.type === 'LogicalExpression') return givesNothing(x.right as AnyNode, known)
  if (x.type === 'ConditionalExpression') return givesNothing(x.consequent as AnyNode, known) && givesNothing(x.alternate as AnyNode, known)
  if (x.type !== 'CallExpression') return false
  const callee = x.callee as AnyNode
  if (callee.type === 'Identifier') return isOneOf(known.functions, callee)
  const { object, property } = callee as { object?: AnyNode; property?: AnyNode }

  return callee.type === 'MemberExpression' && callee.computed !== true && object?.type === 'Identifier' && isOneOf(known.signals, object) && (property?.name === 'set' || property?.name === 'update')
}

/** Write the operators of `program` whose value nobody reads as the statements they stand for. */
export function writeOperatorsAsStatements(program: AnyNode): void {
  const known = declarationsThatGiveNothing(program)
  forEachNode(program, (node) => {
    if (node.type === 'ExpressionStatement') {
      const e = node.expression as AnyNode
      if (!isOperator(unwrapped(e)) || !runsSomething(e)) return
      const statement = asStatement(e)
      delete node.expression
      Object.assign(node, statement)
    } else if (node.type === 'ArrowFunctionExpression' && isOperator(unwrapped(node.body as AnyNode)) && givesNothing(node.body as AnyNode, known)) {
      const body = node.body as AnyNode
      node.expression = false
      node.body = { type: 'BlockStatement', start: body.start, end: body.end, body: [asStatement(body)] }
    }
  })
}

/** `e`, whose value nobody reads, as the statements that run: null when it is no operator. */
export function effectsOf(e: ExprIR): StatementIR[] | null {
  const run = (x: ExprIR): StatementIR[] => effectsOf(x) ?? [{ kind: 'expr', expr: x }]
  if (e.kind === 'paren') return effectsOf(e.inner)
  if (e.kind === 'ternary') return [{ kind: 'if', cond: e.cond, then: run(e.then), elseBody: run(e.otherwise) }]
  if (e.kind !== 'logical') return null
  const test: ExprIR =
    e.op === '&&' ? e.left : e.op === '||' ? { kind: 'unary', op: '!', argument: e.left.kind === 'logical' || e.left.kind === 'comparison' || e.left.kind === 'ternary' ? { kind: 'paren', inner: e.left } : e.left } : { kind: 'comparison', op: '==', left: e.left, right: { kind: 'literal', value: null } }

  return [{ kind: 'if', cond: test, then: run(e.right) }]
}
