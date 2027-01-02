// A service method's arguments, built as its declared parameter types (`ServiceDescriptor.methodParams`).
//
// The web passes plain objects and closures: `pay.connect(() => ({ purchase, restore }))`. The runtimes take nominal
// types: Swift `connect(register: () -> PyreonPaymentActions)`, Kotlin `connect(register: () -> PyreonPaymentActions)`.
// A service declares each method's parameters, and the runtime structs they name (`ServiceDescriptor.structs`, the
// fields in initialiser order). This module is the one place such a value is built:
//
//  - an argument at the call (`serviceCallArguments`), and
//  - an object literal anywhere a runtime struct is the expected type (`runtimeStructValue`): an annotated binding
//    (`const actions: PyreonPaymentActions = { … }`), an annotated return, or a binding typed from its use as an
//    argument (`typeServiceArgumentsFromUse`).
//
// Anything it cannot build is a compile error that names the call and the shape (#5306), never a value that fails to
// build with no message.

import { activeRegistries } from './active-registries'
import { madeIdentifier } from './binding'
import { rootReceiverName } from './expr-lowering'
import { mayHaveEffect, reorderChangesEffects } from './expr-utils'
import { inferType, type InferenceCtx } from './infer-type'
import { resolveComponentScopes, type ScopeBinding } from './scope-resolve'
import type { RuntimeStruct, ServiceDescriptor, ServiceParam } from './services'
import type { ComponentIR, DeclIR, ExprIR, StatementIR, TypeIR } from './types'

/** What the emitter lends: its typed emit of a value, its spelling of a closure's head, and its inference. */
export interface ServiceArgumentEmit {
  readonly target: 'swift' | 'kotlin'
  /** The value emitted against an expected type (enum funnel, Double literals, closure typing). */
  readonly against: (expected: TypeIR, value: ExprIR) => string
  /** `{ a, b in` / `{ a, b ->` (or `{` for no parameters), with the target's identifier spelling. */
  readonly closureHead: (params: readonly string[]) => string
  /** The static type of a value at this position. */
  readonly typeOf: (value: ExprIR) => TypeIR
  /**
   * The signature of a function declared outside the component: a module function or a store action. It is passed
   * through a closure that calls it, because a bare name is a value on neither target (Kotlin has no bare reference,
   * and a Swift function with fewer parameters does not convert).
   */
  readonly outerFunction: (value: ExprIR) => FunctionType | undefined
}

type ObjectLiteral = Extract<ExprIR, { kind: 'object' }>
type FunctionType = Extract<TypeIR, { kind: 'function' }>

function bare(e: ExprIR): ExprIR {
  let x = e
  while (x.kind === 'paren') x = x.inner

  return x
}

/** The signature of each module function, `function f(…)` or `const f = (…) => …`, this file's or an imported one. */
export function moduleFunctionTypes(
  helpers: readonly Extract<DeclIR, { kind: 'function' }>[],
  moduleDecls: readonly { readonly name: string; readonly initial: ExprIR }[],
  closures: ReadonlySet<string>,
): ReadonlyMap<string, FunctionType> {
  const out = new Map<string, FunctionType>()
  for (const { name, initial } of moduleDecls) {
    const arrow = bare(initial)
    if (!closures.has(name) || arrow.kind !== 'arrow') continue
    const params = arrow.params.map((_, i) => ({ type: arrow.paramTypes?.[i] ?? { kind: 'unknown' as const } }))
    out.set(name, { kind: 'function', params, returnType: arrow.returnAnnot ?? { kind: 'unknown' } })
  }
  for (const h of helpers) {
    out.set(h.name, { kind: 'function', params: h.params.map((p) => ({ type: p.type })), returnType: h.returnType })
  }

  return out
}

/**
 * The signature of a function `v` names that is declared outside the component: a module function, or a member of a
 * module item its plugin types as a function (a store action, `cart.store.buy`). `resolve` says whether a name is
 * hidden where it is written.
 */
export function outerFunctionType(
  v: ExprIR,
  moduleFunctions: ReadonlyMap<string, FunctionType>,
  resolve: (name: string, ref: object) => ScopeBinding | undefined,
  ctx: InferenceCtx,
): FunctionType | undefined {
  if (v.kind === 'identifier') {
    return resolve(v.name, v)?.kind === 'local' ? undefined : moduleFunctions.get(v.name)
  }
  const root = v.kind === 'member' ? rootReceiverName(v) : undefined
  if (root === undefined || ctx.moduleItems?.has(root) !== true) return undefined
  const t = inferType(v, ctx)

  return t.kind === 'function' ? t : undefined
}

