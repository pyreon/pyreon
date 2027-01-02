// What an async function does before its first `await`, it does at the call, as on the web:
//
//   const submit = async () => { sending.set(true); await api.send(draft()) }
//   submit(); draft.set('')          // sends the draft
//
// Kotlin starts a coroutine that way. A Swift `Task` starts later, so for iOS the function is cut at its first `await`:
// what stands before it, and everything the awaited call reads, runs in the plain function, and the rest is the task.

import { isAsyncBlock } from './async-function'
import { bindingOf, boundIdentifier, madeIdentifier } from './binding'
import { type InferenceCtx, inferType } from './infer-type'
import { asyncBlock, awaitedChoice, isNothing, NO_VALUE } from './promise-lowering'
import { isPluginExprReadLater } from './registry-lookup'
import { unparenExpr } from './render-slots'
import { isStreamedBody, isUrlPart } from './request-headers'
import { cloneIr, withFactsOf } from './source-location'
import { mapNestedStatementLists } from './statement-lists'
import { breaksSwitch, childStatementLists, containsAwait } from './throw-lowering'
import type { ExprIR, IdentifierIR, StatementIR, TypeIR } from './types'

export interface StartScope {
  infer: (e: ExprIR) => TypeIR
  /** A promise of the app: the call that makes it runs now. */
  isPromise: (e: ExprIR) => boolean
  /** A call of a package or a service. */
  isNativeCall: (e: ExprIR) => boolean
  /** A call that may be answered later only: it runs in the task, with what its arguments are now. */
  answersLater: (e: ExprIR) => boolean
  /** Whether a name from outside the function may have another value when the task runs: all but what is known to stay. */
  isVariable: (e: IdentifierIR) => boolean
  /** Whether `stmts` can throw. */
  throws: (stmts: readonly StatementIR[]) => boolean
  /** What stands where the function starts to wait: `rest` runs in the task. */
  wait: (rest: StatementIR[]) => StatementIR[]
  /** What stands where the function ends before it waited, with what it gives. */
  end: (value: ExprIR | undefined) => StatementIR[]
  /** Say of a native call that nothing waits for it, where that is so. */
  unwaited: (e: ExprIR) => void
  /** Say that a part of the function starts later than on the web. */
  late: (what: string) => void
}

/** What stands after the list being cut. */
interface After {
  wait: (rest: StatementIR[]) => StatementIR[]
  /** A `return` was reached. */
  leave: (value: ExprIR | undefined) => StatementIR[]
  /** A `break` or `continue` of a loop or `switch` around the list was reached. */
  skip: (st: Skip) => StatementIR[]
}

type Try = Extract<StatementIR, { kind: 'try' }>
type Loop = Extract<StatementIR, { kind: 'for-of' | 'while' | 'do-while' | 'for-range' }>
type Skip = Extract<StatementIR, { kind: 'break' | 'continue' }>
type Declare = Extract<StatementIR, { kind: 'declare' }>

/** Cuts the body of one async function at its first `await`, on every way through it. */
class StartCut {
  private count = 0
  /** The variables that have no value yet on the way being cut (`let text: string`). A task cannot take one with it. */
  private unset: ReadonlyMap<string, Declare> = new Map()
  private readonly scope: StartScope

  /** `own`: the parameters and variables of the function that stand where the cut is, which nobody else changes; but a closure of it can (`shared`). */
  constructor(
    scope: StartScope,
    private own: ReadonlySet<string>,
    shared: ReadonlySet<string>,
  ) {
    this.scope = { ...scope, isVariable: (e) => (this.own.has(e.name) ? shared.has(e.name) : scope.isVariable(e)) }
  }

  private fresh(name: string): string {
    return `__${name}${++this.count}`
  }

  /** What a task with `rest` declares itself. */
  declared(rest: readonly StatementIR[]): StatementIR[] {
    const names = namesIn(rest)

    return [...this.unset.values()].filter((d) => names.has(d.name)).map((d) => cloneIr(d))
  }

  /** `list`, then nothing: its end is the end of what it stands in. */
  cut(list: readonly StatementIR[], after: After, item?: string): StatementIR[] {
    const before = [this.unset, this.own] as const
    this.own = new Set([...this.own, ...(item === undefined ? [] : [item]), ...list.flatMap((st) => (st.kind === 'let' || st.kind === 'declare' ? [st.name] : []))])
    const out = this.cutList(list, after)
    ;[this.unset, this.own] = before

    return out.filter((st) => st.kind !== 'declare' || isUsedNow(out, st.name))
  }

  /** `code` ran on the way being cut. */
  private ran(code: unknown): void {
    if (this.unset.size > 0) this.unset = new Map([...this.unset].filter(([name]) => !assigns(code, name)))
  }

  private cutList(list: readonly StatementIR[], after: After): StatementIR[] {
    const out: StatementIR[] = []
    for (const [i, st] of list.entries()) {
      if (i > 0) this.ran(list[i - 1])
      if (st.kind === 'declare') this.unset = new Map([...this.unset, [st.name, st]])
      const rest = list.slice(i + 1)
      if (!containsAwait(st)) {
        out.push(...this.leaving(st, after))
        if (isLeft([st])) return out
        continue
      }
      const step = this.waiting(st, rest, after)
      out.push(...step.now)
      if (step.isEnd || isLeft(step.now)) return out
    }

    return out
  }

