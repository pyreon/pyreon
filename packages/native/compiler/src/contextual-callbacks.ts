/**
 * The type of the place a callback is written for: `run((n) => 'x' + n)`, `{ format: (n) => … }`, `return (n) => …`.
 *
 * TypeScript types the parameters and the result of such a function from there. Natively the closure gets the right type
 * from its place as well, but its BODY is lowered here, and `'x' + n` needs to know that `n` is a number. This pass writes
 * what the place says onto the function. What the author wrote there stays.
 *
 * A function that takes fewer arguments than its place gives (`xs.map(() => 'x')`) gets the rest as `_`: Swift and Kotlin
 * want each one named. A callback whose result is read as a condition (`xs.filter((x) => x)`) gives a boolean, by the
 * rule every condition follows (`truthiness.ts`).
 *
 * A place with two function types says nothing about a parameter, as in TypeScript: that is named and not guessed.
 */

import { recordArgumentTypes, recordPlaceType, writtenType } from './argument-types'
import { collectionArguments, isCollection } from './collection-arguments'
import { bindingOf, madeIdentifier } from './binding'
import { isUntypedEmptyArray, optionalLiteralCasts } from './expr-utils'
import { forEachChildExpr } from './expr-walk'
import { functionTypes, holdsFunctions } from './function-types'
import { callbackProp } from './handler-call'
import { inferComputedReturnType, inferType, isListOfNumbers, isTextOfEnum, localBindingType, namedEnum, registerComponentFnReturns, typeIsOptional, unwrapOptionalType, type InferenceCtx } from './infer-type'
import { isShape, typeByValue, type TypeObserver } from './literal-type'
import type { ImportedDeclarations } from './module-index'
import { declaredNames, shadowingNames } from './module-state'
import { authorsNames } from './own-names'
import { nilKindsOf, nilLiteralKind } from './nil-only'
import { primitiveHandlerValue } from './primitive-handlers'
import { unparenExpr } from './render-slots'
import { effectsOf } from './statement-operators'
import { ANY, fullyKnown, isAny } from './type-unify'
import type { MemberEmitScope } from './emit-context'
import type { AttrIR, ComponentIR, DeclIR, ExprIR, ModuleDeclIR, StatementIR, TypeIR } from './types'

type Arrow = Extract<ExprIR, { kind: 'arrow' }>
type Call = Extract<ExprIR, { kind: 'call' }>
type FunctionDecl = Extract<DeclIR, { kind: 'function' }>

/** What a function gives: a value of a type, a condition, or something nobody told. */
type Result = { readonly kind: 'value'; readonly type: TypeIR | undefined } | { readonly kind: 'condition' }

/** The function a method of a list is given: how many arguments it takes natively, and what the method reads of its result. */
interface ItemCallback {
  readonly type: Extract<TypeIR, { kind: 'function' }>
  readonly takes: number
  readonly isCondition: boolean
}

const NULL_INTO_UNKNOWN =
  'A `null` goes to a place of the type `unknown`. iOS and Android have one empty value for `null` and `undefined`, and what is read from there is ' +
  '`undefined`: its text is "undefined". Give the place a type that says `null`: `string | number | null`.'

const UNTOLD: Result = { kind: 'value', type: undefined }

/** What the body of a function with the written result `type` gives: of a promise, the value in it. */
const resultOf = (type: TypeIR | undefined): Result => ({ kind: 'value', type: type?.kind === 'typeRef' && type.name === 'Promise' ? type.args[0] : type })

const isKnown = (t: TypeIR | undefined): t is TypeIR => t !== undefined && t.kind !== 'unknown'

/** Whether a callback can have `t` written as its result: `void` says there is none. A promise is what the call gives, not the body. */
const isResult = (t: TypeIR): boolean => (t.kind === 'unknown' ? t.isVoid === true : t.kind !== 'typeRef' || t.name !== 'Promise')

/** The methods of a list that call their argument with an element: what they read of its result. */
const ITEM_CALLBACKS: ReadonlyMap<string, 'condition' | 'value'> = new Map([
  ...['every', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'some'].map((name) => [name, 'condition'] as const),
  ...['flatMap', 'forEach', 'map'].map((name) => [name, 'value'] as const),
])

/** The methods that give a list of the elements they are called on. */
const SAME_ELEMENTS: ReadonlySet<string> = new Set(['concat', 'filter', 'reverse', 'slice', 'sort', 'toReversed', 'toSorted'])

/** The functions of JavaScript that turn a value into another kind. */
const CONVERSIONS: ReadonlySet<string> = new Set(['Boolean', 'Number', 'String'])

/** `Boolean` handed on (`xs.filter(Boolean)`) as the arrow that calls it. */
const conversionOf = (name: ExprIR): Arrow => ({ kind: 'arrow', params: ['pyreonValue'], body: { kind: 'call', callee: name, args: [madeIdentifier('pyreonValue')] } })

