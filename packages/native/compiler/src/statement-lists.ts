import type { StatementIR } from './types'

/** Visit every statement in `list`, descending into nested statement lists (not into expressions or closures). */
export function forEachNestedStatement(list: readonly StatementIR[], visit: (st: StatementIR) => void): void {
  for (const st of list) {
    visit(st)
    mapNestedStatementLists(st, (inner) => {
      forEachNestedStatement(inner, visit)
      return inner
    })
  }
}

/** `st` with each of its nested statement lists replaced by `f(list)` (the statement itself is otherwise unchanged). */
export function mapNestedStatementLists(st: StatementIR, f: (list: StatementIR[]) => StatementIR[]): StatementIR {
  switch (st.kind) {
    case 'if':
      return { ...st, then: f(st.then), ...(st.elseBody !== undefined ? { elseBody: f(st.elseBody) } : {}) }
    case 'while':
    case 'do-while':
    case 'for-of':
    case 'for-range':
      return { ...st, body: f(st.body) }
    case 'switch':
      return { ...st, cases: st.cases.map((c) => ({ ...c, body: f(c.body) })) }
    case 'try':
      return {
        ...st,
        body: f(st.body),
        ...(st.catchBody !== undefined ? { catchBody: f(st.catchBody) } : {}),
        ...(st.finallyBody !== undefined ? { finallyBody: f(st.finallyBody) } : {}),
      }
    default:
      return st
  }
}