  /** A statement that waits nowhere, with what else happens where it leaves. */
  private leaving(st: StatementIR, after: After): StatementIR[] {
    if (st.kind === 'return') return after.leave(st.expr)
    if (st.kind === 'break' || st.kind === 'continue') return after.skip(st)
    const inside: After = isLoop(st) ? inLoop(after) : st.kind === 'switch' ? inSwitch(after) : after

    return [mapNestedStatementLists(st, (list) => list.flatMap((s) => this.leaving(s, inside)))]
  }

  private waiting(given: StatementIR, rest: readonly StatementIR[], after: After): { now: StatementIR[]; isEnd: boolean } {
    const st = asBranches(readFirst(given), this.scope.isPromise)
    /** `now` runs at the call and ends the function, or goes on with the statements after `st`. */
    const goesOn = (now: StatementIR[]) => ({ now, isEnd: false })
    const ends = (now: StatementIR[]) => ({ now, isEnd: true })
    const beforeRest: After = { ...after, wait: (r) => after.wait(followed(r, rest)) }
    const head = headOf(st)
    if (head !== undefined && containsAwait(head)) {
      const called = this.calledNow(st)
      if (called !== undefined) {
        this.scope.unwaited(called)

        return ends([{ kind: 'expr', expr: called }, ...after.wait([...rest])])
      }
      const first = this.beforeFirstAwait(st)

      return ends([...first.now, ...after.wait([first.now.length === 0 ? given : first.st, ...rest])])
    }
    if (st.kind === 'if') {
      const taken = namesIn(rest)

      return goesOn([{ ...st, then: this.cut(renamed(st.then, taken), beforeRest), ...(st.elseBody === undefined ? {} : { elseBody: this.cut(renamed(st.elseBody, taken), beforeRest) }) }])
    }
    if (st.kind === 'switch' && !st.cases.some((c) => breaksSwitch(c.body) && skipsRounds(c.body, 'continue'))) {
      const inCase: After = { ...inSwitch(after), wait: (r) => after.wait(breaksSwitch(r) ? [once(r), ...rest] : followed(r, rest)) }

      return goesOn([{ ...st, cases: st.cases.map((c) => ({ ...c, body: this.cut(renamed(c.body, namesIn(rest)), inCase) })) }])
    }
    if (st.kind === 'try') return goesOn(this.cutTry(st, rest, after))
    if (this.doesSomething(st)) {
      const loop = isLoop(st) ? this.cutLoop(st, rest, after) : undefined
      if (loop !== undefined) return goesOn(loop)
      this.scope.late(st.kind === 'switch' ? 'the `switch` that waits' : 'the loop that waits')
    }

    return ends(after.wait([given, ...rest]))
  }

  /** `f()` of `await f()` as a statement, where the platform does all of `f` at the call: there is nothing to wait for. */
  private calledNow(st: StatementIR): ExprIR | undefined {
    let e = st.kind === 'expr' ? st.expr : undefined
    while (e?.kind === 'paren' || e?.kind === 'await') e = e.kind === 'await' ? e.expr : e.inner

    return e !== undefined && !containsAwait(e) && this.scope.isNativeCall(e) && !this.scope.answersLater(e) ? e : undefined
  }

  /** `try { … }`: what its block does before it waits stands in the same `try`, where that can throw. */
  private cutTry(st: Try, rest: readonly StatementIR[], after: After): StatementIR[] {
    const closing = st.finallyBody ?? []
    const inTry = (started: StatementIR[]): StatementIR => ({ ...st, body: started })
    const leave = (value: ExprIR | undefined): StatementIR[] => {
      if (closing.length === 0) return after.leave(value)
      const result = value === undefined || !isRead(value, this.scope) ? undefined : this.fresh('result')

      return this.cut([...(result === undefined ? [] : [{ kind: 'let', name: result, expr: value } as StatementIR]), ...closing, { kind: 'return', ...(value === undefined ? {} : { expr: result === undefined ? value : madeIdentifier(result) }) }], after)
    }
    const skip = (s: Skip): StatementIR[] => this.cut([...closing, s], after)
    const block = this.cut(renamed(st.body, namesIn([st.catchBody, closing, rest])), { wait: (r) => after.wait(followed([inTry(r)], rest)), leave, skip })
    this.ran([st.body, st.catchBody])
    // What follows a block that ended without waiting, or a `catch` that did.
    const next = this.cut(closing, { ...after, wait: (r) => after.wait(followed(r, rest)) })
    if (!this.scope.throws(block)) return followed(block, next)
    const error = st.catchParam ?? this.fresh('error')
    const escapes = (of: string): StatementIR[] => [...closing, { kind: 'throw', rethrow: of }]
    const handling = st.catchBody ?? escapes(error)
    const inCatch: After = {
      wait: (r) => after.wait(followed(closing.length === 0 || st.catchBody === undefined ? r : [{ kind: 'try', body: r, finallyBody: closing }], rest)),
      leave,
      skip,
    }
    const handled = this.cut(renamed(handling, namesIn([closing, rest])), inCatch, error)
    const second = this.fresh('error')
    const escapesToo = st.catchBody !== undefined && closing.length > 0 && this.scope.throws(handled)
    const catchBody: StatementIR[] = escapesToo ? [{ kind: 'try', body: handled, catchParam: second, catchBody: escapes(second) }] : handled

    return followed([{ kind: 'try', body: block, catchParam: error, catchBody }], next)
  }

