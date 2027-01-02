// `async` functions, `await` and promises, with the meaning they have on the web.
//
// An async function gives a promise: the work starts at the call and ends on its own, `await` waits for it, and an
// error it throws reaches the `catch` around the `await`. Both runtimes have that class (`PyreonPromise`), and `Promise<T>`
// is that type. A function nobody waits for (a press handler, `const save = async () => { … }` read only by a button)
// needs no promise and stays a plain function that starts its work.
//
// The IR says "a promise of this work" as the source would, by calling an async function where it stands:
// `(async () => { … })()`. So every walk that knows closures knows it, and this file is the only one that builds one.

import { type AsyncBlock, bodyReturnsValue, isAsyncBlock } from './async-function'
import { type Binding, bindingOf, madeIdentifier } from './binding'
import { isSignalWrite } from './callback-body'
import { unparenExpr } from './render-slots'
import { ERROR_OBJECT } from './services'
import { irSideTable } from './source-location'
import { mapNestedStatementLists } from './statement-lists'
import { childStatementLists, containsAwait } from './throw-lowering'
import type { DeclIR, ExprIR, IdentifierIR, JsxElementIR, StatementIR, TypeIR } from './types'

type FunctionDecl = Extract<DeclIR, { kind: 'function' }>
type Arrow = Extract<ExprIR, { kind: 'arrow' }>

/** The type of a function that gives nothing. */
export const NO_VALUE: TypeIR = { kind: 'unknown', isVoid: true }

const PROMISES = new Set(['Promise', 'PromiseLike'])

/** `T` of `Promise<T>`, however often it is nested; `undefined` where `t` is no promise. `Promise<T> | undefined` gives `T | undefined`. */
export function awaitedType(t: TypeIR): TypeIR | undefined {
  if (t.kind === 'typeRef' && PROMISES.has(t.name)) return t.args[0] === undefined ? { kind: 'unknown' } : (awaitedType(t.args[0]) ?? t.args[0])
  if (t.kind !== 'union') return undefined
  const nils = t.branches.filter(isNil)
  const value = t.branches.length === nils.length + 1 ? awaitedType(t.branches.find((b) => !isNil(b))!) : undefined
  if (value === undefined || value.kind === 'unknown') return value

  return { kind: 'union', branches: [...(value.kind === 'union' ? value.branches : [value]), ...nils] }
}

/** Whether nobody stated the type of what a function gives, or of what its promise does. */
export const isUntyped = (t: TypeIR): boolean => {
  const value = settledType(t)

  return value.kind === 'unknown' && !isNoValue(value)
}

/** `c ? a : b`, `a && b`, `a || b` and `a ?? b`. */
type Choice = Extract<ExprIR, { kind: 'ternary' | 'logical' }>
const isChoice = (e: ExprIR): e is Choice => e.kind === 'ternary' || e.kind === 'logical'

/**
 * `await (ready && p)`, where one side is a promise and the other is none, as `ready && (await p)`: natively the two sides
 * have one type. `undefined` for a choice of promises alone, or of none, and for any other expression.
 */
export function awaitedChoice(e: ExprIR, isPromise: (e: ExprIR) => boolean): ExprIR | undefined {
  if (e.kind === 'paren') {
    const inner = awaitedChoice(e.inner, isPromise)

    return inner && { ...e, inner }
  }
  if (!isChoice(e)) return undefined
  const settled = (side: ExprIR): ExprIR => awaitedChoice(side, isPromise) ?? (isPromise(side) ? { kind: 'await', expr: side } : side)
  if (e.kind === 'logical') {
    const right = isPromise(e.left) ? e.right : settled(e.right)

    return right === e.right ? undefined : { ...e, right }
  }
  // `c ? p : undefined` is a promise that may be missing.
  if (isPromise(e)) return undefined
  const [then, otherwise] = [settled(e.then), settled(e.otherwise)]
  const isWhole = (side: ExprIR, given: ExprIR): boolean => side !== given && side.kind === 'await' && side.expr === given

  return (then === e.then && otherwise === e.otherwise) || (isWhole(then, e.then) && isWhole(otherwise, e.otherwise)) ? undefined : { ...e, then, otherwise }
}

export const isPromiseType = (t: TypeIR): boolean => t.kind === 'typeRef' && PROMISES.has(t.name)

export const promiseOf = (value: TypeIR): TypeIR => ({ kind: 'typeRef', name: 'Promise', args: [value] })

