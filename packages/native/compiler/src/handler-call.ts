/**
 * Event handlers given by anything but an arrow: `onPress={save}`, `onPress={props.onSave}`, `onPress={on() ? add : sub}`,
 * `onChangeText={draft.set}`.
 *
 * A native handler is a closure around the CALL, so the handler as a value inside it runs nothing: `{ save }` compiles
 * on Android and the press does nothing. An inline arrow is that closure already. Everything else becomes one here, with
 * the arguments its slot gives (none for a press, the new value for a `<Field onChangeText>`, whatever the prop's type
 * says for a component's `on…` prop):
 *
 *   save                     → (newValue) => save(newValue), or () => save() when `save` takes nothing
 *   on() ? add : undefined   → () => { if (on()) add() }
 *   props.go ?? close        → () => (props.go ?? close)()
 *   acts.go                  → () => acts.go(), or acts.go?.() when it may be missing
 *
 * A name that is called without arguments stays as it is: the emitters write `{ save() }` for it.
 */
import { madeIdentifier } from './binding'
import { itemTypeOf } from './function-values'
import { typeIsFunctionOrOptionalFunction, typeIsOptional, unwrapOptionalType } from './infer-type'
import { unparenExpr } from './render-slots'
import { walkScoped } from './scope-resolve'
import { withFactsOf } from './source-location'
import type { DeclIR, ExprIR, PropIR, StatementIR, TypeIR } from './types'

type Arrow = Extract<ExprIR, { kind: 'arrow' }>
type Identifier = Extract<ExprIR, { kind: 'identifier' }>

/** The parameter a handler's new value is bound to, when the source names none. */
const VALUE_PARAM = 'newValue'

interface FunctionLike {
  readonly name: string
  readonly params: readonly unknown[]
}

/** How many parameters each function takes, by name. */
export function functionArities(fns: readonly FunctionLike[]): Map<string, number> {
  return new Map(fns.map((f) => [f.name, f.params.length]))
}

/** The same for what a component sees: the file's helpers, hidden by its own props and declarations of the same name. */
export function componentArities(
  c: { readonly props: readonly PropIR[]; readonly decls: readonly DeclIR[] },
  helpers: ReadonlyMap<string, number>,
): Map<string, number> {
  const arities = new Map(helpers)
  const record = (name: string, arity: number | undefined): void => {
    if (arity === undefined) arities.delete(name)
    else arities.set(name, arity)
  }
  for (const p of c.props) {
    const type = unwrapOptionalType(p.type)
    record(p.name, type.kind === 'function' ? type.params.length : undefined)
  }
  for (const d of c.decls) if ('name' in d && typeof d.name === 'string') record(d.name, d.kind === 'function' ? d.params.length : undefined)

  return arities
}

/** The arguments a slot calls its handler with: the type of each, where it is known. */
export type HandlerSlot = readonly (TypeIR | undefined)[]

export const NO_ARGUMENTS: HandlerSlot = []

/** What the emitter knows about the names a handler reads. */
export interface HandlerScope {
  /** How many parameters the function `ref` names takes; undefined when it names no function in scope. */
  readonly arity: (ref: Identifier | string) => number | undefined
  /** A signal or computed in scope. */
  readonly isState: (name: string) => boolean
  /** The component's props binding (`props`), when it has one. */
  readonly propsParam: string | undefined
  readonly infer: (e: ExprIR) => TypeIR
  readonly warn: (message: string) => void
}

/** The function that `e` gives, without parentheses and `!`, which change nothing at run time. */
export function plainFunction(e: ExprIR): ExprIR {
  const x = unparenExpr(e)

  return x.kind === 'unary' && x.op === 'non-null' ? plainFunction(x.argument) : x
}

/** A handler that does nothing: `undefined`, `null`, `false`. */
const isNothing = (e: ExprIR): boolean => (e.kind === 'identifier' && e.name === 'undefined') || (e.kind === 'literal' && (e.value === null || e.value === false))

/** The prop `e` reads (`props.save`), when it reads one. */
const propOf = (e: ExprIR, scope: HandlerScope): string | undefined =>
  e.kind === 'member' && e.object.kind === 'identifier' && e.object.name === scope.propsParam ? e.property : undefined