  /** A loop that runs at the call up to the round that waits; that round and those after it are the task. */
  private cutLoop(st: Loop, rest: readonly StatementIR[], after: After): StatementIR[] | undefined {
    if (st.kind !== 'do-while' && containsAwait(st.kind === 'while' ? st.cond : st.kind === 'for-of' ? st.iterable : [st.from, st.to])) {
      if (st.kind !== 'while') return undefined
      const leaves: StatementIR = { kind: 'if', cond: not({ kind: 'paren', inner: st.cond }), then: [{ kind: 'break' }] }

      return this.cutLoop({ ...st, cond: { kind: 'literal', value: true }, body: [leaves, ...st.body] }, rest, after)
    }
    if (skipsRounds(st.body, 'label') || (st.kind === 'for-of' && this.scope.infer(st.iterable).kind !== 'array')) return undefined
    const taken = namesIn(rest)
    /** The loop with `body` for its rounds, after `next` has gone on from the round that waits. */
    const cutRounds = (loop: Loop, next: Loop): Loop => {
      const wait = (r: StatementIR[]): StatementIR[] => after.wait(followed(this.thenRounds(r, next), rest))

      return { ...loop, body: this.cut(renamed(loop.body, taken), { ...inLoop(after), wait }, 'item' in loop ? loop.item : undefined) }
    }
    if (st.kind === 'while') return [cutRounds(st, st)]
    if (st.kind === 'do-while') return [cutRounds(st, { kind: 'while', cond: st.cond, body: st.body })]
    const now: StatementIR[] = []
    /** `e`, evaluated once for both halves of the loop. */
    const kept = (e: ExprIR, name: string): ExprIR => {
      if (e.kind === 'literal' || (e.kind === 'identifier' && !this.scope.isVariable(e))) return e
      const local = this.fresh(name)
      now.push({ kind: 'let', name: local, expr: e })

      return madeIdentifier(local)
    }
    if (st.kind === 'for-range') {
      const loop = { ...st, to: kept(st.to, 'to') }
      const second: ExprIR = { kind: 'binary', op: st.down === true ? '-' : '+', left: boundIdentifier(st.item, { kind: 'local', written: st.item }), right: st.step ?? { kind: 'literal', value: 1 } }

      return [...now, cutRounds(loop, { ...loop, from: second })]
    }
    const iterable = kept(st.iterable, 'items')
    const from = (at: ExprIR): Loop => ({ ...st, iterable: { kind: 'call', callee: { kind: 'member', object: iterable, property: 'slice' }, args: [at] } })
    // The first round waits on every way through it, or the rounds are counted.
    if (st.body.some((s) => containsAwait(headOf(s)))) return [...now, cutRounds({ ...st, iterable }, from({ kind: 'literal', value: 1 }))]
    const round = this.fresh('round')
    const counted: StatementIR = { kind: 'assign', target: madeIdentifier(round), op: '+=', value: { kind: 'literal', value: 1 } }

    return [...now, { kind: 'let', name: round, expr: { kind: 'literal', value: 0 }, mutable: true }, cutRounds({ ...st, iterable, body: [counted, ...st.body] }, from(madeIdentifier(round)))]
  }

  /** What is left of a round, then the rounds of `next`. */
  private thenRounds(left: StatementIR[], next: Loop): StatementIR[] {
    if (!skipsRounds(left)) return followed(left, [next])
    if (!skipsRounds(left, 'break')) return [once(left), next]
    const isOver = this.fresh('isOver')
    const over: StatementIR = { kind: 'assign', target: madeIdentifier(isOver), op: '=', value: { kind: 'literal', value: true } }
    const marked = (list: StatementIR[]): StatementIR[] =>
      list.flatMap((s) => (s.kind === 'break' ? [over, s] : isLoop(s) || s.kind === 'switch' ? [s] : [mapNestedStatementLists(s, marked)]))

    return [
      { kind: 'let', name: isOver, expr: { kind: 'literal', value: false }, mutable: true },
      once(marked(left)),
      { kind: 'if', cond: not(madeIdentifier(isOver)), then: [next] },
    ]
  }

