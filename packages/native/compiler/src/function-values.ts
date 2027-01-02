// A function as a value: in a list, behind a condition, in a field, taken from a store.
//
// JavaScript calls whatever is there. Natively a call of something that is not known to be a function reads like the read
// of a signal, so `f()` became `f`: Swift refuses that line, and Kotlin drops it without a word.

import { bodyReturnsValue } from './async-function'
import { functionPathIn, type InferenceCtx, isNearerName } from './infer-type'
import { type ScopeBinding, walkScoped } from './scope-resolve'
import { thrownIn } from './source-location'
import { sameType } from './type-unify'
import type { DeclIR, ExprIR, StatementIR, TypeIR } from './types'

type FunctionType = Extract<TypeIR, { kind: 'function' }>
type FunctionDecl = Extract<DeclIR, { kind: 'function' }>
type Infer = (e: ExprIR, ctx: InferenceCtx) => TypeIR

const UNKNOWN: TypeIR = { kind: 'unknown' }

/** A function whose parameters and result are not known. */
export const ANY_FUNCTION: FunctionType = { kind: 'function', params: [], returnType: UNKNOWN }

const bare = (e: ExprIR): ExprIR => (e.kind === 'paren' ? bare(e.inner) : e)

const signature = (params: readonly { readonly type: TypeIR }[], returnType: TypeIR): FunctionType => ({ kind: 'function', params: params.map((p) => ({ type: p.type })), returnType })

/** The functions that give a value of which the type is not known: their own line says it on Kotlin, and Swift drops it. */
const GIVES_UNKNOWN = new WeakSet<TypeIR>()

/** The type of a declared function: with the result it states, or the `inferred` one. Nothing waits for an `async` one. */
function declaredType(d: FunctionDecl, inferred: TypeIR, isNothing: (e: ExprIR) => boolean): FunctionType {
  if (d.async === true) return signature(d.params, UNKNOWN)
  const type = signature(d.params, d.returnType.kind === 'unknown' ? inferred : d.returnType)
  if (type.returnType.kind === 'unknown' && returnedBy(d.body).some((e) => !isNothing(e))) GIVES_UNKNOWN.add(type)

  return type
}

/**
 * The functions in scope by name: those of the component, and those of the file that it does not hide. Of a function of
 * the file only the result is in `fileReturns`; `constants` has its whole type where it is known.
 */
export function functionsInScope(
  decls: readonly DeclIR[],
  props: readonly { readonly name: string }[],
  fileReturns: ReadonlyMap<string, TypeIR> | undefined,
  constants: ReadonlyMap<string, TypeIR> | undefined,
): ReadonlyMap<string, FunctionType> {
  const functions = new Map<string, FunctionType>()
  for (const [name, returnType] of fileReturns ?? []) functions.set(name, signature([], returnType))
  for (const [name, type] of constants ?? []) if (type.kind === 'function') functions.set(name, type)
  for (const p of props) functions.delete(p.name)
  for (const d of decls) {
    if (d.kind === 'function') functions.set(d.name, declaredType(d, UNKNOWN, () => false))
    else if (d.kind === 'value' && d.expr.kind === 'arrow') functions.set(d.name, ANY_FUNCTION)
    else if ('name' in d && typeof d.name === 'string') functions.delete(d.name)
  }

  return functions
}

/** The nil that `e` writes. */
function nilOf(e: ExprIR): 'null' | 'undefined' | undefined {
  if (e.kind === 'identifier' && e.name === 'undefined') return 'undefined'
  if (e.kind !== 'literal' || e.value !== null) return undefined

  return e.undefined === true ? 'undefined' : 'null'
}

/** What a function body returns; what an arrow inside it returns is not its own. */
function returnedBy(stmts: readonly StatementIR[]): ExprIR[] {
  const returned: ExprIR[] = []
  const walk = (n: unknown): void => {
    if (n === null || typeof n !== 'object') return
    const st = n as { kind?: string; expr?: ExprIR }
    if (st.kind === 'arrow') return
    if (st.kind === 'return' && st.expr !== undefined) returned.push(st.expr)
    Object.values(n).forEach(walk)
  }
  walk(stmts)

  return returned
}

/** Whether `e` is a call that is known to give nothing: of a function or a prop of that type, of the console, or the write of a signal. */
function givesNothing(e: ExprIR, ctx: InferenceCtx, infer: Infer): boolean {
  const x = bare(e)
  if (x.kind === 'ternary') return givesNothing(x.then, ctx, infer) && givesNothing(x.otherwise, ctx, infer)
  if (x.kind !== 'call') return false
  const type = functionTypeOf(x.callee, ctx, infer)
  if (type !== undefined) return type.kind === 'function' && type.returnType.kind === 'unknown' && type !== ANY_FUNCTION && !GIVES_UNKNOWN.has(type)
  if (x.callee.kind !== 'member' || x.callee.object.kind !== 'identifier') return false
  const { object, property } = x.callee

  return !isNearerName(object, ctx) && (object.name === 'console' || (ctx.signals.has(object.name) && (property === 'set' || property === 'update')))
}