/** The type of a function whose parameters have theirs written: what it takes is known, also where its result is not. */
function typeOfArrow(e: Arrow, ctx: InferenceCtx): TypeIR {
  const params = e.params.map((name, i) => ({ name, type: e.paramTypes?.[i] ?? { kind: 'unknown' as const } }))
  if (!params.every((p) => isKnown(p.type))) return { kind: 'unknown' }
  const own = inner(ctx)
  for (const p of params) own.locals.set(p.name, p.type)

  return { kind: 'function', params, returnType: e.returnAnnot ?? (e.stmts === undefined ? inferType(e.body, own) : { kind: 'unknown' }) }
}

/** The type of `e`; of objects no declared type describes, the one their literal shows. */
function typeOf(e: ExprIR, ctx: InferenceCtx): TypeIR {
  const type = inferType(e, ctx)
  const x = unparenExpr(e)
  if (x.kind === 'arrow' && type.kind === 'unknown') return typeOfArrow(x, ctx)
  if (x.kind === 'object' && type.kind === 'unknown') {
    const spread = (x.spreads ?? []).map((s) => typeOf(s, ctx))
    const fields = new Map(spread.flatMap((s) => (s.kind === 'object' ? s.fields.map((f) => [f.name, f.type] as const) : [])))
    for (const f of x.fields) fields.set(f.name, typeOf(f.value, ctx))

    return spread.every((s) => s.kind === 'object') ? { kind: 'object', fields: [...fields].map(([name, of]) => ({ name, type: of })) } : type
  }
  if (type.kind === 'unknown' && (x.kind === 'member' || x.kind === 'index' || x.kind === 'call')) return typeOfRead(x, ctx)
  const [first] = x.kind === 'array' ? x.elements : []
  if (first === undefined || first.kind === 'spread' || (type.kind === 'array' ? isKnown(type.element) : type.kind !== 'unknown')) return type

  return { kind: 'array', element: typeOf(first, ctx) }
}

/** What is read of an object or a list that only its literal describes: `[{ team, count: 1 }].map((x) => x.team)`. */
function typeOfRead(e: Extract<ExprIR, { kind: 'member' | 'index' | 'call' }>, ctx: InferenceCtx): TypeIR {
  const read = e.kind === 'call' ? e.callee : e
  if (read.kind !== 'member' && read.kind !== 'index') return { kind: 'unknown' }
  const type = typeOf(read.object, ctx)
  if (!isKnown(type)) return type
  const own = inner(ctx)
  own.locals.set('pyreonRead', type)
  const known = { ...read, object: madeIdentifier('pyreonRead') }

  return inferType(e.kind === 'call' ? { ...e, callee: known } : known, own)
}

/** `e` as a condition where its value is another one: `!!e`, and each side of `&&`, `||` and a choice on its own. */
function asCondition(e: ExprIR, ctx: InferenceCtx): ExprIR {
  if (e.kind === 'paren') return { ...e, inner: asCondition(e.inner, ctx) }
  if (e.kind === 'ternary') return { ...e, then: asCondition(e.then, ctx), otherwise: asCondition(e.otherwise, ctx) }
  if (e.kind === 'logical' && e.op !== '??') return { ...e, left: asCondition(e.left, ctx), right: asCondition(e.right, ctx) }
  const type = inferType(e, ctx)
  if (type.kind === 'boolean' || (type.kind === 'unknown' && !isAny(type))) return e
  // The emitters see less of an object without a declared type than this pass does.
  if (!optionalLiteralCasts.has(e)) optionalLiteralCasts.set(e, type)

  return { kind: 'unary', op: '!', argument: { kind: 'unary', op: '!', argument: e } }
}

/** The type of the signal that `mode.set(…)`, `mode.update(…)` or `useSettings().store.mode.set(…)` writes. */
function writtenSignal(callee: Extract<ExprIR, { kind: 'member' }>, args: readonly ExprIR[], ctx: InferenceCtx): TypeIR | undefined {
  if ((callee.property !== 'set' && callee.property !== 'update') || args.length !== 1) return undefined
  const { object } = callee
  const own = object.kind === 'identifier' && !ctx.locals.has(object.name) ? ctx.signals.get(object.name) : undefined
  const type = object.kind === 'member' ? inferType({ kind: 'call', callee: object, args: [] }, ctx) : own

  return isKnown(type) ? type : undefined
}

export interface MemberPlaces {
  readonly scope: MemberEmitScope
  readonly ctx: InferenceCtx
}

export interface CallbackPlaces {
  readonly components: readonly ComponentIR[]
  readonly helperFns: readonly FunctionDecl[]
  readonly moduleDecls: readonly ModuleDeclIR[]
  /** What a store or a model of the file declares, with the inference context of its functions. */
  readonly members: readonly MemberPlaces[]
  /** What other files of the app declare and this one imports. */
  readonly imported: Pick<ImportedDeclarations, 'components' | 'helperFns'>
  /** The inference context of a component's body; of the file for `null`. */
  readonly inferenceCtx: (component: ComponentIR | null) => InferenceCtx
  /** Hears of a callback whose place says nothing about its parameters. */
  readonly warn: (at: object, message: string) => void
  /** Hears of the types that values and their places have. */
  readonly types?: TypeObserver | undefined
}