  /** `st` with what it evaluates before its first `await` done in `now`. */
  private beforeFirstAwait(st: StatementIR): { now: StatementIR[]; st: StatementIR } {
    const now: StatementIR[] = []
    let isFound = false
    const taken = (e: ExprIR, name: string): ExprIR => {
      const local = this.fresh(name)
      now.push({ kind: 'let', name: local, expr: e })

      return madeIdentifier(local)
    }
    /** `e` with the value it has now. A read is copied, a call is made, the rest of the expression stays where its type is known. */
    const keep = (e: ExprIR): ExprIR => {
      if (!isRead(e, this.scope)) return e
      if (isOneRead(e, this.scope) || chosenParts(e).some((part) => isRead(part, this.scope))) return taken(e, 'sent')

      return mapChildren(e, keep)
    }
    const start = (e: ExprIR): ExprIR => {
      if (e.kind === 'paren') return { ...e, inner: start(e.inner) }
      if (e.kind === 'identifier') return e
      if (this.scope.isPromise(e)) return taken(e, 'first')
      if ((e.kind === 'ext-expr' || e.kind === 'call') && this.scope.answersLater(e)) return { ...e, args: e.args.map(keep) }

      this.scope.unwaited(e)

      return isRead(e, this.scope) ? taken(e, 'first') : e
    }
    const visit = (e: ExprIR): ExprIR => {
      if (isFound || e.kind === 'arrow') return e
      if (!containsAwait(e)) return keep(e)
      if (e.kind === 'await') {
        const choice = awaitedChoice(e.expr, this.scope.isPromise)
        if (choice !== undefined) return visit(choice)
        const operand = containsAwait(e.expr) ? visit(e.expr) : start(e.expr)
        isFound = true

        return { ...e, expr: operand }
      }
      const either = eitherPromise(e, this.scope)
      if (either !== undefined) return visit(either)
      const [test, branches] = e.kind === 'ternary' ? [e.cond, [e.then, e.otherwise]] : e.kind === 'logical' ? [e.left, [e.right]] : [undefined, []]
      if (test === undefined || containsAwait(test)) return mapChildren(e, visit)
      // The part that waits may not run at all, so nothing of it can be done now.
      isFound = true
      if (branches.some((b) => isRead(b, this.scope))) this.scope.late('the part of a condition that waits')
      const value = keep(test)

      return e.kind === 'ternary' ? { ...e, cond: value } : { ...(e as Extract<ExprIR, { kind: 'logical' }>), left: value }
    }

    return { st: withHead(st, visit), now }
  }

  /** Whether `st` does or reads something before it first waits. A native call with fixed arguments may start later. */
  private doesSomething(st: StatementIR): boolean {
    const head = headOf(st)
    if (head !== undefined && isRead(head, this.scope)) return true
    // What it declares goes into the task with it: `n` of `for (const n of [1, 2])`.
    const inside = ownNames(st)
    const scope: StartScope = { ...this.scope, isVariable: (e) => !inside.has(e.name) && this.scope.isVariable(e) }
    let isWaiting = false
    const walk = (n: unknown): boolean => {
      if (isWaiting || n === null || typeof n !== 'object') return false
      if (Array.isArray(n)) return n.some(walk)
      const e = n as ExprIR | StatementIR
      if (e.kind === 'arrow') return false
      if (e.kind === 'assign') return true
      if (e.kind === 'await') {
        const found = !this.scope.answersLater(e.expr) ? isRead(e.expr, scope) : (e.expr as { args?: ExprIR[] }).args?.some((a) => isRead(a, scope)) === true
        isWaiting = true

        return found
      }
      if ('kind' in e && isOneRead(e as ExprIR, scope)) return true

      return Object.values(e).some(walk)
    }

    return walk(st)
  }
}

/** The body of an async function as the body of a plain one that starts it; `undefined` where it does nothing before it waits. */
export function startedAtCall(body: readonly StatementIR[], params: readonly string[], scope: StartScope): StatementIR[] | undefined {
  let isWhole = false
  const start = new StartCut(scope, new Set(params), namesIn(closuresIn(body)))
  const wait = (rest: StatementIR[]): StatementIR[] => {
    isWhole = rest.length === body.length && rest.every((st, i) => st === body[i])

    return scope.wait([...start.declared(rest), ...rest])
  }
  const now = start.cut(body, { wait, leave: scope.end, skip: (st) => [st] })
  if (isWhole) return undefined

  return isLeft(now) ? now : [...now, ...scope.end(undefined)]
}

/** The loop itself takes the `break` and `continue` of its rounds; one with a label may leave a loop around it. */
const inLoop = (after: After): After => ({ ...after, skip: (st) => (st.label === undefined ? [st] : after.skip(st)) })
/** A `switch` takes the `break` of its cases. */
const inSwitch = (after: After): After => ({ ...after, skip: (st) => (st.kind === 'break' && st.label === undefined ? [st] : after.skip(st)) })

const not = (argument: ExprIR): ExprIR => ({ kind: 'unary', op: '!', argument })

/** `x += await f()` as `x = x + (await f())`: what `x` is when the statement starts counts, as on the web. Swift reads it last. */
export function readFirst(st: StatementIR): StatementIR {
  if (st.kind !== 'assign' || st.op.length !== 2 || !'+-*/%'.includes(st.op[0]!) || !containsAwait(st.value) || !isPath(st.target)) return st
  const value: ExprIR = { kind: 'binary', op: st.op[0] as '+', left: st.target, right: { kind: 'paren', inner: st.value } }

  return withFactsOf(st, { ...st, op: '=', value })
}