/** The runtime struct a type names, from any registered service. */
export function runtimeStructNamed(t: TypeIR | undefined): RuntimeStruct | undefined {
  if (t === undefined || t.kind !== 'typeRef' || t.args.length > 0) return undefined
  for (const { descriptor } of activeRegistries().services.values()) {
    const s = descriptor.structs?.find((x) => x.name === t.name)
    if (s !== undefined) return s
  }

  return undefined
}

/** A refusal: the shape cannot be built as the runtime type, so the compile stops and says how to write it. */
function refuse(where: string, what: string, howTo: string): never {
  throw new Error(
    `[Pyreon] ${where}: ${what}, which cannot be built as the native runtime's type on iOS or Android (#5306). ${howTo}`,
  )
}

/**
 * The argument list of `<receiver>.<method>(args)` built against the method's declared parameters, or undefined when
 * the service declares none for it (the call emits as before).
 */
export function serviceCallArguments(
  svc: ServiceDescriptor,
  call: string,
  method: string,
  args: readonly ExprIR[],
  emit: ServiceArgumentEmit,
): string[] | undefined {
  const params = svc.methodParams?.[method]
  if (params === undefined) return undefined
  const where = `\`${call}(…)\``
  if (args.some((a) => a.kind === 'spread')) refuse(where, 'an argument is spread', 'Pass each argument on its own.')
  const required = params.filter((p) => p.optional !== true).length
  if (args.length < required || args.length > params.length) {
    refuse(
      where,
      `it is passed ${args.length} argument${args.length === 1 ? '' : 's'} and declares ${required === params.length ? '' : `${required} to `}${params.length}`,
      'Pass exactly the arguments it declares.',
    )
  }

  return args.map((a, i) => {
    const p: ServiceParam = params[i]!
    const value = valueFor({ where: `argument ${i + 1} of ${where}`, emit }, p.type, a)
    const label = emit.target === 'swift' && p.swiftLabel !== undefined ? `${p.swiftLabel}: ` : ''

    return `${label}${value}`
  })
}

/** Where a value is built: the position as the error names it, and the emitter. */
interface Site {
  readonly where: string
  readonly emit: ServiceArgumentEmit
}

const isFloat = (t: TypeIR): boolean => t.kind === 'number' && t.float === true

/** `value` built as `t`: a runtime struct, a closure returning one, a function value, or a number of the right kind. */
function valueFor(site: Site, t: TypeIR, value: ExprIR): string {
  const struct = runtimeStructNamed(t)
  if (struct !== undefined) return structFor(site, struct, value)
  if (t.kind === 'function') return functionFor(site, t, value)
  if (t.kind === 'number') return numberFor(site, t, value)

  return site.emit.against(t, value)
}

/**
 * A number for a declared integer or fractional parameter. JavaScript has one number type; the runtimes have two, and
 * neither converts implicitly (a Kotlin literal `2` is a `Long`).
 */
function numberFor(site: Site, t: Extract<TypeIR, { kind: 'number' }>, value: ExprIR): string {
  const { emit, where } = site
  const vt = emit.typeOf(value)
  if (t.float !== true && isFloat(vt)) {
    // An integer parameter cannot hold 2.5; truncating would be a different value from the web's (#5289).
    refuse(
      where,
      'an integer parameter is given a fractional number',
      'Pass a whole number (`Math.round(x)`), or have the service declare the parameter as fractional.',
    )
  }
  if (t.float !== true || isFloat(vt)) return emit.against(t, value)
  const v = bare(value)
  if (v.kind === 'literal' && typeof v.value === 'number') return Number.isInteger(v.value) ? `${v.value}.0` : `${v.value}`
  const raw = emit.against(t, value)

  return emit.target === 'kotlin' ? `(${raw}).toDouble()` : `Double(${raw})`
}

/** A struct-typed value: an object literal, or a value the compiler already types as the struct. */
function structFor(site: Site, struct: RuntimeStruct, value: ExprIR): string {
  const v = bare(value)
  if (v.kind === 'object') return runtimeStructValue(struct, v, site.emit, site.where)
  const vt = site.emit.typeOf(v)
  if (vt.kind === 'typeRef' && vt.name === struct.name) return site.emit.against(vt, v)

  return refuse(
    site.where,
    `\`${struct.name}\` is given a value the compiler cannot type as \`${struct.name}\``,
    `Write the object literal there, or bind it to a \`const\` (annotated \`: ${struct.name}\`, or an object literal).`,
  )
}