/** A context whose locals can be set without touching those of `ctx`. */
const inner = (ctx: InferenceCtx): InferenceCtx => ({ ...ctx, locals: new Map(ctx.locals), objectLocals: new Map(ctx.objectLocals) })

class Pass {
  private readonly tags: ReadonlyMap<string, ComponentIR>
  /** The functions the walked body can call by name. */
  private functions: ReadonlyMap<string, FunctionDecl>
  private readonly fileFunctions: ReadonlyMap<string, FunctionDecl>
  /** What the constants of the file have as types where neither the source nor `inferenceCtx` tells it. */
  private readonly constants = new Map<string, TypeIR>()

  constructor(private readonly places: CallbackPlaces) {
    this.tags = new Map([...places.imported.components, ...places.components].map((c) => [c.name, c]))
    this.fileFunctions = new Map([...places.imported.helperFns, ...places.helperFns].map((f) => [f.name, f]))
    this.functions = this.fileFunctions
  }

  file(): void {
    const ctx = this.withState(this.places.inferenceCtx(null), new Set())
    for (const md of this.places.moduleDecls) {
      this.variable(md.initial, md.type, ctx)
      if (md.reactive === undefined && this.isUntold(md)) this.held(md.name, this.constants.get(md.name) ?? typeOf(md.initial, ctx))
    }
    for (const fn of this.places.helperFns) this.functionBody(fn, ctx)
  }

  /** `ctx` with the signals and computeds of the file, except those whose names are `hidden`. */
  private withState(ctx: InferenceCtx, hidden: ReadonlySet<string>): InferenceCtx {
    const moduleConsts = new Map(ctx.moduleConsts)
    ctx.moduleConsts = moduleConsts
    for (const [name, type] of this.constants) moduleConsts.set(name, type)
    for (const md of this.places.moduleDecls) {
      if (md.reactive === undefined && this.isUntold(md) && !isKnown(moduleConsts.get(md.name))) {
        const type = typeOf(md.initial, ctx)
        this.constants.set(md.name, type)
        moduleConsts.set(md.name, type)
      }
      if (md.reactive === undefined || hidden.has(md.name)) continue
      if (md.reactive.kind === 'computed') ctx.computeds.set(md.name, isKnown(md.type) ? md.type : typeOf(md.initial, ctx))
      else ctx.signals.set(md.name, this.isUntold(md) ? this.heldState(md.name, typeOf(md.initial, ctx)) : md.type)
    }

    return ctx
  }

  component(c: ComponentIR): void {
    const hidden = shadowingNames(c)
    const ctx = this.withState(this.places.inferenceCtx(c), hidden)
    this.declarations(c.decls, hidden, ctx, () => this.visit(c.returnExpr, ctx))
  }

  /** A store or a model. Behind a receiver (`self.add`) a bare name is the file's. */
  members({ scope, ctx }: MemberPlaces): void {
    const own = scope.receiver === undefined ? new Set([...declaredNames(scope.declarations), ...(scope.leftOut ?? [])]) : undefined
    this.declarations(scope.declarations, own, this.withState(ctx, own ?? new Set()))
  }

  /** `hidden`: the names of the file that mean something else here; without it the declarations are not called by name. */
  private declarations(decls: readonly DeclIR[], hidden: ReadonlySet<string> | undefined, ctx: InferenceCtx, rest?: () => void): void {
    if (this.places.types !== undefined) readResults(decls, ctx)
    for (const d of decls) this.untold(d, ctx)
    if (hidden !== undefined) {
      const own = decls.flatMap((d) => (d.kind === 'function' ? [[d.name, d] as const] : []))
      this.functions = new Map([...[...this.fileFunctions].filter(([name]) => !hidden.has(name)), ...own])
    }
    for (const d of decls) this.declaration(d, ctx)
    rest?.()
    this.functions = this.fileFunctions
  }

  /** The type of a variable without a written one, from its value. */
  private untold(d: DeclIR, ctx: InferenceCtx): void {
    if (d.kind === 'signal' && this.isUntold(d)) ctx.signals.set(d.name, this.heldState(d.name, typeOf(d.initial, ctx)))
    else if (d.kind === 'value' && this.isUntold(d)) ctx.valueConsts.set(d.name, this.held(d.name, typeOf(d.expr, ctx)))
    else if (d.kind === 'computed' && d.expr !== undefined && !isKnown(ctx.computeds.get(d.name))) ctx.computeds.set(d.name, typeOf(d.expr, ctx))
  }

  /** Whether the type of a variable has to come from its value. A look at the types asks also where only a shape is written. */
  private isUntold(d: { readonly type?: TypeIR | undefined }): boolean {
    return !isKnown(d.type) || (this.places.types !== undefined && isShape(d.type))
  }

  /** `type`, which the variable `name` has without having it written. One that the compiler made up is nothing to write a type on. */
  private held(name: string, type: TypeIR, spelling = (written: string): string => `const ${authorsNames(name)}: ${written} = …`): TypeIR {
    if (!name.startsWith('__py')) this.places.types?.hold(name, type, spelling)

    return type
  }