/** Whether `t` says that there is no value: `void`, or the nil an async function without a `return` gives. */
export const isNoValue = (t: TypeIR): boolean => (t.kind === 'unknown' && t.isVoid === true) || t.kind === 'undefined'

/** `(async () => { stmts })()`, of type `Promise<value>` where that is known. */
export function asyncBlock(stmts: StatementIR[], value: TypeIR | undefined, started = false): AsyncBlock {
  const known = value !== undefined && (value.kind !== 'unknown' || value.isVoid === true)

  return {
    kind: 'call',
    callee: {
      kind: 'arrow',
      async: true,
      params: [],
      ...(known ? { returnAnnot: promiseOf(value) } : {}),
      ...(started ? { started: true as const } : {}),
      body: { kind: 'literal', value: '' },
      stmts,
    },
    args: [],
  }
}

/** The bodies of `() => {}`, which the parser writes like that of `() => ''`. */
const emptyBodies = irSideTable(new WeakSet<ExprIR>())

/** The body of an arrow that has no statement. */
export function emptyBody(): ExprIR {
  const body: ExprIR = { kind: 'literal', value: '' }
  emptyBodies.add(body)

  return body
}

/** The statements of an arrow. `() => expr` gives its value, which nobody reads where the slot takes none. */
export const arrowStatements = (arrow: Arrow): StatementIR[] => arrow.stmts ?? (emptyBodies.has(arrow.body) ? [] : [{ kind: 'return', expr: arrow.body }])

/** The callee of `(async () => { … })()` without its parentheses, so that the call is an async block. */
export function asyncCallee(callee: ExprIR): ExprIR {
  const fn = unparenExpr(callee)

  return fn.kind === 'arrow' && fn.async === true && fn.params.length === 0 ? { ...fn, body: { kind: 'literal', value: '' }, stmts: arrowStatements(fn) } : callee
}

/** An async arrow as a plain one that gives a promise: `(id) => (async () => { … })()`. */
export function promiseArrow(arrow: Arrow): Arrow {
  const { async: _async, stmts: _stmts, ...rest } = arrow
  const value = arrow.returnAnnot === undefined ? undefined : (awaitedType(arrow.returnAnnot) ?? arrow.returnAnnot)

  return { ...rest, ...(value === undefined ? {} : { returnAnnot: promiseOf(value) }), body: asyncBlock(arrowStatements(arrow), value ?? noValueOf(arrowStatements(arrow))) }
}

/** An async arrow where nobody reads what it gives: `(x) => { (async () => { … })() }`. */
export const effectArrow = <E extends ExprIR | undefined>(e: E): E | Arrow =>
  e?.kind === 'arrow' && e.async === true ? { ...e, async: false, body: { kind: 'literal', value: '' }, stmts: [{ kind: 'expr', expr: asyncBlock(arrowStatements(e), NO_VALUE) }] } : e

/** The statements of a callback nobody reads the result of: one that waits is started, and what called it goes on. */
export const startedCallback = (stmts: StatementIR[]): StatementIR[] => (containsAwait(stmts) ? [{ kind: 'expr', expr: asyncBlock(stmts, NO_VALUE) }] : stmts)

/** A function given where its result is read: an async one gives a promise. */
export const givesPromise = (e: ExprIR | undefined): ExprIR | undefined => (e?.kind === 'arrow' && e.async === true ? promiseArrow(e) : e)

const noValueOf = (stmts: readonly StatementIR[]): TypeIR | undefined => (bodyReturnsValue(stmts) ? undefined : NO_VALUE)

/** Make `d`, an async function, one that gives a promise. In place: the lists that hold it are read by identity. */
function givePromise(d: FunctionDecl): void {
  const value = isUntyped(d.returnType) ? noValueOf(d.body) : settledType(d.returnType)
  delete d.async
  d.returnType = promiseOf(value ?? { kind: 'unknown' })
  d.body = [{ kind: 'return', expr: asyncBlock(d.body, value) }]
}

/**
 * The names among `names` whose result `root` may read: whatever is not a call of its own (`save()` as a statement) or a
 * press handler of a built-in element, which reads no result. Any other component may wait for what its callback gives.
 */
