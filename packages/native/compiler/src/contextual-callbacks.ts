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

import { recordArgumentTypes, recordPlaceType } from './argument-types'
import { collectionArguments, isCollection } from './collection-arguments'
import { bindingOf, madeIdentifier } from './binding'
import { optionalLiteralCasts } from './expr-utils'
import { forEachChildExpr } from './expr-walk'
import { functionTypes, holdsFunctions } from './function-types'
import { callbackProp } from './handler-call'
import { inferType, localBindingType, namedEnum, typeIsOptional, unwrapOptionalType, type InferenceCtx } from './infer-type'
import { shadowingNames } from './module-state'
import { primitiveHandlerValue } from './primitive-handlers'
import { unparenExpr } from './render-slots'
import { effectsOf } from './statement-operators'
import { fullyKnown, isAny } from './type-unify'
import type { AttrIR, ComponentIR, DeclIR, ExprIR, ModuleDeclIR, StatementIR, TypeIR } from './types'

type Arrow = Extract<ExprIR, { kind: 'arrow' }>
type Call = Extract<ExprIR, { kind: 'call' }>
type FunctionDecl = Extract<DeclIR, { kind: 'function' }>

/** What a function gives: a value of a type, a condition, or something nobody told. */
type Result = { readonly kind: 'value'; readonly type: TypeIR | undefined } | { readonly kind: 'condition' }

const UNTOLD: Result = { kind: 'value', type: undefined }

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

