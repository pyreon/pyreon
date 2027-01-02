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

/** Whether the cases of a `switch` without a `default` are all there are. */
type NamesAll = (s: Switch) => boolean

/** Whether a path runs off the end of `stmts`, so the function gives `undefined` there. Nothing behind a `return` runs. */
export const runsOffEnd = (stmts: readonly StatementIR[], namesAll: NamesAll = () => false): boolean => stmts.every((s) => goesOn(s, namesAll))

/** Whether what stands behind `s` can run. */
function goesOn(s: StatementIR, namesAll: NamesAll): boolean {
  const ends = (list: readonly StatementIR[]): boolean => runsOffEnd(list, namesAll)
  switch (s.kind) {
    case 'if':
      return s.elseBody === undefined || ends(s.then) || ends(s.elseBody)
    case 'switch':
      return s.cases.some((c) => ends(c.body) || breaksOut(c.body)) || !(s.cases.some((c) => c.tests.length === 0) || namesAll(s))
    case 'try':
      return ends(s.finallyBody ?? []) && [s.body, s.catchBody ?? s.body].some(ends)
    case 'while':
    case 'do-while':
      return !(s.cond.kind === 'literal' && s.cond.value === true) || breaksOut(s.body, s.label)
    default:
      return !LEAVES.has(s.kind)
  }
}

/** The `switch` that a body with a result ends in has no other way out, or TypeScript had asked for a `return` after it. */
function withClosedSwitch(stmts: readonly StatementIR[]): StatementIR[] {
  if (!runsOffEnd(stmts)) return [...stmts]
  const isEnd = (s: StatementIR): boolean => !goesOn(s, () => true)
  const last = stmts.findLast(isEnd) ?? stmts.at(-1)

  return stmts.map((s): StatementIR => {
    if (s !== last) return s
    if (s.kind === 'switch') return s.cases.some((c) => c.tests.length === 0) ? s : { ...s, isComplete: true }
    if (s.kind === 'if') return s.elseBody === undefined ? s : mapNestedStatementLists(s, withClosedSwitch)

    return s.kind === 'try' ? { ...s, body: withClosedSwitch(s.body), ...(s.catchBody ? { catchBody: withClosedSwitch(s.catchBody) } : {}) } : s
  })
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

  return givesAbsent(type) ? filledIn(stmts, nothing, absent) : [...stmts]
}

/** `stmts` with `value` on every path where they give nothing. */
function filledIn(stmts: readonly StatementIR[], nothing: ReadonlySet<ExprIR>, value: () => ExprIR): StatementIR[] {
  const body = mapReturns(stmts, (s) => {
    if (s.expr === undefined) return [{ ...s, expr: value() }]

    return nothing.has(s.expr) ? [{ kind: 'expr', expr: s.expr }, { kind: 'return', expr: value() }] : [s]
  })

  // One `return` too many is only unreachable; one too few does not build.
  return runsOffEnd(body) ? [...body, { kind: 'return', expr: value() }] : body
}

/** The body of a callback that is asked a question: giving nothing says no. */
export const completedAnswer = (stmts: readonly StatementIR[], nothing: ReadonlySet<ExprIR>): StatementIR[] => filledIn(stmts, nothing, () => ({ kind: 'literal', value: false }))

const OPEN_CALLBACK = {
  list: 'the type of the list is not known. Write it where the list is made: `signal<Row[]>(rows)`',
  view: 'the value is a view. Give the same callback to `<For each={rows()} by={(row) => row.id}>`, which leaves out a row without a view',
  value: 'the type of the value is not known. End every path with a `return`, and write the type of what it gives: `(row): string | undefined => { … }`',
}

/** The build stops: on Android the list would hold `kotlin.Unit` where the web has `undefined`. */
export const openCallbackMessage = (method: string, unknown: keyof typeof OPEN_CALLBACK): string =>
  `[Pyreon] The callback of \`${method}\` gives a value on one path and nothing on another, and ${OPEN_CALLBACK[unknown]}.`

/** The warning for a function that can end without a `return` and whose result type says nothing about `undefined`. */
export const unsureEndWarning = (name: string, type: string): string =>
  `function \`${name}\` does not \`return\` on every path, and its result type \`${type}\` is declared nowhere that the compiler reads, so it is not known whether the function may give \`undefined\` there. The native build stops at it. Write the type out, or end the function with a \`return\` and its \`switch\` with a \`default\`.`