/** `draft.set`, the setter of a signal, which takes the value. */
const isSetter = (e: ExprIR, scope: HandlerScope): boolean =>
  e.kind === 'member' && e.property === 'set' && e.object.kind === 'identifier' && scope.isState(e.object.name)

/** How many of `available` arguments `fn` takes; all of them when its type is not known. */
export function argumentsTaken(fn: ExprIR, available: number, scope: HandlerScope): number {
  const named = fn.kind === 'identifier' ? scope.arity(fn) : scope.arity(propOf(fn, scope) ?? '')
  const type = named === undefined && !isSetter(fn, scope) ? unwrapOptionalType(scope.infer(fn)) : undefined
  if (fn.kind === 'logical') return Math.max(argumentsTaken(plainFunction(fn.left), available, scope), argumentsTaken(plainFunction(fn.right), available, scope))

  return Math.min(available, named ?? (type?.kind === 'function' ? type.params.length : available))
}

/** The state a choice depends on, by name; what an arrow inside it reads is read later, when the arrow runs. */
function stateRead(e: ExprIR, scope: HandlerScope): string | undefined {
  let found: string | undefined
  walkScoped(e, [], (x, isBound) => {
    if (x.kind === 'call' && x.callee.kind === 'identifier' && scope.isState(x.callee.name) && !isBound(x.callee.name)) found ??= x.callee.name

    return found !== undefined || x.kind === 'arrow'
  })

  return found
}

/** `handler` as the emitters write it: an arrow, or the name of a function that is called without arguments. */
export function calledHandler(handler: ExprIR, slot: HandlerSlot, scope: HandlerScope, valueName = VALUE_PARAM): ExprIR {
  const fn = plainFunction(handler)
  if (fn.kind === 'arrow') return fn
  const isName = fn.kind === 'identifier' ? scope.arity(fn) !== undefined : propOf(fn, scope) !== undefined && scope.arity(propOf(fn, scope)!) !== undefined
  if (isName && !typeIsOptional(scope.infer(fn)) && argumentsTaken(fn, slot.length, scope) === 0) return fn

  const params = parameterNames(handler, slot.length, valueName)
  let isAsync = false
  let choice: string | undefined
  const call = (callee: ExprIR): StatementIR[] => {
    const args = params.slice(0, argumentsTaken(callee, params.length, scope)).map(madeIdentifier)
    choice ??= stateRead(callee, scope)

    return [{ kind: 'expr', expr: { kind: 'call', callee, args, ...(typeIsOptional(scope.infer(callee)) ? { optional: true } : {}) } }]
  }
  const run = (e: ExprIR): StatementIR[] => {
    const f = plainFunction(e)
    if (isNothing(f)) return []
    if (f.kind === 'arrow') {
      isAsync ||= f.async === true

      return inlined(f, params, slot)
    }
    if (f.kind === 'ternary' || (f.kind === 'logical' && f.op === '&&')) {
      const [cond, then, otherwise] = f.kind === 'ternary' ? [f.cond, run(f.then), run(f.otherwise)] : [f.left, run(f.right), []]
      choice ??= stateRead(cond, scope)

      return [{ kind: 'if', cond, then, ...(otherwise.length > 0 ? { elseBody: otherwise } : {}) }]
    }
    // A function is only ever falsy by being absent, so `||` between functions is `??`.
    if (f.kind === 'logical' && typeIsFunctionOrOptionalFunction(scope.infer(f.left))) return call(isNothing(plainFunction(f.right)) ? f.left : { ...f, op: '??' })

    return call(f)
  }
  const stmts = run(fn)
  if (choice !== undefined) scope.warn(chosenFromState(choice))
  const [only] = stmts
  const body: Pick<Arrow, 'body' | 'stmts'> =
    stmts.length === 1 && only!.kind === 'expr' ? { body: only!.expr } : { body: { kind: 'literal', value: '' }, ...(stmts.length > 0 ? { stmts } : {}) }

  return { kind: 'arrow', params, paramTypes: [...slot], ...body, ...(isAsync ? { async: true } : {}) }
}