function usedForResult(root: unknown, names: ReadonlySet<string>): Set<string> {
  const used = new Set<string>()
  /** `f(…)`, where nobody looks at what it gives; its arguments are looked at. */
  const unread = (e: ExprIR | undefined): void => {
    let x = e
    while (x?.kind === 'paren') x = x.inner
    if (x?.kind === 'call' && x.callee.kind === 'identifier' && x.optional !== true) return x.args.forEach(walk)
    // `ok() && save()`, `ok() ? save() : retry()`: only the last part gives the result.
    if (x?.kind === 'logical' && x.op !== '??') return void (walk(x.left), unread(x.right))
    if (x?.kind === 'ternary') return void (walk(x.cond), unread(x.then), unread(x.otherwise))
    walk(x)
  }
  const statements = (stmts: readonly StatementIR[], isRead: boolean): void => {
    for (const st of stmts) {
      if (st.kind === 'expr') unread(st.expr)
      else if (st.kind === 'return' && !isRead) unread(st.expr)
      else walk(mapNestedStatementLists(st, (list) => (statements(list, isRead), [])))
    }
  }
  const press = (handler: ExprIR): void => {
    if (handler.kind === 'identifier') return
    if (handler.kind !== 'arrow') return walk(handler)

    return handler.stmts === undefined ? unread(handler.body) : statements(handler.stmts, false)
  }
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) return isStatements(n) ? statements(n, true) : n.forEach(walk)
    if (n === null || typeof n !== 'object') return
    if (n instanceof Map || n instanceof Set) return [...n.values()].forEach(walk)
    const node = n as ExprIR | FunctionDecl
    if (node.kind === 'identifier') return void (names.has(node.name) && used.add(node.name))
    if (node.kind === 'function') return statements(node.body, !names.has(node.name) || used.has(node.name))
    if (node.kind !== 'jsx-element' || !readsNoResult(node)) return Object.values(node).forEach(walk)
    for (const attr of node.attrs) (attr.kind === 'event' ? press : walk)(attr.kind === 'event' ? attr.handler : attr.kind === 'attr' ? attr.value : attr.argument)
    walk(node.children)
  }
  // What a function gives is read where the function itself is: until nothing new is found.
  for (let before = -1; before !== used.size; ) {
    before = used.size
    walk(root)
  }

  return used
}

/** Whether `element` is known to do nothing with what its handlers give: those of the platform. */
function readsNoResult(element: JsxElementIR): boolean {
  const is = bindingOf(element)

  return is?.kind === 'tag' || is?.kind === 'made' || (is?.kind === 'package' && is.module === '@pyreon/primitives')
}

const isStatements = (list: readonly unknown[]): list is StatementIR[] =>
  list.length > 0 && list.every((s) => STATEMENTS.has((s as { kind?: string } | null)?.kind ?? ''))

const STATEMENTS = new Set<string>([
  'let', 'declare', 'assign', 'if', 'return', 'expr', 'while', 'for-of', 'break', 'continue', 'for-range', 'do-while', 'switch', 'throw', 'try',
] satisfies StatementIR['kind'][])

/** The functions of a file: its own, those of its stores and models, and those of its components. */
export interface FunctionLists {
  readonly helperFns: readonly FunctionDecl[]
  readonly members: readonly DeclIR[]
  readonly components: readonly { readonly decls: readonly DeclIR[]; readonly returnExpr: unknown }[]
}

/**
 * Give every async function of the file its promise: the functions of the file and of a store or a model, which any file
 * may wait for, and those of a component whose result something in the component may read.
 */
export function lowerAsyncFunctions(file: FunctionLists): void {
  for (const d of [...file.helperFns, ...file.members]) if (d.kind === 'function' && d.async === true) givePromise(d)
  for (const c of file.components) {
    const open = c.decls.filter((d): d is FunctionDecl => d.kind === 'function' && d.async === true)
    if (open.length === 0) continue
    const read = usedForResult([c.decls, c.returnExpr], new Set(open.map((d) => d.name)))
    for (const d of open) if (read.has(d.name)) givePromise(d)
  }
}

type Call = Extract<ExprIR, { kind: 'call' }>

/** A call of a function that the compiler or its runtime writes. */
export const runtimeCall = (name: string, ...args: ExprIR[]): Call => ({ kind: 'call', callee: madeIdentifier(name), args })

/** What `new Promise(…)` and `new Error(…)` call: the class of the runtime, and the error the emitters write into a file. */
export const NATIVE_PROMISE = 'PyreonPromise'
export const NATIVE_ERROR = 'PyreonThrown'

