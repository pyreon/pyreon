// What a call of a function of the file gives, when it is read while the app is built (written-values.ts): the body of
// the function with its arguments written into it, and with everything worked out that they decide (worked-out.ts).

import { bindingOf, madeIdentifier } from './binding'
import { nextFreeName } from './expr-utils'
import { walkScoped } from './scope-resolve'
import { cloneIr } from './source-location'
import type { ExprIR, StatementIR } from './types'
import { type CallResult, grouped, isFunctionOfFile, isSteady, nothing, workedOut } from './worked-out'

type ArrowExpr = Extract<ExprIR, { kind: 'arrow' }>

const isUndefined = (e: ExprIR): boolean => (e.kind === 'identifier' && e.name === 'undefined') || (e.kind === 'literal' && e.undefined === true)
export const isNothing = (e: ExprIR): boolean => isUndefined(e) || (e.kind === 'literal' && (e.value === null || e.value === false))

/** Whether `e` is the same each time it is read: literals and functions, and lists and objects of them. */
export function isFixed(e: ExprIR): boolean {
  if (e.kind === 'literal' || e.kind === 'arrow') return true
  if (e.kind === 'paren') return isFixed(e.inner)
  if (e.kind === 'array') return e.elements.every(isFixed)
  if (e.kind === 'identifier') return isNothing(e) || isFunctionOfFile(e)

  return e.kind === 'object' && e.spreads === undefined && e.fields.every((f) => isFixed(f.value))
}

/** The names that `e` reads and does not bind itself. */
function readsOf(e: ExprIR | readonly StatementIR[]): ReadonlySet<string> {
  const reads = new Set<string>()
  walkScoped(e, [], (x, isBound) => {
    if (x.kind === 'identifier' && !isBound(x.name)) reads.add(x.name)

    return false
  })

  return reads
}

/** Whether `e` reads `name` where something in `e` binds one of `others`. */
function isReadUnder(e: ExprIR, name: string, others: ReadonlySet<string>): boolean {
  let isUnder = false
  walkScoped(e, [], (x, isBound) => {
    if (x.kind === 'identifier' && x.name === name && !isBound(name)) isUnder ||= [...others].some(isBound)

    return isUnder
  })

  return isUnder
}

/**
 * `body` with `value` for each read of `name`, in expressions and statements, in place. `undefined` when that says
 * something else: the value reads a name that is another one there, or the body gives `name` a new value.
 */
function writtenIn(name: string, value: ExprIR, body: ExprIR): ExprIR | undefined {
  if (isReadUnder(body, name, readsOf(value))) return undefined
  const reads = new Set<unknown>()
  walkScoped(body, [], (x, isBound) => {
    if (x.kind === 'identifier' && x.name === name && !isBound(name)) reads.add(x)

    return false
  })
  let isChanged = false
  const replaced = (node: unknown): unknown => {
    if (reads.has(node)) return grouped(cloneIr(value))
    if (node === null || typeof node !== 'object') return node
    const { kind, target, argument } = node as { kind?: string; target?: unknown; argument?: unknown }
    isChanged ||= (kind === 'assign' && reads.has(target)) || (kind === 'update' && reads.has(argument))
    for (const [key, part] of Object.entries(node)) {
      const next = replaced(part)
      if (next !== part) (node as Record<string, unknown>)[key] = next
    }

    return node
  }
  const result = replaced(body) as ExprIR

  return isChanged ? undefined : result
}

/**
 * `body` with the value of one name: a fixed value is written into it, any other one is the argument of a call.
 * `undefined` when the value reads a name that is something else where `body` reads this one.
 */
