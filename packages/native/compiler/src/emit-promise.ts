// What promises are written as: `PyreonPromise` of both runtimes, whose methods have the names of the web's. One file for
// both targets, so that a shape lowers on both or on none.

import { type AsyncBlock, isAsyncBlock } from './async-function'
import { bindingOf } from './binding'
import { withoutLastReturn, withoutReturnedValues } from './callback-body'
import { rootReceiverName } from './expr-lowering'
import {
  arrowStatements,
  asyncBlock,
  awaitedChoice,
  awaitedType,
  calledInApp,
  callbackResult,
  isNativeError,
  isNewPromise,
  isNil,
  isNoValue,
  isPromiseType,
  NATIVE_PROMISE,
  NO_VALUE,
  PROMISE_FUNCTIONS,
  PROMISE_METHODS,
  promiseOf,
  type PromiseScope,
  rootOf,
  settledType,
  staticCall,
} from './promise-lowering'
import { findFunctionLowering, isPluginExprReadLater, isThrowingPluginExpr } from './registry-lookup'
import { unparenExpr } from './render-slots'
import { hidesService } from './service-arguments'
import { type AsyncMethods, ERROR_OBJECT } from './services'
import { mapNestedStatementLists } from './statement-lists'
import { containsAwait, rewriteCaughtMessage } from './throw-lowering'
import type { ExprIR, IdentifierIR, StatementIR, TypeIR } from './types'

type Arrow = Extract<ExprIR, { kind: 'arrow' }>
type Call = Extract<ExprIR, { kind: 'call' }>
type Param = { name: string; type: TypeIR }

/** A body of its own: `value` is what its `return`s give, `label` what they leave. */
interface BodyOf {
  value: TypeIR
  label: string
  params: readonly Param[]
}

export interface PromiseBackend extends PromiseScope {
  readonly target: 'swift' | 'kotlin'
  type: (t: TypeIR) => string
  ident: (name: string) => string
  expr: (e: ExprIR, indent: number) => string
  /** The lines of a body, in which an error may be thrown. */
  lines: (stmts: StatementIR[], indent: number, body: BodyOf) => string
  /** `f` with `params` in scope. */
  within: <T>(params: readonly Param[], f: () => T) => T
  /** `f` with the locals of `stmts` typed, and `params`. */
  typed: <T>(stmts: readonly StatementIR[], params: readonly Param[], f: () => T) => T
  /** A call of a package or a service: the target waits for it by itself, if it can. */
  isNativeCall: (e: ExprIR) => boolean
  /** A call that may be answered later only ({@link answersLater}). */
  answersLater: (e: ExprIR) => boolean
  /** A call that has finished when it returns ({@link hasFinished}). */
  hasFinished: (e: ExprIR) => boolean
  /** Whether the target marks a wait for `e` as one that can fail. */
  canFail: (e: ExprIR) => boolean
  /** `fn` as an arrow that takes values of these types, or the name of a function that takes none. */
  called: (fn: ExprIR, given: readonly TypeIR[]) => ExprIR
  /** What an async block does at the call, for a target that starts one later. */
  started?: (block: AsyncBlock) => StatementIR[]
  /** The class of the errors the app throws. */
  nativeError: (message: string, isText: boolean) => string
  warn: (message: string) => void
}

/** A call that the platform answers: a request, a sensor, a native module, a function of a package. `isService`: what a hook gave the component. */
export function isNativeCall(e: ExprIR, infer: (e: ExprIR) => TypeIR, isService: (name: string) => boolean): boolean {
  let x = e
  while (x.kind === 'paren') x = x.inner
  if (x.kind === 'ext-expr') return true
  if (x.kind !== 'call' || awaitedType(infer(x)) !== undefined) return false
  const root = rootReceiverName(x)
  if (root !== undefined && isService(root)) return true
  if (x.callee.kind !== 'identifier') return false

  return bindingOf(x.callee)?.kind === 'package' || packageFunction(x.callee) !== undefined
}