  private heldState(name: string, type: TypeIR): TypeIR {
    return this.held(name, type, (written) => `const ${authorsNames(name)} = signal<${written}>(…)`)
  }

  private declaration(d: DeclIR, ctx: InferenceCtx): void {
    if (d.kind === 'signal') this.variable(d.initial, d.type, ctx)
    else if (d.kind === 'value') this.variable(d.expr, d.type, ctx)
    else if (d.kind === 'function') this.functionBody(d, ctx)
    else if (d.kind === 'computed') {
      const given = ctx.computeds.get(d.name)
      if (given !== undefined) this.held(d.name, given, (type) => `const ${authorsNames(d.name)} = computed<${type}>(…)`)
      if (d.expr !== undefined) this.value(d.expr, d.type, ctx)
      if (d.body !== undefined) this.statements(d.body, inner(ctx), { kind: 'value', type: d.type })
    } else if (d.kind === 'on-mount') for (const body of [d.body, d.cleanup ?? []]) this.statements(body, inner(ctx), UNTOLD)
  }

  private functionBody(fn: FunctionDecl, ctx: InferenceCtx): void {
    const own = inner(ctx)
    for (const p of fn.params) {
      if (p.defaultValue !== undefined) this.value(p.defaultValue, p.type, ctx)
      own.locals.set(p.name, p.type)
    }
    this.statements(fn.body, own, resultOf(fn.returnType))
    const given = isKnown(fn.returnType) ? fn.returnType : ctx.helperReturns?.get(fn.name)
    if (given !== undefined) this.held(fn.name, given, (type) => `function ${authorsNames(fn.name)}(…): ${type}`)
  }

  /** `e` where a value of type `expected` is wanted, and everything inside it. */
  private value(e: ExprIR, expected: TypeIR | undefined, ctx: InferenceCtx): void {
    this.place(e, expected, ctx)
    this.visit(e, ctx)
  }

  /** The value of a variable with the type `written`. Of a shape only the fields are told: the variable has the type of its value (`typeByValue`). */
  private variable(e: ExprIR, written: TypeIR | undefined, ctx: InferenceCtx): void {
    this.place(e, written, ctx, this.places.types !== undefined)
    this.visit(e, ctx)
  }

  private place(e: ExprIR, expected: TypeIR | undefined, ctx: InferenceCtx, isOfVariable = false): void {
    if (expected !== undefined && isAny(expected)) this.anyValue(e, expected, ctx)
    if (!isKnown(expected)) return
    const isShapeOnly = isOfVariable && isShape(expected)
    if (!isShapeOnly) this.meet(e, expected, ctx)
    switch (e.kind) {
      case 'arrow':
        this.arrow(e, expected)

        return
      case 'paren':
        this.place(e.inner, expected, ctx, isOfVariable)

        return
      case 'ternary':
        this.place(e.then, expected, ctx, isOfVariable)
        this.place(e.otherwise, expected, ctx, isOfVariable)

        return
      case 'logical':
        if (e.op !== '&&') this.place(e.left, expected, ctx, isOfVariable)
        this.place(e.right, expected, ctx, isOfVariable)

        return
      case 'array':
        this.elements(e, unwrapOptionalType(expected), ctx, isOfVariable)

        return
      case 'call':
        this.list(e, unwrapOptionalType(expected), ctx)

        return
      case 'object':
        if (!isShapeOnly) this.literal(e, unwrapOptionalType(expected), ctx)
        for (const f of e.fields) this.place(f.value, fieldType(expected, f.name, ctx), ctx)
    }
  }

  /** `[a, ...rest]` where a list or a set is wanted: `a` is an element of it, and `rest` another one. */
  private elements(e: Extract<ExprIR, { kind: 'array' }>, expected: TypeIR, ctx: InferenceCtx, isOfVariable: boolean): void {
    if (expected.kind !== 'array' && expected.kind !== 'set') return
    for (const el of e.elements) {
      if (el.kind === 'spread') this.place(el.argument, expected, ctx, isOfVariable)
      else this.place(el, expected.element, ctx, isOfVariable)
    }
  }

  /** `e` where a value of any type goes. */
  private anyValue(e: ExprIR, expected: TypeIR, ctx: InferenceCtx): void {
    holdsAnything(e)
    if (expected.kind === 'unknown' && (nilLiteralKind(e) === 'null' || nilKindsOf(typeOf(e, ctx)).null)) this.places.warn(e, NULL_INTO_UNKNOWN)
  }

  /** `{ … }` where a declared record or a map is wanted. Two types can have the same fields: the place says which it is. */
  private literal(e: Extract<ExprIR, { kind: 'object' }>, expected: TypeIR, ctx: InferenceCtx): void {
    if (expected.kind === 'map' || (expected.kind === 'typeRef' && ctx.structs.has(expected.name))) recordPlaceType(e, expected)
  }