/** `a` and `a.b`: a second read of it does nothing else. */
const isPath = (e: ExprIR): boolean => e.kind === 'identifier' || (e.kind === 'member' && isPath(e.object))

/** Whether a side of the choice `e` is a call, or a write: natively it may give nothing, which is no side of a `&&`. */
const choosesCall = (e: ExprIR): boolean => {
  const x = unparenExpr(e)

  return x.kind === 'ternary' ? choosesCall(x.then) || choosesCall(x.otherwise) : x.kind === 'logical' ? x.op !== '??' && choosesCall(x.right) : x.kind === 'call' || x.kind === 'update'
}

/**
 * A choice that does something on one side, as a statement whose value nobody reads: `c && await f()`, `c ? f() : g()`,
 * `await (c && f())`.
 */
export function asBranches(st: StatementIR, isPromise: StartScope['isPromise']): StatementIR {
  if (st.kind !== 'expr') return st
  const given = unparenExpr(st.expr)
  const choice = awaitedChoice(given.kind === 'await' ? given.expr : given, isPromise)
  if (choice === undefined && !containsAwait(given) && !((given.kind === 'logical' || given.kind === 'ternary') && choosesCall(given))) return st
  const e = given.kind === 'await' && choice !== undefined ? unparenExpr(choice) : given
  const run = (expr: ExprIR): StatementIR[] => (expr.kind === 'literal' || (expr.kind === 'identifier' && expr.name === 'undefined') ? [] : [{ kind: 'expr', expr }])
  if (e.kind === 'ternary') return { kind: 'if', cond: e.cond, then: run(e.then), elseBody: run(e.otherwise) }
  if (e.kind !== 'logical') return st
  // `known ?? f()`: the task asks, and nobody waits for it.
  if (e.op === '??') return choice === undefined || containsAwait(st) ? st : { kind: 'expr', expr: asyncBlock([{ kind: 'expr', expr: choice }], NO_VALUE) }
  const cond = e.op === '&&' ? e.left : not({ kind: 'paren', inner: e.left })

  return { kind: 'if', cond, then: run(e.right) }
}

/** `() => ready && f()` with that choice as a statement, where nobody reads what the function gives. */
export function bodyInBranches(fn: ExprIR, isPromise: StartScope['isPromise']): ExprIR {
  if (fn.kind !== 'arrow' || fn.stmts !== undefined) return fn
  const given: StatementIR = { kind: 'expr', expr: fn.body }
  const branches = asBranches(given, isPromise)

  return branches === given ? fn : { ...fn, body: { kind: 'literal', value: '' }, stmts: [branches] }
}

/** `const go = () => ready() && save()`, where `save` gives nothing: `go` gives nothing either, and its body is that statement. */
export function withoutNothing<F extends { body: StatementIR[]; returnType: TypeIR; async?: true | boolean | undefined }>(fn: F, infer: StartScope['infer']): F {
  const only = fn.body.length === 1 ? fn.body[0]! : undefined
  if (fn.async === true || fn.returnType.kind !== 'unknown' || only?.kind !== 'return' || only.expr === undefined) return fn
  const { kind } = unparenExpr(only.expr)
  const given = kind === 'logical' || kind === 'ternary' ? infer(only.expr) : undefined

  return given?.kind === 'unknown' && given.isVoid === true ? { ...fn, body: [{ kind: 'expr', expr: only.expr }] } : fn
}

/**
 * `c ? await p : v` as `await (c ? p : Promise.resolve(v))`, so that `p` starts now; `c && (await p)` of two booleans too.
 * Only where both sides have one type, or the promise may give nothing and `v` is a value of it.
 */
function eitherPromise(given: ExprIR, scope: StartScope): ExprIR | undefined {
  const e = given.kind === 'logical' ? eitherBoolean(given, scope) : given
  if (e?.kind !== 'ternary' || containsAwait(e.cond)) return undefined
  const sides = [unparenExpr(e.then), unparenExpr(e.otherwise)]
  const waits = sides.find((side) => side.kind === 'await')
  if (waits === undefined) return undefined
  const value = scope.infer(waits)
  const same = (t: TypeIR): boolean => JSON.stringify(t) === JSON.stringify(value) || (value.kind === 'union' && value.branches.some((b) => JSON.stringify(b) === JSON.stringify(t)))
  const [then, otherwise] = sides.map((side): ExprIR | undefined => {
    const type = scope.infer(side)
    if (side.kind === 'await') return !containsAwait(side.expr) && scope.isPromise(side.expr) && JSON.stringify(type) === JSON.stringify(value) ? side.expr : undefined
    if (isNothing(side)) return side

    return containsAwait(side) || !same(type) ? undefined : asyncBlock([{ kind: 'return', expr: side }], value)
  })

  return then && otherwise && { kind: 'await', expr: { ...e, then, otherwise } }
}