/** What a package says of its function `callee`, where no name of the app stands before it. */
export function packageFunction(callee: ExprIR & { kind: 'identifier' }): ReturnType<typeof findFunctionLowering> {
  const is = bindingOf(callee)?.kind

  return is === 'app' || is === 'local' ? undefined : findFunctionLowering(callee.name)
}

/** What `answersLater` asks the emitter. */
export interface LaterScope {
  /** The methods of a service that answer later. */
  methods: (name: string) => AsyncMethods | undefined
  /** Whether the compiler writes what `name` stands for, or knows its type. */
  isKnown: (name: IdentifierIR) => boolean
}

/**
 * Whether `e` is a call that may be answered later only: a request, a picker, a function of the app's own native module, or
 * one that the app declares and its native project has (`declare function load(id: string): Promise<string>`), also in an
 * object (`declare const api: { load(id: string): Promise<string> }`). Such a function can be `async` or `suspend`, so it
 * is called where that is possible. Any other call of a package or a service does its work, or starts it, before the next line.
 */
export function answersLater(e: ExprIR, { methods, isKnown }: LaterScope): boolean {
  let x = e
  while (x.kind === 'paren') x = x.inner
  if (x.kind === 'ext-expr') return isThrowingPluginExpr(x) || isPluginExprReadLater(x)
  const root = x.kind === 'call' ? rootOf(x.callee) : undefined
  if (x.kind !== 'call' || root === undefined) return false
  if (isOfNativeProject(x.callee, root, isKnown)) return true
  if (x.callee.kind === 'identifier') return packageFunction(x.callee)?.lowering.answersLater === true
  if (hidesService(root)) return false
  const later = methods(root.name)

  return later === 'all' || (x.callee.kind === 'member' && x.callee.object === root && later?.includes(x.callee.property) === true)
}

/** Whether `e` calls a method that has finished when it returns. `methods`: those of a container, by the name of its binding. */
export function hasFinished(e: ExprIR, methods: (name: string) => readonly string[] | undefined): boolean {
  const x = unparenExpr(e)
  if (x.kind !== 'call' || x.callee.kind !== 'member' || x.callee.object.kind !== 'identifier' || hidesService(x.callee.object)) return false

  return methods(x.callee.object.name)?.includes(x.callee.property) === true
}

/** Whether the app only declares what `callee` calls, or imports it from a file that cannot be read. */
function isOfNativeProject(callee: ExprIR, root: IdentifierIR, isKnown: LaterScope['isKnown']): boolean {
  const is = calledInApp(callee)

  return is?.native === true || (is?.is === 'unknown' && !isKnown(root))
}

/** `list.refetch(…)`, as a message spells it. */
const spelledCall = (e: ExprIR): string => {
  const path = (x: ExprIR): string => (x.kind === 'identifier' ? (packageFunction(x)?.claimed ?? x.name) : x.kind === 'member' ? `${path(x.object)}.${x.property}` : x.kind === 'call' ? `${path(x.callee)}()` : '…')
  if (e.kind === 'paren') return spelledCall(e.inner)
  if (e.kind === 'identifier') return e.name
  const waited = waitedFor(e)
  if (waited !== undefined) return spelledCall(waited)

  return e.kind === 'call' ? `${path(e.callee)}(${e.args.length === 0 ? '' : '…'})` : '…'
}

/** Says of `await list.refetch()` that nothing waits: `list.refetch()` starts its work and gives nothing. */
export function warnOfNoWait(e: ExprIR, b: Pick<PromiseBackend, 'infer' | 'isNativeCall' | 'answersLater' | 'hasFinished' | 'warn'>): void {
  if (!b.isNativeCall(e) || b.answersLater(e) || b.hasFinished(e) || b.infer(e).kind !== 'unknown') return
  const call = spelledCall(e)
  b.warn(
    `Nothing on iOS and Android waits for \`${call}\`: it starts its work there and gives no promise, so what follows runs at once. Read what it changes where it is shown, or in an \`effect\`. Where the call has nothing to wait for on the web either, leave the \`await\` out.`,
  )
}

/**
 * `return p` in an async function waits for `p`: the function gives what `p` gives. `return Promise.reject(e)` throws.
 * In a `try` that is a wait inside of it, which the build names: on the web such a `return` leaves the `try` at once.
 */