/** The `on…` prop an event names. The event is in lower case (`onPickItem` is `pickitem`), so its spelling is the prop's. */
export function callbackProp(event: string, props: readonly { readonly name: string; readonly type: TypeIR }[]): { readonly name: string; readonly type?: TypeIR } {
  return props.find((p) => p.name.toLowerCase() === `on${event}`) ?? { name: `on${event[0]!.toUpperCase()}${event.slice(1)}` }
}

/**
 * A callback given to a component's `on…` prop of type `type`. A closure names every argument that type has, so a name
 * that is called without arguments is written out too.
 */
export function calledCallback(handler: ExprIR, type: TypeIR | undefined, scope: HandlerScope): ExprIR {
  const fn = type === undefined ? undefined : unwrapOptionalType(type)
  const slot = fn?.kind === 'function' ? fn.params.map((p) => p.type) : NO_ARGUMENTS
  const called = calledHandler(handler, slot, scope)
  if (called.kind === 'arrow') return namingParameters(called, fn)
  if (slot.length === 0) return called

  return { kind: 'arrow', params: parameterNames(handler, slot.length, VALUE_PARAM), body: { kind: 'call', callee: called, args: [] } }
}

/** What an arrow runs, its parameters bound to the slot's. */
function inlined(fn: Arrow, params: readonly string[], slot: HandlerSlot): StatementIR[] {
  const bound = fn.params.slice(0, params.length).map((name, i): StatementIR => {
    const type = fn.paramTypes?.[i] ?? slot[i]

    return { kind: 'let', name, expr: madeIdentifier(params[i]!), ...(type === undefined ? {} : { declaredType: type }) }
  })
  if (fn.stmts !== undefined && fn.stmts.length > 0) return [...bound, ...fn.stmts]

  return fn.body.kind === 'literal' && fn.body.value === '' ? [] : [...bound, { kind: 'expr', expr: fn.body }]
}

/** Parameter names no name in `handler` collides with. */
function parameterNames(handler: ExprIR, count: number, base: string): string[] {
  const used = new Set<string>()
  walkScoped(handler, [], (e) => {
    if (e.kind === 'identifier') used.add(e.name)
    // A props member is written as the bare property.
    if (e.kind === 'member') used.add(e.property)
    if (e.kind === 'arrow') for (const p of e.params) used.add(p)

    return false
  })

  return Array.from({ length: count }, (_, i) => {
    let name = i === 0 ? base : `${base}${i + 1}`
    while (used.has(name)) name += '_'

    return name
  })
}

const chosenFromState = (state: string): string =>
  `An event handler is chosen by an expression that reads \`${state}()\`. On iOS and Android the choice is made at every press or change; on the web it is made once, when the component is created. ` +
  `Choose inside the handler, so every target does it when the event happens: \`onPress={() => (${state}() ? add() : remove())}\`.`

/** Whether a component reads what its callback gives. It does unless the type of the prop says the callback gives nothing. */
export function readsResult(type: TypeIR | undefined): boolean {
  const fn = type === undefined ? undefined : unwrapOptionalType(type)
  if (fn?.kind !== 'function') return true

  // `void` and `unknown` are one type here.
  return fn.returnType.kind !== 'unknown' && fn.returnType.kind !== 'undefined'
}

/** The methods of a list that call their argument with an element, its position and the list. */
const CALLED_WITH_ITEMS = new Set(['every', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'flatMap', 'forEach', 'map', 'some'])

/** Those that call it with two values: what it gave before and an element, or two elements. */
const CALLED_WITH_TWO = new Set(['reduce', 'reduceRight', 'sort', 'toSorted'])

/** `value` with each arrow it may give changed by `change`; `value` itself where none is. */
function mapArrows(value: ExprIR, change: (fn: Arrow) => Arrow): ExprIR {
  if (value.kind === 'arrow') return change(value)
  const inside = <E extends ExprIR, K extends keyof E>(e: E, ...keys: K[]): E => {
    const parts = keys.map((key) => [key, mapArrows(e[key] as ExprIR, change)] as const)

    return parts.every(([key, part]) => part === e[key]) ? e : withFactsOf(e, { ...e, ...Object.fromEntries(parts) })
  }
  if (value.kind === 'paren') return inside(value, 'inner')
  if (value.kind === 'ternary') return inside(value, 'then', 'otherwise')

  return value.kind === 'logical' ? inside(value, 'left', 'right') : value
}

