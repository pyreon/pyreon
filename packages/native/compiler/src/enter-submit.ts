/**
 * What Enter does in a text field: `onKeyDown={(e) => e.key === 'Enter' && send()}`, or the same as an `if`.
 *
 * Neither platform hands a soft keyboard's keys to the app; both have an action for the key that ends the input
 * (`.onSubmit`, `KeyboardActions(onDone = …)`). So a handler that asks for this one key becomes that action, and every
 * other handler of keys stays on the web.
 */

import { mentions } from './expr-walk'
import { effectsOf } from './statement-operators'
import type { AttrIR, ExprIR, StatementIR } from './types'

type Arrow = Extract<ExprIR, { kind: 'arrow' }>

/** `e.key === 'Enter'`, with `e` the parameter of the handler. */
function asksForEnter(test: ExprIR, event: string): boolean {
  if (test.kind !== 'comparison' || test.op !== '==' || test.right.kind !== 'literal' || test.right.value !== 'Enter') return false
  const { left } = test

  return left.kind === 'member' && left.property === 'key' && left.object.kind === 'identifier' && left.object.name === event
}

/** What `test` asks beyond `e.key === 'Enter'` (`… && draft()`): null for nothing more, undefined when it does not start with that question. */
function furtherTest(test: ExprIR, event: string): ExprIR | null | undefined {
  if (asksForEnter(test, event)) return null
  if (test.kind !== 'logical' || test.op !== '&&') return undefined
  const left = furtherTest(test.left, event)

  return left === undefined ? undefined : left === null ? test.right : { ...test, left }
}

/** `e.preventDefault()`: a field of one line takes no line break natively, so there is nothing to prevent. */
function isPrevented(s: StatementIR, event: string): boolean {
  if (s.kind !== 'expr' || s.expr.kind !== 'call' || s.expr.callee.kind !== 'member') return false
  const { object, property } = s.expr.callee

  return (property === 'preventDefault' || property === 'stopPropagation') && object.kind === 'identifier' && object.name === event
}

/** The handler of the key that ends the input, without a parameter; undefined for a handler that asks for something else. */
export function enterSubmit(attrs: readonly AttrIR[]): Arrow | undefined {
  const attr = attrs.find((a) => a.kind === 'event' && a.name === 'keydown')
  if (attr?.kind !== 'event' || attr.handler.kind !== 'arrow' || attr.handler.params.length !== 1) return undefined
  const { handler } = attr
  const event = handler.params[0]!
  const body = handler.stmts ?? effectsOf(handler.body)
  const [only] = body ?? []
  if (body?.length !== 1 || only?.kind !== 'if' || only.elseBody !== undefined) return undefined
  const further = furtherTest(only.cond, event)
  if (further === undefined) return undefined
  const then = only.then.filter((s) => !isPrevented(s, event))
  const stmts: StatementIR[] = further === null || then.length === 0 ? then : [{ kind: 'if', cond: further, then }]
  const [first] = stmts
  if (first === undefined || mentions(stmts, event)) return undefined
  const async = handler.async === true ? { async: true } : {}

  return stmts.length === 1 && first.kind === 'expr' ? { kind: 'arrow', params: [], body: first.expr, ...async } : { kind: 'arrow', params: [], body: { kind: 'literal', value: '' }, stmts, ...async }
}