export function returnsAwaited(stmts: readonly StatementIR[], b: Pick<PromiseBackend, 'infer' | 'answersLater' | 'typed' | 'warn'>, isInTry = false): StatementIR[] {
  // A block has names of its own: `if (id > 1) { const text = load(id); return text }`.
  const inBlock = (list: StatementIR[], isLeft = isInTry): StatementIR[] => b.typed(list, [], () => returnsAwaited(list, b, isLeft))

  return stmts.map((st) => {
    if (st.kind === 'try') {
      return {
        ...st,
        body: inBlock(st.body, true),
        ...(st.catchBody === undefined ? {} : { catchBody: inBlock(st.catchBody, isInTry || st.finallyBody !== undefined) }),
        ...(st.finallyBody === undefined ? {} : { finallyBody: inBlock(st.finallyBody) }),
      }
    }
    if (st.kind !== 'return' || st.expr === undefined) return mapNestedStatementLists(st, (list) => inBlock(list))
    const error = staticCall(st.expr, 'reject')?.[0]
    if (error?.kind === 'identifier') return { kind: 'throw', rethrow: error.name }
    if (error !== undefined && isNativeError(error)) return { kind: 'throw', message: error.args[0], ...(error.args.length > 1 ? { raw: true } : {}) }
    const choice = awaitedChoice(st.expr, isPromise(b))
    if (choice === undefined && awaitedType(b.infer(st.expr)) === undefined && !(unparenExpr(st.expr).kind === 'call' && b.answersLater(st.expr))) return st
    if (isInTry) warnOfLeftTry(st.expr, b)

    return { ...st, expr: choice ?? { kind: 'await', expr: st.expr } }
  })
}

function warnOfLeftTry(e: ExprIR, b: Pick<PromiseBackend, 'warn'>): void {
  const promise = spelledCall(e)
  b.warn(
    `\`return ${promise}\` stands in a \`try\`, and iOS and Android wait for its promise there: an error reaches the \`catch\`, and the \`finally\` runs after the answer. On the web the function has left the \`try\` by then. Write \`return await ${promise}\` for the same on all of them, or return the promise after the \`try\`.`,
  )
}

/** `t` as `spell` writes it, or the name that no value has. */
const valueType = (t: TypeIR, spell: (t: TypeIR) => string, target: 'swift' | 'kotlin'): string => {
  if (!isNoValue(t)) return spell(t)

  return target === 'swift' ? 'Void' : 'Unit'
}

const typeOf = (t: TypeIR, b: PromiseBackend): string => valueType(t, b.type, b.target)

/** `Promise<T>` as a type. */
export const promiseTypeText = (t: TypeIR, value: (t: TypeIR) => string, target: 'swift' | 'kotlin'): string =>
  `PyreonPromise<${valueType(t, value, target)}>`

/** `<T>`, where the type is known: without one the target reads it off the body. */
const typeArgument = (t: TypeIR, b: PromiseBackend): string => (t.kind === 'unknown' && !isNoValue(t) ? '' : `<${typeOf(t, b)}>`)

/** A body whose value nobody reads, which may end without a `return`. */
const unread = (stmts: StatementIR[]): StatementIR[] => withoutLastReturn(withoutReturnedValues(stmts))

/** What `block` gives. */
const valueOf = (block: AsyncBlock, b: PromiseBackend): TypeIR => settledType(b.infer(block))

/** `e` as a promise. A native call is none by itself: it runs when the target waits for it. */
const asPromise = (e: ExprIR, b: PromiseBackend): ExprIR | undefined => {
  const t = b.infer(e)
  if (awaitedType(t) !== undefined) return e
  if (!b.isNativeCall(e) && !b.answersLater(e)) return undefined
  warnOfNoWait(e, b)

  return asyncBlock([{ kind: 'return', expr: b.answersLater(e) ? { kind: 'await', expr: e } : e }], t.kind === 'unknown' ? undefined : t)
}

