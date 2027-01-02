// The body of an async function as Swift writes it: a plain function that starts a task where it first waits
// (async-start.ts), so that what stands before that runs at the call, as on the web and in Kotlin.

import { type AsyncBlock, isAsyncBlock } from './async-function'
import { startedAtCall, type StartScope, withPlainFinally } from './async-start'
import { madeIdentifier } from './binding'
import { withoutLastReturn, withoutReturnedValues } from './callback-body'
import { returnsAwaited, warnOfNoWait } from './emit-promise'
import {
  asyncBlock,
  awaitedType,
  isNoValue,
  isPromiseType,
  nativeError,
  NO_VALUE,
  promiseArrow,
  runtimeCall,
  settledType,
  staticFunction,
} from './promise-lowering'
import { mapNestedStatementLists } from './statement-lists'
import type { ExprIR, IdentifierIR, StatementIR, TypeIR } from './types'

type Arrow = Extract<ExprIR, { kind: 'arrow' }>

export interface AsyncBodyBackend {
  infer: (e: ExprIR) => TypeIR
  isNativeCall: (e: ExprIR) => boolean
  answersLater: (e: ExprIR) => boolean
  hasFinished: (e: ExprIR) => boolean
  isVariable: (e: IdentifierIR) => boolean
  throws: (stmts: readonly StatementIR[]) => boolean
  /** `f` with the locals of `stmts` typed, and `params`. */
  typed: <T>(stmts: readonly StatementIR[], params: readonly { name: string; type: TypeIR }[], f: () => T) => T
  warn: (message: string) => void
}

/** Prints an error that nobody waits for. */
const UNHEARD = 'pyreonUnheard'
const ERROR = '__pyError'

const lateWarning = (what: string): string =>
  `On iOS ${what} runs a moment after its async function is called, on the web and on Android at the call: a statement after the call runs first. Put what it reads into a \`const\` before it.`

type Params = readonly { name: string; type: TypeIR }[]
type Ends = Pick<StartScope, 'wait' | 'end'>

const start = (stmts: StatementIR[], params: Params, b: AsyncBodyBackend, { wait, end }: Ends): StatementIR[] | undefined =>
  startedAtCall(stmts, params.map((p) => p.name), {
    infer: b.infer,
    isPromise: (e) => awaitedType(b.infer(e)) !== undefined,
    isNativeCall: b.isNativeCall,
    answersLater: b.answersLater,
    isVariable: b.isVariable,
    throws: b.throws,
    wait,
    end,
    unwaited: (e) => warnOfNoWait(e, b),
    late: (what) => b.warn(lateWarning(what)),
  })

/** `now`, whose errors go to `caught`: the function itself does not throw. */
const guarded = (now: StatementIR[], b: AsyncBodyBackend, caught: StatementIR): StatementIR[] =>
  b.throws(now) ? [{ kind: 'try', body: now, catchParam: ERROR, catchBody: [caught] }] : now

/** The body of an async function that nobody waits for; `undefined` where all of it is the task. */
export function effectBody(body: readonly StatementIR[], params: Params, b: AsyncBodyBackend): StatementIR[] | undefined {
  const leaves: StatementIR = { kind: 'return' }
  const wait = (rest: StatementIR[]): StatementIR[] => [...(rest.length === 0 ? [] : [{ kind: 'expr', expr: asyncBlock(rest, NO_VALUE, true) } as StatementIR]), leaves]
  const end = (value: ExprIR | undefined): StatementIR[] => [...(value === undefined ? [] : [{ kind: 'expr', expr: value } as StatementIR]), leaves]
  const given = withoutReturnedValues(body)
  const plain = withPlainFinally(given, b.throws)
  const stmts = withoutLastReturn(plain)
  const now = b.typed(stmts, params, () => start(stmts, params, b, { wait, end })) ?? (plain === given ? undefined : wait(stmts))

  return now && guarded(withoutLastReturn(now), b, { kind: 'expr', expr: runtimeCall(UNHEARD, madeIdentifier(ERROR)) })
}

/** The statements of a function that gives the promise of `block`. */
export function promiseBody(block: AsyncBlock, params: Params, b: AsyncBodyBackend): StatementIR[] {
  return b.typed(block.callee.stmts, params, () => {
    const value = settledType(b.infer(block))
    const stmts = withPlainFinally(returnsAwaited(block.callee.stmts, b), b.throws)
    const gives = (expr: ExprIR): StatementIR => ({ kind: 'return', expr })
    const isThatPromise = (t: TypeIR): boolean => isPromiseType(t) && (isNoValue(value) ? isNoValue(settledType(t)) : JSON.stringify(settledType(t)) === JSON.stringify(value))
    const wait = (rest: StatementIR[]): StatementIR[] => {
      const only = rest.length === 1 ? rest[0]! : undefined
      const awaited = only?.kind === 'return' || (only?.kind === 'expr' && isNoValue(value)) ? only.expr : undefined

      return [gives(awaited?.kind === 'await' && isThatPromise(b.infer(awaited.expr)) ? awaited.expr : asyncBlock(rest, value, true))]
    }
    const end = (given: ExprIR | undefined): StatementIR[] => {
      if (given === undefined) return [gives(staticFunction('resolve'))]
      if (isNoValue(value)) return [{ kind: 'expr', expr: given }, gives(staticFunction('resolve'))]

      return [gives(asyncBlock([gives(given)], value, true))]
    }
    const now = start(stmts, params, b, { wait, end }) ?? wait(stmts)

    return guarded(rejecting(withoutFirst(now)), b, gives(staticFunction('reject', madeIdentifier(ERROR))))
  })
}

/** `throw new Error(m)` before the function waits: it gives a promise with that error. */
const rejecting = (list: readonly StatementIR[]): StatementIR[] =>
  list.map((st): StatementIR => {
    if (st.kind === 'throw') return { kind: 'return', expr: staticFunction('reject', st.rethrow === undefined ? nativeError(st) : madeIdentifier(st.rethrow)) }

    // What a `try` with a `catch` throws is that `catch`'s.
    return st.kind === 'try' ? st : mapNestedStatementLists(st, rejecting)
  })

/** `const p = f(); return p` as `return f()`. */
const withoutFirst = (list: StatementIR[]): StatementIR[] => {
  const [made, last] = list.slice(-2)
  if (made?.kind !== 'let' || last?.kind !== 'return' || last.expr?.kind !== 'identifier' || last.expr.name !== made.name) return list

  return [...list.slice(0, -2), { kind: 'return', expr: made.expr }]
}

/** The body of a function that only gives the promise of an async block: `undefined` for any other. */
export const promiseOfBody = (body: readonly StatementIR[]): AsyncBlock | undefined => {
  const only = body.length === 1 ? body[0]! : undefined

  return only?.kind === 'return' && isAsyncBlock(only.expr) && only.expr.callee.started !== true ? only.expr : undefined
}

/** An async arrow as a plain one that gives its promise. */
export function startedArrow(arrow: Arrow, b: AsyncBodyBackend): Arrow {
  const plain = promiseArrow(arrow)
  const params = arrow.params.map((name, i) => ({ name, type: arrow.paramTypes?.[i] ?? { kind: 'unknown' as const } }))
  const stmts = promiseBody(plain.body as AsyncBlock, params, b)
  const only = stmts.length === 1 ? stmts[0]! : undefined

  return only?.kind === 'return' && only.expr !== undefined ? { ...plain, body: only.expr } : { ...plain, body: { kind: 'literal', value: '' }, stmts }
}