/** The functions of a component with the results that were inferred for them. One may return what the next one gives. */
export function withResults(functions: InferenceCtx['functions'], decls: readonly FunctionDecl[], results: ReadonlyMap<string, TypeIR>, ctx: InferenceCtx, infer: Infer): ReadonlyMap<string, FunctionType> {
  const all = new Map(functions)
  const own = { ...ctx, functions: all }
  for (const d of [...decls, ...decls]) {
    const inside = { ...own, locals: new Map([...ctx.locals, ...d.params.map((p) => [p.name, p.type] as const)]) }
    all.set(d.name, declaredType(d, results.get(d.name) ?? UNKNOWN, (e) => givesNothing(e, inside, infer)))
  }

  return all
}

/** The type of an arrow, `undefined` where a part of it is not known. */
function arrowType(e: Extract<ExprIR, { kind: 'arrow' }>, ctx: InferenceCtx, infer: Infer): FunctionType | undefined {
  const own = infer(e, ctx)
  if (own.kind === 'function') return own
  const params = e.params.map((_, i) => ({ type: e.paramTypes?.[i] ?? UNKNOWN }))
  if (params.some((p) => p.type.kind === 'unknown') || e.async === true || e.returnAnnot !== undefined) return undefined
  if (e.stmts !== undefined) return bodyReturnsValue(e.stmts) ? undefined : signature(params, UNKNOWN)
  const inside = { ...ctx, locals: new Map([...ctx.locals, ...e.params.map((name, i) => [name, params[i]!.type] as const)]) }
  const result = infer(e.body, inside)

  return result.kind !== 'unknown' || givesNothing(e.body, inside, infer) ? signature(params, result) : undefined
}

/** The type of `e` where it gives a function, or one that may be missing; `undefined` where it gives something else, or nobody knows. */
export function functionTypeOf(e: ExprIR, ctx: InferenceCtx, infer: Infer): TypeIR | undefined {
  const x = bare(e)
  if (x.kind === 'arrow') return arrowType(x, ctx, infer) ?? ANY_FUNCTION
  if (x.kind === 'ternary') return eitherFunction([x.then, x.otherwise], ctx, infer)
  // A function is only ever falsy by being absent.
  if (x.kind === 'logical' && x.op !== '&&') return eitherFunction([x.left, x.right], ctx, infer, nilOf(bare(x.right)) === undefined)
  const type = x.kind === 'identifier' && !isNearerName(x, ctx) ? (ctx.functions?.get(x.name) ?? infer(x, ctx)) : infer(x, ctx)

  return type.kind === 'function' || (type.kind === 'union' && partsOf(type).fn !== undefined) ? type : undefined
}

type NilType = Extract<TypeIR, { kind: 'null' | 'undefined' }>
const isNil = (type: TypeIR): type is NilType => type.kind === 'null' || type.kind === 'undefined'

/** The function and the nils of a type; no function where it holds something else too. */
function partsOf(type: TypeIR): { fn: FunctionType | undefined; nils: NilType[] } {
  const branches = type.kind === 'union' ? type.branches : [type]
  const nils = branches.filter(isNil)
  const [fn, ...others] = branches.filter((b) => !isNil(b))

  return { fn: fn?.kind === 'function' && others.length === 0 ? fn : undefined, nils }
}

/** The type of what holds the one or the other function. */
export function eitherOf(a: FunctionType, b: FunctionType): FunctionType {
  if (!sameType(a, b)) return ANY_FUNCTION

  return GIVES_UNKNOWN.has(a) ? a : b
}

function eitherFunction(sides: readonly [ExprIR, ExprIR], ctx: InferenceCtx, infer: Infer, isFilled = false): TypeIR | undefined {
  const nils = new Set<'null' | 'undefined'>()
  let fn: FunctionType | undefined
  for (const [i, side] of sides.entries()) {
    const nil = nilOf(bare(side))
    const type = nil === undefined ? functionTypeOf(side, ctx, infer) : ({ kind: nil } as const)
    if (type === undefined) return undefined
    const parts = partsOf(type)
    // `f ?? g` has the nil of `f` no more.
    if (!(isFilled && i === 0)) for (const n of parts.nils) nils.add(n.kind)
    if (parts.fn === undefined) continue
    fn = fn === undefined ? parts.fn : eitherOf(fn, parts.fn)
  }
  if (fn === undefined || nils.size === 0) return fn

  return { kind: 'union', branches: [fn, ...[...nils].map((kind): TypeIR => ({ kind }))] }
}