  /**
   * A call that makes the list wanted: what its callback gives is an element of it (`rows.map((row) => ({ … }))`), or for a
   * `flatMap` a part of it.
   */
  private list(e: Call, expected: TypeIR, ctx: InferenceCtx): void {
    if (expected.kind !== 'array' || !isKnown(expected.element) || e.callee.kind !== 'member') return
    const { object, property } = e.callee
    if (SAME_ELEMENTS.has(property)) this.place(object, expected, ctx)
    const isMap = property === 'map' || property === 'flatMap'
    const callback = isMap ? e.args[0] : property === 'from' && object.kind === 'identifier' && object.name === 'Array' ? e.args[1] : undefined
    if (callback?.kind !== 'arrow' || isKnown(callback.returnAnnot) || callback.async === true) return
    if (property !== 'flatMap') callback.returnAnnot = expected.element
    // `number[]` does not say whether its numbers are whole, and a list in the callback is written for what it holds.
    else if (!isListOfNumbers(expected)) callback.returnAnnot = expected
  }

  private arrow(e: Arrow, expected: TypeIR): void {
    const types = functionTypes(expected)
    const [type] = types
    const isUntyped = e.params.some((_, i) => !isKnown(e.paramTypes?.[i]))
    if (types.length !== 1 || type === undefined) {
      if (types.length > 1 && isUntyped) {
        this.places.warn(e, `The place this function is written for takes functions of ${types.length} types, so \`${e.params.join('`, `')}\` has no type natively and the native build fails. Write it on the parameter: \`(${e.params.map((p) => `${p}: …`).join(', ')}) =>\`.`)
      }

      return
    }
    e.paramTypes = e.params.map((_, i) => (isKnown(e.paramTypes?.[i]) ? e.paramTypes![i] : type.params[i]?.type))
    if (!isKnown(e.returnAnnot) && isResult(type.returnType)) e.returnAnnot = type.returnType
    takes(e, type.params.length, type.params.map((p) => p.type))
    if (type.returnType.kind === 'unknown' && type.returnType.isVoid === true) runs(e)
  }

  /** Look into `e` for places a callback is written for. */
  private visit(e: ExprIR, ctx: InferenceCtx): void {
    this.place(e, writtenType(e), ctx)
    if (e.kind === 'array' && e.elements.some(isUntypedEmptyArray)) this.emptyLists(e, ctx)
    if (e.kind === 'arrow') return this.arrowBody(e, ctx, e.paramTypes ?? [], resultOf(e.returnAnnot))
    if (e.kind === 'call') return this.call(e, ctx)
    if (e.kind === 'jsx-element') this.attributes(e.tag, e.attrs, ctx)
    if (this.places.types !== undefined) observe(e, ctx, this.places.types)
    const item = e.kind === 'jsx-element' && e.tag === 'For' ? itemType(e.attrs, ctx) : undefined
    forEachChildExpr(e, (child) => (item !== undefined && child.kind === 'arrow' ? this.eachItem(child, item, ctx) : this.visit(child, ctx)))
  }

  /** `[1, []]`: the empty list is one of the values of several kinds in the list around it. */
  private emptyLists(e: Extract<ExprIR, { kind: 'array' }>, ctx: InferenceCtx): void {
    const list = inferType(e, ctx)
    if (list.kind === 'array' && isAny(list.element)) e.elements.forEach(holdsAnything)
  }

  /** A function that `<For>` calls with each item: its child, and `by`. */
  private eachItem(e: Arrow, item: TypeIR, ctx: InferenceCtx): void {
    const given: readonly TypeIR[] = [item, { kind: 'number' }]
    this.arrowBody(e, ctx, e.params.map((_, i) => e.paramTypes?.[i] ?? given[i]), resultOf(e.returnAnnot))
  }

  private arrowBody(e: Arrow, ctx: InferenceCtx, types: readonly (TypeIR | undefined)[], result: Result): void {
    const own = inner(ctx)
    e.params.forEach((name, i) => {
      own.objectLocals.delete(name)
      own.locals.set(name, types[i] ?? { kind: 'unknown' })
    })
    if (e.stmts !== undefined && e.stmts.length > 0) return this.statements(e.stmts, own, result)
    if (result.kind === 'value') this.place(e.body, result.type, own)
    this.visit(e.body, own)
    if (result.kind === 'condition') e.body = asCondition(e.body, own)
  }

  private call(e: Call, ctx: InferenceCtx): void {
    this.visit(e.callee, ctx)
    const types = this.parameterTypes(e, ctx)
    this.argumentsOfValue(e, types, ctx)
    e.args = e.args.map((arg, i) => {
      const isCalled = functionTypes(types[i]).length > 0 || (i === 0 && e.callee.kind === 'member' && ITEM_CALLBACKS.has(e.callee.property))

      return isCalled && arg.kind === 'identifier' && CONVERSIONS.has(arg.name) && bindingOf(arg)?.kind === 'free' ? conversionOf(arg) : arg
    })
    e.args.forEach((arg, i) => {
      const callback = i === 0 ? this.itemCallback(e, ctx) : undefined
      if (callback !== undefined && arg.kind === 'arrow') return this.itemArrow(arg, callback, ctx)
      if (callback !== undefined) this.meet(arg, callback.type, ctx)
      this.value(arg, types[i], ctx)
    })
  }