/** What `throw` throws, as a value. A text that is thrown itself (`throw 'no'`) is marked by a second argument. */
export const nativeError = (thrown: Extract<StatementIR, { kind: 'throw' }>): Call =>
  runtimeCall(NATIVE_ERROR, thrown.message ?? { kind: 'literal', value: '' }, ...(thrown.raw === true ? [{ kind: 'literal', value: true } as ExprIR] : []))

const isMade = (e: ExprIR, name: string): e is Call => {
  if (e.kind !== 'call' || e.callee.kind !== 'identifier' || e.callee.name !== name) return false

  return bindingOf(e.callee)?.kind === 'made'
}

export const isNativeError = (e: ExprIR): e is Call & { args: [ExprIR, ...ExprIR[]] } => isMade(e, NATIVE_ERROR)
export const isNewPromise = (e: ExprIR): e is Call & { args: [Arrow] } => isMade(e, NATIVE_PROMISE)

/**
 * `new Promise(start)`, where `start` is an arrow. A promise whose `resolve` is proven to be called without a value has
 * none; the type of any other is the one stated for it (`new Promise<T>(…)`) or for what it is returned to.
 */
export function newPromise(start: Arrow, value: TypeIR | undefined): Call {
  const resolve = start.params[0]
  const type = value ?? (resolve === undefined || givesNone([start.stmts, start.body], resolve) ? NO_VALUE : undefined)
  if (type === undefined) return runtimeCall(NATIVE_PROMISE, start)
  if (isNoValue(type) && resolve !== undefined) dropNothing(start, resolve)

  return runtimeCall(NATIVE_PROMISE, { ...start, returnAnnot: promiseOf(type) })
}

/** `undefined`, written where a value stands. */
export const isNothing = (e: ExprIR): boolean => (e.kind === 'literal' && e.value === null) || (e.kind === 'identifier' && e.name === 'undefined')

const isCallOf = (e: ExprIR, name: string): e is Call => e.kind === 'call' && e.callee.kind === 'identifier' && e.callee.name === name

/** Write `resolve(undefined)` as `resolve()` everywhere in `root`. */
function dropNothing(root: unknown, resolve: string): void {
  if (root === null || typeof root !== 'object') return
  if (isCallOf(root as ExprIR, resolve)) (root as Call).args = (root as Call).args.filter((arg) => !isNothing(arg))
  Object.values(root).forEach((n) => dropNothing(n, resolve))
}

/** Whether everything `root` does with `resolve` gives it no value: it calls it with none, or hands it to
 * `setTimeout`, which calls it with none. */
function givesNone(root: unknown, resolve: string): boolean {
  if (root === null || typeof root !== 'object') return true
  const e = root as ExprIR
  if (e.kind === 'identifier') return e.name !== resolve
  if (e.kind !== 'call' || e.callee.kind !== 'identifier') return Object.values(e).every((n) => givesNone(n, resolve))
  const { name } = e.callee
  const args = name === 'setTimeout' && bindingOf(e.callee)?.kind === 'free' && isNamed(e.args[0], resolve) ? e.args.slice(1) : e.args

  return args.every((arg) => (name === resolve ? isNothing(arg) : givesNone(arg, resolve)))
}

const isNamed = (e: ExprIR | undefined, name: string): boolean => e?.kind === 'identifier' && e.name === name

/** `function load(): Promise<User> { return new Promise(…) }`: the function says what the promise gives. */
export function typeReturnedPromises(stmts: readonly StatementIR[], returnType: TypeIR): void {
  if (!isPromiseType(returnType)) return
  for (const st of stmts) {
    if (st.kind === 'return' && st.expr !== undefined && isNewPromise(st.expr) && st.expr.args[0].returnAnnot === undefined) {
      st.expr.args[0] = { ...st.expr.args[0], returnAnnot: returnType }
    }
    for (const list of childStatementLists(st)) typeReturnedPromises(list, returnType)
  }
}

/** The methods of a promise, and the functions of `Promise` that have a native form. */
export const PROMISE_METHODS: ReadonlySet<string> = new Set(['then', 'catch', 'finally'])
export const PROMISE_FUNCTIONS: ReadonlySet<string> = new Set(['resolve', 'reject', 'all', 'race'])

/** `Promise.<name>(…)` */
export const staticFunction = (name: string, ...args: ExprIR[]): Call => ({ kind: 'call', callee: { kind: 'member', object: madeIdentifier('Promise'), property: name }, args })