/** `a && b` as `a ? b : false`, and `a || b` as `a ? true : b`. */
function eitherBoolean(e: Extract<ExprIR, { kind: 'logical' }>, { infer }: StartScope): ExprIR | undefined {
  if (e.op === '??' || infer(e.left).kind !== 'boolean' || infer(e.right).kind !== 'boolean') return undefined
  const left: ExprIR = { kind: 'literal', value: e.op === '||' }

  return { kind: 'ternary', cond: e.left, ...(e.op === '&&' ? { then: e.right, otherwise: left } : { then: left, otherwise: e.right }) }
}

/**
 * `finally { await f() }` for iOS, whose `defer` can neither wait nor throw: the closing statements stand on each way out
 * of the `try`. `isLeaving` keeps an error of the closing statements themselves away from the `catch`.
 */
export function withPlainFinally(stmts: StatementIR[], throws: StartScope['throws']): StatementIR[] {
  let count = 0
  const rewrite = (list: readonly StatementIR[]): StatementIR[] =>
    list.flatMap((given): StatementIR[] => {
      const st = mapNestedStatementLists(given, rewrite)
      if (st.kind !== 'try' || st.finallyBody === undefined || !(containsAwait(st.finallyBody) || throws(st.finallyBody))) return [st]
      const closing = st.finallyBody
      const n = ++count
      const isLeaving = madeIdentifier(`__pyIsLeaving${n}`)
      const leaving: StatementIR = { kind: 'assign', target: isLeaving, op: '=', value: { kind: 'literal', value: true } }
      let hasExit = false
      const closed = (body: readonly StatementIR[], isInLoop = false): StatementIR[] =>
        body.flatMap((s): StatementIR[] => {
          const leaves = s.kind === 'return' || ((s.kind === 'break' || s.kind === 'continue') && (!isInLoop || s.label !== undefined))
          if (!leaves) return [mapNestedStatementLists(s, (l) => closed(l, isInLoop || isLoop(s)))]
          hasExit = true
          if (s.kind !== 'return' || s.expr === undefined) return [leaving, ...closing, s]
          const result = `__pyLeft${n}`

          return [{ kind: 'let', name: result, expr: s.expr }, leaving, ...closing, { kind: 'return', expr: madeIdentifier(result) }]
        })
      const error = st.catchParam ?? `__pyFailed${n}`
      const body = closed(st.body)
      const caught = st.catchBody === undefined ? undefined : closed(st.catchBody)
      const own = (of: string): StatementIR[] => (hasExit ? [{ kind: 'if', cond: isLeaving, then: [{ kind: 'throw', rethrow: of }] }] : [])
      const escapes = (of: string): StatementIR[] => [...own(of), ...closing, { kind: 'throw', rethrow: of }]
      const second = `__pyFailedAgain${n}`
      const catchBody = caught === undefined ? escapes(error) : [...own(error), { kind: 'try', body: caught, catchParam: second, catchBody: escapes(second) } as StatementIR]
      const isErrorRead = st.catchParam !== undefined || hasExit || caught === undefined
      const whole: StatementIR = { kind: 'try', body, ...(isErrorRead ? { catchParam: error } : {}), catchBody }

      return [...(hasExit ? [{ kind: 'let', name: isLeaving.name, expr: { kind: 'literal', value: false }, mutable: true } as StatementIR] : []), whole, ...(isLeft([whole]) ? [] : closing)]
    })

  const written = rewrite(stmts)

  // The same list where nothing had to change.
  return count === 0 ? stmts : written
}

/** The expression a statement evaluates before anything else in it. */
const headOf = (st: StatementIR): ExprIR | undefined => {
  switch (st.kind) {
    case 'let':
    case 'expr':
    case 'return':
      return st.expr
    case 'throw':
      return st.message
    case 'assign':
      return st.value
    case 'if':
      return st.cond
    case 'for-of':
      return st.iterable
    case 'switch':
      return st.discriminant
    default:
      return undefined
  }
}

const withHead = (st: StatementIR, f: (e: ExprIR) => ExprIR): StatementIR => {
  const head = headOf(st)
  if (head === undefined) return st
  const key = { let: 'expr', expr: 'expr', return: 'expr', throw: 'message', assign: 'value', if: 'cond', 'for-of': 'iterable', switch: 'discriminant' }[st.kind as string]!

  const next = f(head)

  return next === head ? st : withFactsOf(st, { ...st, [key]: next } as StatementIR)
}

const COLLECTIONS = new Set<TypeIR['kind']>(['array', 'map', 'set'])
/** The methods of a collection that change nothing and call nothing. */
const READING_METHODS = new Set(['at', 'concat', 'get', 'has', 'includes', 'indexOf', 'join', 'lastIndexOf', 'slice'])

/** Whether `e` itself reads state or calls a function of the app, so that its value depends on when it runs. */
function isOneRead(e: ExprIR, scope: StartScope): boolean {
  if (e.kind === 'ext-expr' || e.kind === 'update') return true
  if (e.kind === 'identifier') return scope.isVariable(e)
  // `config.count`, of a file imported as a whole.
  if (e.kind === 'member' && bindingOf(e)?.kind === 'app') return true

  return e.kind === 'call' && !isStreamedBody(e) && !isUrlPart(e) && !onlyReadsReceiver(e, scope)
}