  /** The arguments of a call that the emitters cannot look up: of a function value, and of a function of the component. */
  private argumentsOfValue(e: Call, types: readonly (TypeIR | undefined)[], ctx: InferenceCtx): void {
    const callee = unparenExpr(e.callee)
    const isLocal = callee.kind === 'identifier' && ctx.locals.has(callee.name)
    const declared = callee.kind === 'identifier' && !isLocal ? this.functions.get(callee.name) : undefined
    if (declared !== undefined) {
      if (declared !== this.fileFunctions.get(declared.name)) recordArgumentTypes(e, types)

      return
    }
    if (callee.kind === 'member' && types.some((type) => isWrittenForItsPlace(type, ctx)) && isCollection(inferType(callee.object, ctx))) return recordArgumentTypes(e, types)
    if (!isLocal && functionTypes(inferType(callee, ctx)).length !== 1) return
    // Natively a function value is given every argument it takes.
    while (e.args.length < types.length && typeIsOptional(types[e.args.length] ?? { kind: 'unknown' })) e.args.push({ kind: 'literal', value: null, undefined: true })
    recordArgumentTypes(e, types)
  }

  /** What a call says about its arguments. */
  private parameterTypes(e: Call, ctx: InferenceCtx): readonly (TypeIR | undefined)[] {
    const callee = unparenExpr(e.callee)
    if (callee.kind === 'identifier' && !ctx.locals.has(callee.name)) {
      const fn = this.functions.get(callee.name)
      if (fn !== undefined) return fn.params.map((p) => p.type)
    }
    if (callee.kind === 'member') {
      const ofCollection = collectionArguments(callee.property, unwrapOptionalType(inferType(callee.object, ctx)), e.args, (arg) => inferType(arg, ctx))
      const signal = writtenSignal(callee, e.args, ctx)
      if (signal !== undefined && (ofCollection === undefined || callee.object.kind === 'identifier')) return [callee.property === 'set' ? signal : { kind: 'function', params: [{ name: 'pyreonValue', type: signal }], returnType: signal }]
      if (ofCollection !== undefined) return ofCollection
    }
    const [type, ...others] = functionTypes(inferType(callee, ctx))

    return type === undefined || others.length > 0 ? [] : type.params.map((p) => p.type)
  }

  /** The function a method of a list calls with each element, and whether its result is a condition. */
  private itemCallback(e: Call, ctx: InferenceCtx): ItemCallback | undefined {
    if (e.args.length === 0 || e.callee.kind !== 'member') return undefined
    const read = ITEM_CALLBACKS.get(e.callee.property)
    const isOrder = e.callee.property === 'sort' || e.callee.property === 'toSorted'
    const isFold = e.callee.property === 'reduce' || e.callee.property === 'reduceRight'
    if (read === undefined && !isOrder && !isFold) return undefined
    const list = unwrapOptionalType(typeOf(e.callee.object, ctx))
    if (list.kind !== 'array') return undefined
    const seed = isFold && e.args[1] !== undefined ? inferType(e.args[1], ctx) : list.element
    const given: readonly TypeIR[] = isFold ? [seed, list.element, { kind: 'number' }] : isOrder ? [list.element, list.element] : [list.element, { kind: 'number' }]

    return { type: { kind: 'function', params: given.map((type, i) => ({ name: `pyreonGiven${i}`, type })), returnType: isFold && this.isOther(seed, inferType(e, ctx), ctx) ? seed : { kind: 'unknown' } }, takes: read === undefined ? 2 : 1, isCondition: read === 'condition' }
  }

  /** Whether one of the two is a union of texts and the other a text. To TypeScript both are a string, natively a value is one of them. */
  private isOther(a: TypeIR, b: TypeIR, ctx: InferenceCtx): boolean {
    return isTextOfEnum(a, b, ctx.enums) || isTextOfEnum(b, a, ctx.enums)
  }

  private itemArrow(arrow: Arrow, { type, takes: count, isCondition }: ItemCallback, ctx: InferenceCtx): void {
    takes(arrow, count, [])
    const given = type.params.map((p) => p.type)
    // A parameter is what the list hands over, and the result of a fold what it starts with.
    const own = (written: TypeIR | undefined, item: TypeIR | undefined): TypeIR | undefined => (written !== undefined && item !== undefined && this.isOther(written, item, ctx) ? item : written)
    arrow.paramTypes = arrow.paramTypes?.map((written, i) => own(written, given[i]))
    if (type.returnType.kind !== 'unknown') arrow.returnAnnot = type.returnType
    const types = arrow.params.map((_, i) => arrow.paramTypes?.[i] ?? given[i])
    this.arrowBody(arrow, ctx, types, isCondition ? { kind: 'condition' } : resultOf(arrow.returnAnnot))
  }

  /** Tell which type the value `e` has and which one its place has. */
  private meet(e: ExprIR, place: TypeIR, ctx: InferenceCtx): void {
    const named = e.kind === 'identifier' && !ctx.locals.has(e.name) ? this.functions.get(e.name) : undefined
    this.places.types?.meet(named === undefined ? typeOf(e, ctx) : { kind: 'function', params: named.params, returnType: named.returnType }, place)
  }