/** `(async () => { … })()` where a value is read. */
export function emitAsyncBlock(block: AsyncBlock, indent: number, b: PromiseBackend): string {
  const value = valueOf(block, b)
  if (block.callee.started !== true && b.started !== undefined) {
    const stmts = b.started(block)
    const only = stmts.length === 1 ? stmts[0]! : undefined
    if (only?.kind === 'return' && only.expr !== undefined) return b.expr(only.expr, indent)

    return `{ () -> ${promiseTypeText(value, b.type, b.target)} in\n${b.lines(stmts, indent + 2, { value: promiseOf(value), label: '', params: [] })}\n${' '.repeat(indent)}}()`
  }
  const { stmts } = block.callee
  const type = typeArgument(value, b)
  const only = stmts.length === 1 ? stmts[0]! : undefined
  if (b.target === 'swift') {
    if (stmts.length === 0) return `${NATIVE_PROMISE}${type}.resolve(())`
    if (only?.kind === 'throw' && only.rethrow !== undefined) return `${NATIVE_PROMISE}${type}.reject(${b.ident(only.rethrow)})`
    if (only?.kind === 'return' && only.expr !== undefined && !containsAwait(only.expr)) {
      const given = b.lines(stmts, 0, { value, label: '', params: [] })
      if (given.startsWith('return ')) return `${NATIVE_PROMISE}${type}.resolve(${given.slice('return '.length)})`
    }
  }
  const body = isNoValue(value) ? unread(stmts) : stmts
  const label = 'pyreonPromise'

  return `${b.target === 'swift' ? NATIVE_PROMISE : label}${type} ${braced('', body, { value, label, params: [] }, indent, b)}`
}

/** `{ head … }`, on one line where the body is one. */
function braced(head: string, stmts: StatementIR[], of: BodyOf, indent: number, b: PromiseBackend): string {
  const lines = b.lines(stmts, indent + 2, of)
  const only = lines.trim()
  if (!only.includes('\n')) return `{ ${head}${only}${only === '' ? '' : ' '}}`

  return `{ ${head}`.trimEnd() + `\n${lines}\n${' '.repeat(indent)}}`
}

export const isPromise = (b: Pick<PromiseBackend, 'infer'>) => (e: ExprIR): boolean => awaitedType(b.infer(e)) !== undefined

/** Says of `const p = ready && f()` that the two sides have no type in common. One that is waited for, returned by an async function or a statement is written otherwise before. */
export function warnOfMixedChoice(e: Extract<ExprIR, { kind: 'ternary' | 'logical' }>, b: PromiseBackend): void {
  if (awaitedChoice(e, isPromise(b)) === undefined) return
  const sides = e.kind === 'logical' ? [e.right] : [e.then, e.otherwise]
  const call = spelledCall(unparenExpr(sides.find(isPromise(b)) ?? sides[0]!))
  b.warn(
    `\`${call}\` gives a promise on one side of a \`${e.kind === 'logical' ? e.op : '? :'}\`, and the other side gives none: iOS and Android have no type for both, so it does not build. Wait for it there (\`await ${call}\`), write \`condition ? ${call} : undefined\` where you keep the promise, or an \`if\` where nobody reads it.`,
  )
}

/** `f()` of `(async () => await f())()`. */
function waitedFor(e: ExprIR): ExprIR | undefined {
  const only = isAsyncBlock(e) && e.callee.stmts.length === 1 ? e.callee.stmts[0] : undefined

  return only?.kind === 'return' && only.expr?.kind === 'await' ? only.expr.expr : undefined
}

/** Whether a wait for `e` can throw: any promise can. */
export const waitCanFail = (e: ExprIR, b: PromiseBackend): boolean => b.canFail(e) || awaitedType(b.infer(e)) !== undefined || !b.isNativeCall(e)