/** Whether `call` is a method that gives the same later, once its receiver and its arguments are copied: `draft().trim()`. */
function onlyReadsReceiver(call: Extract<ExprIR, { kind: 'call' }>, scope: StartScope): boolean {
  if (call.callee.kind !== 'member' || scope.isNativeCall(call)) return false
  // A function it is given may read anything.
  if (call.args.some((arg) => arg.kind === 'arrow' || scope.infer(arg).kind === 'function')) return false
  const { kind } = scope.infer(call.callee.object)

  return FIXED.has(kind) || (COLLECTIONS.has(kind) && READING_METHODS.has(call.callee.property))
}

/** The parts of `e` that run only where another part of it says so. */
function chosenParts(e: ExprIR): ExprIR[] {
  if (e.kind === 'ternary') return [e.then, e.otherwise]
  if (e.kind === 'logical') return [e.right]
  if (e.kind === 'index') return isAfterOptional(e) ? [e.index] : []

  return e.kind === 'call' && isAfterOptional(e) ? e.args : []
}

/** Whether `e` ends early where something in its chain is missing: `user?.name.slice(at())`. */
function isAfterOptional(e: ExprIR): boolean {
  if (e.kind === 'call') return e.optional === true || isAfterOptional(e.callee)

  return (e.kind === 'member' || e.kind === 'index') && (e.optional === true || isAfterOptional(e.object))
}

/** The types of a value that no method changes in place. */
const FIXED = new Set<TypeIR['kind']>(['number', 'string', 'boolean'])

/** Whether the name `e`, from outside a function, is known to have the same value when a task of it runs. */
export function staysTheSame(e: IdentifierIR, ctx: InferenceCtx, isReassigned: (name: string) => boolean): boolean {
  const is = bindingOf(e)
  if (is === undefined) return false
  if (is.kind !== 'app' && is.kind !== 'local') return true
  if (is.kind === 'app' && is.is !== 'value' && is.is !== 'unknown') return true
  const type = inferType(e, ctx)
  if (type.kind === 'function') return true
  if (ctx.locals.has(e.name)) return false
  // Its props are fixed until it is drawn again, and the state it holds is read by a call.
  if (e.name === ctx.propsParamName || [ctx.signals, ctx.computeds, ctx.services, ctx.extDecls].some((names) => names?.has(e.name))) return true

  return is.kind === 'app' && is.from === undefined && !isReassigned(e.name) && FIXED.has(type.kind)
}

/** Whether something in `e` is read or called now. A closure runs later on the web too. */
const isRead = (e: ExprIR, scope: StartScope): boolean => {
  if (e.kind === 'arrow' || isPluginExprReadLater(e)) return false
  if (isOneRead(e, scope)) return true
  let found = false
  mapChildren(e, (child) => {
    found ||= isRead(child, scope)

    return child
  })

  return found
}

/** `e` with each expression in it replaced by `f` of it, in the order the web evaluates them; `e` itself where all stay. */
function mapChildren(e: ExprIR, f: (child: ExprIR) => ExprIR): ExprIR {
  let isChanged = false
  const map = (n: unknown): unknown => {
    if (Array.isArray(n)) return n.map(map)
    if (n === null || typeof n !== 'object') return n
    if (typeof (n as { kind?: unknown }).kind !== 'string') return { ...n, ...Object.fromEntries(Object.entries(n).map(([k, v]) => [k, map(v)])) }
    const next = f(n as ExprIR)
    isChanged ||= next !== n

    return next
  }
  const copy: Record<string, unknown> = { ...e }
  for (const [k, v] of Object.entries(e)) if (!TYPES.has(k)) copy[k] = map(v)

  return isChanged ? withFactsOf(e, copy as unknown as ExprIR) : e
}

/** The fields of an expression that hold a type or a plugin's own data, and no expression. */
const TYPES = new Set(['keyType', 'valueType', 'elementType', 'type', 'payload', 'paramTypes', 'returnAnnot'])

const isLoop = (s: StatementIR): s is Loop => s.kind === 'while' || s.kind === 'do-while' || s.kind === 'for-of' || s.kind === 'for-range'

/** `list` where a `break` or `continue` leaves it. */
const once = (list: StatementIR[]): StatementIR => ({ kind: 'do-while', cond: { kind: 'literal', value: false }, body: list })

/** Whether a `break` or `continue` in `body` leaves a round of the loop that `body` belongs to. `only` asks for one kind of them. */
const skipsRounds = (body: readonly StatementIR[], only?: 'break' | 'continue' | 'label', isInner = false): boolean =>
  body.some((s) => {
    if (s.kind !== 'break' && s.kind !== 'continue') return childStatementLists(s).some((l) => skipsRounds(l, only, isInner || isLoop(s)))
    if (only === 'label') return s.label !== undefined

    return !isInner && (only === undefined || only === s.kind)
  })