  private attributes(tag: string, attrs: readonly AttrIR[], ctx: InferenceCtx): void {
    const props = this.tags.get(tag)?.props
    for (const a of attrs) {
      if (a.kind === 'attr') this.place(a.value, props?.find((p) => p.name === a.name)?.type, ctx)
      else if (a.kind === 'event') {
        // An element runs its handlers and reads nothing of them; a component says so in its props.
        if (props === undefined) {
          givenValue(a.handler, primitiveHandlerValue(tag, a.name, () => attributeType(attrs, 'value', ctx)))
          runs(a.handler)
        } else this.place(a.handler, callbackProp(a.name, props).type, ctx)
      }
    }
  }

  private local(s: Extract<StatementIR, { kind: 'let' }>, ctx: InferenceCtx): void {
    if (s.declaredType !== undefined) s.declaredType = typeByValue(s.declaredType, s.expr)
    this.variable(s.expr, s.declaredType, ctx)
    const isShapeOnly = s.declaredType !== undefined && !isAny(s.declaredType) && this.isUntold({ type: s.declaredType })
    ctx.locals.set(s.name, this.held(s.name, isShapeOnly ? typeOf(s.expr, ctx) : this.boundType(s, ctx)))
  }

  /** The type a variable has: the declared one, where its value tells less. */
  private boundType(s: Extract<StatementIR, { kind: 'let' }>, ctx: InferenceCtx): TypeIR {
    const held = inferType(s.expr, ctx)
    if (fullyKnown(held) || holdsFunctions(s.declaredType)) return localBindingType(s, held, ctx)

    return isKnown(s.declaredType) ? s.declaredType : typeOf(s.expr, ctx)
  }

  private statements(list: readonly StatementIR[], ctx: InferenceCtx, result: Result): void {
    for (const s of list) this.statement(s, ctx, result)
  }

  private statement(s: StatementIR, ctx: InferenceCtx, result: Result): void {
    switch (s.kind) {
      case 'let':
        return this.local(s, ctx)
      case 'declare':
        ctx.locals.set(s.name, s.declaredType)

        return
      case 'assign':
        this.visit(s.target, ctx)
        this.value(s.value, inferType(s.target, ctx), ctx)

        return
      case 'return':
        if (s.expr === undefined) return
        this.value(s.expr, result.kind === 'value' ? result.type : undefined, ctx)
        if (result.kind === 'value' && !isKnown(result.type)) this.places.types?.same(result, typeOf(s.expr, ctx))
        if (result.kind === 'condition') s.expr = asCondition(s.expr, ctx)

        return
      case 'expr':
        return this.visit(s.expr, ctx)
      case 'throw':
        if (s.message !== undefined) this.visit(s.message, ctx)

        return
      default:
        this.blocks(s, ctx, (body, bind) => {
          const own = inner(ctx)
          bind?.(own)
          this.statements(body, own, result)
        })
    }
  }

  /** The statements that hold others: `nested` walks a block, with the variable a loop declares. */
  private blocks(s: StatementIR, ctx: InferenceCtx, nested: (body: readonly StatementIR[], bind?: (own: InferenceCtx) => void) => void): void {
    switch (s.kind) {
      case 'if':
        this.visit(s.cond, ctx)
        nested(s.then)
        if (s.elseBody !== undefined) nested(s.elseBody)

        return
      case 'while':
      case 'do-while':
        this.visit(s.cond, ctx)

        return nested(s.body)
      case 'for-of': {
        this.visit(s.iterable, ctx)
        const over = inferType(s.iterable, ctx)

        return nested(s.body, (own) => own.locals.set(s.item, over.kind === 'array' || over.kind === 'set' ? over.element : { kind: 'unknown' }))
      }
      case 'for-range':
        for (const e of [s.from, s.to, ...(s.step === undefined ? [] : [s.step])]) this.visit(e, ctx)

        return nested(s.body, (own) => own.locals.set(s.item, { kind: 'number' }))
      case 'switch':
        this.visit(s.discriminant, ctx)
        for (const c of s.cases) {
          for (const test of c.tests) this.visit(test, ctx)
          nested(c.body)
        }

        return
      case 'try':
        for (const body of [s.body, s.finallyBody]) if (body !== undefined) nested(body)
        if (s.catchBody !== undefined) nested(s.catchBody, (own) => s.catchParam !== undefined && own.locals.set(s.catchParam, { kind: 'unknown' }))
    }
  }
}

/** The types of what the functions, computeds and constants of `decls` give, where none is written. Each can read the others, in any order. */
function readResults(decls: readonly DeclIR[], ctx: InferenceCtx): void {
  const isOpen = (d: DeclIR): boolean =>
    (d.kind === 'function' && !isKnown(ctx.helperReturns?.get(d.name))) ||
    (d.kind === 'computed' && !isKnown(ctx.computeds.get(d.name))) ||
    (d.kind === 'value' && !isKnown(ctx.valueConsts.get(d.name)))
  let open = decls.filter(isOpen)
  for (let before = open.length + 1; open.length > 0 && open.length < before; ) {
    before = open.length
    registerComponentFnReturns([...decls], ctx)
    for (const d of open) {
      if (d.kind === 'computed') ctx.computeds.set(d.name, inferComputedReturnType(d, inner(ctx)))
      else if (d.kind === 'value') ctx.valueConsts.set(d.name, typeOf(d.expr, ctx))
    }
    open = open.filter(isOpen)
  }
}