/** A function-typed value: a closure, or a named function whose parameters and result already have the declared types. */
function functionFor(site: Site, t: FunctionType, value: ExprIR): string {
  const { emit, where } = site
  const fn = withEveryParameter(bare(value), t)
  const result = runtimeStructNamed(t.returnType)
  if (fn.kind === 'arrow') {
    if (result === undefined) return emit.against(t, fn)
    const body = fn.stmts === undefined || fn.stmts.length === 0 ? bare(fn.body) : returnedOnly(fn.stmts)
    if (body === undefined) {
      refuse(
        where,
        `a closure for \`${result.name}\` does more than return it`,
        'Return the value directly: `() => ({ … })`, or `() => { return { … } }`.',
      )
    }

    return `${emit.closureHead(fn.params)} ${structFor({ where, emit }, result, body)} }`
  }
  const outer = emit.outerFunction(fn)
  const ft = outer ?? emit.typeOf(fn)
  if (ft.kind !== 'function') {
    refuse(
      where,
      'a function is expected, and the value is not one the compiler can type as a function',
      'Pass a closure (`(p) => …`), or a function declared with typed parameters.',
    )
  }
  const loose = ft.params.findIndex((p) => p.type.kind === 'unknown')
  if (loose >= 0) {
    const wanted = t.params[loose]?.type
    refuse(
      where,
      `the function passed has an untyped (\`any\` / \`unknown\`) parameter ${loose + 1}`,
      `Annotate it${wanted === undefined ? '' : ` as \`${typeLabel(wanted)}\``}, or write the closure at the call.`,
    )
  }
  if (result !== undefined && !(ft.returnType.kind === 'typeRef' && ft.returnType.name === result.name)) {
    refuse(
      where,
      `the function passed is not typed to return \`${result.name}\``,
      `Annotate its return type as \`${result.name}\`, or pass \`() => ({ … })\` written at the call.`,
    )
  }

  return emit.against(t, outer === undefined ? fn : callThroughClosure(fn, ft.params.length, t))
}

/**
 * A closure that takes every declared parameter: `() => …` for `(PyreonPurchase) -> Void` is `{ _ in … }`. JavaScript
 * lets a callback declare fewer parameters than it is given; Swift refuses it, and Kotlin does for two or more.
 */
function withEveryParameter(fn: ExprIR, t: FunctionType): ExprIR {
  if (fn.kind !== 'arrow' || fn.params.length >= t.params.length) return fn

  return {
    ...fn,
    params: t.params.map((_, i) => fn.params[i] ?? '_'),
    paramTypes: t.params.map((p, i) => fn.paramTypes?.[i] ?? p.type),
  }
}

/** `{ __p0 in f(__p0) }`: the function called with as many of the declared parameters as it takes. */
function callThroughClosure(callee: ExprIR, taken: number, t: FunctionType): ExprIR {
  const names = t.params.map((_, i) => `__p${i}`)

  return {
    kind: 'arrow',
    params: names,
    paramTypes: t.params.map((p) => p.type),
    body: { kind: 'call', callee, args: names.slice(0, taken).map(madeIdentifier) },
  }
}

const typeLabel = (t: TypeIR): string => (t.kind === 'typeRef' ? t.name : t.kind)

/**
 * Whether the method can be passed on by name (`onOpen={linking.openUrl}`): its required parameters are text or yes/no
 * values, which need nothing built. Any other parameter is built at the call, so there the name alone is refused.
 */
const isPlainMethod = (params: readonly ServiceParam[]): boolean =>
  params.every((p) => p.optional === true || p.type.kind === 'string' || p.type.kind === 'boolean')

/** Stops at `method`, read as a value, when its arguments need the call to be built. `params`: undefined for no method of a service. */
function refuseMethodAsValue(method: string, params: readonly ServiceParam[] | undefined): void {
  if (params === undefined || isPlainMethod(params)) return
  refuse(`\`${method}\``, 'the method is read as a value instead of called', `Call it where it is used (\`${method}(…)\`).`)
}

/** The expression a block body only returns (`{ return x }`), or undefined when it does anything else. */
function returnedOnly(stmts: readonly StatementIR[]): ExprIR | undefined {
  const only = stmts.length === 1 ? stmts[0]! : undefined

  return only?.kind === 'return' && only.expr !== undefined ? bare(only.expr) : undefined
}

/**
 * `Name(field: value, …)` from an object literal; a missing optional field is left to the initialiser's default.
 * JavaScript runs the literal's values in the order written. Kotlin takes named arguments in any order, so it keeps
 * that order. Swift's memberwise initialiser takes the struct's field order, so when that would move two effectful
 * values, they are bound first, in the literal's order (the rule the object-literal emit follows,
 * `reorderChangesEffects`).
 */