/** A function whose type is known, or an optional one: a field can hold it. */
export const isKnownFunction = (t: TypeIR): boolean => {
  const { fn } = partsOf(t)

  return fn !== undefined && fn !== ANY_FUNCTION
}

/** What a loop over a value of type `t` gets each turn. */
export const itemTypeOf = (t: TypeIR): TypeIR | undefined => (t.kind === 'array' || t.kind === 'set' ? t.element : undefined)

/**
 * Whether `f()` as a statement of its own is a call although nobody knows what `f` holds: a loop variable, a parameter or
 * a local of a function. The read of a signal, which is spelled the same way, does nothing there.
 */
export const isCalledLocal = (binding: ScopeBinding | undefined): boolean => binding?.kind === 'local' && binding.own !== true

const stop = (node: object, message: string): never => {
  throw thrownIn(node, new Error(`[Pyreon] ${message}`))
}

/** A list of functions and other values has no type on either target, and neither can ask a value whether it is a function. */
export function refuseMixedList(e: Extract<ExprIR, { kind: 'array' }>, ctx: InferenceCtx, infer: Infer): void {
  const isFunction = (el: ExprIR): boolean | undefined => {
    if (el.kind === 'spread' || nilOf(bare(el)) !== undefined) return undefined
    if (functionTypeOf(el, ctx, infer) !== undefined) return true

    return infer(el, ctx).kind === 'unknown' ? undefined : false
  }
  const kinds = new Set(e.elements.map(isFunction))
  if (kinds.has(true) && kinds.has(false)) {
    stop(e, 'This list holds functions and other values. iOS and Android have one type for all elements of a list, and cannot tell a function from another value. Keep the functions in a list of their own.')
  }
}

/** Swift compares the elements of a set, and two functions cannot be compared there. */
export function refuseFunctionSet(e: ExprIR, element: TypeIR | undefined): void {
  if (element === undefined || partsOf(element).fn === undefined) return
  stop(e, 'A `Set` of functions cannot be built on iOS, which cannot compare two functions. Keep them in a list: `[save, close]`.')
}

/** Whether the first value of a signal holds functions that read or are something of the component. */
export function holdsOwnFunctions(initial: ExprIR, ctx: InferenceCtx, infer: Infer, resolve: (ref: Extract<ExprIR, { kind: 'identifier' }>) => ScopeBinding | undefined): boolean {
  if (functionPathIn(functionTypeOf(initial, ctx, infer) ?? infer(initial, ctx), []) === undefined) return false
  let isOwn = false
  walkScoped(initial, [], (x, isBound) => {
    if (x.kind === 'identifier' && !isBound(x.name)) isOwn ||= (resolve(x)?.kind ?? 'module') !== 'module'

    return isOwn
  })

  return isOwn
}

type Held = { readonly name: string; readonly type: TypeIR }

/** What a signal holds, where that is a function or a list of them. */
function functionsIn(d: Held, ctx: InferenceCtx): TypeIR | undefined {
  const type = d.type.kind === 'unknown' ? ctx.signals.get(d.name) : d.type

  return type === undefined || functionPathIn(type, []) === undefined ? undefined : type
}

export const holdsFunctions = (d: Held, ctx: InferenceCtx): boolean => functionsIn(d, ctx) !== undefined

/** An object type without a name (`{ id: string }`) has one native name for each place that writes it. */
const writesObject = (t: unknown): boolean => typeof t === 'object' && t !== null && ((t as TypeIR).kind === 'object' || Object.values(t).some(writesObject))

/** The type of a signal that holds functions, where all of it is known. */
export function signalFunctionType(d: Held, ctx: InferenceCtx): TypeIR | undefined {
  const type = functionsIn(d, ctx)

  return type === undefined || holdsAnyFunction(type) || writesObject(type) ? undefined : type
}

/** The warning for a signal of functions whose type is not known: Swift cannot call what it holds. */
export const untypedFunctionWarning = (name: string): string =>
  `signal '${name}' holds a function whose type is not known, so it does not build on iOS. State the type, with a named one for an object: \`signal<(row: Row) => void>(…)\`.`

/** Whether a function in `t` is one that `is` looks for. */
function holdsFunction(t: TypeIR, is: (fn: TypeIR) => boolean): boolean {
  if (t.kind === 'array' || t.kind === 'set') return holdsFunction(t.element, is)
  if (t.kind === 'map') return holdsFunction(t.value, is)

  return is(t) || (t.kind === 'union' && t.branches.some((b) => holdsFunction(b, is)))
}

/** Whether a function in `t` is one of which nothing is known. */
const holdsAnyFunction = (t: TypeIR): boolean => holdsFunction(t, (fn) => fn === ANY_FUNCTION)

/** Whether a function in `t` gives a value of which the type is not known: Kotlin reads it from the function, and a written type would drop it. */
export const givesUnknown = (t: TypeIR): boolean => holdsFunction(t, (fn) => GIVES_UNKNOWN.has(fn))