/** The arguments of `Promise.<name>(…)`. */
export function staticCall(e: ExprIR, name: string): readonly ExprIR[] | undefined {
  const callee = e.kind === 'call' ? e.callee : undefined

  return callee?.kind === 'member' && callee.property === name && callee.object.kind === 'identifier' && callee.object.name === 'Promise' ? (e as Call).args : undefined
}

/** The type of what a promise of `t` gives; of `t` itself where that is no promise. */
export const settledType = (t: TypeIR): TypeIR => awaitedType(t) ?? t

/** What the emitters and the inference know about the names a callback reads. */
export interface PromiseScope {
  infer: (e: ExprIR) => TypeIR
  isSignal: (name: string) => boolean
  /** The type a function gives: `params` are the types of its parameters. */
  result: (params: { name: string; type: TypeIR }[], stmts: StatementIR[]) => TypeIR
}

/** What `callback` gives when it is called with values of the types `given`; a promise it gives is waited for. */
export function callbackResult(callback: ExprIR | undefined, given: readonly TypeIR[], scope: PromiseScope): TypeIR {
  if (callback === undefined) return NO_VALUE
  if (callback.kind !== 'arrow') {
    const fn = scope.infer(callback)
    const called = scope.infer({ kind: 'call', callee: callback, args: [] })

    return settledType(fn.kind === 'function' && fn.returnType.kind !== 'unknown' ? fn.returnType : called)
  }
  const stmts = arrowStatements(callback)
  if (!bodyReturnsValue(stmts) || (callback.stmts === undefined && isSignalWrite(callback.body, scope.isSignal))) return NO_VALUE
  if (callback.returnAnnot !== undefined && callback.returnAnnot.kind !== 'unknown') return settledType(callback.returnAnnot)

  return settledType(scope.result(callback.params.map((name, i) => ({ name, type: callback.paramTypes?.[i] ?? given[i] ?? { kind: 'unknown' } })), settledReturns(stmts)))
}

/** Whether `node` is `Promise`, or an async function that gives a value without waiting. Asked before `lowerAsyncFunctions`. */
export function makesPromise(node: object): boolean {
  const n = node as ExprIR | FunctionDecl
  if (n.kind === 'function') return n.async === true && !containsAwait(n.body) && bodyReturnsValue(n.body)

  return n.kind === 'identifier' && (n.name === 'Promise' || n.name === NATIVE_PROMISE) && ['free', 'made'].includes(bindingOf(n)?.kind ?? 'free')
}

/** `T` beside the `undefined` that `.catch((e) => { … })` gives after an error. */
const orUndefined = (t: TypeIR): TypeIR =>
  isNoValue(t) || (t.kind === 'union' && t.branches.some((b) => b.kind === 'undefined')) ? t : { kind: 'union', branches: [...(t.kind === 'union' ? t.branches : [t]), { kind: 'undefined' }] }

export const isNil = (t: TypeIR): boolean => t.kind === 'null' || t.kind === 'undefined'

/** The type of `Promise.<name>(first)`. */
function staticPromiseType(name: string, first: ExprIR | undefined, infer: (e: ExprIR) => TypeIR): TypeIR | undefined {
  if (name === 'reject') return promiseOf({ kind: 'unknown' })
  if (name === 'resolve') return promiseOf(first === undefined ? NO_VALUE : settledType(infer(first)))
  if (first === undefined || (name !== 'all' && name !== 'race')) return undefined
  const list = infer(first)
  // A list of promises of several types has no type of its own.
  const element = settledType(list.kind === 'array' ? list.element : first.kind === 'array' && first.elements[0] !== undefined ? infer(first.elements[0]) : { kind: 'unknown' })
  if (name === 'race') return promiseOf(element)

  return promiseOf(isNoValue(element) ? NO_VALUE : { kind: 'array', element })
}

/** What `stmts` give once it is settled: `return c ? p : v` has the type of `v`. */
const settledReturns = (stmts: StatementIR[]): StatementIR[] =>
  stmts.map((st) => (st.kind !== 'return' ? mapNestedStatementLists(st, settledReturns) : st.expr !== undefined && isChoice(unparenExpr(st.expr)) ? { ...st, expr: { kind: 'await', expr: st.expr } } : st))