/** `await e`. */
export function emitAwait(given: ExprIR, indent: number, b: PromiseBackend): string {
  const choice = awaitedChoice(given, isPromise(b))
  if (choice !== undefined) return b.expr(choice, indent)
  const e = waitedFor(given) ?? given
  const t = b.infer(e)
  const x = b.expr(e, indent)
  warnOfNoWait(e, b)
  if (awaitedType(t) === undefined && b.isNativeCall(e)) return b.target === 'kotlin' ? x : `${b.canFail(e) ? 'try await' : 'await'} ${x}`
  if (b.target === 'kotlin') return isPromiseType(t) ? `${x}.await()` : `pyreonAwait(${x})`

  return `(try await ${isPromiseType(t) ? `${x}.wait()` : `pyreonAwait(${x})`})`
}

/** A call that makes a promise, or asks one for its value: `undefined` for any other. */
export function emitPromiseCall(e: Call, indent: number, b: PromiseBackend): string | undefined {
  if (isAsyncBlock(e)) return emitAsyncBlock(e, indent, b)
  if (isNativeError(e)) return b.nativeError(b.expr(e.args[0], indent), e.args.length > 1)
  if (isNewPromise(e)) return emitNewPromise(e.args[0], indent, b)
  if (e.callee.kind !== 'member') return undefined
  const { object, property } = e.callee
  if (object.kind === 'identifier' && object.name === 'Promise' && PROMISE_FUNCTIONS.has(property)) return emitPromiseFunction(property, e, indent, b)
  if (!PROMISE_METHODS.has(property)) return undefined
  const promise = asPromise(object, b)
  if (promise === undefined) return undefined
  const value = settledType(b.infer(object))
  const mayBeMissing = promise === object && (e.callee.optional === true || !isPromiseType(b.infer(object)))
  const receiver = `${b.expr(promise, indent)}${mayBeMissing ? '?' : ''}`
  const [first, second] = e.args
  if (first === undefined) return receiver
  if (property === 'finally') return `${receiver}.finally(${emitCallback(first, [], NO_VALUE, indent, b)})`
  if (property === 'then') {
    const result = callbackResult(first, [value], b)
    const done = emitCallback(first, [value], result, indent, b)

    return `${receiver}.then(${done}${second === undefined ? '' : `, ${emitCallback(second, [ERROR_OBJECT], result, indent, b)}`})`
  }
  const instead = callbackResult(first, [ERROR_OBJECT], b)
  if (isNoValue(value) || !(isNoValue(instead) || isNil(instead))) return `${receiver}.catch(${emitCallback(first, [ERROR_OBJECT], value, indent, b)})`

  return `${receiver}.caught(${emitCallback(first, [ERROR_OBJECT], NO_VALUE, indent, b)})`
}

/** A function given to `.then`: a closure that may wait and throw, and whose promise is waited for. */
function emitCallback(given: ExprIR, types: readonly TypeIR[], value: TypeIR, indent: number, b: PromiseBackend): string {
  const called = b.called(given, types)
  const arrow: Arrow = called.kind === 'arrow' ? called : { kind: 'arrow', params: [], body: { kind: 'call', callee: called, args: [] } }
  const params = types.map((type, i): Param => ({ name: arrow.params[i] ?? '_', type: arrow.paramTypes?.[i] ?? type }))
  const own = params.filter((p) => p.name !== '_')
  const isError = types[0] === ERROR_OBJECT && params[0]!.name !== '_'
  const written = isError ? rewriteCaughtMessage(arrowStatements(arrow), params[0]!.name) : arrowStatements(arrow)
  const awaited = b.within(own, () => returnsAwaited(written, b))
  const stmts = isNoValue(value) ? unread(awaited) : awaited
  const names = params.map((p) => (p.name === '_' ? '_' : b.ident(p.name))).join(', ')
  if (b.target === 'kotlin') {
    const label = 'then'
    const text = braced(names === '' ? '' : `${names} -> `, stmts, { value, label, params: own }, indent, b)

    return text.includes(`return@${label}`) ? `${label}@${text}` : text
  }
  const isTyped = stmts.length > 1 && params.length > 0 && params.every((p) => p.name !== '_' && p.type.kind !== 'unknown') && (isNoValue(value) || value.kind !== 'unknown')
  const head = isTyped ? `(${params.map((p) => `${b.ident(p.name)}: ${b.type(p.type)}`).join(', ')}) -> ${typeOf(value, b)} in ` : names === '' ? '' : `${names} in `

  return braced(head, stmts, { value, label: '', params: own }, indent, b)
}

