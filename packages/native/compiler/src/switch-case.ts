// What a `case` of a `switch` runs. Swift and Kotlin have no fall-through, and `when` of Kotlin has no `break`: so each case
// holds all that it runs, and `if (done) break; rest` is `if (!done) { rest }`.

import { runsPastEnd } from './statement-forms'
import { FUNCTIONS, someNode, type AnyNode } from './statement-tree'

const isBreak = (at: AnyNode): boolean => at.type === 'BreakStatement' && !at.label
/** These have a `break` of their own. */
const OWN_BREAKS = new Set(['CountLoop', 'DoWhileStatement', 'ForInStatement', 'ForOfStatement', 'ForStatement', 'SwitchStatement', 'WhileStatement', ...FUNCTIONS])
/** Is there a `break` in `root` that ends the case? */
const breaks = (root: AnyNode): boolean => someNode(root, isBreak, (at) => !OWN_BREAKS.has(at.type as string))

const declares = (at: AnyNode): boolean => /^(?:Variable|Function|Class)Declaration$/.test(at.type as string)
const listOf = (body: AnyNode | null | undefined): readonly AnyNode[] => (body == null ? [] : body.type === 'BlockStatement' ? (body.body as AnyNode[]) : [body])

/** The statements of a `case`. The braces around all of it go: Swift and Kotlin scope every case on their own. */
function caseStatements(part: AnyNode): readonly AnyNode[] {
  const own = (part.consequent as AnyNode[] | undefined) ?? []
  const isAll = own.filter((st) => !isBreak(st)).length === 1

  return own.flatMap((st) => (st.type === 'BlockStatement' && (isAll || !(st.body as AnyNode[]).some(declares)) ? (st.body as AnyNode[]) : [st]))
}

const blockOf = (at: AnyNode, body: readonly AnyNode[]): AnyNode => ({ ...at, type: 'BlockStatement', body })

/** `if (a) break; rest`: `rest` goes into the branch that does not break. Undefined when it would stand in both, and break again. */
function breakAsBranch(st: AnyNode, rest: readonly AnyNode[]): AnyNode | undefined {
  const branches = [listOf(st.consequent), listOf(st.alternate)]
  if (branches.every(runsPastEnd) && rest.some(breaks)) return undefined
  const [then, otherwise] = branches.map((branch) => {
    if (!runsPastEnd(branch) || rest.length === 0) return untilBreak(branch)

    // A name of the branch is none of `rest`.
    return untilBreak([...(branch.some(declares) ? [blockOf(st, branch)] : branch), ...rest])
  }) as [readonly AnyNode[], readonly AnyNode[]]
  if (then.length > 0 || otherwise.length === 0) return { ...st, consequent: blockOf(st, then), alternate: otherwise.length === 0 ? null : blockOf(st, otherwise) }

  return { ...st, test: { ...st.test, type: 'UnaryExpression', operator: '!', prefix: true, argument: { ...st.test, type: 'ParenthesizedExpression', expression: st.test } }, consequent: blockOf(st, otherwise), alternate: null }
}

/** `statements` without the `break` that ends their case, and what stands after it. Swift has the ones that stay, on Android the build stops. */
function untilBreak(statements: readonly AnyNode[]): readonly AnyNode[] {
  const at = statements.findIndex(breaks)
  const st = statements[at]
  if (st === undefined) return statements
  const before = statements.slice(0, at)
  if (isBreak(st)) return before
  const rest = statements.slice(at + 1)
  if (st.type === 'BlockStatement' && (rest.length === 0 || !runsPastEnd([st]))) return [...before, { ...st, body: untilBreak(st.body as AnyNode[]) }]
  const branch = st.type === 'IfStatement' ? breakAsBranch(st, rest) : undefined

  return branch === undefined ? [...before, st, ...untilBreak(rest)] : [...before, branch]
}

/** What runs from the case at `at` on. A native case ends where the next begins, so one that runs on has the statements of the next ones too. */
export function caseBody(cases: readonly AnyNode[], at: number): readonly AnyNode[] {
  const own = caseStatements(cases[at]!)
  if (at === cases.length - 1 || !runsPastEnd(own)) return untilBreak(own)
  const all: AnyNode[] = []
  for (const part of cases.slice(at)) {
    const statements = caseStatements(part)
    // Two cases can declare one name.
    all.push(...(statements.some(declares) ? [blockOf(part, statements)] : statements))
    if (!runsPastEnd(statements)) break
  }

  return untilBreak(all)
}