export function runtimeStructValue(
  struct: RuntimeStruct,
  lit: ObjectLiteral,
  emit: ServiceArgumentEmit,
  where: string,
): string {
  const at = `${where} (\`${struct.name}\`)`
  if ((lit.spreads?.length ?? 0) > 0) refuse(at, 'the object literal has a spread', 'Write each field.')
  const unknown = lit.fields.filter((f) => !struct.fields.some((s) => s.name === f.name)).map((f) => `\`${f.name}\``)
  if (unknown.length > 0) {
    refuse(at, `the object literal has ${unknown.join(', ')}, which \`${struct.name}\` does not declare`, 'Remove it; TypeScript reports it too.')
  }
  const missing = struct.fields
    .filter((s) => s.optional !== true && !lit.fields.some((f) => f.name === s.name))
    .map((s) => `\`${s.name}\``)
  if (missing.length > 0) refuse(at, `the object literal leaves out ${missing.join(', ')}`, 'Add it; TypeScript reports it too.')
  const typeOf = (name: string): TypeIR => struct.fields.find((s) => s.name === name)!.type
  const valueOf = (f: { name: string; value: ExprIR }): string =>
    valueFor({ where: `field \`${f.name}\` of ${at}`, emit }, typeOf(f.name), f.value)
  if (emit.target === 'kotlin') return `${struct.name}(${lit.fields.map((f) => `${f.name} = ${valueOf(f)}`).join(', ')})`
  const ordered = struct.fields.flatMap((s) => lit.fields.filter((f) => f.name === s.name))
  if (!reorderChangesEffects(lit.fields, ordered)) {
    return `${struct.name}(${ordered.map((f) => `${f.name}: ${valueOf(f)}`).join(', ')})`
  }
  // Only effectful values are bound: a closure stays inline, where the parameter type gives its own parameters a type.
  const local = new Map(lit.fields.filter((f) => mayHaveEffect(f.value)).map((f, i) => [f.name, `__arg${i}`]))
  const binds = lit.fields.filter((f) => local.has(f.name)).map((f) => `let ${local.get(f.name)!} = ${valueOf(f)}`)
  const args = ordered.map((f) => `${f.name}: ${local.get(f.name) ?? valueOf(f)}`)

  return `{ ${binds.join('; ')}; return ${struct.name}(${args.join(', ')}) }()`
}

/** References (the identifier nodes) where a nested binding hides the service of that name. */
const hiddenServiceNames = new WeakSet<object>()

/** Whether `ref`, spelled like a service binding, names something else where it is written. */
export const hidesService = (ref: object): boolean => hiddenServiceNames.has(ref)

/**
 * Every use of a service method that declares its parameters, checked before the component is emitted:
 *
 *  - A binding the component passes to such an argument gets the argument's type when it has none of its own: a
 *    `const actions = { … }` passed as `pay.connect(() => actions)` is a `PyreonPaymentActions`, exactly as if it were
 *    annotated. Only an un-annotated component `const` whose value is an object literal is typed; any other value keeps
 *    its own type, and the argument check decides.
 *  - The method read as a value (`onReady={pay.connect}`) or called on a fresh hook result
 *    (`usePayments().connect(…)`) is a compile error: the argument building needs the call on the bound service. A
 *    method with nothing to build may be read as a value (`isPlainMethod`).
 */