/** The type of `e`; of objects no declared type describes, the one their literal shows. */
function typeOf(e: ExprIR, ctx: InferenceCtx): TypeIR {
  const type = inferType(e, ctx)
  const x = unparenExpr(e)
  if (x.kind === 'object' && type.kind === 'unknown' && (x.spreads?.length ?? 0) === 0) {
    return { kind: 'object', fields: x.fields.map((f) => ({ name: f.name, type: typeOf(f.value, ctx) })) }
  }
  const [first] = x.kind === 'array' ? x.elements : []
  if (first === undefined || first.kind === 'spread' || (type.kind === 'array' ? isKnown(type.element) : type.kind !== 'unknown')) return type

  return { kind: 'array', element: typeOf(first, ctx) }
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

export interface CallbackPlaces {
  readonly components: readonly ComponentIR[]
  readonly helperFns: readonly FunctionDecl[]
  readonly moduleDecls: readonly ModuleDeclIR[]
  /** What other files of the app declare and this one imports. */
  readonly imported: { readonly functions: readonly FunctionDecl[]; readonly components: readonly ComponentIR[] }
  /** The inference context of a component's body; of the file for `null`. */
  readonly inferenceCtx: (component: ComponentIR | null) => InferenceCtx
  /** Hears of a callback whose place says nothing about its parameters. */
  readonly warn: (at: object, message: string) => void
}

/** A context whose locals can be set without touching those of `ctx`. */
const inner = (ctx: InferenceCtx): InferenceCtx => ({ ...ctx, locals: new Map(ctx.locals), objectLocals: new Map(ctx.objectLocals) })

class Pass {
  private readonly tags: ReadonlyMap<string, ComponentIR>
  /** The functions the walked body can call by name. */
  private functions: ReadonlyMap<string, FunctionDecl>
  private readonly fileFunctions: ReadonlyMap<string, FunctionDecl>

  constructor(private readonly places: CallbackPlaces) {
    this.tags = new Map([...places.imported.components, ...places.components].map((c) => [c.name, c]))
    this.fileFunctions = new Map([...places.imported.functions, ...places.helperFns].map((f) => [f.name, f]))
    this.functions = this.fileFunctions
  }

  file(): void {
    const ctx = this.places.inferenceCtx(null)
    for (const md of this.places.moduleDecls) this.value(md.initial, md.type, ctx)
    for (const fn of this.places.helperFns) this.functionBody(fn, ctx)
  }

  component(c: ComponentIR): void {
    const ctx = this.places.inferenceCtx(c)
    for (const d of c.decls) {
      if (d.kind === 'signal' && !isKnown(d.type)) ctx.signals.set(d.name, typeOf(d.initial, ctx))
      else if (d.kind === 'value' && !isKnown(d.type)) ctx.valueConsts.set(d.name, typeOf(d.expr, ctx))
    }
    const own = c.decls.flatMap((d) => (d.kind === 'function' ? [[d.name, d] as const] : []))
    const hidden = shadowingNames(c)
    this.functions = new Map([...[...this.fileFunctions].filter(([name]) => !hidden.has(name)), ...own])
    for (const d of c.decls) this.declaration(d, ctx)
    this.visit(c.returnExpr, ctx)
    this.functions = this.fileFunctions
  }

  private declaration(d: DeclIR, ctx: InferenceCtx): void {
    if (d.kind === 'signal') this.value(d.initial, d.type, ctx)
    else if (d.kind === 'value') this.value(d.expr, d.type, ctx)
    else if (d.kind === 'function') this.functionBody(d, ctx)
    else if (d.kind === 'computed') {
      if (d.expr !== undefined) this.visit(d.expr, ctx)
      if (d.body !== undefined) this.statements(d.body, inner(ctx), UNTOLD)
    } else if (d.kind === 'on-mount') for (const body of [d.body, d.cleanup ?? []]) this.statements(body, inner(ctx), UNTOLD)
  }

  private functionBody(fn: FunctionDecl, ctx: InferenceCtx): void {
    const own = inner(ctx)
    for (const p of fn.params) {
      if (p.defaultValue !== undefined) this.value(p.defaultValue, p.type, ctx)
      own.locals.set(p.name, p.type)
    }
    this.statements(fn.body, own, { kind: 'value', type: fn.returnType })
  }

  /** `e` where a value of type `expected` is wanted, and everything inside it. */
  private value(e: ExprIR, expected: TypeIR | undefined, ctx: InferenceCtx): void {
    this.place(e, expected, ctx)
    this.visit(e, ctx)
  }

  private place(e: ExprIR, expected: TypeIR | undefined, ctx: InferenceCtx): void {
    if (!isKnown(expected)) return
    switch (e.kind) {
      case 'arrow':
        this.arrow(e, expected)

        return
      case 'paren':
        this.place(e.inner, expected, ctx)

        return
      case 'ternary':
        this.place(e.then, expected, ctx)
        this.place(e.otherwise, expected, ctx)

        return
      case 'logical':
        if (e.op !== '&&') this.place(e.left, expected, ctx)
        this.place(e.right, expected, ctx)

        return
      case 'array': {
        const list = unwrapOptionalType(expected)
        if (list.kind === 'array' || list.kind === 'set') for (const el of e.elements) this.place(el.kind === 'spread' ? el.argument : el, el.kind === 'spread' ? list : list.element, ctx)

        return
      }
      case 'call':
        this.list(e, unwrapOptionalType(expected), ctx)

        return
      case 'object':
        this.literal(e, unwrapOptionalType(expected), ctx)
        for (const f of e.fields) this.place(f.value, fieldType(expected, f.name, ctx), ctx)
    }
  }

  /** `{ … }` where a declared record or a map is wanted. Two types can have the same fields: the place says which it is. */
  private literal(e: Extract<ExprIR, { kind: 'object' }>, expected: TypeIR, ctx: InferenceCtx): void {
    if (expected.kind === 'map' || (expected.kind === 'typeRef' && ctx.structs.has(expected.name))) recordPlaceType(e, expected)
  }

  /** A call that makes the list wanted: what its callback gives is an element of it (`rows.map((row) => ({ … }))`). */
  private list(e: Call, expected: TypeIR, ctx: InferenceCtx): void {
    if (expected.kind !== 'array' || !isKnown(expected.element) || e.callee.kind !== 'member') return
    const { object, property } = e.callee
    if (SAME_ELEMENTS.has(property)) this.place(object, expected, ctx)
    const callback = property === 'map' ? e.args[0] : property === 'from' && object.kind === 'identifier' && object.name === 'Array' ? e.args[1] : undefined
    if (callback?.kind === 'arrow' && !isKnown(callback.returnAnnot) && callback.async !== true) callback.returnAnnot = expected.element
  }

  private arrow(e: Arrow, expected: TypeIR): void {
    const types = functionTypes(expected)
    const [type] = types
    const isUntyped = e.params.some((_, i) => !isKnown(e.paramTypes?.[i]))
    if (types.length !== 1 || type === undefined) {
      if (types.length > 1 && isUntyped) {
        this.places.warn(e, `The place this function is written for takes functions of ${types.length} types, so \`${e.params.join('`, `')}\` has no type natively. Write it on the parameter: \`(${e.params.map((p) => `${p}: …`).join(', ')}) =>\`.`)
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
    if (e.kind === 'arrow') return this.arrowBody(e, ctx, e.paramTypes ?? [], { kind: 'value', type: e.returnAnnot })
    if (e.kind === 'call') return this.call(e, ctx)
    if (e.kind === 'jsx-element') this.attributes(e.tag, e.attrs, ctx)
    forEachChildExpr(e, (child) => this.visit(child, ctx))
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
      if (callback !== undefined) return this.arrowBody(callback.arrow, ctx, callback.types, callback.result)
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
      if (callee.property === 'set' && callee.object.kind === 'identifier' && ctx.signals.has(callee.object.name) && !ctx.locals.has(callee.object.name)) return [ctx.signals.get(callee.object.name)]
      const ofCollection = collectionArguments(callee.property, unwrapOptionalType(inferType(callee.object, ctx)), e.args, (arg) => inferType(arg, ctx))
      if (ofCollection !== undefined) return ofCollection
    }
    const [type, ...others] = functionTypes(inferType(callee, ctx))

    return type === undefined || others.length > 0 ? [] : type.params.map((p) => p.type)
  }

  /** The arrow a method of a list calls with each element. */
  private itemCallback(e: Call, ctx: InferenceCtx): { arrow: Arrow; types: readonly (TypeIR | undefined)[]; result: Result } | undefined {
    const arrow = e.args[0]
    if (arrow?.kind !== 'arrow' || e.callee.kind !== 'member') return undefined
    const read = ITEM_CALLBACKS.get(e.callee.property)
    const isOrder = e.callee.property === 'sort' || e.callee.property === 'toSorted'
    const isFold = e.callee.property === 'reduce' || e.callee.property === 'reduceRight'
    if (read === undefined && !isOrder && !isFold) return undefined
    const list = unwrapOptionalType(typeOf(e.callee.object, ctx))
    if (list.kind !== 'array') return undefined
    takes(arrow, read === undefined ? 2 : 1, [])
    const own = (i: number): TypeIR | undefined => arrow.paramTypes?.[i]
    const seed = isFold && e.args[1] !== undefined ? inferType(e.args[1], ctx) : list.element
    const given: readonly TypeIR[] = isFold ? [seed, list.element, { kind: 'number' }] : isOrder ? [list.element, list.element] : [list.element, { kind: 'number' }]

    return { arrow, types: arrow.params.map((_, i) => own(i) ?? given[i]), result: read === 'condition' ? { kind: 'condition' } : { kind: 'value', type: arrow.returnAnnot } }
  }

  private attributes(tag: string, attrs: readonly AttrIR[], ctx: InferenceCtx): void {
    const props = this.tags.get(tag)?.props
    for (const a of attrs) {
      if (a.kind === 'attr') this.place(a.value, props?.find((p) => p.name === a.name)?.type, ctx)
      else if (a.kind === 'event') {
        // An element runs its handlers and reads nothing of them; a component says so in its props.
        if (props === undefined) {
          givenValue(a.handler, primitiveHandlerValue(tag, a.name, () => selectedType(attrs, ctx)))
          runs(a.handler)
        } else this.place(a.handler, callbackProp(a.name, props).type, ctx)
      }
    }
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
        this.value(s.expr, s.declaredType, ctx)
        ctx.locals.set(s.name, this.boundType(s, ctx))

        return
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

/** The type of the `value` an element has; of a signal handed on by its name, the one of its value. */
function selectedType(attrs: readonly AttrIR[], ctx: InferenceCtx): TypeIR {
  const value = attrs.find((a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'value')?.value
  if (value === undefined) return { kind: 'unknown' }
  const read = value.kind === 'arrow' ? value.body : value

  return (read.kind === 'identifier' && !ctx.locals.has(read.name) ? ctx.signals.get(read.name) : undefined) ?? inferType(read, ctx)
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
}
