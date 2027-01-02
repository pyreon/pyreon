// What differs between a JavaScript `switch` and the native ones. A native case never runs on into the next one, and in
// Kotlin `break` does not leave a `when`: it ends the loop around it.

import { cloneIr } from './source-location'
import { mapNestedStatementLists } from './statement-lists'
import { childStatementLists } from './throw-lowering'
import type { StatementIR } from './types'

type Switch = Extract<StatementIR, { kind: 'switch' }>
type Loop = Extract<StatementIR, { kind: 'while' | 'do-while' | 'for-of' | 'for-range' }>

export const isLoop = (s: StatementIR): s is Loop => s.kind === 'while' || s.kind === 'do-while' || s.kind === 'for-of' || s.kind === 'for-range'

/** Whether a `break` in `stmts`, the body of a loop (called `label`) or of a `switch` case, leaves that loop or `switch`. */
export const breaksOut = (stmts: readonly StatementIR[], label?: string, isNested = false): boolean =>
  stmts.some((s) => {
    if (s.kind === 'break') return s.label === undefined ? !isNested : s.label === label

    return childStatementLists(s).some((list) => breaksOut(list, label, isNested || isLoop(s) || s.kind === 'switch'))
  })

/** One body of a `switch` as it is written; `runsOn` when it can reach the next one. */
export interface CaseGroup {
  readonly tests: Switch['cases'][number]['tests']
  readonly body: StatementIR[]
  readonly runsOn: boolean
  /** Written in braces: no other body sees what it declares. */
  readonly isBlock: boolean
}

const declaredIn = (stmts: readonly StatementIR[]): string[] => stmts.flatMap((s) => (s.kind === 'let' || s.kind === 'declare' ? [s.name] : []))

const inBlock = (then: StatementIR[]): StatementIR => ({ kind: 'if', cond: { kind: 'literal', value: true }, then })

/** What a body runs into stands behind it. What either of them declares in braces stays in a block of its own. */
function inOneBody({ body, isBlock }: CaseGroup, next: StatementIR[]): StatementIR[] {
  const names = new Set(declaredIn(body))
  if (next.length === 0 || names.size === 0) return [...body, ...next]
  if (isBlock) return [inBlock(body), ...next]

  // Two bodies without braces cannot declare the same name.
  return [...body, ...(declaredIn(next).some((name) => names.has(name)) ? [inBlock(next)] : next)]
}

/** Native cases: one that runs on carries what it runs into, and the `default` (no tests) comes last. */
export function nativeCases(groups: readonly CaseGroup[]): Switch['cases'] {
  const cases: Switch['cases'] = []
  for (const group of groups.toReversed()) {
    const next = group.runsOn ? cloneIr(cases[0]?.body ?? []) : []
    cases.unshift({ tests: group.tests, body: inOneBody(group, next) })
  }

  return [...cases.filter((c) => c.tests.length > 0), ...cases.filter((c) => c.tests.length === 0)]
}

/** Whether a `break` leaves the `switch` before the end of a case. */
export const leftEarly = (s: Switch): boolean => s.cases.some((c) => breaksOut(c.body))

/**
 * For Kotlin, where a `switch` left early stands in a `do { … } while (false)`: a plain `continue` in it would only
 * leave that block, so it names its loop.
 */
export function withNamedContinue(s: StatementIR): StatementIR {
  if (!isLoop(s)) return s
  const label = s.label ?? 'pyreonLoop'
  let isNamed = false
  const list = (stmts: readonly StatementIR[], isInBlock: boolean): StatementIR[] =>
    stmts.map((c): StatementIR => {
      if (isLoop(c)) return c
      if (c.kind !== 'continue') return mapNestedStatementLists(c, (inner) => list(inner, isInBlock || (c.kind === 'switch' && leftEarly(c))))
      if (!isInBlock || c.label !== undefined) return c
      isNamed = true

      return { ...c, label }
    })
  const body = list(s.body, false)

  return isNamed ? { ...s, label, body } : s
}