export function typeServiceArgumentsFromUse(c: ComponentIR, services: ReadonlyMap<string, ServiceDescriptor>): void {
  const values = new Map<string, Extract<ComponentIR['decls'][number], { kind: 'value' }>>()
  const functions = new Map<string, Extract<ComponentIR['decls'][number], { kind: 'function' }>>()
  for (const d of c.decls) {
    if (d.kind === 'value') values.set(d.name, d)
    if (d.kind === 'function') functions.set(d.name, d)
  }
  // A struct argument: a local object-literal binding takes the struct type, and each field its declared type.
  const typeStructArgument = (arg: ExprIR, v: ExprIR, struct: NonNullable<ReturnType<typeof runtimeStructNamed>>, t: TypeIR): ExprIR => {
    if (v.kind === 'identifier') {
      const d = values.get(v.name)
      if (d !== undefined && d.type === undefined && bare(d.expr).kind === 'object') d.type = t
    }
    const lit = v.kind === 'identifier' ? values.get(v.name)?.expr : v
    if (lit !== undefined && bare(lit).kind === 'object') {
      for (const f of (bare(lit) as ObjectLiteral).fields) {
        const ft = struct.fields.find((x) => x.name === f.name)?.type
        if (ft !== undefined) f.value = typeArgument(f.value, ft)
      }
    }

    return arg
  }
  // An arrow argument whose declared result is a struct: its returned value is typed as that struct.
  const typeArrowResult = (v: Extract<ExprIR, { kind: 'arrow' }>, t: Extract<TypeIR, { kind: 'function' }>): void => {
    if (runtimeStructNamed(t.returnType) === undefined) return
    if (v.stmts === undefined || v.stmts.length === 0) v.body = typeArgument(v.body, t.returnType)
    else if (v.stmts.length === 1 && v.stmts[0]!.kind === 'return' && v.stmts[0]!.expr !== undefined) {
      v.stmts[0]!.expr = typeArgument(v.stmts[0]!.expr, t.returnType)
    }
  }
  // A component function passed by name: its untyped parameters take the declared types, and it is called through a
  // closure with them.
  const typeFunctionReference = (arg: ExprIR, v: ExprIR, t: Extract<TypeIR, { kind: 'function' }>): ExprIR => {
    const fn = v.kind === 'identifier' ? functions.get(v.name) : undefined
    if (fn === undefined || fn.params.length > t.params.length) return arg
    fn.params.forEach((p, i) => {
      if (p.type.kind === 'unknown') p.type = t.params[i]!.type
    })
    const result = runtimeStructNamed(t.returnType)
    const returned = fn.body.length === 1 && fn.body[0]!.kind === 'return' ? fn.body[0]!.expr : undefined
    if (result !== undefined && fn.returnType.kind !== 'typeRef' && returned !== undefined && bare(returned).kind === 'object') {
      fn.returnType = t.returnType
      typeArgument(returned, t.returnType)
    }

    return callThroughClosure(v, fn.params.length, t)
  }
  // The argument as built: a binding typed from this use, or a component function called through a closure whose
  // parameters have the declared types (the function's own untyped parameters take them too).
  const typeArgument = (arg: ExprIR, t: TypeIR): ExprIR => {
    const v = bare(arg)
    const struct = runtimeStructNamed(t)
    if (struct !== undefined) return typeStructArgument(arg, v, struct, t)
    if (t.kind !== 'function') return arg
    if (v.kind !== 'arrow') return typeFunctionReference(arg, v, t)
    typeArrowResult(v, t)

    return arg
  }
  const hooks = new Map<string, ServiceDescriptor>()
  for (const { descriptor } of activeRegistries().services.values()) hooks.set(descriptor.hook, descriptor)
  const declared = (svc: ServiceDescriptor | undefined, method: string): readonly ServiceParam[] | undefined =>
    svc?.methodParams?.[method]
  // A name in a nested scope may hide the service (`rows.forEach((pay) => pay.connect)`): only a reference to the
  // component's own binding is the service.
  const scopes = resolveComponentScopes(c, new Set(services.keys()), () => false)
  const serviceAt = (ref: Extract<ExprIR, { kind: 'identifier' }>): ServiceDescriptor | undefined => {
    const svc = services.get(ref.name)
    if (svc === undefined || scopes.resolve(ref.name, ref).own === true) return svc
    hiddenServiceNames.add(ref)

    return undefined
  }
  const visit = (n: unknown): void => {
    if (n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const x of n) visit(x)
      return
    }
    const e = n as ExprIR
    if (e.kind === 'call' && e.callee.kind === 'member') {
      const { object, property } = e.callee
      const fresh = object.kind === 'call' && object.callee.kind === 'identifier' ? hooks.get(object.callee.name) : undefined
      if (declared(fresh, property) !== undefined) {
        refuse(
          `\`${fresh!.hook}().${property}(…)\``,
          'the method is called on a fresh hook result',
          `Bind the service first (\`const s = ${fresh!.hook}()\`) and call \`s.${property}(…)\`.`,
        )
      }
      const params = object.kind === 'identifier' ? declared(serviceAt(object), property) : undefined
      if (params !== undefined) {
        e.args.forEach((a, i) => {
          if (params[i] !== undefined) e.args[i] = typeArgument(a, params[i]!.type)
        })
        // The callee is the call itself, not a read of the method.
        visit(object)
        visit(e.args)

        return
      }
    }
    if (e.kind === 'member' && e.object.kind === 'identifier') {
      refuseMethodAsValue(`${e.object.name}.${e.property}`, declared(serviceAt(e.object), e.property))
    }
    for (const v of Object.values(n)) visit(v)
  }
  visit(c)
}
