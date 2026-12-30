// What the `return`s of a function that is not async mean natively. JavaScript lets one function give a value on one path
// and nothing on another, end without a `return`, and write `return save()` where `save` gives nothing. A native function
// with a result gives one on every path.

import { nilKindsOf } from './nil-only'
import { mapNestedStatementLists } from './statement-lists'
import { breaksOut } from './switch-lowering'
import type { ExprIR, StatementIR, TypeIR } from './types'

type Switch = Extract<StatementIR, { kind: 'switch' }>

const absent = (): ExprIR => ({ kind: 'literal', value: null, undefined: true })

/** `stmts` with each `return` of this function (none of a closure in it) replaced. */
export function mapReturns(stmts: readonly StatementIR[], change: (s: Extract<StatementIR, { kind: 'return' }>) => StatementIR[]): StatementIR[] {
  return stmts.flatMap((s) => (s.kind === 'return' ? change(s) : [mapNestedStatementLists(s, (list) => mapReturns(list, change))]))
}

const LEAVES: ReadonlySet<StatementIR['kind']> = new Set(['return', 'throw', 'break', 'continue'])

/**
 * Whether a path runs off the end of `stmts`, so the function gives `undefined` there. `namesAll` answers for a `switch`
 * without a `default` whether its cases are all there are.
 */
export function runsOffEnd(stmts: readonly StatementIR[], namesAll: (s: Switch) => boolean = () => false): boolean {
  const ends = (list: readonly StatementIR[]): boolean => runsOffEnd(list, namesAll)
  const last = stmts.at(-1)
  if (last === undefined) return true
  switch (last.kind) {
    case 'if':
      return last.elseBody === undefined || ends(last.then) || ends(last.elseBody)
    case 'switch':
      return last.cases.some((c) => ends(c.body) || breaksOut(c.body)) || !(last.cases.some((c) => c.tests.length === 0) || namesAll(last))
    case 'try':
      return ends(last.finallyBody ?? []) && [last.body, last.catchBody ?? last.body].some(ends)
    case 'while':
    case 'do-while':
      return !(last.cond.kind === 'literal' && last.cond.value === true) || breaksOut(last.body, last.label)
    default:
      return !LEAVES.has(last.kind)
  }
}

/** The `switch` that a body with a result ends in has no other way out, or TypeScript had asked for a `return` after it. */
function withClosedSwitch(stmts: readonly StatementIR[]): StatementIR[] {
  const last = stmts.at(-1)
  if (last === undefined) return []
  const closed = ((): StatementIR => {
    if (last.kind === 'switch') return last.cases.some((c) => c.tests.length === 0) ? last : { ...last, isComplete: true }
    if (last.kind === 'if') return last.elseBody === undefined ? last : mapNestedStatementLists(last, withClosedSwitch)

    return last.kind === 'try' ? { ...last, body: withClosedSwitch(last.body), ...(last.catchBody ? { catchBody: withClosedSwitch(last.catchBody) } : {}) } : last
  })()

  return [...stmts.slice(0, -1), closed]
}

/** What an app reports when a value that the types rule out reaches a `switch`. */
export const NO_CASE_MATCHES = '[Pyreon] No case of the switch matches.'

/** Whether a function with this result can give no value. */
export function givesAbsent(t: TypeIR): boolean {
  const nils = nilKindsOf(t)

  return nils.null || nils.undefined
}

const withoutLastReturn = (stmts: StatementIR[]): StatementIR[] => {
  const last = stmts.at(-1)

  return last?.kind === 'return' && last.expr === undefined ? stmts.slice(0, -1) : stmts
}

/** What a function gives. */
export interface Result {
  /** `unknown` when the function gives nothing or its type is not known. */
  readonly type: TypeIR
  /** Proven never to be `null` or `undefined`: false for a type that is declared nowhere the compiler can see. */
  readonly isAlwaysThere: boolean
  /** The returned expressions without a value (`return word.set('x')`): each is evaluated, then the function returns `undefined`. */
  readonly nothing: ReadonlySet<ExprIR>
}

/** The body as its native function needs it. */
export function completedBody(stmts: readonly StatementIR[], { type, isAlwaysThere, nothing }: Result): StatementIR[] {
  if (type.kind === 'unknown') {
    if (nothing.size === 0) return [...stmts]

    return withoutLastReturn(mapReturns(stmts, (s) => (s.expr !== undefined && nothing.has(s.expr) ? [{ kind: 'expr', expr: s.expr }, { kind: 'return' }] : [s])))
  }
  if (isAlwaysThere) return withClosedSwitch(stmts)
  if (!givesAbsent(type)) return [...stmts]
  const body = mapReturns(stmts, (s) => {
    if (s.expr === undefined) return [{ ...s, expr: absent() }]

    return nothing.has(s.expr) ? [{ kind: 'expr', expr: s.expr }, { kind: 'return', expr: absent() }] : [s]
  })

  // One `return` too many is only unreachable; one too few does not build.
  return runsOffEnd(body) ? [...body, { kind: 'return', expr: absent() }] : body
}

/** The warning for a function that can end without a `return` and whose result type says nothing about `undefined`. */
export const unsureEndWarning = (name: string, type: string): string =>
  `function \`${name}\` does not \`return\` on every path, and its result type \`${type}\` is declared nowhere that the compiler reads, so it is not known whether the function may give \`undefined\` there. The native build stops at it. Write the type out, or end the function with a \`return\` and its \`switch\` with a \`default\`.`