/** `Promise.all([…])` and the other functions of `Promise`. */
function emitPromiseFunction(name: string, e: Call, indent: number, b: PromiseBackend): string | undefined {
  const [first] = e.args
  const value = settledType(b.infer(e))
  if (name === 'resolve') {
    if (first !== undefined && awaitedType(b.infer(first)) !== undefined) return b.expr(first, indent)
    const nothing = b.target === 'swift' ? '()' : 'Unit'

    return `${NATIVE_PROMISE}${b.target === 'swift' ? typeArgument(value, b) : ''}.resolve(${first === undefined ? nothing : b.expr(first, indent)})`
  }
  if (name === 'reject') return `${b.target === 'swift' ? '' : NATIVE_PROMISE}.reject(${first === undefined ? b.nativeError('""', true) : b.expr(first, indent)})`
  if (first === undefined) return undefined
  if (first.kind !== 'array' || first.elements.some((el) => el.kind === 'spread')) return `${NATIVE_PROMISE}.${name}(${b.expr(first, indent)})`
  // What is not known to be a promise may be one: the target asks for its value.
  const awaited = (el: ExprIR): ExprIR => (b.infer(el).kind === 'unknown' ? { kind: 'await', expr: el } : el)
  const parts = first.elements.map((el) => asPromise(el, b) ?? asyncBlock([{ kind: 'return', expr: awaited(el) }], b.infer(el), true))
  const types = parts.map((el) => typeOf(settledType(b.infer(el)), b))
  // Several types: who reads the values waits for each promise (`spreadPromiseAll`), so the list only says when all are there.
  const isMixed = types.some((t) => t !== types[0])
  const texts = parts.map((el) => `${b.expr(el, indent)}${isMixed ? '.done' : ''}`)

  return `${NATIVE_PROMISE}.${name}(${b.target === 'swift' ? `[${texts.join(', ')}]` : `listOf(${texts.join(', ')})`})`
}

/** `new Promise((resolve, reject) => { … })`. A promise without a value has a `resolve` that takes none. */
function emitNewPromise(given: Arrow, indent: number, b: PromiseBackend): string {
  if (given.returnAnnot === undefined) b.warn(UNTYPED_NEW_PROMISE)
  const value = settledType(given.returnAnnot ?? promiseOf(NO_VALUE))
  const nothing: TypeIR = NO_VALUE
  const types: TypeIR[] = [
    { kind: 'function', params: isNoValue(value) ? [] : [{ type: value }], returnType: nothing },
    { kind: 'function', params: [{ type: ERROR_OBJECT }], returnType: nothing },
  ]
  const params = types.map((type, i): Param => ({ name: given.params[i] ?? '_', type }))
  const own = params.filter((p) => p.name !== '_')
  const names = params.map((p) => (p.name === '_' ? '_' : b.ident(p.name))).join(', ')
  const body = unread(arrowStatements(given))
  const start = braced(b.target === 'swift' ? `${names} in ` : `${names} -> `, body, { value: nothing, label: 'start', params: own }, indent, b)
  const labelled = b.target === 'kotlin' && start.includes('return@start') ? `start@${start}` : start
  if (isNoValue(value)) return `${NATIVE_PROMISE}.starting(${labelled})`

  return b.target === 'swift' ? `${NATIVE_PROMISE}<${b.type(value)}>(start: ${start})` : `${NATIVE_PROMISE}<${b.type(value)}>(${labelled})`
}

/** The warning for an async function whose result has a type nobody stated and no `return` tells. */
export const untypedPromiseWarning = (name: string): string =>
  `async function \`${name}\` gives a value whose type is not known, so what waits for it does not build. State the type: \`async function ${name}(…): Promise<…>\`.`

const UNTYPED_NEW_PROMISE =
  'What `new Promise(…)` gives has a type that nobody stated, so what waits for it does not build. State it: `new Promise<string>((resolve) => …)`, or `new Promise<void>(…)` where `resolve` is called with nothing.'