/** The type of an expression that gives a promise; `undefined` for any other call. */
export function promiseCallType(e: Call, scope: PromiseScope): TypeIR | undefined {
  const { infer } = scope
  if (isAsyncBlock(e)) return e.callee.returnAnnot ?? promiseOf(bodyReturnsValue(e.callee.stmts) ? settledType(scope.result([], settledReturns(e.callee.stmts))) : NO_VALUE)
  if (isNativeError(e)) return ERROR_OBJECT
  if (isNewPromise(e)) return e.args[0].returnAnnot ?? promiseOf({ kind: 'unknown' })
  if (e.callee.kind !== 'member') return undefined
  const { object, property } = e.callee
  const [first] = e.args
  if (object.kind === 'identifier' && object.name === 'Promise') return staticPromiseType(property, first, infer)
  if (!PROMISE_METHODS.has(property)) return undefined
  const value = settledType(infer(object))
  if (property === 'finally') return promiseOf(value)
  if (property === 'then') return promiseOf(first === undefined ? value : callbackResult(first, [value], scope))
  const instead = callbackResult(first, [ERROR_OBJECT], scope)

  return promiseOf(isNoValue(instead) || isNil(instead) ? orUndefined(value) : value)
}

/** The name that a chain of reads and calls starts with: `api` of `api.users.load`. */
export function rootOf(e: ExprIR): IdentifierIR | undefined {
  let x = e
  while (x.kind === 'member' || x.kind === 'call') x = x.kind === 'member' ? x.object : x.callee

  return x.kind === 'identifier' ? x : undefined
}

/** What `callee` is, or the object it is read off, where that is a declaration of the app. */
export function calledInApp(callee: ExprIR): Extract<Binding, { kind: 'app' }> | undefined {
  const root = rootOf(callee)
  const is = bindingOf(callee) ?? (root && bindingOf(root))

  return is?.kind === 'app' ? is : undefined
}

/** A call in a list of promises. One of a function that the native project has (`declare function load(…)`) is a promise only when something waits for it. */
const inPromiseList = (e: ExprIR): ExprIR => (e.kind === 'call' && calledInApp(e.callee)?.native === true ? asyncBlock([{ kind: 'return', expr: { kind: 'await', expr: e } }], undefined) : e)

/** `const [a, b] = await Promise.all([x(), y()])`: each value keeps its own type, as in TypeScript. Changes `list`. */
export function spreadPromiseAll(list: StatementIR[]): void {
  let count = 0
  for (let i = 0; i < list.length; i++) {
    const st = list[i]!
    const all = st.kind === 'let' && st.expr.kind === 'await' ? staticCall(st.expr.expr, 'all')?.[0] : undefined
    if (st.kind !== 'let' || all?.kind !== 'array' || all.elements.some((el) => el.kind === 'spread')) continue
    const parts = elementsOf(st.name, list.slice(i + 1))
    if (parts.length === 0 || parts.some((part) => all.elements[part.at] === undefined) || mentions(list.slice(i + 1 + parts.length), st.name)) continue
    const names = all.elements.map(() => `__pyAll${++count}`)
    const wait = (expr: ExprIR): ExprIR => ({ kind: 'await', expr })
    const every = staticFunction('all', { kind: 'array', elements: names.map(madeIdentifier) })
    const spread: StatementIR[] = [
      ...all.elements.map((expr, at): StatementIR => ({ kind: 'let', name: names[at]!, expr: inPromiseList(expr) })),
      { kind: 'expr', expr: wait(every) },
      ...parts.map((part): StatementIR => ({ kind: 'let', name: part.name, expr: wait(madeIdentifier(names[part.at]!)) })),
    ]
    list.splice(i, 1 + parts.length, ...spread)
    i += spread.length - 1
  }
}

/** Whether `root` reads `name`. */
export function mentions(root: unknown, name: string): boolean {
  if (root === null || typeof root !== 'object') return false

  return isNamed(root as ExprIR, name) || Object.values(root).some((child) => mentions(child, name))
}

/** The statements that take `whole` apart: `let a = whole[0]`. */
function elementsOf(whole: string, next: readonly StatementIR[]): { name: string; at: number }[] {
  const parts: { name: string; at: number }[] = []
  for (const st of next) {
    const read = st.kind === 'let' && st.expr.kind === 'index' ? st.expr : undefined
    if (st.kind !== 'let' || read?.object.kind !== 'identifier' || read.object.name !== whole || read.index.kind !== 'literal') break
    parts.push({ name: st.name, at: Number(read.index.value) })
  }

  return parts
}