function given(name: string, value: ExprIR, body: ExprIR): ExprIR | undefined {
  if (isFixed(value)) return writtenIn(name, value, body)
  // One call for the names of one function: `((first, last) => …)(a, b)`.
  if (body.kind === 'call' && body.callee.kind === 'arrow' && !body.callee.params.includes(name) && !body.args.some((a) => readsOf(a).has(name))) {
    return { ...body, callee: { ...body.callee, params: [name, ...body.callee.params] }, args: [value, ...body.args] }
  }

  return { kind: 'call', callee: { kind: 'arrow', params: [name], body }, args: [value] }
}

/** A function whose body is an expression. */
export interface Callable {
  readonly params: readonly { readonly name: string; readonly defaultValue?: ExprIR | undefined }[]
  readonly body: ExprIR
}

/** `fn` whose parameters have none of the names `taken`, which its arguments read where it is called. */
function apart({ params, body }: Callable, taken: ReadonlySet<string>): Callable | undefined {
  const used = new Set([...taken, ...readsOf({ kind: 'arrow', params: [], body }), ...params.map((p) => p.name)])
  const renamed = new Map<string, string>()
  for (const { name } of params) {
    if (!taken.has(name)) continue
    const own = nextFreeName(name, (free) => used.has(free) || isReadUnder(body, name, new Set([free])))
    used.add(own)
    renamed.set(name, own)
  }
  const inOwnNames = (e: ExprIR): ExprIR | undefined => [...renamed].reduce<ExprIR | undefined>((to, [name, own]) => to && writtenIn(name, madeIdentifier(own), to), e)
  const own = params.map((p) => ({ name: renamed.get(p.name) ?? p.name, defaultValue: p.defaultValue && inOwnNames(p.defaultValue) }))
  const written = inOwnNames(body)

  return written === undefined || own.some((p, i) => p.defaultValue === undefined && params[i]!.defaultValue !== undefined) ? undefined : { params: own, body: written }
}

/**
 * Whether `args` give the same when `body` has them in the place of `names` as when they come before it. One that can do
 * something (`next()`) has to be what the body reads first, and only once. Two of them, or a field beside one, stay.
 */
function isSameInside(names: readonly string[], args: readonly ExprIR[], body: ExprIR): boolean {
  const acting = args.findIndex((a) => !isFixed(a) && !isSteady(a))
  if (acting < 0) return true
  if (args.some((a, i) => i !== acting && !isFixed(a) && a.kind !== 'identifier')) return false
  const reads: { readonly name: string; readonly isInArrow: boolean }[] = []
  const collect = (root: ExprIR, isInArrow: boolean): void =>
    walkScoped(root, [], (e, isBound) => {
      if (e.kind === 'identifier' && !isBound(e.name) && bindingOf(e)?.kind !== 'free') reads.push({ name: e.name, isInArrow })
      if (e.kind === 'arrow' && !isInArrow) collect(e, true)

      return e.kind === 'arrow' && !isInArrow
    })
  collect(body, false)
  const [first] = reads

  return first?.name === names[acting] && !first?.isInArrow && reads.filter((r) => r.name === first?.name).length === 1
}

/** What an arrow gives for `args`, each written into it, or `undefined` where its source does not say it. */
function resultOf(fn: ArrowExpr, args: readonly ExprIR[]): ExprIR | undefined {
  const body = fn.async === true ? undefined : fn.stmts === undefined ? cloneIr(fn.body) : returnedValue(fn.stmts)
  if (body === undefined || !isSameInside(fn.params, args, body)) return undefined
  const own = apart({ params: fn.params.map((name) => ({ name })), body }, new Set(args.flatMap((a) => [...readsOf(a)])))
  const result = own?.params.reduce<ExprIR | undefined>((to, p, i) => to && writtenIn(p.name, args[i] ?? nothing(), to), own.body)

  return result && grouped(result)
}

/** Why a call cannot be read: two functions have another value for one name, or a function is called where it cannot be written. */
export type Hindrance = 'name' | 'place'

/**
 * A call of an arrow that stands where it is called. iOS and Android know no type for its parameters, so inside a
 * function (`(row) => ((r) => r.name)(row)`) it is its result. Outside it holds the values that only the running app
 * has, and loses the others.
 */