/** Whether nothing that follows `list` runs: each way through it ends in a `return`, a `throw`, a `break` or a `continue`. */
const isLeft = (list: readonly StatementIR[]): boolean => {
  const last = list.at(-1)
  if (last === undefined) return false
  if (last.kind === 'return' || last.kind === 'throw' || last.kind === 'break' || last.kind === 'continue') return true
  if (last.kind === 'if') return last.elseBody !== undefined && isLeft(last.then) && isLeft(last.elseBody)
  // A `break` of its own goes on after the `switch`.
  if (last.kind === 'switch') return last.cases.some((c) => c.tests.length === 0) && last.cases.every((c) => isLeft(c.body) && !breaksSwitch(c.body))
  if (last.kind === 'while') return last.cond.kind === 'literal' && last.cond.value === true && !skipsRounds(last.body, 'break')

  return last.kind === 'try' && (isLeft(last.finallyBody ?? []) || (isLeft(last.body) && (last.catchBody === undefined || isLeft(last.catchBody))))
}

/** `list`, then `next` where something still runs after it. Swift reads what stands behind a bare `return` as its value. */
const followed = (list: StatementIR[], next: readonly StatementIR[]): StatementIR[] => (isLeft(list) ? list : [...list, ...next])

/** Whether `root` gives the variable `name` a value. */
function assigns(root: unknown, name: string): boolean {
  if (root === null || typeof root !== 'object') return false
  const { kind, target } = root as { kind?: string; target?: ExprIR }

  return (kind === 'assign' && target?.kind === 'identifier' && target.name === name) || Object.values(root).some((child) => assigns(child, name))
}

/** Whether `root` uses the variable `name` before the task: one that declares it has its own. */
function isUsedNow(root: unknown, name: string): boolean {
  if (root === null || typeof root !== 'object') return false
  const e = root as ExprIR
  if (e.kind === 'identifier') return e.name === name
  if (isAsyncBlock(e) && e.callee.stmts.some((st) => st.kind === 'declare' && st.name === name)) return false

  return Object.values(root).some((child) => isUsedNow(child, name))
}

/** The closures in `root`. */
function closuresIn(root: unknown): unknown[] {
  if (root === null || typeof root !== 'object') return []
  if ((root as { kind?: string }).kind === 'arrow') return [root]

  return Object.values(root).flatMap(closuresIn)
}

/** Every name that `root` declares or reads. */
function namesIn(root: unknown): Set<string> {
  const names = new Set<string>()
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (n === null || typeof n !== 'object') return
    const node = n as { kind?: string; name?: string; item?: string }
    if (node.kind === 'identifier' || node.kind === 'let' || node.kind === 'declare') names.add(node.name!)
    if (node.item !== undefined) names.add(node.item)
    Object.values(n).forEach(walk)
  }
  walk(root)

  return names
}

/** The variables that `st` declares itself, the one of each round included. */
function declaredNames(st: StatementIR): Set<string> {
  const names = 'item' in st ? [st.item] : st.kind === 'let' || st.kind === 'declare' ? [st.name] : []

  return new Set([...names, ...childStatementLists(st).flatMap((list) => list.flatMap((s) => [...declaredNames(s)]))])
}

/** Those of them that stand for one variable in all of `st`. A block before the one that declares `n` may read another `n`. */
function ownNames(st: StatementIR): Set<string> {
  const names = declaredNames(st)
  const places = new Map<string, number | undefined>()
  const walk = (n: unknown): void => {
    if (n === null || typeof n !== 'object') return
    const e = n as ExprIR
    const is = e.kind === 'identifier' ? bindingOf(e) : undefined
    if (e.kind === 'identifier' && names.has(e.name)) {
      const at = is?.kind === 'local' ? is.at : undefined
      if (at === undefined || (places.has(e.name) && places.get(e.name) !== at)) names.delete(e.name)
      places.set(e.name, at)
    }
    Object.values(n).forEach(walk)
  }
  walk(st)

  return names
}

/** `list` with the names it declares that are `taken` spelled anew: it is about to stand in one block with who has them. */
function renamed(list: StatementIR[], taken: ReadonlySet<string>): StatementIR[] {
  const own = list.flatMap((s) => ((s.kind === 'let' || s.kind === 'declare') && taken.has(s.name) ? [s.name] : []))
  if (own.length === 0) return list
  const used = new Set([...taken, ...namesIn(list)])
  const names = new Map(
    own.map((name) => {
      const base = `pyreonLater${name[0]!.toUpperCase()}${name.slice(1)}`
      let next = base
      for (let i = 2; used.has(next); i++) next = `${base}${i}`

      return [name, next]
    }),
  )
  const spelled = (name: string): string => names.get(name) ?? name
  const walk = (n: unknown): void => {
    if (n === null || typeof n !== 'object') return
    Object.values(n).forEach(walk)
    const node = n as Record<string, unknown> & { kind?: string }
    if (node.kind === 'identifier' || node.kind === 'let' || node.kind === 'declare') node.name = spelled(node.name as string)
    if (node.kind === 'arrow') node.params = (node.params as string[]).map(spelled)
    for (const key of ['item', 'catchParam', 'rethrow']) if (typeof node[key] === 'string') node[key] = spelled(node[key] as string)
  }
  const copy = cloneIr(list)
  walk(copy)

  return copy
}