/**
 * `value`, a function that is given `given` values, with a `_` for each one that its arrows leave out: `(x) => x * 2`,
 * `() => 0`. JavaScript drops those values; a native closure names them all.
 */
export const namingAll = (value: ExprIR, given: number): ExprIR =>
  mapArrows(value, (fn) => (fn.params.length >= given ? fn : withFactsOf(fn, { ...fn, params: Array.from({ length: given }, (_, i) => fn.params[i] ?? '_') })))

const isStated = (t: TypeIR | undefined): boolean => t !== undefined && t.kind !== 'unknown'

/** The same for a value written where one of type `expected` stands, which also says what the arrows leave untyped. */
export function namingParameters(value: ExprIR, expected: TypeIR | undefined): ExprIR {
  const type = expected === undefined ? undefined : unwrapOptionalType(expected)
  if (type?.kind !== 'function') return value

  return mapArrows(namingAll(value, type.params.length), (fn) => {
    const own = fn.paramTypes ?? []
    const paramTypes = fn.params.map((_, i) => (isStated(own[i]) ? own[i] : (type.params[i]?.type ?? own[i])))
    const returnAnnot = isStated(fn.returnAnnot) || !isStated(type.returnType) ? fn.returnAnnot : type.returnType
    if (paramTypes.every((t, i) => t === own[i]) && returnAnnot === fn.returnAnnot) return fn

    return withFactsOf(fn, { ...fn, paramTypes, ...(returnAnnot === undefined ? {} : { returnAnnot }) })
  })
}

/** `fn` as an arrow of `count` parameters that gives it the first `taken`: neither target has a bare name for every method. */
export function closureOf(fn: ExprIR, count: number, taken = count, types?: readonly TypeIR[]): Arrow {
  const params = parameterNames(fn, count, 'pyreonItem')

  return { kind: 'arrow', params, ...(types === undefined ? {} : { paramTypes: params.map((_, i) => types[i]) }), body: { kind: 'call', callee: fn, args: params.slice(0, taken).map(madeIdentifier) } }
}

/**
 * `names.forEach(cart.store.buy)`, and `names.map(label)` where `label` also takes the position: the call with an arrow
 * that gives the function what the web gives it. An arrow gets a `_` for what it leaves out: `names.map(() => 0)`. The
 * same call where the argument alone does.
 */
export function calledWithItems(e: Extract<ExprIR, { kind: 'call' }>, scope: HandlerScope): typeof e {
  if (e.callee.kind !== 'member' || e.args.length === 0) return e
  const { object, property } = e.callee
  const given = CALLED_WITH_ITEMS.has(property) ? 1 : CALLED_WITH_TWO.has(property) ? 2 : 0
  if (given === 0) return e
  const fn = plainFunction(e.args[0]!)
  const withFunction = (made: ExprIR): typeof e => withFactsOf(e, { ...e, args: [made, ...e.args.slice(1)] })
  if (fn.kind === 'arrow') {
    const named = namingAll(fn, given)
    // A `Map` gives its callback a value and a key, and a method of the app what its type says.
    const isOwn = named !== fn && (scope.infer(object).kind === 'map' || scope.infer(e.callee).kind === 'function')

    return named === fn || isOwn ? e : withFunction(named)
  }
  if (given !== 1 || (fn.kind !== 'identifier' && fn.kind !== 'member')) return e
  const type = unwrapOptionalType(scope.infer(fn))
  // A method of a hook names no type; it takes the element.
  const taken = fn.kind === 'identifier' ? scope.arity(fn) : type.kind === 'function' ? type.params.length : 1
  if (taken === undefined || (fn.kind === 'identifier' && taken === 1) || itemTypeOf(scope.infer(object)) === undefined) return e

  return withFunction(closureOf(fn, Math.max(1, Math.min(taken, 2)), Math.min(taken, 2)))
}
