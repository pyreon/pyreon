/**
 * A condition of several tests where one finds an optional present that the code after it reads:
 * `if (a !== undefined && b !== undefined) return a + b`.
 *
 * TypeScript narrows each of them. Natively one test binds what it found (`if let a`, `when (val a = …)`), so the first
 * test that narrows stands alone, and the others behind it:
 *
 *   if (A && B) T else E       ≡   if (A) { if (B) T else E } else E
 *   if (A || B) T else E       ≡   if (A) T else { if (B) T else E }
 *   if (A || B) T; R           ≡   if (A) T; if (B) T; R               (T leaves)
 *
 * The tests run in the order of the web, and of the two copies of a branch one runs. A long branch is not written twice:
 * the test stays whole there, and the value that is not bound is named.
 */

import { forEachChildExpr, forEachExpr } from './expr-walk'
import type { InferenceCtx } from './infer-type'
import { exits, narrowingFor, samePath, stmtExprs, type Narrowing } from './optional-narrowing'
import { unparenExpr, viewBlockExprs, type ViewBlock } from './render-slots'
import { cloneIr } from './source-location'
import type { ExprIR, StatementIR } from './types'

type Logical = Extract<ExprIR, { kind: 'logical' }>

/** What an emitter knows where the condition stands. */
export interface TestScope {
  readonly ctx: InferenceCtx
  readonly propsParamName: string | undefined
  /** Hears of a value that no test binds, because the branch would be written twice. */
  readonly unbound: (n: Narrowing) => void
}

/** `first && rest`, or `first || rest`. */
interface Apart {
  readonly isBoth: boolean
  readonly first: ExprIR
  readonly rest: ExprIR
  readonly narrowing: Narrowing
}

/** The most expressions that a branch written twice may have. */
const SHORT = 40

function isShort(exprs: readonly ExprIR[]): boolean {
  let count = 0
  for (const e of exprs) forEachExpr(e, () => count++)

  return count <= SHORT
}

/** Whether `e` reads `subject` as what a test found. `subject!` says itself that it is there. */
function readsFound(e: ExprIR, subject: ExprIR): boolean {
  const x = unparenExpr(e)
  if (x.kind === 'unary' && x.op === 'non-null' && samePath(x.argument, subject)) return false
  if (samePath(x, subject)) return true
  let isRead = x.kind === 'arrow' && stmtExprs(x.stmts ?? []).some((inside) => readsFound(inside, subject))
  forEachChildExpr(x, (child) => {
    isRead ||= readsFound(child, subject)
  })

  return isRead
}

/** `(a && b) && c` as `[a, b, c]`. */
function testsOf(e: ExprIR, op: Logical['op']): ExprIR[] {
  const x = unparenExpr(e)

  return x.kind === 'logical' && x.op === op ? [...testsOf(x.left, op), ...testsOf(x.right, op)] : [e]
}

const joined = (tests: readonly ExprIR[], op: Logical['op']): ExprIR => tests.reduce((left, right): ExprIR => ({ kind: 'logical', op, left, right }))

/**
 * `cond` with the test apart that narrows what is read where it holds (`&&`), or where it does not (`||`). Null for one
 * test, and when nothing that is narrowed is read.
 */
function apart(cond: ExprIR, whenTrue: readonly ExprIR[], whenFalse: readonly ExprIR[], { ctx, propsParamName }: TestScope): Apart | null {
  const x = unparenExpr(cond)
  if (x.kind !== 'logical' || x.op === '??') return null
  const { op } = x
  const isBoth = op === '&&'
  const tests = testsOf(x, op)
  const readers = isBoth ? whenTrue : whenFalse
  for (const [at, test] of tests.entries()) {
    const narrowing = narrowingFor(test, ctx, propsParamName)
    if (narrowing === null || narrowing.presentWhenTrue !== isBoth || !readers.some((e) => readsFound(e, narrowing.subject))) continue
    const cut = Math.max(at, 1)

    return { isBoth, first: joined(tests.slice(0, cut), op), rest: joined(tests.slice(cut), op), narrowing }
  }

  return null
}

type If = Extract<StatementIR, { kind: 'if' }>

/** The statements that `s` is with its first test apart, or null where it stays as it is. `rest`: the statements after it. */
export function ifsApart(s: StatementIR, rest: readonly StatementIR[], scope: TestScope): StatementIR[] | null {
  if (s.kind !== 'if') return null
  const { then, elseBody } = s
  const isGuard = elseBody === undefined && exits(then)
  const tests = apart(s.cond, stmtExprs(then), stmtExprs(elseBody ?? (isGuard ? rest : [])), scope)
  if (tests === null) return null
  const twice = tests.isBoth ? (elseBody ?? []) : then
  if (!isShort(stmtExprs(twice))) {
    scope.unbound(tests.narrowing)

    return null
  }
  const inner: If = { ...s, cond: tests.rest }
  if (tests.isBoth) return [{ ...s, cond: tests.first, then: [inner], ...(elseBody === undefined ? {} : { elseBody: cloneIr(elseBody) }) }]
  const first: If = { ...s, cond: tests.first, then: cloneIr(then) }

  return isGuard ? [first, inner] : [{ ...first, elseBody: [inner] }]
}

/** `ifsApart` for a view: `if (!user() || !team()) return <Empty />`. */
export function viewApart(b: Extract<ViewBlock, { kind: 'if' }>, scope: TestScope): ViewBlock | null {
  const tests = apart(b.cond, viewBlockExprs(b.then), viewBlockExprs(b.otherwise), scope)
  if (tests === null) return null
  const twice = tests.isBoth ? b.otherwise : b.then
  if (!isShort(viewBlockExprs(twice))) {
    scope.unbound(tests.narrowing)

    return null
  }
  const inner: ViewBlock = { ...b, cond: tests.rest }

  return tests.isBoth ? { ...b, cond: tests.first, then: inner, otherwise: cloneIr(b.otherwise) } : { ...b, cond: tests.first, then: cloneIr(b.then), otherwise: inner }
}

/** `a && b && view` as `a && (b && view)`, where `view` reads what a test found. */
export function shownApart(e: Logical, scope: TestScope): Logical | null {
  const tests = e.op === '&&' ? apart(e.left, [e.right], [], scope) : null

  return tests?.isBoth === true ? { ...e, left: tests.first, right: { ...e, left: tests.rest, right: e.right } } : null
}