/** Tell `types` what `e` itself says: which values are of one type in it, and what the fields of a literal hold. */
function observe(e: ExprIR, ctx: InferenceCtx, types: TypeObserver): void {
  if (e.kind === 'object') types.literal(e, (value) => typeOf(value, ctx))
  else if (e.kind === 'ternary') for (const side of [e.then, e.otherwise]) types.same(e, typeOf(side, ctx))
  else if ((e.kind === 'logical' && e.op !== '&&') || (e.kind === 'comparison' && (e.op === '==' || e.op === '!='))) for (const side of [e.left, e.right]) types.same(e, typeOf(side, ctx))
  else if (e.kind === 'array') {
    for (const el of e.elements) {
      const type = typeOf(el.kind === 'spread' ? el.argument : el, ctx)
      if (el.kind !== 'spread') types.same(e, type)
      else if (type.kind === 'array' || type.kind === 'set') types.same(e, type.element)
    }
  }
}

/** Whether a value is spelled for the type of its place natively: a text, a case of an enum, a declared record, a list of them. */
function isWrittenForItsPlace(type: TypeIR | undefined, ctx: InferenceCtx): boolean {
  if (type === undefined) return false
  const own = unwrapOptionalType(type)
  if (own.kind === 'array') return isWrittenForItsPlace(own.element, ctx)

  return own.kind === 'string' || own.kind === 'map' || namedEnum(own, ctx.enums) !== undefined || (own.kind === 'typeRef' && ctx.structs.has(own.name))
}

/** The type of the field `name` of an object of type `expected`. */
function fieldType(expected: TypeIR, name: string, ctx: InferenceCtx): TypeIR | undefined {
  const type = unwrapOptionalType(expected)
  if (type.kind === 'object') return type.fields.find((f) => f.name === name)?.type
  if (type.kind === 'map') return type.value

  return type.kind === 'typeRef' ? ctx.structs.get(type.name)?.get(name) : undefined
}

/** `e` is called for what it does: an operator that is its whole body decides what runs. */
function runs(e: ExprIR): void {
  if (e.kind !== 'arrow' || e.stmts !== undefined) return
  const stmts = effectsOf(e.body)
  if (stmts === null) return
  e.stmts = stmts
  e.body = { kind: 'literal', value: '' }
}

/** The type of an item of the list that `<For each>` goes through. */
function itemType(attrs: readonly AttrIR[], ctx: InferenceCtx): TypeIR | undefined {
  const list = unwrapOptionalType(attributeType(attrs, 'each', ctx))

  return list.kind === 'array' && isKnown(list.element) ? list.element : undefined
}

/** The type of the attribute `name` of an element; of a signal handed on by its name, the one of its value. */
function attributeType(attrs: readonly AttrIR[], name: string, ctx: InferenceCtx): TypeIR {
  const value = attrs.find((a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === name)?.value
  if (value === undefined) return { kind: 'unknown' }
  const read = value.kind === 'arrow' ? value.body : value

  return (read.kind === 'identifier' && !ctx.locals.has(read.name) ? ctx.signals.get(read.name) : undefined) ?? inferType(read, ctx)
}

/** `[]` where any value goes. Natively a list is one of something, so this one is a list of any values. */
function holdsAnything(e: ExprIR): void {
  if (e.kind === 'paren') holdsAnything(e.inner)
  else if (e.kind === 'ternary') for (const side of [e.then, e.otherwise]) holdsAnything(side)
  else if (e.kind === 'logical') for (const side of [e.left, e.right]) holdsAnything(side)
  else if (e.kind === 'array' && isUntypedEmptyArray(e)) e.elementType = ANY
}

/** `e` is called with a value of type `type`. */
function givenValue(e: ExprIR, type: TypeIR | undefined): void {
  if (type === undefined || e.kind !== 'arrow' || e.params.length === 0 || isKnown(e.paramTypes?.[0])) return
  e.paramTypes = [type, ...(e.paramTypes ?? []).slice(1)]
}

/** Give `e` the parameters its place has beyond those it names. */
function takes(e: Arrow, count: number, types: readonly TypeIR[]): void {
  const missing = count - e.params.length
  if (missing <= 0) return
  const given = e.params.map((_, i) => e.paramTypes?.[i])
  e.params = [...e.params, ...Array.from({ length: missing }, () => '_')]
  e.paramTypes = [...given, ...Array.from({ length: missing }, (_, i) => types[given.length + i])]
}

/** Write the type of its place onto every callback of the file. */
export function typeCallbacksByTheirPlace(places: CallbackPlaces): void {
  const pass = new Pass(places)
  pass.file()
  for (const c of places.components) pass.component(c)
  for (const m of places.members) pass.members(m)
}