const withoutCall =
  (stop: (why: Hindrance) => never): CallResult =>
  (call, isInFunction) => {
    const { callee, args } = call
    if (callee.kind !== 'arrow') return call
    if (isInFunction) return (args.some((a) => a.kind === 'spread') ? undefined : resultOf(callee, args)) ?? stop('place')
    const running = args.flatMap((a, i) => (isFixed(a) ? [] : [i]))
    if (args.some((a) => a.kind === 'spread') || callee.stmts !== undefined || running.length === args.length) return call
    const body = callee.params.reduce<ExprIR | undefined>((to, name, i) => (running.includes(i) ? to : to && writtenIn(name, args[i] ?? nothing(), to)), cloneIr(callee.body))
    if (body === undefined) return call

    return running.length === 0 ? grouped(body) : { ...call, callee: { ...callee, params: running.map((i) => callee.params[i]!), body }, args: running.map((i) => args[i]!) }
  }

/** What `fn` gives for `args`. A parameter without an argument has its default, which sees the parameters before it. */
export function called(fn: Callable, args: readonly ExprIR[], stop: (why: Hindrance) => never): ExprIR {
  const own = apart(fn, new Set(args.flatMap((a) => [...readsOf(a)])))
  if (own === undefined) return stop('name')
  const valueOf = (i: number, byDefault: ExprIR | undefined): ExprIR => {
    const arg = args[i] ?? nothing()
    if (byDefault === undefined) return arg
    if (isUndefined(arg)) return cloneIr(byDefault)

    return isFixed(arg) || (byDefault.kind === 'literal' && byDefault.value === null) ? arg : { kind: 'logical', op: '??', left: grouped(arg), right: grouped(cloneIr(byDefault)) }
  }
  const values: ExprIR[] = []
  for (const [i, { defaultValue }] of own.params.entries()) {
    const seen = values.reduce((value, before, at) => (isFixed(before) ? (writtenIn(own.params[at]!.name, before, value) ?? value) : value), valueOf(i, defaultValue))
    values.push(workedOut(seen, withoutCall(stop)))
  }
  const result = own.params.reduceRight<ExprIR | undefined>((body, p, i) => body && given(p.name, values[i]!, body), own.body)

  return result === undefined ? stop('name') : workedOut(result, withoutCall(stop))
}

/** What the statements of a function return, as one expression, when they are `const` declarations, `if` and `return` only. */
export const returnedValue = (stmts: readonly StatementIR[]): ExprIR | undefined => returned(cloneIr(stmts))

/** A branch and what comes after it, or `undefined` where a name that the branch declares is another one after it. */
function withRest(branch: readonly StatementIR[], rest: readonly StatementIR[]): readonly StatementIR[] | undefined {
  const read = branch.at(-1)?.kind === 'return' ? new Set() : readsOf(rest)

  return branch.some((s) => (s.kind === 'let' || s.kind === 'declare') && read.has(s.name)) ? undefined : [...branch, ...cloneIr(rest)]
}

function returned(stmts: readonly StatementIR[] | undefined): ExprIR | undefined {
  if (stmts === undefined) return undefined
  const [first, ...rest] = stmts
  if (first === undefined) return nothing()
  if (first.kind === 'return') return first.expr ?? nothing()
  if (first.kind === 'if') {
    const then = returned(withRest(first.then, rest))
    const otherwise = returned(withRest(first.elseBody ?? [], rest))

    return then === undefined || otherwise === undefined ? undefined : { kind: 'ternary', cond: first.cond.kind === 'ternary' ? grouped(first.cond) : first.cond, then, otherwise }
  }
  const body = first.kind === 'let' && first.mutable !== true ? returned(rest) : undefined

  return first.kind !== 'let' || body === undefined ? undefined : given(first.name, first.expr, body)
}
