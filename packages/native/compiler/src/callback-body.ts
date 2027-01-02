// The body of a callback nobody reads the result of: a press handler, `onMount`, `forEach`, a timer.
//
// On the web `if (!ready()) return toast('wait')` leaves such a callback early and the value goes nowhere. Swift rejects a
// value in a closure without a result, and Kotlin an assignment (`return n.set(1)` is `n = 1`) after `return`. So the
// value is a statement and a bare `return` follows it, for both targets in this one place.

import { bodyReturnsValue } from './async-function'
import { mapNestedStatementLists } from './statement-lists'
import { effectsOf } from './statement-operators'
import type { ExprIR, StatementIR, TypeIR } from './types'

/** A value that does nothing when it is only evaluated. */
const hasNoEffect = (e: ExprIR): boolean => e.kind === 'literal' || e.kind === 'identifier' || e.kind === 'arrow'

/** `body` with each value it returns itself evaluated before a bare `return`, where `unread` says nobody reads it. */
export function withoutReturnedValues(body: readonly StatementIR[], unread: (e: ExprIR) => boolean = () => true): StatementIR[] {
  const rewrite = (list: readonly StatementIR[]): StatementIR[] =>
    list.flatMap((st): StatementIR[] => {
      if (st.kind !== 'return' || st.expr === undefined || !unread(st.expr)) return [mapNestedStatementLists(st, rewrite)]

      return hasNoEffect(st.expr) ? [{ kind: 'return' }] : [...(effectsOf(st.expr) ?? [{ kind: 'expr', expr: st.expr } as const]), { kind: 'return' }]
    })

  return bodyReturnsValue(body) ? rewrite(body) : [...body]
}

/** Whether the source says `void`. */
export const isVoidType = (type: TypeIR): boolean => type.kind === 'unknown' && type.isVoid === true

/** The body of a function whose result is written `void`: what it returns (`(): void => n.set(0)`) only runs. */
export function bodyWithoutResult(body: readonly StatementIR[]): StatementIR[] {
  const [only] = body
  if (body.length !== 1 || only?.kind !== 'return' || only.expr === undefined) return withoutReturnedValues(body)

  return hasNoEffect(only.expr) ? [] : (effectsOf(only.expr) ?? [{ kind: 'expr', expr: only.expr }])
}

/** `handler` without its result, unless somebody reads it. A promise is nothing to read natively. */
export const withoutResult = (handler: ExprIR, isRead = false): ExprIR =>
  handler.kind === 'arrow' && handler.stmts !== undefined && (!isRead || handler.async === true) ? { ...handler, stmts: withoutReturnedValues(handler.stmts) } : handler

/** Whether `e` writes a signal (`n.set(1)`, `n.update(fn)`), which gives no value. */
export const isSignalWrite = (e: ExprIR, isSignal: (name: string) => boolean): boolean =>
  e.kind === 'call' &&
  e.callee.kind === 'member' &&
  (e.callee.property === 'set' || e.callee.property === 'update') &&
  e.callee.object.kind === 'identifier' &&
  isSignal(e.callee.object.name)
