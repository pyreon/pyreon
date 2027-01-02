// Type inference for computed expressions.
//
// The original emitter hardcoded computed return types as `Int`. That
// works for the early fixtures (all integer arithmetic) but breaks
// the moment a computed produces a string, bool, or array — neither
// SwiftUI's computed properties nor Compose's `derivedStateOf<T>` infer
// strongly enough to recover the type implicitly across targets.
//
// This module walks the expression tree to infer a concrete `TypeIR`
// given the surrounding component's signal declarations. Phase 0 scope:
// literals, identifier reads, signal-call reads, binary arithmetic +
// string concatenation, member access on known object types, ternaries
// where both branches infer the same type. Anything outside that set
// degrades to `{ kind: 'unknown' }` and the caller's emit code falls
// back to a target-specific Any-ish type.
//
// The inference is intentionally NOT full TypeScript type inference —
// that would require a real type checker. It covers the shapes the
// emitter actually emits, which is a fixed-and-growing surface.

import { madeIdentifier } from './binding'
import { nilComparison, nilKindsOf, nilOnlyKind, withNils } from './nil-only'
import { computedTypeOf } from './computed-type'
import { literalValuesFit, nilLocalWrites, structHoldingWrittenNils } from './nil-kind'
import { fits, fullyKnown, sameType, typesClash, unifyTypes } from './type-unify'
import { indexReadsOptionally } from './destructure-absence'
import { isDoubleLiteralValue } from './number-literal'
import { DATE_RUNTIME_RESULTS } from './date-lowering'
import { asAssignment, exprHasOptionalLink, exprReferencesIdent, isReReadableExpr, optionalLiteralCasts, subsetStructName } from './expr-utils'
import { childStatementLists } from './throw-lowering'
import type { ComponentIR, DeclIR, EnumIR, ExprIR, ExtDecl, ExtModuleItem, ModuleDeclIR, StatementIR, StructIR, TypeIR } from './types'
import { rootReceiverName } from './expr-lowering'
import { ECMASCRIPT_MATH_CONSTANTS } from './math-lowering'
import { isNumberGlobal, isNumberStatic } from './number-constants'
import { findFunctionLowering, pluginItemType, findService, pluginCallReadType, pluginDeclIsCallable, pluginValueType, pluginExprMemberType, pluginMemberReadType, pluginMethodReturnType, pluginExprSeedsModuleConst, pluginExprType, pluginResultTypeMember, pluginItemStructs } from './registry-lookup'

export interface InferenceCtx {
  /** Signal name → declared type. Filled from the component's decls. */
  signals: Map<string, TypeIR>
  /** Computed name → already-inferred return type. */
  computeds: Map<string, TypeIR>
  /**
   * Component-level value-const name → inferred type. `const pageSize = 2` /
   * `const steps = ["a","b","c"]` at component scope. PERSISTENT (unlike the
   * per-computed `locals`, which is reset each computed), so a computed or
   * handler that references one infers its real type instead of degrading to
   * `Any` — which on Swift makes the computed emit `private var x: Any { … }`
   * and a downstream `String(x())` fail ("no exact matches in call to
   * initializer"). The dominant data-table / wizard shape.
   */
  valueConsts: Map<string, TypeIR>
  /**
   * Local `let` bindings inside the currently-walked computed/function
   * body (Phase 2 follow-up). Populated when inferring a multi-statement
   * body so member-access infers transitively (e.g. `xs.filter(...)`
   * where `let xs = todos()` was set above the return).
   */
  locals: Map<string, TypeIR>
  /**
   * Body-local `const`s whose initializer is a spread-free OBJECT LITERAL,
   * inside the currently-walked computed body. Keyed by name → the literal.
   * Lets a member access on the local (`o.count` where `let o = { count }`)
   * resolve the FIELD's type directly from the literal — WITHOUT seeding the
   * local's own type as `{kind:'object'}` in `locals` (which the
   * computed-return-annotation path would render as a tuple, mismatching the
   * `__ObjN` struct value). Populated in `findFirstReturnExpr`; reset per
   * computed alongside `locals`.
   */
  objectLocals: Map<string, Extract<ExprIR, { kind: 'object' }>>
  /**
   * File-scope pure-logic HELPER name → its return type. A call to a helper
   * (`dbl(21)`) infers the helper's return type instead of degrading to `Any`
   * — without this a Swift computed over a helper call emitted
   * `private var g: Any { dbl(21) }` and a downstream `String(g())` failed
   * ("no exact matches in call to initializer"). Kotlin's `derivedStateOf`
   * infers on its own so it needs no annotation, but Swift's explicit computed
   * annotation comes from here. Optional: only the per-component ctxs the
   * emitters build carry it (assigned after `buildInferenceCtx`), so the many
   * other ctx literals don't need to construct it.
   */
  helperReturns?: Map<string, TypeIR> | undefined
  /** The functions that the component and the file declare, by name. */
  functions?: ReadonlySet<string> | undefined
  /**
   * Plugin declaration name → the declaration, so a zero-arg call read on its container
   * (`s.events()`) is typed by the owner's `DeclEmitter.typing`. Optional so the many ctx literals
   * need not construct it.
   */
  extDecls?: Map<string, ExtDecl> | undefined
  /** File-scope item bindings, supplied by the compiler instance that owns their plugins. */
  moduleItems?: ReadonlyMap<string, ExtModuleItem> | undefined
  /** Service-container binding name → decl kind (`geo` → `geolocation`). */
  services: Map<string, string>
  /**
   * Declared struct / type-alias name → field name → field type. Filled
   * from the module's `type X = { ... }` declarations. Lets member
   * access on a `typeRef`-typed value (`t.id` where `t: Todo`) resolve
   * the field's concrete type — the dominant shape inside a `.map`
   * callback over a typed object array (`todos().map(t => t.id)`).
   * Without this, that member read degraded to `unknown` and the
   * computed's element type collapsed to `Any` (`[Any]` / `Any`), which
   * compiles for interpolation-only consumers but silently loses the
   * real type the moment the value feeds a typed position (a `ForEach`
   * id, arithmetic, a typed function arg).
   */
  structs: Map<string, Map<string, TypeIR>>
  /**
   * Component prop name → declared type, plus the props parameter's
   * binding name (`props` in `function Card(props: CardProps)`). Both
   * read shapes seed from this: the member form `props.qty` (object is
   * the props param identifier) AND the bare form `qty` (destructured
   * components — the emit declares one stored property / parameter per
   * prop, so the body references props bare either way). Without this,
   * a computed or handler over a prop inferred `unknown` → Swift
   * annotated the computed `Any` and any typed consumer
   * (`String(total())`, arithmetic) failed the real compile.
   */
  props?: Map<string, TypeIR>
  propsParamName?: string | undefined
  /** A declaration scope whose parameter exposes its own signal/computed members. */
  signalReceiver?: string | undefined
  /**
   * FILE-SCOPE `const` / `let` name → type (`const NAMES = ['a', 'b']` above
   * the component). Looked up LAST for a bare identifier, so every narrower
   * binding (a local, a signal, a component value-const, a prop) shadows it,
   * as in JS. Without it a module-level receiver typed `unknown`, and every
   * receiver-typed lowering went dark on it — `NAMES.indexOf('a', 1)` lost
   * its wrong-arity warning, and `.length` picked the untyped spelling. Built
   * once per file by `buildModuleConstTypes`.
   */
  moduleConsts?: Map<string, TypeIR> | undefined
  /**
   * The file's string-literal union aliases (enums natively): name → cases, and the file-scope `const`s holding a
   * string (a `const` naming a case reads as that case in an enum position). Supplied to `buildInferenceCtx` by the
   * emitters for `spellsEnumCase` / `namedEnum`, which decide how a value written into an enum-TYPED position (a
   * parameter, prop, struct field, `.set`, a return) becomes the case. It never retypes a binding: `const m: Mode =
   * 'x'` is a String natively, exactly as before #4972.
   */
  enums?: EnumTyping | undefined
}

/** See `InferenceCtx.enums`. */
export interface EnumTyping {
  cases: ReadonlyMap<string, ReadonlySet<string>>
  constStrings: ReadonlyMap<string, string>
}

/** The file's enums and its file-scope string `const`s, as `InferenceCtx.enums` carries them. */
export function enumTyping(enums: readonly EnumIR[], moduleDecls: readonly ModuleDeclIR[]): EnumTyping {
  const constStrings = new Map<string, string>()
  for (const md of moduleDecls) {
    if (!md.mutable && md.initial.kind === 'literal' && typeof md.initial.value === 'string') constStrings.set(md.name, md.initial.value)
  }

  return { cases: new Map(enums.map((e) => [e.name, new Set(e.cases)])), constStrings }
}

/** The enum `t` names (optionally `| undefined`), when `enums` declares it. */
export function namedEnum(t: TypeIR | undefined, enums: EnumTyping | undefined): string | undefined {
  if (t === undefined || enums === undefined) return undefined
  const u = unwrapOptionalType(t)

  return u.kind === 'typeRef' && u.args.length === 0 && enums.cases.has(u.name) ? u.name : undefined
}

/**
 * The type a binding annotated `declared` has natively where the annotation stands in for an inference that found
 * none (`const m: Mode | undefined = flag ? undefined : 'off'`): an enum annotation is read as `string` (optionality
 * kept), because a binding is never retyped as the enum (#4972) — its value is the String it was written as.
 */
export function annotatedBindingType(declared: TypeIR, enums: EnumTyping | undefined): TypeIR {
  if (namedEnum(declared, enums) === undefined) return declared
  if (declared.kind !== 'union') return { kind: 'string' }

  return { ...declared, branches: declared.branches.map((b) => (b.kind === 'null' || b.kind === 'undefined' ? b : { kind: 'string' })) }
}

/**
 * Whether `init` spells a case of `enumName` as a STRING: a string literal, a file-scope `const` holding a case (not
 * shadowed by a local), or a conditional / `??` / parenthesis whose every leaf is one, is already a value of the enum,
 * or is `undefined` / `null` (an optional enum's absent value).
 */
export function spellsEnumCase(init: ExprIR, enumName: string, ctx: InferenceCtx): boolean {
  const cases = ctx.enums?.cases.get(enumName)
  if (cases === undefined) return false
  const leaf = (e: ExprIR, top: boolean): boolean => {
    if (e.kind === 'paren') return leaf(e.inner, top)
    // `undefined` / `null` is a leaf of an optional enum (`const m: Mode | undefined = flag ? undefined : 'off'`).
    // A string literal only when it IS a case: a non-member (`'x' as Mode`) goes through the raw-value lookup.
    if (e.kind === 'literal') return (typeof e.value === 'string' && cases.has(e.value)) || e.value === null
    if (e.kind === 'ternary') return leaf(e.then, false) && leaf(e.otherwise, false)
    if (e.kind === 'logical' && e.op === '??') return leaf(e.left, false) && leaf(e.right, false)
    if (e.kind === 'identifier' && !ctx.locals.has(e.name) && !ctx.signals.has(e.name)) {
      const value = ctx.enums?.constStrings.get(e.name)
      if (value !== undefined && cases.has(value)) return true
    }
    // A leaf that is already the enum (`flag ? props.mode : 'off'`); the whole value is not merely that.
    return !top && namedEnum(inferType(e, ctx), ctx.enums) === enumName
  }

  return leaf(init, true)
}

/**
 * A type is SAFE to seed for a file-scope binding only when it names the value
 * the native declaration actually holds. An inferred OBJECT (or a container of
 * one) is not: the emit synthesizes a struct for the literal, and a seeded
 * `{kind:'object'}` renders as a tuple wherever it becomes an annotation — the
 * same reason `objectLocals` exists. Those stay `unknown`, exactly as before.
 */
function isSeedableModuleType(t: TypeIR): boolean {
  switch (t.kind) {
    case 'unknown':
    case 'object':
    case 'function':
      return false
    case 'array':
    case 'set':
      return t.element.kind === 'function' || isSeedableModuleType(t.element)
    case 'map':
      return isSeedableModuleType(t.key) && isSeedableModuleType(t.value)
    case 'union':
      return t.branches.every(isSeedableModuleType)
    default:
      return true
  }
}

/**
 * The types of a file's top-level `const` / `let` bindings, for
 * `InferenceCtx.moduleConsts`. An ANNOTATED binding takes its annotation — it
 * is what the native declaration is spelled as. An un-annotated one takes its
 * initializer's inferred type (the native declaration is un-annotated too, so
 * Swift / Kotlin infer the same thing from the same literal), in source order
 * so `const B = A.length` sees `A`. A binding whose type cannot be stated
 * honestly (`isSeedableModuleType`) is left out and stays `unknown`.
 */
export function buildModuleConstTypes(
  moduleDecls: readonly ModuleDeclIR[],
  structDefs: StructIR[] = [],
  helperReturns?: Map<string, TypeIR> | undefined,
): Map<string, TypeIR> {
  const out = new Map<string, TypeIR>()
  const ctx = buildInferenceCtx([], structDefs, [], undefined, helperReturns, out)
  for (const md of moduleDecls) {
    const t = moduleConstType(md, ctx)
    if (t !== undefined) out.set(md.name, t)
  }

  return out
}

/**
 * The type ONE file-scope binding contributes to `moduleConsts`, inferred
 * against `ctx` (whose `moduleConsts` holds the bindings above it). Exported
 * so a caller that must act on each binding BEFORE the next one is typed —
 * parse-stage float refinement, where `const B: number = A * 2` has to see
 * `A` already widened — walks the same rule instead of a copy of it.
 */
export function moduleConstType(md: ModuleDeclIR, ctx: InferenceCtx): TypeIR | undefined {
  if (md.type.kind !== 'unknown') return md.type
  // A plugin expression that types as a map for its READS but is a class natively (`new SizedMap<K, V>(…)`): seeding it
  // as a map re-spells `seen.size` as `.count`, which the class does not have. Left `unknown` so its own member surface
  // is emitted verbatim.
  if (md.initial.kind === 'ext-expr' && !pluginExprSeedsModuleConst(md.initial)) return undefined
  const t = inferType(md.initial, ctx)

  return isSeedableModuleType(t) ? t : undefined
}

/**
 * An empty inference context — every map empty. Used as the default
 * `_activeInferCtx` in the emitters before/outside a component body, so the
 * binary-coercion path can still type LITERAL operands (which self-type
 * without ctx) and safely returns `unknown` for identifiers it can't resolve.
 */
export function emptyInferenceCtx(): InferenceCtx {
  return {
    signals: new Map(),
    computeds: new Map(),
    valueConsts: new Map(),
    locals: new Map(),
    objectLocals: new Map(),
    services: new Map(),
    structs: new Map(),
  }
}

/**
 * Write-site float WIDENING — JS has ONE number type; PMTC splits Int /
 * Double from the declared generic + initializer, so a signal declared
 * `signal<number>(0)` types Int even when every WRITE is fractional:
 * `start.set(Date.now())` (the stopwatch shape) / `price.set(1.5)` emitted an
 * Int @State / mutableStateOf receiving a Double — a LOUD native type error
 * on both targets. A signal's Int/Double split must be driven by ALL its
 * writes, not just the initializer.
 *
 * This pass walks the whole component IR (a GENERIC structural walk — no
 * node-kind enumeration, so no shape can be missed) for `X.set(arg)` /
 * `X.update(fn)` calls against Int-typed number signals; when the written
 * value infers `float: true`, the DECL's type widens to Double and an
 * integer-literal initializer gains `float: true` (the existing literal
 * mechanism emits `0.0` — Kotlin's `mutableStateOf(0)` carries no type
 * annotation, so the initializer IS the type there; Swift's annotated
 * `@State var x: Double = 0` would be fine either way). Runs to FIXPOINT
 * (a widened signal can make another signal's write float — capped, ≥1
 * candidate consumed per pass). Conservative by design: a write this pass
 * can't prove float keeps today's loud native error — fail-safe, never a
 * silent truncation.
 *
 * Called at the top of BOTH emitters' component walk (idempotent — the
 * mutation converges) so every entry point (transform, direct emit calls
 * in tests) sees the widened decls.
 */
export function widenFloatSignals(
  c: ComponentIR,
  structDefs: StructIR[] = [],
  // File-scope binding types. Without them `x.set(x() + RATE)` over a
  // file-scope `const RATE = 0.5` read RATE as `unknown`, the write never
  // proved fractional, and `x` stayed an Int receiving a Double on both
  // targets — while the same source with RATE inside the component widened.
  moduleConsts?: Map<string, TypeIR> | undefined,
  moduleItems: readonly ExtModuleItem[] = [],
): void {
  widenFloatSignalDecls(c, structDefs, moduleConsts, moduleItems)
  markIntegerWritesToFloatSignals(c)
}

/**
 * The WRITE half of the widening: an integer literal written to a Double
 * signal (`x.set(2)` beside `signal(0.5)`) must carry the float marker, or it
 * emits as `x = 2`. Swift coerces the literal; Kotlin binds it Int and rejects
 * `assignment type mismatch: actual type is 'Int', but 'Double' was expected`.
 * The declaration side of this family was covered and the write side was not,
 * so the reset-button shape (`rate.set(1)`) failed on Android only.
 *
 * Marks only a bare (optionally negated) integer literal — the one argument
 * whose type the marker fully decides.
 */
function markIntegerWritesToFloatSignals(c: ComponentIR): void {
  const floats = new Set<string>()
  for (const d of c.decls) {
    if (d.kind === 'signal' && d.type.kind === 'number' && d.type.float === true) floats.add(d.name)
  }
  if (floats.size === 0) return
  const visit = (n: unknown): void => {
    if (Array.isArray(n)) {
      for (const x of n) visit(x)
      return
    }
    if (n === null || typeof n !== 'object') return
    const node = n as Record<string, unknown> & { kind?: string }
    if (node.kind === 'call') {
      const callee = node.callee as
        | { kind?: string; property?: string; object?: { kind?: string; name?: string } }
        | undefined
      const args = node.args as ExprIR[] | undefined
      if (
        callee?.kind === 'member' &&
        callee.property === 'set' &&
        callee.object?.kind === 'identifier' &&
        typeof callee.object.name === 'string' &&
        floats.has(callee.object.name) &&
        args !== undefined &&
        args.length === 1
      ) {
        const a = args[0]!
        const lit = a.kind === 'unary' && (a.op === '-' || a.op === '+') ? a.argument : a
        if (lit.kind === 'literal' && typeof lit.value === 'number' && Number.isInteger(lit.value)) {
          lit.float = true
        }
      }
    }
    for (const k of Object.keys(node)) visit(node[k])
  }
  visit(c)
}

function widenFloatSignalDecls(
  c: ComponentIR,
  structDefs: StructIR[],
  moduleConsts: Map<string, TypeIR> | undefined,
  moduleItems: readonly ExtModuleItem[],
): void {
  const maxPasses = 8
  for (let pass = 0; pass < maxPasses; pass++) {
    const ctx = buildInferenceCtx(c.decls, structDefs, [], undefined, undefined, moduleConsts, moduleItems)
    const candidates = new Map<string, Extract<DeclIR, { kind: 'signal' }>>()
    for (const d of c.decls) {
      if (d.kind === 'signal' && d.type.kind === 'number' && d.type.float !== true) {
        candidates.set(d.name, d)
      }
    }
    if (candidates.size === 0) return
    let widened = false
    const widen = (d: Extract<DeclIR, { kind: 'signal' }>): void => {
      d.type = { kind: 'number', float: true }
      if (
        d.initial.kind === 'literal' &&
        typeof d.initial.value === 'number' &&
        Number.isInteger(d.initial.value)
      ) {
        d.initial = { ...d.initial, float: true }
      }
      candidates.delete(d.name)
      widened = true
    }
    const visit = (n: unknown): void => {
      if (Array.isArray(n)) {
        for (const x of n) visit(x)
        return
      }
      if (n === null || typeof n !== 'object') return
      const node = n as Record<string, unknown> & { kind?: string }
      // An arrow with TYPED parameters scopes those types over its body, so a
      // write that reads one (`x.set(e.dx)` where `e` is a typed gesture
      // event, `(v: number) => …`) infers from the declared type instead of
      // `unknown`. Without it the write never proved fractional and `x` stayed
      // an Int receiving a Double — the emit's own closure binding typed `e`
      // correctly, so only the DECLARATION was wrong.
      if (node.kind === 'arrow') {
        const params = node.params as string[] | undefined
        const types = node.paramTypes as (TypeIR | undefined)[] | undefined
        const bound: Array<[string, TypeIR | undefined, boolean]> = []
        params?.forEach((p, i) => {
          const t = types?.[i]
          bound.push([p, ctx.locals.get(p), ctx.locals.has(p)])
          // An untyped parameter SHADOWS any outer binding of the same name.
          if (t !== undefined && t.kind !== 'unknown') ctx.locals.set(p, t)
          else ctx.locals.delete(p)
        })
        for (const k of Object.keys(node)) visit(node[k])
        for (const [p, prev, had] of bound.reverse()) {
          if (had) ctx.locals.set(p, prev!)
          else ctx.locals.delete(p)
        }

        return
      }
      if (node.kind === 'call') {
        const callee = node.callee as
          | { kind?: string; property?: string; object?: { kind?: string; name?: string } }
          | undefined
        if (
          callee?.kind === 'member' &&
          (callee.property === 'set' || callee.property === 'update') &&
          callee.object?.kind === 'identifier' &&
          typeof callee.object.name === 'string'
        ) {
          const d = candidates.get(callee.object.name)
          const args = node.args as ExprIR[] | undefined
          if (d !== undefined && args !== undefined && args.length >= 1) {
            const arg = args[0]!
            const written =
              callee.property === 'set'
                ? inferType(arg, ctx)
                : arg.kind === 'arrow' && arg.body !== undefined
                  ? inferType(arg.body, ctx)
                  : ({ kind: 'unknown' } as TypeIR)
            if (written.kind === 'number' && written.float === true) widen(d)
          }
        }
      }
      for (const k of Object.keys(node)) visit(node[k])
    }
    visit(c)
    if (!widened) return
  }
}

/**
 * The key a declaration's service typing is filed under. A descriptor-backed
 * `service` declaration files under its HOOK (`useGeolocation`, whose
 * `optionalFields` live in services.ts); every other container under its decl
 * kind, in the tables below. Hook names start `use`, decl kinds never do, so
 * the two namespaces cannot collide.
 */
function serviceTypingKey(d: DeclIR): string | undefined {
  if (d.kind === 'service') {
    const svc = findService(d.hook)
    return svc?.optionalFields === undefined && svc?.methodReturns === undefined && svc?.callReadType === undefined ? undefined : d.hook
  }

  return undefined
}

/** The declared-optional type of `<key>.<prop>` on a descriptor-backed service (a plugin's own declarations type themselves through `DeclEmitter.typing`). */
function serviceOptionalField(key: string, prop: string): TypeIR | undefined {
  return findService(key)?.optionalFields?.[prop]
}

/**
 * File-scope helper return types, overlaid with the component's OWN nested
 * `function` declarations that carry a DECLARED return type (component-local
 * shadows file-scope, as in JS). An un-annotated one is registered later, by
 * `registerComponentFnReturns`, because its type can only be read off the
 * body AFTER the emitters' float-widening pass has run over it.
 *
 * Returns the original map untouched when the component declares none, so the
 * dominant shape allocates nothing.
 */
function componentFnReturns(
  decls: DeclIR[],
  helperReturns: Map<string, TypeIR> | undefined,
): Map<string, TypeIR> | undefined {
  const local = decls.filter((d) => d.kind === 'function')
  if (local.length === 0) return helperReturns
  const merged = new Map(helperReturns ?? [])
  for (const d of local) {
    if (d.kind !== 'function') continue
    if (d.returnType !== undefined && d.returnType.kind !== 'unknown') {
      merged.set(d.name, d.returnType)
    }
  }

  return merged
}

/**
 * Register the return type of every component-local `function` whose
 * annotation was absent, inferring it from the (already float-widened) body.
 *
 * ORDER IS THE WHOLE POINT. Doing this at PARSE time, or inside
 * `buildInferenceCtx`, reads the body before `widenFloatLocals` has run over
 * it, so a `let acc = 0` later `+=`-ed a Double infers Int and PINS the
 * signature — measured as `private func total() -> Int { var acc = 0.0 … }`.
 * Call this immediately after the widening pass, with the component's full
 * ctx, and never overwrite a type the annotation already gave.
 */
export function registerComponentFnReturns(decls: DeclIR[], ctx: InferenceCtx): void {
  const local = decls.filter((d) => d.kind === 'function')
  if (local.length === 0) return
  const map = ctx.helperReturns ?? new Map<string, TypeIR>()
  for (const d of local) {
    if (d.kind !== 'function') continue
    if (d.returnType !== undefined && d.returnType.kind !== 'unknown') continue
    const inferred = inferReturnType(d.params, d.body, ctx)
    if (inferred.kind !== 'unknown') map.set(d.name, inferred)
  }
  ctx.helperReturns = map
}

/** The file's structs by name, then the types its plugin items declare (`ModuleItemTyping.structs`), never replacing one. */
function structTable(structDefs: readonly StructIR[], moduleItems: readonly ExtModuleItem[]): Map<string, Map<string, TypeIR>> {
  const table = new Map(structDefs.map((s) => [s.name, new Map(s.fields.map((f) => [f.name, f.type]))]))
  for (const item of moduleItems) {
    for (const st of pluginItemStructs(item)) if (!table.has(st.name)) table.set(st.name, new Map(st.fields.map((f) => [f.name, f.type])))
  }

  return table
}

/** The functions a component can name: its own and the file's, without those that another declaration or a prop hides. */
function functionNames(decls: readonly DeclIR[], props: readonly { name: string }[], fileFunctions: Map<string, TypeIR> | undefined): ReadonlySet<string> {
  const names = new Set(fileFunctions?.keys())
  for (const p of props) names.delete(p.name)
  for (const d of decls) {
    if (d.kind === 'function' || (d.kind === 'value' && d.expr.kind === 'arrow')) names.add(d.name)
    else if ('name' in d && typeof d.name === 'string') names.delete(d.name)
  }

  return names
}

export function buildInferenceCtx(
  decls: DeclIR[],
  structDefs: StructIR[] = [],
  props: { name: string; type: TypeIR }[] = [],
  propsParamName?: string,
  helperReturns?: Map<string, TypeIR> | undefined,
  moduleConsts?: Map<string, TypeIR> | undefined,
  moduleItems: readonly ExtModuleItem[] = [],
  signalReceiver?: string | undefined,
  enums?: EnumTyping | undefined,
): InferenceCtx {
  const ctx: InferenceCtx = {
    signalReceiver,
    enums,
    // Before Pass 1.5/2 below, so a component const or computed over a
    // file-scope const (`computed(() => NAMES.length)`) types on first read.
    moduleConsts,
    moduleItems: new Map(moduleItems.map((item) => [item.name, item])),
    signals: new Map(),
    computeds: new Map(),
    valueConsts: new Map(),
    locals: new Map(),
    objectLocals: new Map(),
    // Shape A: available DURING the computeds pre-inference (Pass 2) below, so
    // `computed(() => dbl(21))` infers the helper's return type — assigning it
    // AFTER buildInferenceCtx returns would be too late (the computed type is
    // already cached as `Any`).
    //
    // …and the component's OWN nested `function` declarations, which were
    // NOT in this map: only FILE-SCOPE helpers were registered, so a call to
    // a helper declared inside the component body typed `unknown`. That is
    // not merely a cosmetic `private var n: Any` — an unknown receiver
    // silently picks the WRONG `.length` spelling on Swift (`.count` counts
    // grapheme clusters, `.utf16.count` counts UTF-16 units, and `"a👍b"` is
    // 3 vs 4), so a nested helper made the same source answer differently on
    // iOS than on web and Android. A component-local name SHADOWS a
    // file-scope one, as in JS.
    helperReturns: componentFnReturns(decls, helperReturns),
    functions: functionNames(decls, props, helperReturns),
    props: new Map(props.map((p) => [p.name, p.type])),
    propsParamName,
    structs: structTable(structDefs, moduleItems),
    extDecls: new Map(decls.flatMap((d) => (d.kind === 'ext' ? [[d.name, d] as const] : []))),
    // Service-container binding -> decl kind, so a member read on one can be
    // typed against SERVICE_OPTIONAL_FIELDS above.
    services: new Map(
      decls.flatMap((d) => {
        const key = 'name' in d && typeof d.name === 'string' ? serviceTypingKey(d) : undefined
        return key === undefined ? [] : [[(d as { name: string }).name, key] as const]
      }),
    ),

  }
  // Pass 1: collect signals. Their types come from `signal<T>(...)`
  // generics, which `parse.ts` already extracted.
  for (const d of decls) {
    if (d.kind === 'signal') ctx.signals.set(d.name, d.type)
  }
  // Pass 1.5: value-consts (`const pageSize = 2` / `const steps = […]`).
  // PERSISTENT (not the per-computed `locals`), inferred in source order so a
  // const referencing a signal or an earlier const resolves. Seeds the type so
  // a computed / handler that references one infers a real type instead of
  // `Any` (`.length`, `/ pageSize`, `steps[i]` etc. — the data-table / wizard
  // shape). `locals` is empty here, so a bare `let` inside the const's own expr
  // is not resolvable — fine, value-consts are top-level expressions.
  for (const d of decls) {
    if (d.kind === 'value') {
      // An object literal bound under a NAMED type (`const actions: PyreonPaymentActions = { … }`) is that type: the
      // literal alone has no nominal type. Every other value keeps its own inferred type (its binding is emitted from
      // it).
      let lit = d.expr
      while (lit.kind === 'paren') lit = lit.inner
      const named = d.type?.kind === 'typeRef' && lit.kind === 'object'
      ctx.valueConsts.set(d.name, named ? annotatedBindingType(d.type!, ctx.enums) : inferType(d.expr, ctx))
    }
  }
  // Pass 1.6: a `signal(new Map(src.map((x) => [k, v])))` with no generic
  // arguments reaches here typed `unknown` — parse has no inference context to
  // bind `x`. Type it now (signals and value-consts are both known), or every
  // read of it — `idx().get(k)` — misses the Map lowerings and emits verbatim.
  for (const d of decls) {
    if (
      d.kind === 'signal' &&
      d.type.kind === 'unknown' &&
      d.initial.kind === 'new-collection' &&
      d.initial.pairsFrom !== undefined
    ) {
      ctx.signals.set(d.name, inferType(d.initial, ctx))
    }
  }
  // Pass 2: infer computeds. A computed can reference signals AND
  // other computeds declared above it in source order; we infer
  // top-to-bottom so by the time we hit `total = computed(() => a() + doubled())`,
  // `doubled` is already in the map.
  for (const d of decls) {
    if (d.kind === 'computed') {
      ctx.locals = new Map()
      ctx.objectLocals = new Map()
      ctx.computeds.set(d.name, inferComputedReturnType(d, ctx))
    }
  }

  return ctx
}

/**
 * Infer a computed's return type from its declaration. Handles both
 * the legacy `expr` shape (single expression) and the Phase 2 `body`
 * shape (multi-statement BlockStatement).
 *
 * For multi-statement bodies, walks the statement tree (including
 * nested if/else branches), populating `ctx.locals` from `let`-
 * bindings encountered above the first return. This makes member-
 * access work for chains like:
 *   const xs = todos()
 *   if (filter() === 'active') return xs.filter(...)
 * where `xs` needs to be known as `Array<Todo>` so `.filter(...)`
 * infers `Array<Todo>` (then the function-level return type is
 * also `Array<Todo>`).
 */
function inferComputedReturnType(
  d: Extract<DeclIR, { kind: 'computed' }>,
  ctx: InferenceCtx,
): TypeIR {
  const inferred: TypeIR = d.expr !== undefined ? inferType(d.expr, ctx) : d.body !== undefined ? unifiedReturnType(d.body, ctx) : { kind: 'unknown' }

  return computedType(d, inferred, ctx)
}

type ComputedLike = { type?: TypeIR | undefined; expr?: ExprIR | undefined; body?: readonly StatementIR[] | undefined }

/** A computed's type from its inference and its declaration (`computedTypeOf`, with `declaredTypeCanFill` judged here). */
export function computedType(d: ComputedLike, inferred: TypeIR, ctx: InferenceCtx): TypeIR {
  return computedTypeOf(d.type, inferred, declaredTypeCanFill(d, ctx))
}

/**
 * Whether a computed's declared type may fill what its inference leaves unknown (#5212): only when every value it
 * returns takes its type from context where the inference has none: an array or object literal (`[]` included), a
 * nil, or a body local seeded from one. Anything else the compiler cannot type (a plugin's read such as `flow.nodes()`,
 * an untyped helper, signal or prop) already HAS a native type, which the declaration may contradict: emitting the
 * declaration there gives the property a type its body cannot be assigned to (`[N]` around a `[PyreonFlowNode<…>]`).
 */
export function declaredTypeCanFill(d: ComputedLike, ctx: InferenceCtx): boolean {
  const known = (e: ExprIR): boolean => fullyKnown(inferType(e, ctx))
  const literalLocals = new Set<string>()
  const adopts = (e: ExprIR): boolean => {
    switch (e.kind) {
      case 'paren':
        return adopts(e.inner)
      case 'array':
        return e.elements.every((el) => known(el) || adopts(el))
      case 'object':
        return true
      case 'literal':
        return e.value === null
      case 'identifier':
        return literalLocals.has(e.name)
      case 'logical':
        return [e.left, e.right].every((op) => known(op) || adopts(op))
      case 'ternary':
        return [e.then, e.otherwise].every((op) => known(op) || adopts(op))
      default:
        return false
    }
  }
  if (d.expr !== undefined) return known(d.expr) || adopts(d.expr)
  if (d.body === undefined) return false
  let fills = true
  const walk = (stmts: readonly StatementIR[]): void => {
    for (const s of stmts) {
      if (s.kind === 'let') {
        if (s.declaredType === undefined && adopts(s.expr)) literalLocals.add(s.name)
        continue
      }
      if (s.kind === 'return' && s.expr !== undefined && !known(s.expr) && !adopts(s.expr)) fills = false
      for (const body of childReturnLists(s)) walk(body)
    }
  }
  walk(d.body)

  return fills
}

/**
 * Walks statements (including nested if/else) for the first `return expr`.
 * Side-effect: populates `ctx.locals` with `let`-binding types
 * encountered along the way so subsequent inferType calls can resolve
 * the local bindings.
 */
function findFirstReturnExpr(
  stmts: StatementIR[],
  ctx: InferenceCtx,
): ExprIR | undefined {
  let found: ExprIR | undefined
  forEachReturn(stmts, ctx, (e) => {
    found = e

    return e !== undefined
  })

  return found
}

/**
 * Every `return` of a body, in source order, each visited with the `let`s above it, of its own block and the blocks
 * around it, bound in `ctx.locals` (so its expression infers through them). A bare `return` is visited with `undefined`.
 * `visit` answers true to stop. Returns true when it was stopped: the locals are then those of that `return`.
 */
function forEachReturn(
  stmts: readonly StatementIR[],
  ctx: InferenceCtx,
  visit: (e: ExprIR | undefined) => boolean,
): boolean {
  for (const s of stmts) {
    if (s.kind === 'let') {
      bindReturnWalkLocal(s, ctx)
      continue
    }
    if (s.kind === 'return' && visit(s.expr)) return true
    for (const body of childReturnLists(s)) {
      const { locals, objectLocals } = ctx
      ctx.locals = new Map(locals)
      ctx.objectLocals = new Map(objectLocals)
      if (s.kind === 'for-of') bindLocal(ctx, s.item, walkedItemType(s.iterable, ctx))
      if (forEachReturn(body, ctx, visit)) return true
      ctx.locals = locals
      ctx.objectLocals = objectLocals
    }
  }

  return false
}

/**
 * The statement lists of `s` whose `return`s return the function's value: both branches of an `if`, SWITCH cases
 * and loop bodies (a switch-in-computed — `switch (x) { case 1: return "one"; … }` — typed `Any` when the walk never
 * entered case bodies, a SILENT fail once a typed consumer touched the result), and a `try`'s body and catch (`finally`
 * cannot return — it is lowered as a `defer`).
 */
function childReturnLists(s: StatementIR): readonly (readonly StatementIR[])[] {
  if (s.kind === 'if') return s.elseBody !== undefined ? [s.then, s.elseBody] : [s.then]
  if (s.kind === 'switch') return s.cases.map((c) => c.body)
  if (s.kind === 'while' || s.kind === 'for-of') return [s.body]
  if (s.kind === 'try') return [s.body, s.catchBody ?? []]

  return []
}

function bindReturnWalkLocal(s: Extract<StatementIR, { kind: 'let' }>, ctx: InferenceCtx): void {
  // The ANNOTATION is the local's type (#5079): `const q: Q = { … }; return q` returns `Q`. Inferred from the
  // initializer, the literal named the FIRST struct with its field names (`P`), and the function was declared
  // `-> P` around a body that builds and returns a `Q`.
  ctx.locals.set(s.name, s.declaredType !== undefined ? annotatedBindingType(s.declaredType, ctx.enums) : inferType(s.expr, ctx))
  // Also record an object-literal const so a downstream `o.count` resolves
  // the FIELD's type from the literal (see `objectLocals`). Paren-unwrap
  // the initializer; spread objects bail.
  let initExpr = s.expr
  while (initExpr.kind === 'paren') initExpr = initExpr.inner
  if (initExpr.kind === 'object' && (initExpr.spreads?.length ?? 0) === 0 && s.declaredType === undefined) {
    ctx.objectLocals.set(s.name, initExpr)
  } else ctx.objectLocals.delete(s.name)
}

/**
 * The ONE type every `return` of a body fits (`unifyTypes`), or `unknown`. A body whose returns are all nil keeps the
 * first nil's type, as the first-return reading did.
 */
function unifiedReturnType(stmts: readonly StatementIR[], ctx: InferenceCtx): TypeIR {
  const types: TypeIR[] = []
  const evidence: [ExprIR | undefined, TypeIR][] = []
  // Object literals no struct names (`return { ok: false }`): the emitters build a returned literal as the function's
  // declared type, so they fit a struct the other returns name when its fields take them.
  const literals: Extract<ExprIR, { kind: 'object' }>[] = []
  let values = 0
  forEachReturn(stmts, ctx, (e) => {
    if (e !== undefined) values++
    const t: TypeIR = e === undefined ? { kind: 'undefined' } : evidenceType(e, ctx)
    let inner = e
    while (inner?.kind === 'paren') inner = inner.inner
    if (t.kind === 'unknown' && inner?.kind === 'object' && (inner.spreads?.length ?? 0) === 0) literals.push(inner)
    else {
      types.push(t)
      evidence.push([e, t])
    }

    return false
  })
  // Only bare `return`s: a void body, no value to type.
  if (values === 0) return { kind: 'unknown' }
  if (types.length === 0) return { kind: 'unknown' }
  if (types.every((t) => t.kind === 'null' || t.kind === 'undefined')) return literals.length === 0 ? types[0]! : { kind: 'unknown' }
  const unified = unifyTypes(types)
  // Every return must FIT the one type (`fits`): `return n` beside `return 0.5` unifies to `Double`, but the `Int`
  // expression is not widened by either target.
  // A return of exactly the unified type is the first-evidence typing main always made (unknown parts included).
  if (unified === undefined || !evidence.every(([e, t]) => sameType(t, unified) || fits(t, unified, e))) return { kind: 'unknown' }
  // Only empty `[]` returns say nothing of the element: no array type (main typed `[]` unknown as well).
  if (unified.kind === 'array' && unified.element.kind === 'unknown') return { kind: 'unknown' }

  return literals.every((o) => literalFitsReturn(o, unwrapOptionalType(unified), ctx)) ? unified : { kind: 'unknown' }
}

/** A value's type as evidence for a type: `[]` is an array whose element the other evidence names. */
function evidenceType(e: ExprIR, ctx: InferenceCtx): TypeIR {
  let x = e
  while (x.kind === 'paren') x = x.inner
  if (x.kind === 'array' && x.elements.length === 0) return { kind: 'array', element: { kind: 'unknown' } }

  return inferType(e, ctx)
}

/**
 * Whether a computed body's returns have types that do not share one: two or more value returns, at least one of
 * them typed, and no single type takes them all. The computed then has no native type (`Any`), so this is what a
 * warning reports.
 */
export function computedReturnsDisagree(body: readonly StatementIR[], ctx: InferenceCtx): boolean {
  const savedLocals = ctx.locals
  const savedObjects = ctx.objectLocals
  ctx.locals = new Map()
  ctx.objectLocals = new Map()
  let values = 0
  let typed = 0
  forEachReturn(body, ctx, (e) => {
    if (e === undefined) return false
    values++
    if (inferType(e, ctx).kind !== 'unknown') typed++

    return false
  })
  const disagree = values >= 2 && typed > 0 && unifiedReturnType(body, ctx).kind === 'unknown'
  ctx.locals = savedLocals
  ctx.objectLocals = savedObjects

  return disagree
}

/** Whether a returned object literal can be built as `t`: a struct whose properties take its keys and values. */
function literalFitsReturn(o: Extract<ExprIR, { kind: 'object' }>, t: TypeIR, ctx: InferenceCtx): boolean {
  let fields: Map<string, TypeIR> | undefined
  if (t.kind === 'object') fields = new Map(t.fields.map((f) => [f.name, f.type]))
  else if (t.kind === 'typeRef') fields = ctx.structs.get(t.name)
  else return false
  // A struct the emitter synthesizes later is not in the inference's registry: built as declared.
  if (fields === undefined) return true
  const struct = { name: t.kind === 'typeRef' ? t.name : '', fields: [...fields].map(([name, type]) => ({ name, type })) }

  return (
    o.fields.every((f) => fields.has(f.name)) &&
    struct.fields.every((f) => o.fields.some((x) => x.name === f.name) || typeAdmitsAbsent(f.type)) &&
    literalValuesFit(o.fields, struct, (x) => inferType(x, ctx))
  )
}

/**
 * Infer a FUNCTION's return type from its params + body, for functions
 * declared WITHOUT an explicit `: T` return annotation (where the IR
 * returnType is `unknown`). Builds a scratch ctx with the params bound as
 * locals (so `(x: number) => x * 2` infers `number`), walks the body for the
 * first `return <expr>` (also binding body-`let`s along the way), and infers
 * that expr's type. Returns `unknown` when it can't determine the type — the
 * caller then emits NO annotation (the existing behavior), so a wrong guess
 * is never possible.
 *
 * Note: a destructured param (`({ x, y }: Point) => x + y`) binds the
 * synthetic `__pN: Point` param, but the body's `x`/`y` come from prepended
 * `let x = __pN.x` member reads that this ctx can't resolve to Point's fields
 * → returns `unknown` → no annotation (the documented annotate-the-return
 * workaround still applies for that shape).
 */
export function inferReturnType(
  params: { name: string; type: TypeIR }[],
  body: StatementIR[],
  ctx: InferenceCtx,
): TypeIR {
  // SPREAD, never a hand-written field list. The list predated `props`,
  // `helperReturns` and `moduleConsts` and silently dropped all three, so a
  // helper returning `n() * RATE` over a FILE-SCOPE `const RATE = 0.5` typed
  // `Int` (RATE read `unknown`) while the identical body over a component
  // const typed `Double` — `private func m() -> Int { Double(n) * RATE }`,
  // which neither toolchain accepts. Only the two maps this function WRITES
  // are copied.
  const scratch: InferenceCtx = {
    ...ctx,
    locals: new Map(ctx.locals),
    objectLocals: new Map(ctx.objectLocals),
  }
  for (const p of params) scratch.locals.set(p.name, p.type)
  // An un-annotated `let u = undefined` the body returns takes its type from its writes first (#5077), as the emit
  // will: before, `return u` typed as the bare nil and the helper was dropped.
  typeNilLocals(body, scratch)

  return unifiedReturnType(body, scratch)
}

/**
 * The type of the object LITERALS a function returns when their field names match no declared struct exactly (#5111):
 * the declared struct every one of them fills by omitting optional properties, else their inline object type:
 * `return { id: 'i' }` → `{ id: string }`, which the parse lifts to a declared struct named after the function
 * (`MkResult`) so the signature, the literal and every caller's `mk(v).id` read one type.
 *
 * EVERY return decides, not the first: each must be such a literal, all with the same field names, and each field's
 * values must unify (`unifyTypes`) — `{ v: 1 }` beside `{ v: 'x' }` has no type, and neither has `{ id }` beside
 * `{ id, extra }`. A declared struct is taken only when every value fits its property (`typesClash`): `{ id: v }`
 * with `v: string` is not a `Row { id: number }`. Undefined otherwise (a spread, a struct `inferReturnType` already
 * names, a field whose type is not known or is a bare nil): the caller keeps its warning.
 */
export function returnedLiteralType(
  params: { name: string; type: TypeIR }[],
  body: StatementIR[],
  ctx: InferenceCtx,
): TypeIR | undefined {
  const scratch: InferenceCtx = { ...ctx, locals: new Map(ctx.locals), objectLocals: new Map(ctx.objectLocals) }
  for (const p of params) scratch.locals.set(p.name, p.type)
  const literals: Extract<TypeIR, { kind: 'object' }>[] = []
  let other = false
  forEachReturn(body, scratch, (e) => {
    let ret = e
    while (ret?.kind === 'paren') ret = ret.inner
    const t = ret?.kind === 'object' && inferType(ret, scratch).kind === 'unknown' ? literalObjectType(ret, scratch) : undefined
    if (t === undefined) other = true
    else literals.push(t)

    return other
  })
  const unified = other ? undefined : unifyObjectTypes(literals)
  if (unified === undefined) return undefined
  // A literal that omits only optional properties of a declared struct IS that struct, as the emitters construct it
  // (`{ id: 'i' }` for `Q { id: string; tag?: string }`).
  const declared = [...ctx.structs].map(([name, fields]) => ({ name, fields: [...fields].map(([n, type]) => ({ name: n, type })) }))
  const fitting = declared.filter((st) => unified.fields.every((f) => {
    const prop = st.fields.find((p) => p.name === f.name)

    // A fraction against an integer property clashes here: the literal's own type is unified from its values.
    return prop === undefined || !typesClash(f.type, prop.type, true)
  }))
  const subset = subsetStructName(unified.fields.map((f) => f.name), fitting, typeAdmitsAbsent)

  return subset !== null ? { kind: 'typeRef', name: subset, args: [] } : unified
}

/** A spread-free, non-empty object literal's inline type, each field typed where it is written; undefined if one is not. */
function literalObjectType(o: Extract<ExprIR, { kind: 'object' }>, ctx: InferenceCtx): Extract<TypeIR, { kind: 'object' }> | undefined {
  if ((o.spreads?.length ?? 0) > 0 || o.fields.length === 0) return undefined
  const fields: { name: string; type: TypeIR }[] = []
  for (const f of o.fields) {
    let v = f.value
    while (v.kind === 'paren') v = v.inner
    const t = v.kind === 'object' && inferType(v, ctx).kind === 'unknown' ? literalObjectType(v, ctx) : inferType(v, ctx)
    if (t === undefined || t.kind === 'unknown' || t.kind === 'null' || t.kind === 'undefined') return undefined
    fields.push({ name: f.name, type: t })
  }

  return { kind: 'object', fields }
}

/** One object type for several literals with the same field names, each field's types unified; else undefined. */
function unifyObjectTypes(types: readonly Extract<TypeIR, { kind: 'object' }>[]): Extract<TypeIR, { kind: 'object' }> | undefined {
  const first = types[0]
  if (first === undefined) return undefined
  const names = (t: Extract<TypeIR, { kind: 'object' }>): string => t.fields.map((f) => f.name).sort().join(',')
  if (types.some((t) => names(t) !== names(first))) return undefined
  const fields: { name: string; type: TypeIR }[] = []
  for (const f of first.fields) {
    const type = unifyTypes(types.map((t) => t.fields.find((x) => x.name === f.name)!.type))
    if (type === undefined) return undefined
    fields.push({ name: f.name, type })
  }

  return { kind: 'object', fields }
}

/**
 * True iff a type is OPTIONAL — a bare `null` / `undefined`, or a union that
 * carries a `null` / `undefined` branch (the `T | undefined` shape produced by
 * `.find` / `.findLast` / `.at` / a `T | null` field). Mirrors the
 * optional-receiver test the emitters already use for the `?.`-vs-`.` decision
 * (`recvProvablyNonNull`), exported so the ternary-condition lowering shares ONE
 * definition of "optional" across both targets. Used to lower a JS truthiness
 * test on an optional (`opt ? a : b`) to an explicit `opt != nil` / `opt != null`
 * — Swift/Kotlin reject an optional/nullable as a Bool condition (where JS
 * coerces null→false, non-null→true).
 */
/**
 * Where a type holds a function, anywhere a serializer would visit it: the path to the first one (`cols[].format`), an
 * empty path when the type is itself a function, `undefined` when it holds none. It looks through a union's branches, an
 * array's elements, a map's values, an inline object's fields and the declared struct a name stands for.
 */
export function functionPathIn(t: TypeIR, structs: readonly StructIR[], seen: Set<string> = new Set()): string | undefined {
  const fieldPath = (fields: readonly { readonly name: string; readonly type: TypeIR }[]): string | undefined => {
    for (const f of fields) {
      const path = functionPathIn(f.type, structs, seen)
      if (path !== undefined) return `${f.name}${path === '' || path.startsWith('[') ? '' : '.'}${path}`
    }

    return undefined
  }
  const elementPath = (element: TypeIR): string | undefined => {
    const path = functionPathIn(element, structs, seen)
    if (path === undefined) return undefined

    return `[]${path === '' || path.startsWith('[') ? '' : '.'}${path}`
  }
  if (t.kind === 'function') return ''
  if (t.kind === 'array' || t.kind === 'set') return elementPath(t.element)
  if (t.kind === 'map') return elementPath(t.value)
  if (t.kind === 'object') return fieldPath(t.fields)
  if (t.kind === 'union') {
    for (const b of t.branches) {
      const path = functionPathIn(b, structs, seen)
      if (path !== undefined) return path
    }

    return undefined
  }
  if (t.kind !== 'typeRef' || seen.has(t.name)) return undefined
  // One set for the whole search: a struct that was searched, or is being searched, has nothing new to find.
  seen.add(t.name)

  return fieldPath(structs.find((s) => s.name === t.name)?.fields ?? [])
}

/**
 * Whether a struct field of this type keeps the struct out of Swift's `Codable` and kotlinx's `@Serializable`: neither can
 * be derived for a function.
 */
export function typeContainsFunction(t: TypeIR, structs: readonly StructIR[]): boolean {
  return functionPathIn(t, structs) !== undefined
}

/**
 * Whether `e` evaluates to a FUNCTION (possibly optional), so a binding it initialises or is assigned is CALLED by
 * `name()`, never read bare the way a signal's `count()` lowers. Decided by what the expression evaluates to, not by a
 * list of initialiser spellings: a closure, a name the emitter knows binds a function (`isFunction`: a handler, a
 * helper, a callable prop, an earlier local bound the same way), a ternary or `??` / `||` whose every operand is one
 * (`c ? f : g`; a nullish literal may stand in for one side), or any expression the inference types as a function.
 */
export function exprIsFunctionValued(
  e: ExprIR,
  isFunction: (ref: Extract<ExprIR, { kind: 'identifier' }>) => boolean,
  ctx: InferenceCtx,
): boolean {
  const fn = (x: ExprIR, nullishOk: boolean): boolean => {
    while (x.kind === 'paren') x = x.inner
    if (nullishOk && x.kind === 'literal' && x.value === null) return true
    if (nullishOk && x.kind === 'identifier' && x.name === 'undefined') return true
    if (x.kind === 'arrow') return true
    if (x.kind === 'identifier' && isFunction(x)) return true
    if (x.kind === 'ternary') {
      return fn(x.then, true) && fn(x.otherwise, true) && (fn(x.then, false) || fn(x.otherwise, false))
    }
    if (x.kind === 'logical' && x.op !== '&&') return fn(x.left, false) && fn(x.right, true)

    return unwrapOptionalType(inferType(x, ctx)).kind === 'function'
  }

  return fn(e, false)
}

/**
 * Whether a call of the name bound to `e` is a CALL: `e` is a function, or a member whose type is not known
 * (`const go = bag.go`), which JavaScript could not call if it were anything else. Written as a read, the call is lost.
 */
export function bindsCallable(e: ExprIR, isFunction: (ref: Extract<ExprIR, { kind: 'identifier' }>) => boolean, ctx: InferenceCtx): boolean {
  return exprIsFunctionValued(e, isFunction, ctx) || (e.kind === 'member' && inferType(e, ctx).kind === 'unknown')
}

/** A declared type that is a function, or an optional one (`(() => string) | undefined`). */
export function typeIsFunctionOrOptionalFunction(t: TypeIR | undefined): boolean {
  return t !== undefined && unwrapOptionalType(t).kind === 'function'
}

/**
 * A property type a literal may OMIT: `undefined`, or a union with an `undefined` branch (`f?: T`, `f: T | undefined`,
 * `f?: T | null`). Not `T | null`: omitting that property is a TypeScript error, so a struct whose omitted property is
 * `T | null` is not the literal's type, and picking it would make the compiler write a `null` the source never did.
 * The struct-literal resolution rungs (by subset, by an expected type) test the properties a literal omits with this.
 */
export function typeAdmitsAbsent(t: TypeIR): boolean {
  return t.kind === 'undefined' || (t.kind === 'union' && t.branches.some((b) => b.kind === 'undefined'))
}

export function typeIsOptional(t: TypeIR): boolean {
  if (t.kind === 'null' || t.kind === 'undefined') return true
  return (
    t.kind === 'union' &&
    t.branches.some((b) => b.kind === 'null' || b.kind === 'undefined')
  )
}

/**
 * Unwrap an optional/nullable `T | undefined` (a `union` carrying a null/undefined
 * branch — the shape `.find(…)` etc. produce) to its sole non-nullish branch, so
 * a member read on it (`selected().name`) resolves the real field type instead of
 * degrading to `unknown` → the computed's type collapsing to `Any`. A non-union,
 * or a union without exactly one non-nullish branch, is returned unchanged.
 */
export function unwrapOptionalType(t: TypeIR): TypeIR {
  if (t.kind !== 'union') return t
  const nonNull = t.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')
  return nonNull.length === 1 ? nonNull[0]! : t
}

/** `t` when it is a map (optionally `| undefined`), the type an object literal written there takes, else undefined. */
export function mapAnnotation(t: TypeIR | undefined): TypeIR | undefined {
  return t !== undefined && unwrapOptionalType(t).kind === 'map' ? t : undefined
}

/** The map type of a literal that spreads `sources` (the first one's), or undefined when one of them is not a map. */
export function spreadMapType(sources: readonly TypeIR[]): Extract<TypeIR, { kind: 'map' }> | undefined {
  const maps = sources.map(unwrapOptionalType)
  const first = maps[0]

  return first?.kind === 'map' && maps.every((t) => t.kind === 'map') ? first : undefined
}

/**
 * True when `value` is passed where a ZERO-ARGUMENT function is expected (`<C d={data} />` against `d: () => Post`) and
 * names a web ACCESSOR whose native binding is the VALUE itself: a signal, a computed, or a non-callable plugin
 * declaration its owner types by the bare call (`const data = useLoaderData<T>()`). The web passes the accessor; the
 * native reference is the value, so passing it as written hands a `Post` to a `() -> Post` parameter, which fails to
 * compile on both targets. The emitters wrap such a reference in a closure (`{ data }`) instead.
 */
export function isValueAccessorForFunction(value: ExprIR, expected: TypeIR | undefined, ctx: InferenceCtx): boolean {
  if (expected === undefined || value.kind !== 'identifier') return false
  const fn = unwrapOptionalType(expected)
  if (fn.kind !== 'function' || fn.params.length !== 0) return false
  if (ctx.signals.has(value.name) || ctx.computeds.has(value.name)) return true
  const ext = ctx.extDecls?.get(value.name)

  return ext !== undefined && !pluginDeclIsCallable(ext) && pluginValueType(ext) !== undefined
}

/** An annotation that is an inline object type, or an array of one: a shape with no declared name. */
export function isInlineObjectAnnotation(t: TypeIR): boolean {
  const u = unwrapOptionalType(t)
  if (u.kind === 'object') return u.fields.length > 0
  return u.kind === 'array' && isInlineObjectAnnotation(u.element)
}

/**
 * Classify a CONDITION expression for optional-truthiness lowering. JS treats
 * an optional/nullable as truthy-when-PRESENT and a `!optional` as truthy-when-
 * ABSENT, but Swift/Kotlin reject an optional/nullable (and `!optional`) as a
 * Bool. Returns the lowering form so each condition site (ternary, `&&`, `Show
 * when`, `if`/`while`) emits the explicit nil-comparison the target requires:
 *   - bare optional `t`     → `'present'` → emit `t != nil` / `t != null`
 *   - negated optional `!t` → `'absent'`  → emit `t == nil` / `t == null`
 *                             (carries the inner `argument` so the `!` is
 *                              dropped — `!t` is itself an error on an optional)
 *   - anything else (a real Bool / number-compare / `.some(...)`) → `null`
 *     (no lowering — the emitter renders the condition verbatim).
 * One definition of the two forms, shared across both targets and every site.
 */
/**
 * Normalize the `Double` / `Float` ALIAS to `number` + float.
 *
 * The alias arrives as an unresolved `typeRef` (an annotated param, a helper
 * return, a struct field), and it IS a number — but a `typeRef` and a `number`
 * are different `kind`s, so any unification that compares kinds treats them as
 * unrelated types. That is why a ternary mixing a `Double`-typed binding with a
 * fractional LITERAL degraded to `unknown`, taking every downstream
 * type-gated lowering with it (`span * progress` lost its Int→Double coercion
 * and stopped compiling).
 *
 * The `binary` case had its own copy of this; it is shared now so the two
 * cannot disagree about whether `Double` is a number.
 */
export function normalizeNumericAlias(t: TypeIR): TypeIR {
  return t.kind === 'typeRef' && (t.name === 'Double' || t.name === 'Float')
    ? { kind: 'number', float: true }
    : t
}

/**
 * The value kind of a JS `a || b` that the native emitters can lower faithfully, or `null`.
 *
 * JS `||` produces a VALUE from truthiness: `Number(v) || 0` (the NaN/zero guard on a parsed field) and
 * `name() || 'anon'` (the empty-string default). Swift and Kotlin `||` are Bool-only, so these were passed through
 * verbatim and warned. They lower when falsiness has a single native test and both sides agree on a type:
 *
 * - `'int'`: non-optional integer on both sides; falsy is `== 0`.
 * - `'double'`: a number on both sides with at least one Double; falsy is `== 0 || isNaN`. An Int side is widened,
 *   which is what JS produces (`0 || 0.5` is `0.5`).
 * - `'string'`: falsy is empty.
 *
 * The left operand is evaluated ONCE (the emitters bind it) and the right only when the left is falsy, as in JS.
 * An optional, a union, an object, or mismatched kinds stay on the named warning: their falsiness or result type
 * has no single native spelling.
 */
export function logicalOrValueKind(left: TypeIR, right: TypeIR): 'int' | 'double' | 'string' | null {
  const l = normalizeNumericAlias(left)
  const r = normalizeNumericAlias(right)
  if (l.kind === 'string' && r.kind === 'string') return 'string'
  if (l.kind === 'number' && r.kind === 'number') {
    return l.float === true || r.float === true ? 'double' : 'int'
  }

  return null
}

export function classifyOptionalCondition(
  e: ExprIR,
  ctx: InferenceCtx,
): { form: 'present'; argument?: ExprIR } | { form: 'absent'; argument: ExprIR } | null {
  if (
    e.kind === 'unary' &&
    e.op === '!' &&
    typeIsOptional(inferType(e.argument, ctx))
  ) {
    return { form: 'absent', argument: e.argument }
  }
  // `x === null` / `x !== null` on a provably-optional IDENTIFIER: the same two forms, with the operand as the
  // argument so a Swift emit can BIND it (`if let x`) rather than merely test it — Swift never narrows through a nil
  // compare, Kotlin smart-casts. A non-identifier operand keeps the plain compare.
  const test = nilComparison(e, (x) => inferType(x, ctx))
  if (test?.subject.kind === 'identifier' && typeIsOptional(inferType(test.subject, ctx))) {
    return { form: test.present ? 'present' : 'absent', argument: test.subject }
  }
  if (typeIsOptional(inferType(e, ctx))) return { form: 'present' }

  return null
}

/**
 * Structural equality over the small ExprIR subset that can be an optional
 * "base" in the find-then-field idiom — a bare identifier (`f`), a zero/equal-
 * arg computed/signal read (`selected()`), or a member chain (`a.b`). Lets
 * `optionalMemberTernary` confirm the ternary's COND and the then-branch's member
 * OBJECT are the SAME expression (`selected() ? selected().name : …`) without
 * pulling in a full expression comparator.
 */
/**
 * Detect `x === undefined ? fb : x` / `x !== undefined ? x : fb` (undefined
 * parses as a null literal, so `=== null` matches identically — the same nil
 * on both targets). Returns the optional and its fallback for a nil-coalescing
 * emit (`x ?? fb` on Swift, `x ?: fb` on Kotlin), or null when the shape or
 * the optionality is not provable — a coalesce on a non-optional is its own
 * compiler complaint, so an unprovable case emits as before. ONE definition
 * for both emitters: the pattern is part of the language subset, and the two
 * backends must not disagree about which ternaries it claims.
 */
export function nilCoalesceTernary(
  e: ExprIR,
  ctx: InferenceCtx,
): { opt: ExprIR; fallback: ExprIR } | null {
  if (e.kind !== 'ternary') return null
  const test = nilComparison(e.cond, (y) => inferType(y, ctx))
  if (test === undefined) return null
  const x = test.subject
  const survivor = test.present ? e.then : e.otherwise
  const fallback = test.present ? e.otherwise : e.then
  if (!sameOptionalBase(x, survivor)) return null
  // Skip only when PROVABLY non-optional. The asymmetry decides the default:
  // the rewrite is semantics-preserving either way (on a non-optional the TS
  // ternary's absent-branch is dead, and `x ?? fb` is x — same value), and
  // the failure modes are not symmetric — coalescing a non-optional is a
  // compiler WARNING on both targets, while NOT unwrapping an optional is a
  // hard ERROR. Inference through a param's member read is `unknown` today,
  // which is exactly the shape the engine writes.
  const it = inferType(x, ctx)
  if (it.kind !== 'unknown' && !typeIsOptional(it)) return null

  return { opt: x, fallback }
}

export function sameOptionalBase(a: ExprIR, b: ExprIR): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'identifier' && b.kind === 'identifier') return a.name === b.name
  if (a.kind === 'call' && b.kind === 'call') {
    return (
      a.args.length === b.args.length &&
      sameOptionalBase(a.callee, b.callee) &&
      a.args.every((arg, i) => sameOptionalBase(arg, b.args[i]!))
    )
  }
  if (a.kind === 'member' && b.kind === 'member') {
    return (
      a.property === b.property &&
      a.optional === b.optional &&
      sameOptionalBase(a.object, b.object)
    )
  }

  return false
}

/**
 * Detect the `opt ? opt.prop : else` "find-then-field" idiom so the emit can
 * lower it to optional-chaining + nil-coalescing — `(opt?.prop ?? else)` (Swift)
 * / `(opt?.prop ?: else)` (Kotlin). Neither target narrows the optional in a
 * ternary then-branch the way JS does:
 *   • Swift rejects `opt != nil ? opt.prop : …` ("value of optional type 'T?'
 *     must be unwrapped to refer to member 'prop'").
 *   • Kotlin SMART-CASTS a bare-`val` local (`if (f != null) f.text else …`
 *     compiles), but a `selected()` read is a `by remember { derivedStateOf }`
 *     DELEGATED property whose getter can't be smart-cast ("smart cast to 'Item'
 *     is impossible, because 'selected' is a delegated property") — the dominant
 *     master-detail shape (`const selected = computed(() => items().find(…))`).
 * Optional-chaining sidesteps both uniformly. Matches the simplest shape: COND
 * is structurally-EQUAL to the then-branch's member OBJECT (a bare identifier, a
 * computed/signal read, or a member chain), the then is a NON-optional single
 * member access, and the cond infers as a present optional. Returns the optional
 * base + property, or null (anything else falls through to the general path).
 */
export function optionalMemberTernary(
  e: ExprIR,
  ctx: InferenceCtx,
): { opt: ExprIR; property: string } | null {
  if (e.kind !== 'ternary') return null
  const { cond, then } = e
  if (
    then.kind === 'member' &&
    then.optional !== true &&
    sameOptionalBase(cond, then.object) &&
    classifyOptionalCondition(cond, ctx)?.form === 'present'
  ) {
    return { opt: cond, property: then.property }
  }

  return null
}

/**
 * Seed a handler / action body's local `const`/`let` bindings into `ctx.locals`
 * so type-dependent emit INSIDE that body resolves them. Component-level decls
 * (signals / computeds / stores) are already in the ctx; handler-LOCAL vars
 * (`const t = todos.find(…)` inside `onTap = () => { … }`) were not — so e.g. a
 * later `if (t)` couldn't see `t`'s optional type and emitted the bare optional
 * (a non-Bool condition swiftc/kotlinc reject). Walks the statements IN ORDER,
 * inferring each `let` init against the locals seeded so far (so a chain `const
 * a = …; const b = a` resolves), onto a COPY of the existing locals map.
 * Returns the ORIGINAL map so the caller restores it after emitting the body
 * (`ctx.locals = saved`) — keeping the seeding scoped to this one body and
 * re-entrant-safe for nested handlers.
 */
/**
 * Widen an integer-seeded LOCAL accumulator to Double when the function later
 * writes it a fractional value.
 *
 *   const total = () => {
 *     let acc = 0
 *     for (const it of items()) acc += it.price   // price is Double
 *     return acc
 *   }
 *
 * JS has one numeric type, so this is the ordinary way to sum a column. Both
 * targets rejected it — `var acc = 0` is Int and `acc += <Double>` does not
 * typecheck — and there was NO way to write it correctly: `let acc = 0.0` is
 * `Number.isInteger`, so it reads as an integer literal too. The only
 * workaround was to rewrite the loop as `reduce`.
 *
 * The seed-flip idea is not new: `widenFloatSignals` does exactly this for a
 * `signal(0)` written a Double, and `refineReduceSeedFloats` for a `reduce`
 * seed. The plain imperative local was the member of that family nobody had
 * written yet.
 *
 * Strictly ADDITIVE — a local is widened only when an assignment to it
 * PROVABLY infers fractional, so an integer accumulator is untouched.
 */
export function widenFloatLocals(stmts: StatementIR[], outer: InferenceCtx): void {
  // Candidate seeds: `let x = <integer literal>` at any depth. Two blocks may have one of the same name.
  type Let = Extract<StatementIR, { kind: 'let' }>
  const candidates = new Set<Let>()
  const collectSeeds = (list: StatementIR[]): void => {
    for (const s of list) {
      if (
        s.kind === 'let' &&
        s.expr.kind === 'literal' &&
        typeof s.expr.value === 'number' &&
        Number.isInteger(s.expr.value) &&
        s.expr.float !== true
      ) {
        candidates.add(s)
      }
      forEachNestedBody(s, collectSeeds)
    }
  }
  collectSeeds(stmts)
  if (candidates.size === 0) return

  // Walk again with a LOCAL context, seeding `let` bindings and — the part
  // `seedHandlerLocals` does not do — for-of ITEM bindings from the iterated
  // expression's element type. Without that, `acc += it.price` infers unknown
  // and the accumulator is never widened, which is the whole shape.
  // `lets`: the declaration that each name means where the list stands.
  const write = (s: Extract<StatementIR, { kind: 'assign' }>, ctx: InferenceCtx, lets: ReadonlyMap<string, Let>): void => {
    const seed = s.target.kind === 'identifier' ? lets.get(s.target.name) : undefined
    if (s.target.kind !== 'identifier' || seed === undefined || !candidates.has(seed) || seed.expr.kind !== 'literal') return
    // `x /= 2` gives what `x = x / 2` gives.
    const written = inferType(s.op === '/=' ? { kind: 'binary', op: '/', left: s.target, right: s.value } : s.value, ctx)
    if (written.kind !== 'number' || written.float !== true) return
    seed.expr = { ...seed.expr, float: true }
    ctx.locals.set(s.target.name, { kind: 'number', float: true })
    candidates.delete(seed)
  }
  /** What the functions in an expression write: `xs.forEach((x) => { sum += x / 2 })`. */
  const inside = (value: unknown, ctx: InferenceCtx, lets: ReadonlyMap<string, Let>): void => {
    if (Array.isArray(value)) for (const part of value) inside(part, ctx, lets)
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return
    const e = value as ExprIR
    if (e.kind === 'update' && e.value !== undefined) write(asAssignment(e), ctx, lets)
    if (e.kind !== 'arrow') {
      for (const part of Object.values(e)) inside(part, ctx, lets)

      return
    }
    const own: InferenceCtx = { ...ctx, locals: new Map(ctx.locals) }
    const ownLets = new Map(lets)
    for (const [i, name] of e.params.entries()) {
      bindLocal(own, name, e.paramTypes?.[i])
      ownLets.delete(name)
    }
    inside(e.body, own, ownLets)
    if (e.stmts !== undefined) scan(e.stmts, own, ownLets)
  }
  const scan = (list: StatementIR[], ctx: InferenceCtx, lets: Map<string, Let>): void => {
    for (const s of list) {
      const nested = new Set<unknown>(childStatementLists(s))
      for (const part of s.kind === 'switch' ? [s.discriminant] : Object.values(s)) if (!nested.has(part)) inside(part, ctx, lets)
      if (s.kind === 'let') {
        ctx.locals.set(s.name, inferType(s.expr, ctx))
        lets.set(s.name, s)
        continue
      }
      if (s.kind === 'declare') {
        ctx.locals.set(s.name, s.declaredType)
        lets.delete(s.name)
        continue
      }
      if (s.kind === 'assign') {
        write(s, ctx, lets)
        continue
      }
      forEachNestedBody(s, (b) => {
        const inner: InferenceCtx = { ...ctx, locals: new Map(ctx.locals) }
        const innerLets = new Map(lets)
        for (const [name, t] of namesOfStatement(s, ctx)) {
          bindLocal(inner, name, t)
          innerLets.delete(name)
        }
        scan(b, inner, innerLets)
      })
    }
  }
  scan(stmts, { ...outer, locals: new Map(outer.locals) }, new Map())
}

/** Names with the types that are known of them. */
export type LocalNames = readonly (readonly [name: string, type: TypeIR | undefined])[]

/** The names that a statement itself binds in the lists in it, with their types: the item or the counter of a loop. */
export function namesOfStatement(s: StatementIR, ctx: InferenceCtx): LocalNames {
  if (s.kind === 'for-of') return [[s.item, walkedItemType(s.iterable, ctx)]]

  return s.kind === 'for-range' ? [[s.item, { kind: 'number' }]] : []
}

// ---- A name belongs to the list of statements that declares it -----------------------------------------------------------
// `ctx.locals` holds one type for a name. The body of a function gives its own locals their types before anything in it is
// emitted (`seedHandlerLocals`); a list inside it starts with `enterList`, and types its own as they are declared (`bindLet`).

/** The `let`s that a body has given their types before its statements are emitted. */
const seededLets = new WeakSet<StatementIR>()

/** Give `name` the type `t` in this scope. When `t` is not known, the name still hides what an outer one is. */
export function bindLocal(ctx: InferenceCtx, name: string, t: TypeIR | undefined): void {
  if (t !== undefined && t.kind !== 'unknown') ctx.locals.set(name, t)
  else if (ctx.locals.has(name)) ctx.locals.set(name, { kind: 'unknown' })
}

/**
 * Give `ctx` the locals of the list `stmts` inside its present ones: `names`, which the statement around the list binds for it,
 * and nothing yet for a name that the list declares itself. The caller puts the locals back.
 */
export function enterList(stmts: readonly StatementIR[], ctx: InferenceCtx, names: LocalNames = []): void {
  ctx.locals = new Map(ctx.locals)
  for (const [name, t] of names) bindLocal(ctx, name, t)
  for (const s of stmts) if (s.kind === 'let' && !seededLets.has(s)) bindLocal(ctx, s.name, undefined)
}

/** The parameters of a function with the types that are written. `given` names those that the call around it has typed already. */
export function paramsOf(fn: Extract<ExprIR, { kind: 'arrow' }>, given: ReadonlySet<string>): LocalNames {
  return fn.params.flatMap((name, i) => {
    const t = fn.paramTypes?.[i]
    const hasType = t !== undefined && t.kind !== 'unknown'

    return hasType || !given.has(name) ? [[name, hasType ? t : undefined] as const] : []
  })
}

/** Give a `let` its type once it is emitted. The body's own have theirs, with more than what the value alone says. */
export function bindLet(s: Extract<StatementIR, { kind: 'let' }>, ctx: InferenceCtx): void {
  if ((ctx.locals.get(s.name)?.kind ?? 'unknown') !== 'unknown') return
  const t = localBindingType(s, inferType(s.expr, ctx), ctx)
  // Any known type, not only an optional one: every type-gated lowering of a nested local
  // (`Object.keys(r)` over a `Record`, a numeric coercion) needs it (#4588).
  if (t.kind !== 'unknown') ctx.locals.set(s.name, t)
}

/** Run `visit` on every nested statement list of a control-flow statement. */
function forEachNestedBody(s: StatementIR, visit: (body: StatementIR[]) => void): void {
  for (const body of childStatementLists(s)) visit(body)
}

/**
 * The spread-free object literal a body-local was initialized with, when nothing in its scope reassigns the local or
 * writes to (or deletes) one of its properties: keyed WEAKLY by the local's own type object in `locals` (a fresh one
 * per binding), so a copy of the `locals` map (a nested scope, a cloned ctx) keeps the association, a rebinding of the
 * name replaces it, and an entry lives exactly as long as some scope holds that type. What the local holds was written
 * by that literal: see `EmitContext.localLiteral`.
 */
const localLiterals = new WeakMap<TypeIR, Extract<ExprIR, { kind: 'object' }>>()

/**
 * The object literal a body-local `const` was initialized with, kept for its FIELD TYPES even when a property is
 * written later (`o.m = x` cannot change what type `m` has): when the local has no named type, a read `o.m` types as
 * the literal's field, the type its synthesized struct declares, in the emitters as in the return inference (where
 * `objectLocals` does it). A local typed by a declared struct reads the struct's field. Keyed like
 * {@link localLiterals}.
 */
const literalFieldTypes = new WeakMap<TypeIR, Extract<ExprIR, { kind: 'object' }>>()

/** A body local's array-literal initializer, keyed like {@link literalFieldTypes}: `const xs = [{ n: 0 }]`. */
const literalArrayInits = new WeakMap<TypeIR, Extract<ExprIR, { kind: 'array' }>>()

/**
 * The literal an access chain reads from, through body locals initialised with literals: `o.inner` of `const o = {
 * inner: { n: 0 } }` is `{ n: 0 }`, `xs[0]` of `const xs = [{ n: 0 }]` its first element. A field read of it types
 * from the literal (`o.inner.n`, `xs[0].n`) where the chain itself has no declared type.
 */
function literalSource(e: ExprIR, ctx: InferenceCtx): ExprIR | undefined {
  let x = e
  while (x.kind === 'paren') x = x.inner
  if (x.kind === 'object' || x.kind === 'array') return x
  if (x.kind === 'identifier') {
    const own = ctx.locals.get(x.name)

    return ctx.objectLocals.get(x.name) ?? (own === undefined ? undefined : (literalFieldTypes.get(own) ?? literalArrayInits.get(own)))
  }
  if (x.kind === 'member') {
    const src = literalSource(x.object, ctx)
    if (src?.kind !== 'object' || (src.spreads?.length ?? 0) > 0) return undefined
    const f = src.fields.find((fld) => fld.name === x.property)

    return f === undefined ? undefined : literalSource(f.value, ctx)
  }
  if (x.kind === 'index') {
    const src = literalSource(x.object, ctx)
    const first = src?.kind === 'array' ? src.elements[0] : undefined

    return first === undefined || first.kind === 'spread' ? undefined : literalSource(first, ctx)
  }

  return undefined
}

/** The object literal the body-local `name` was initialized with (and never changed from), in `ctx`'s scope. */
export function localObjectLiteral(name: string, ctx: InferenceCtx): Extract<ExprIR, { kind: 'object' }> | undefined {
  const t = ctx.locals.get(name)
  return t === undefined ? undefined : localLiterals.get(t)
}

/**
 * Body-locals whose name is declared more than once in the body (a `const` shadowed in a nested block): keyed weakly
 * by the local's own type object, like {@link localLiterals}. The type seeded for the name is the FIRST declaration's,
 * so it does not say what the name holds at a given read.
 */
const shadowedLocals = new WeakSet<TypeIR>()

/** Whether the body-local `name` is declared more than once in the body being emitted (see {@link shadowedLocals}). */
export function localShadowed(name: string, ctx: InferenceCtx): boolean {
  const t = ctx.locals.get(name)
  return t !== undefined && shadowedLocals.has(t)
}

/** The names declared more than once in `stmts` (a `let` / `const`, a bare declaration, a `for…of` item), at any depth. */
function namesDeclaredTwice(stmts: readonly StatementIR[]): Set<string> {
  const seen = new Set<string>()
  const twice = new Set<string>()
  const walk = (list: readonly StatementIR[]): void => {
    for (const s of list) {
      const name = s.kind === 'let' || s.kind === 'declare' ? s.name : s.kind === 'for-of' ? s.item : undefined
      if (name !== undefined) (seen.has(name) ? twice : seen).add(name)
      forEachNestedBody(s, walk)
    }
  }
  walk(stmts)

  return twice
}

/** Whether a statement in `stmts` (at any depth) reassigns `name`, or writes to or deletes a property of it. */
function changesLocal(stmts: readonly StatementIR[], name: string): boolean {
  const rootOf = (e: unknown): string | undefined => {
    let x = e as { kind?: string; object?: unknown; inner?: unknown; name?: string } | undefined
    while (x !== undefined && (x.kind === 'member' || x.kind === 'index' || x.kind === 'paren')) x = (x.kind === 'paren' ? x.inner : x.object) as typeof x
    return x?.kind === 'identifier' ? x.name : undefined
  }
  const walk = (node: unknown): boolean => {
    if (typeof node !== 'object' || node === null) return false
    if (Array.isArray(node)) return node.some(walk)
    const n = node as { kind?: string; target?: unknown; op?: string; argument?: unknown }
    if (n.kind === 'assign' && rootOf(n.target) === name) return true
    if ((n.kind === 'unary' || n.kind === 'update') && (n.op === 'delete' || n.kind === 'update') && rootOf(n.argument) === name) return true
    return Object.values(node).some(walk)
  }

  return walk(stmts)
}

/**
 * Whether a local annotated optional keeps that type although its first value is present: `let v: string | null = 'a'`
 * that a later write may make a nil. Typed from the first value it was a non-optional `String`, which Swift does not
 * let a nil be written to, and whose text lost which nil it holds. A local no write makes a nil keeps its value's type,
 * as TypeScript narrows it.
 */
export function keepsWrittenOptional(s: Extract<StatementIR, { kind: 'let' }>, initial: TypeIR, ctx: InferenceCtx): boolean {
  if (s.declaredType === undefined || s.mutable !== true || !typeIsOptional(s.declaredType) || typeIsOptional(initial)) return false

  return (nilLocalWrites.get(s) ?? []).some((v) => isNilLiteral(v) || typeIsOptional(inferType(v, ctx)))
}

/** The type a `let` binds: its value's (`initial`), or its annotation's where the value has none or a write needs it. */
export function localBindingType(s: Extract<StatementIR, { kind: 'let' }>, initial: TypeIR, ctx: InferenceCtx): TypeIR {
  if (s.declaredType === undefined) return initial
  // `const r: Record<string, number> = { a: 1 }` is a record, also when a type of the app has these fields.
  if (s.declaredType.kind === 'map' && s.expr.kind === 'object') return s.declaredType

  return initial.kind === 'unknown' || keepsWrittenOptional(s, initial, ctx) ? annotatedBindingType(s.declaredType, ctx.enums) : initial
}

export function seedHandlerLocals(
  stmts: StatementIR[],
  ctx: InferenceCtx,
): Map<string, TypeIR> {
  typeNilLocals(stmts, ctx)
  const saved = ctx.locals
  ctx.locals = new Map(saved)
  const twice = namesDeclaredTwice(stmts)
  for (const s of stmts) {
    if (s.kind === 'let') seededLets.add(s)
    if (s.kind === 'let' && twice.has(s.name)) {
      const t = inferType(s.expr, ctx)
      const own: TypeIR = { ...localBindingType(s, t, ctx) }
      shadowedLocals.add(own)
      ctx.locals.set(s.name, own)
    } else if (s.kind === 'let') {
      const t = inferType(s.expr, ctx)
      // The ANNOTATION is evidence the initializer's inference may lack —
      // `const out: Double[] = []` seeded unknown from the empty literal.
      const local = localBindingType(s, t, ctx)
      let init = s.expr
      while (init.kind === 'paren') init = init.inner
      if (init.kind === 'object' && (init.spreads === undefined || init.spreads.length === 0) && s.mutable !== true) {
        const own: TypeIR = { ...local }
        if (!changesLocal(stmts, s.name)) localLiterals.set(own, init)
        literalFieldTypes.set(own, init)
        ctx.locals.set(s.name, own)
      } else if (init.kind === 'array' && init.elements.every((el) => el.kind !== 'spread') && s.mutable !== true) {
        const own: TypeIR = { ...local }
        literalArrayInits.set(own, init)
        ctx.locals.set(s.name, own)
      } else {
        ctx.locals.set(s.name, local)
      }
    }
    // `let lo: Double` (assigned later, per branch): the annotation is its only type. Unseeded, `hi - lo` after it
    // inferred unknown and every numeric use converted it again.
    if (s.kind === 'declare') ctx.locals.set(s.name, s.declaredType)
  }

  return saved
}

/**
 * An un-annotated `let u = undefined` / `= null` takes its type from the values later written to it (#5077):
 * `if (n > 1) u = 'x'` makes it a `String?`. Recorded on the statement as its declared type, so both emitters print
 * the annotation (`var u: String? = nil` / `var u: String? = null`) and every later read of `u` types as the
 * optional. The nil the source wrote (`undefined` or `null`) stays that nil (#5036).
 *
 * Each value is typed WHERE it is written: the walk keeps the block-scoped locals in scope at that statement, so
 * `if (…) { let v = …; u = v }` types `u` through the inner `v`. EVERY value written must fit the one type (`u = 1`
 * then `u = 'x'` has none). A write inside a callback is not followed (its parameters are untyped here), so it leaves
 * the binding unverified, and a binding with no type keeps none and is warned by name where it is emitted.
 */
function typeNilLocals(stmts: readonly StatementIR[], ctx: InferenceCtx): void {
  type Let = Extract<StatementIR, { kind: 'let' }>
  const pending: Let[] = []
  const collect = (list: readonly StatementIR[]): void => {
    for (const s of list) {
      if (s.kind === 'let' && s.declaredType === undefined && isNilLiteral(s.expr) && (nilLocalWrites.get(s)?.length ?? 0) > 0) {
        pending.push(s)
      }
      for (const child of childStatementLists(s)) collect(child)
    }
  }
  collect(stmts)
  if (pending.length === 0) return
  const nilOf = (s: Let): TypeIR =>
    s.expr.kind === 'literal' && s.expr.undefined === true ? { kind: 'undefined' } : { kind: 'null' }
  // A plain `x = v` is typed where it is written, for every pending `let` it writes; the binding is typed once ALL of
  // its writes are seen and fit one type (`unifyTypes`).
  const written = new Map<Let, Map<ExprIR, TypeIR>>()
  const typeWrites = (value: ExprIR): void => {
    for (const p of pending) {
      const values = nilLocalWrites.get(p) ?? []
      if (p.declaredType !== undefined || !values.includes(value)) continue
      const seen = written.get(p) ?? new Map<ExprIR, TypeIR>()
      seen.set(value, evidenceType(value, ctx))
      written.set(p, seen)
      const types = [...seen.values()]
      if (types.length < values.filter((v) => !isNilLiteral(v)).length) continue
      const t = unifyTypes(types)
      if (t === undefined || t.kind === 'null' || t.kind === 'undefined') continue
      // A `Double` binding takes its integer literals as `Double` (Kotlin does not widen `u = 1` into a `Double?`).
      const inner = unwrapOptionalType(t)
      // Every write must FIT the one type (`fits`): an `Int` expression is not widened into a `Double`. A `u = []`
      // types nothing (as on main): TypeScript narrows `u` to the array after it, Swift keeps the optional, so
      // `u = []; if (c) u = [n]; u.length` would not build.
      const empty = (v: ExprIR): boolean => v.kind === 'array' && v.elements.length === 0
      if (!fullyKnown(t) || [...seen].some(([v, vt]) => !fits(vt, t, empty(v) ? undefined : v))) continue
      if (inner.kind === 'number' && inner.float === true) {
        for (const v of values) if (v.kind === 'literal' && typeof v.value === 'number') v.float = true
      }
      p.declaredType = typeIsOptional(t) ? t : { kind: 'union', branches: [t, nilOf(p)] }
      ctx.locals.set(p.name, p.declaredType)
    }
  }
  const bind = (s: StatementIR): void => {
    if (s.kind === 'let') {
      const t = inferType(s.expr, ctx)
      ctx.locals.set(s.name, keepsWrittenOptional(s, t, ctx) || t.kind === 'unknown' ? (s.declaredType ?? t) : t)
    } else if (s.kind === 'declare') {
      ctx.locals.set(s.name, s.declaredType)
    } else if (s.kind === 'assign' && s.op === '=' && !isNilLiteral(s.value)) {
      typeWrites(s.value)
    }
  }
  const walk = (list: readonly StatementIR[]): void => {
    const outer = ctx.locals
    ctx.locals = new Map(outer)
    try {
      for (const s of list) {
        bind(s)
        const saved = ctx.locals
        ctx.locals = new Map(saved)
        try {
          for (const [name, t] of namesOfStatement(s, ctx)) bindLocal(ctx, name, t)
          for (const child of childStatementLists(s)) walk(child)
        } finally {
          ctx.locals = saved
        }
      }
    } finally {
      ctx.locals = outer
    }
  }
  walk(stmts)
}

function isNilLiteral(e: ExprIR): boolean {
  return e.kind === 'literal' && e.value === null
}

/**
 * Recognise a 2-param array-method callback `(element, index) => …` — the JS
 * `.map`/`.forEach` index form. Returns the arrow IR (so the emitter can read
 * `params` + `body`) when `args` is exactly one 2-param arrow, else null. Used
 * by both targets to lower to the index-aware native variant (Swift
 * `enumerated().map { (idx, el) in … }`, Kotlin `mapIndexed { idx, el -> … }` —
 * both index-FIRST, so the emitters bind the params swapped). 1-param callbacks
 * return null and fall through to the generic `.map`/`.forEach` emit.
 */
export function indexedArrayCallback(
  args: ExprIR[],
): Extract<ExprIR, { kind: 'arrow' }> | null {
  const cb = args[0]
  return args.length === 1 && cb?.kind === 'arrow' && cb.params.length === 2 ? cb : null
}

/**
 * Build the native concat expression for an array literal containing one or
 * more spreads (`[...a, 9, ...b]`). Target-neutral algorithm shared by both
 * emitters: emit each SPREAD's argument bare and group consecutive NON-spread
 * elements into a literal (`litWrap` renders `[e1, e2]` on Swift / `listOf(e1,
 * e2)` on Kotlin), then join the parts with ` + `. Parenthesised for ≥2 parts
 * so a method applied to the literal binds to the WHOLE concat, not just the
 * trailing run (`[...a, 9].length` → `(a + [9]).count`, not `a + [9].count`).
 * Returns null when there is NO spread (the caller emits a plain literal).
 *   [...a, ...b] → a + b   ·   [...a, 9] → (a + [9])   ·   [...a] → a
 */
export function buildArraySpreadConcat(
  elements: ExprIR[],
  emitEl: (e: ExprIR) => string,
  litWrap: (rendered: string) => string,
): string | null {
  if (!elements.some((el) => el.kind === 'spread')) return null
  const parts: string[] = []
  let litRun: ExprIR[] = []
  const flushLit = () => {
    if (litRun.length > 0) {
      parts.push(litWrap(litRun.map(emitEl).join(', ')))
      litRun = []
    }
  }
  for (const el of elements) {
    if (el.kind === 'spread') {
      flushLit()
      parts.push(emitEl(el.argument))
    } else {
      litRun.push(el)
    }
  }
  flushLit()
  if (parts.length === 0) return litWrap('')
  if (parts.length === 1) return parts[0]!

  return `(${parts.join(' + ')})`
}

/**
 * Whether every `slice` bound is a numeric LITERAL (optionally negated), so its sign is known at compile time. Only
 * then may `slice` lower to the platform's own operations: `dropFirst(n)` / `suffix(n)` / `drop(n)` / `takeLast(n)`
 * trap or throw on a negative `n`, while JavaScript reads a negative bound as counting from the end. Any other bound
 * goes through the runtime's `pyreonSlice`, which has JavaScript's semantics.
 */
export function sliceBoundsAreLiteral(args: readonly ExprIR[]): boolean {
  const lit = (a: ExprIR): boolean => a.kind === 'literal' && typeof a.value === 'number'
  return args.every((a) => lit(a) || (a.kind === 'unary' && a.op === '-' && lit(a.argument)))
}

/**
 * Classify the two dominant NEGATIVE-index `.slice` idioms so the emitters can
 * lower them (Swift/Kotlin `.slice`/`.drop`/`.take` count from the FRONT and
 * can't take a JS negative-from-the-end index). Target-neutral — returns the
 * idiom + the magnitude (the `n` in `-n`, already emitted by `emitArg`):
 *   `arr.slice(-m)`    → { kind: 'last',     n: 'm' }  (last m → suffix/takeLast)
 *   `arr.slice(0, -n)` → { kind: 'dropLast', n: 'n' }  (drop last n → dropLast)
 * Any other shape (mixed signs, non-zero start with a negative end, a negative
 * start with a positive end) returns null and falls through to the caller's
 * non-negative path / generic emit — those are far rarer and ambiguous to
 * clamp, deliberately left for a follow-up.
 */
export function classifyNegativeSlice(
  args: ExprIR[],
  emitArg: (e: ExprIR) => string,
):
  | { kind: 'last'; n: string }
  | { kind: 'dropLast'; n: string }
  | { kind: 'dropFirstLast'; s: string; n: string }
  | { kind: 'suffixDropLast'; m: string; n: string }
  | null {
  const neg = (a: ExprIR | undefined): a is Extract<ExprIR, { kind: 'unary' }> =>
    a?.kind === 'unary' && a.op === '-'
  if (args.length === 1 && neg(args[0])) {
    return { kind: 'last', n: emitArg(args[0].argument) }
  }
  // Two-arg forms with a NEGATIVE end (drop-from-the-end). The start decides
  // the front operation:
  //   slice(0, -n)  -> dropLast(n)                (drop last n)
  //   slice(s, -n)  -> dropFirst(s).dropLast(n)   (s a positive literal)
  //   slice(-m, -n) -> suffix(m).dropLast(n)      (last m, then drop last n)
  // A NON-literal non-negative start (a variable) with a negative end can't be
  // proven front-anchored, so it falls through to null (a follow-up shape).
  if (args.length === 2 && neg(args[1])) {
    const endN = emitArg(args[1].argument)
    const start = args[0]
    if (start?.kind === 'literal' && typeof start.value === 'number' && start.value >= 0) {
      return start.value === 0
        ? { kind: 'dropLast', n: endN }
        : { kind: 'dropFirstLast', s: emitArg(start), n: endN }
    }
    if (neg(start)) {
      return { kind: 'suffixDropLast', m: emitArg(start.argument), n: endN }
    }
  }

  return null
}

/**
 * Rewrite the MAP form of `Array.from` — `Array.from(src, fn)` — into the
 * equivalent `src.map(fn)` member call, so both the emitters and the inference
 * reuse the existing `.map` machinery (element type = the callback's return
 * type; closure emit identical). Returns null for anything that ISN'T the
 * 2-arg map form (so the caller handles the 1-arg copy / `isArray` / range
 * shapes itself). The `{ length: n }` RANGE form (object-literal first arg) is
 * excluded here — it needs a numeric-range source the caller warns about.
 */
/**
 * Classify the numeric-RANGE form of `Array.from` —
 * `Array.from({ length: n }, (_, i) => expr)` — so the emitters can lower it to
 * `(0..<n).map { i in expr }` (Swift) / `(0 until n).map { i -> expr }`
 * (Kotlin). Returns the length expr, the INDEX param name (the 2nd arrow param,
 * bound to the range variable), and the body — or null when it isn't this form.
 *
 * Requirements (anything else falls through to the caller's named warning):
 *   • first arg is exactly `{ length: <expr> }` (one field, no spreads);
 *   • second arg is a ≥2-param arrow with an EXPRESSION body (block bodies
 *     deferred);
 *   • the ELEMENT param (the 1st) is NOT referenced in the body — a `{ length }`
 *     source yields `undefined` elements, so there's no faithful native value
 *     for it; referencing it defers to the warning rather than mis-emit.
 */
export function objectLengthRangeForm(
  expr: ExprIR,
): { lenExpr: ExprIR; indexParam: string; body: ExprIR } | null {
  if (
    expr.kind !== 'call' ||
    expr.callee.kind !== 'member' ||
    expr.callee.object.kind !== 'identifier' ||
    expr.callee.object.name !== 'Array' ||
    expr.callee.property !== 'from' ||
    expr.args.length !== 2
  ) {
    return null
  }
  const obj = expr.args[0]!
  const fn = expr.args[1]!
  if (
    obj.kind !== 'object' ||
    obj.spreads !== undefined ||
    obj.fields.length !== 1 ||
    obj.fields[0]!.name !== 'length'
  ) {
    return null
  }
  if (fn.kind !== 'arrow' || fn.params.length < 2 || fn.stmts !== undefined) return null
  if (exprReferencesIdent(fn.body, fn.params[0]!)) return null

  return { lenExpr: obj.fields[0]!.value, indexParam: fn.params[1]!, body: fn.body }
}

export function arrayFromMapRewrite(expr: ExprIR): ExprIR | null {
  if (
    expr.kind !== 'call' ||
    expr.callee.kind !== 'member' ||
    expr.callee.object.kind !== 'identifier' ||
    expr.callee.object.name !== 'Array' ||
    expr.callee.property !== 'from' ||
    expr.args.length !== 2
  ) {
    return null
  }
  const src = expr.args[0]!
  if (src.kind === 'object') return null // `{ length: n }` range form — caller warns

  return {
    kind: 'call',
    callee: { kind: 'member', object: src, property: 'map' },
    args: [expr.args[1]!],
  }
}

/**
 * Infer the result type of the two static `Array.*` calls the emitters lower:
 *   `Array.isArray(x)`  → boolean (a typed source is statically an array →
 *                         the emit is the literal `true`).
 *   `Array.from(x)`     → the source's array type (shallow copy preserves it;
 *                         falls back to Array<unknown> for a non-array source).
 *   `Array.from(x, fn)` → the `.map` result (element = the callback's return),
 *                         via `arrayFromMapRewrite`.
 * Returns null for any other callee / the `{ length: n }` range form, so those
 * degrade unchanged. Without this the computed annotation degraded to `Any`,
 * losing the array type for any chained method / typed position downstream.
 */
export function inferArrayStaticCall(expr: ExprIR, ctx: InferenceCtx): TypeIR | null {
  if (
    expr.kind !== 'call' ||
    expr.callee.kind !== 'member' ||
    expr.callee.object.kind !== 'identifier' ||
    expr.callee.object.name !== 'Array'
  ) {
    return null
  }
  const fn = expr.callee.property
  if (fn === 'isArray') return { kind: 'boolean' }
  if (fn === 'from') {
    // Range form: `Array.from({ length: n }, (_, i) => body)` → the mapped
    // array whose element is the body's type (index bound to a number).
    const range = objectLengthRangeForm(expr)
    if (range !== null) {
      const scratch: InferenceCtx = { ...ctx, locals: new Map(ctx.locals) }
      scratch.locals.set(range.indexParam, { kind: 'number' })
      const el = inferType(range.body, scratch)

      return { kind: 'array', element: el }
    }
    const mapForm = arrayFromMapRewrite(expr)
    if (mapForm !== null) return inferType(mapForm, ctx)
    if (expr.args.length === 1 && expr.args[0]!.kind !== 'object') {
      const src = inferType(expr.args[0]!, ctx)
      return src.kind === 'array' ? src : { kind: 'array', element: { kind: 'unknown' } }
    }
  }

  return null
}

/**
 * Infer the result type of a `Math.*(…)` call, or null when it isn't one. A
 * computed RETURNING `Math.ceil(x)` etc. otherwise had no inference case → `Any`,
 * so Swift emitted `private var x: Any { ceil(…) }` and a downstream `String(x())`
 * / arithmetic failed ("no exact matches in call to initializer" / "cannot
 * convert 'Any' to 'Int'") — the paginated data-table shape. Types match the
 * per-fn emit RESULT (`emit-swift.ts` Math.* switch):
 *   • ceil/floor/round/trunc → INT. These are INTEGER-VALUED in JS (page counts,
 *     indices), and the emit wraps them `Int(ceil(Double(x)))` etc. so the value
 *     stays an Int usable in `page < pageCount` and printed "4" not "4.0".
 *   • sqrt/pow + the trig/log/exp free functions → DOUBLE (irrational results).
 *   • abs → PRESERVES the arg's numeric type (generic `abs(Int)` stays Int).
 *   • min/max → the args' COMMON type (Double if any arg is fractional).
 * Kotlin's `derivedStateOf` infers on its own (and allows Int↔Double comparison),
 * so this only feeds Swift's annotation — but it's target-neutral inference.
 */
/**
 * A Double: a float `number`, or the `Double` / `Float` ALIAS, which arrives as an unresolved typeRef (a parameter
 * annotated `: Double`). Missing the alias typed `Math.abs(v)` / `Math.max(a, b)` over Double parameters as integers,
 * so the Kotlin emit converted their (Double) results again — kotlinc's "redundant call of conversion method".
 */
/**
 * The local a ternary condition narrows (`v === undefined`, `v != null`, `v`, `!v`) when that local is optional: its
 * name, the unwrapped type, and whether the condition being TRUE means present. The expression-level twin of
 * `optional-narrowing.ts` (which needs the inference, so it cannot be used from here).
 */
function ternaryNarrowing(
  cond: ExprIR,
  ctx: InferenceCtx,
): { name: string; unwrapped: TypeIR; presentWhenTrue: boolean } | null {
  let c = cond
  while (c.kind === 'paren') c = c.inner
  let subject: ExprIR | undefined
  let presentWhenTrue = true
  if (c.kind === 'comparison' && (c.op === '==' || c.op === '!=')) {
    const isNull = (y: ExprIR): boolean => y.kind === 'literal' && y.value === null
    subject = isNull(c.right) ? c.left : isNull(c.left) ? c.right : undefined
    presentWhenTrue = c.op === '!='
  } else if (c.kind === 'unary' && c.op === '!') {
    subject = c.argument
    presentWhenTrue = false
  } else {
    subject = c
  }
  if (subject === undefined || subject.kind !== 'identifier' || !ctx.locals.has(subject.name)) return null
  const t = ctx.locals.get(subject.name)!
  if (!typeIsOptional(t)) return null

  return { name: subject.name, unwrapped: unwrapOptionalType(t), presentWhenTrue }
}

function isDoubleType(t: TypeIR): boolean {
  return (t.kind === 'number' && t.float === true) || (t.kind === 'typeRef' && (t.name === 'Double' || t.name === 'Float'))
}

function inferMathCall(expr: ExprIR, ctx: InferenceCtx): TypeIR | null {
  if (
    expr.kind !== 'call' ||
    expr.callee.kind !== 'member' ||
    expr.callee.object.kind !== 'identifier' ||
    expr.callee.object.name !== 'Math'
  ) {
    return null
  }
  const fn = expr.callee.property
  if (fn === 'ceil' || fn === 'floor' || fn === 'round' || fn === 'trunc') {
    // JS-faithful: Math.floor returns a NUMBER (Double on Swift; Kotlin's
    // java.lang.Math.floor already returns double). The old Int inference
    // made every `Math.floor(a/b) * b` a 'Int * Double' Swift error.
    return { kind: 'number', float: true }
  }
  // Every Double-VALUED Math function. The second row is the set
  // `math-lowering.ts` added: before it they inferred `unknown`, so a
  // `const s = Math.sign(x)` bound as `Any`/`let s: Any` and every downstream
  // numeric use of it mistyped.
  const DOUBLE = new Set([
    'sqrt', 'pow', 'cbrt', 'hypot', 'sin', 'cos', 'tan', 'asin', 'acos',
    'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'log', 'log10', 'log2', 'exp',
    'sign', 'expm1', 'log1p', 'asinh', 'acosh', 'atanh', 'fround', 'random',
  ])
  if (DOUBLE.has(fn)) return { kind: 'number', float: true }
  if (fn === 'abs') {
    const a =
      expr.args[0] !== undefined ? inferType(expr.args[0], ctx) : { kind: 'unknown' as const }

    return isDoubleType(a) ? { kind: 'number', float: true } : { kind: 'number' }
  }
  if (fn === 'min' || fn === 'max') {
    // `Math.max()` and `Math.max(...xs)` are -Infinity when there is nothing to compare, so they are Doubles natively
    // (`pyreonMax`); an Int could not hold the answer for an empty list.
    if (expr.args.length === 0 || expr.args.some((a) => a.kind === 'spread')) return { kind: 'number', float: true }
    const anyFloat = expr.args.some((a) => isDoubleType(inferType(a, ctx)))

    return anyFloat ? { kind: 'number', float: true } : { kind: 'number' }
  }

  return null
}

/**
 * The `[K: V]` type of `new Map(src.map((x) => [k, v]))`: bind `x` to the
 * source's element type, then type each half of the pair. Returns `unknown`
 * when the source is not a typed array — the emitter names that case.
 */
export function inferMapFromPairsType(
  pairs: { source: ExprIR; param: string; key: ExprIR; value: ExprIR },
  ctx: InferenceCtx,
): TypeIR {
  const srcT = inferType(pairs.source, ctx)
  if (srcT.kind !== 'array' && srcT.kind !== 'set') return { kind: 'unknown' }
  const scratch: InferenceCtx = { ...ctx, locals: new Map(ctx.locals) }
  scratch.locals.set(pairs.param, srcT.element)

  return { kind: 'map', key: inferType(pairs.key, scratch), value: inferType(pairs.value, scratch) }
}

/**
 * Why an inferred `new Map(src.map(...))` type has no native dictionary form,
 * or `null` when it does. Shared by both emitters so the two targets warn with
 * the same words. The key must be a scalar (a native dictionary key is
 * Hashable); the value a scalar, a named struct / enum, or an array of those —
 * an anonymous object or a union has no type name to put in `[K: V]`.
 */
export function mapFromPairsTypeProblem(t: TypeIR): string | null {
  const scalar = (x: TypeIR): boolean =>
    x.kind === 'number' || x.kind === 'string' || x.kind === 'boolean'
  const value = (x: TypeIR): boolean =>
    scalar(x) ||
    (x.kind === 'typeRef' && x.args.length === 0) ||
    (x.kind === 'array' && value(x.element))
  if (t.kind !== 'map') {
    return 'the source is not a typed array, so the key and value types cannot be inferred — annotate it (`new Map<K, V>(…)`) or type the array'
  }
  if (!scalar(t.key)) return 'the key is not a scalar (number/string/boolean) — a native dictionary key must be Hashable'
  if (!value(t.value)) {
    return 'the value is not a scalar, a named struct/enum, or an array of those — declare its shape as a top-level `type X = { … }`'
  }

  return null
}

export function inferType(expr: ExprIR, ctx: InferenceCtx): TypeIR {
  const resolved = inferTypeValue(expr, ctx)
  // Every property read after an optional link can short-circuit to undefined.
  // Preserve that after resolving the property off its non-nullish receiver.
  if (expr.kind !== 'member' || (!expr.optional && !exprHasOptionalLink(expr.object)))
    return resolved
  if (resolved.kind === 'unknown' || resolved.kind === 'null' || resolved.kind === 'undefined')
    return resolved
  if (resolved.kind === 'union') {
    return resolved.branches.some((b) => b.kind === 'undefined')
      ? resolved
      : { kind: 'union', branches: [...resolved.branches, { kind: 'undefined' }] }
  }

  return { kind: 'union', branches: [resolved, { kind: 'undefined' }] }
}

/** A function whose parameters and result are not known. */
const ANY_FUNCTION: TypeIR = { kind: 'function', params: [], returnType: { kind: 'unknown' } }

/**
 * The type of one element of a list. A function named there (`[save, close]`), or an arrow whose result is not known, is
 * still something to call: without that a loop over the list would read each one (`f`) instead of calling it (`f()`).
 */
function elementTypeOf(e: ExprIR, ctx: InferenceCtx): TypeIR {
  const own = inferType(e, ctx)
  if (own.kind !== 'unknown') return own
  if (e.kind === 'arrow') return ANY_FUNCTION
  if (e.kind !== 'identifier' || ctx.functions?.has(e.name) !== true || ctx.locals.has(e.name)) return own

  return { kind: 'function', params: [], returnType: ctx.helperReturns?.get(e.name) ?? { kind: 'unknown' } }
}

/** The declared property type before optional-chain short-circuiting. */
export function inferTypeValue(expr: ExprIR, ctx: InferenceCtx): TypeIR {
  const cast = optionalLiteralCasts.get(expr)
  if (cast !== undefined) return cast
  if (ctx.moduleItems?.size && (expr.kind === 'call' || expr.kind === 'member')) {
    const root = rootReceiverName(expr)
    if (root !== undefined && !ctx.locals.has(root) && !ctx.signals.has(root) &&
      !ctx.computeds.has(root) && !ctx.valueConsts.has(root) && !ctx.extDecls?.has(root) &&
      !ctx.props?.has(root) && root !== ctx.propsParamName) {
      const item = ctx.moduleItems.get(root)
      const type = item === undefined ? undefined : pluginItemType(item, expr, (value, scope) => {
        if (scope === undefined) return inferType(value, ctx)
        const structs = [...ctx.structs].map(([name, fields]) => ({ name, fields: [...fields].map(([fieldName, fieldType]) => ({ name: fieldName, type: fieldType })) }))
        const scoped = buildInferenceCtx([...scope.declarations], structs, [], undefined, ctx.helperReturns, ctx.moduleConsts, [...(ctx.moduleItems?.values() ?? [])], scope.receiver)

        return inferType(value, scoped)
      })
      if (type !== undefined) return type
    }
  }
  switch (expr.kind) {
    // A plugin's own expression: typed by its owner (`ExprEmitter.typing.type`), `unknown` without one.
    case 'ext-expr':
      return pluginExprType(expr, (e) => inferType(e, ctx)) ?? { kind: 'unknown' }
    case 'new-collection': {
      if (expr.collection === 'map') {
        if (expr.keyType !== undefined && expr.valueType !== undefined) {
          return { kind: 'map', key: expr.keyType, value: expr.valueType }
        }
        if (expr.pairsFrom !== undefined) return inferMapFromPairsType(expr.pairsFrom, ctx)
        if (expr.copyOf !== undefined) {
          const src = unwrapOptionalType(inferType(expr.copyOf, ctx))
          return src.kind === 'map' ? src : { kind: 'unknown' }
        }

        return { kind: 'unknown' }
      }
      if (expr.elementType !== undefined) return { kind: 'set', element: expr.elementType }
      // `new Set(arr)` — element type from the seed array.
      const seedT = expr.seed !== undefined ? inferType(expr.seed, ctx) : { kind: 'unknown' as const }
      // `new Set(otherSet)` copies: its element type is the other set's.
      return {
        kind: 'set',
        element: seedT.kind === 'array' || seedT.kind === 'set' ? seedT.element : { kind: 'unknown' },
      }
    }
    case 'literal': {
      if (typeof expr.value === 'string') return { kind: 'string' }
      if (typeof expr.value === 'number') {
        // A FRACTIONAL literal (`9.99`, `0.08`) is a Double on both
        // targets; an integer-valued literal (`7`, and `3.0` —
        // `Number.isInteger` is true for it) stays Int, the ergonomic
        // default for counts/ids/indices. This mirrors the boundary
        // `parse.ts`'s `inferTypeFromInitial` already uses for the
        // signal-decl path, so a `signal(9.99)` and a
        // `computed(() => 9.99)` now AGREE on Double.
        //
        // Without the `float` flag here, the core inferType degraded
        // every fractional literal in a computed / return / arithmetic
        // position to `{ kind: 'number' }` → `Int`: `computed(() => 9.99)`
        // emitted `private var tax: Int { 9.99 }` (a swiftc type error),
        // and the literal contributed no float-ness to surrounding
        // arithmetic (`rate() + 0.02` lost its Double-ness). The
        // signal/struct/reduce-seed cases were patched by the parse-layer
        // refinement passes; the computed/expression path was the
        // remaining root gap. Float is contagious through the binary
        // case below, so this also fixes all-float-operand arithmetic.
        // An EXPLICIT `float` marker on the literal wins over its value.
        // `widenFloatSignals` already stamps it when a `signal(0)` is written
        // a Double, and the emitters already render such a literal as `0.0` —
        // but inferType ignored it, so the VALUE (`0`, an integer) still typed
        // the surrounding expression Int. The marker exists precisely to say
        // "this integer-valued literal is a Double"; honouring it here is what
        // makes that claim reach the emitted TYPES and not just the digits.
        // Outside the 32-bit range is Double too: Kotlin's Int cannot hold it
        // (an epoch-ms timestamp), and JavaScript has one number type.
        return expr.float === true || isDoubleLiteralValue(expr.value)
          ? { kind: 'number', float: true }
          : { kind: 'number' }
      }
      if (typeof expr.value === 'boolean') return { kind: 'boolean' }

      return { kind: 'unknown' }
    }
    case 'identifier': {
      // Bare identifier — check locals (Phase 2 follow-up — `let`
      // bindings inside multi-statement computed bodies), then
      // signals/computeds. Falls through to unknown for function
      // parameters (`(item) => ...` in a For child) which need
      // dataflow into the For source we don't yet have.
      const loc = ctx.locals.get(expr.name)
      if (loc === undefined && isNumberGlobal(expr.name)) return { kind: 'number', float: true }
      if (loc) return loc
      const sig = ctx.signals.get(expr.name)
      if (sig) return sig
      const cmp = ctx.computeds.get(expr.name)
      if (cmp) return cmp
      const vc = ctx.valueConsts.get(expr.name)
      if (vc) return vc
      // Component props read BARE (`qty` in a destructured component, or
      // post-rewrite in the emit) — the declared prop type.
      const pr = ctx.props?.get(expr.name)
      if (pr) return pr
      const mc = ctx.moduleConsts?.get(expr.name)
      if (mc) return mc

      return { kind: 'unknown' }
    }
    case 'call': {
      // A plugin-lowered function declares what it returns (`FunctionLowering.returns`). Not when a local of the same name shadows it.
      if (expr.callee.kind === 'identifier' && !ctx.locals.has(expr.callee.name)) {
        const returns = findFunctionLowering(expr.callee.name)?.lowering.returns
        if (returns !== undefined) return returns
      }
      // A method on a service container (`picker.pick()`) — its declared return, when the descriptor states one.
      if (
        expr.callee.kind === 'member' &&
        expr.callee.object.kind === 'identifier' &&
        !ctx.locals.has(expr.callee.object.name)
      ) {
        const svcKey = ctx.services.get(expr.callee.object.name)
        const returns = svcKey === undefined ? undefined : findService(svcKey)?.methodReturns?.[expr.callee.property]
        if (returns !== undefined) return returns
      }
      // A bare call of a service container (`net()`, `motion()`) — the value its `callRead` property holds.
      if (expr.args.length === 0 && expr.callee.kind === 'identifier' && !ctx.locals.has(expr.callee.name)) {
        const svcKey = ctx.services.get(expr.callee.name)
        const readType = svcKey === undefined ? undefined : findService(svcKey)?.callReadType
        if (readType !== undefined) return readType
      }
      if (expr.args.length === 0 && expr.callee.kind === 'member' &&
        expr.callee.object.kind === 'identifier' && expr.callee.object.name === ctx.signalReceiver &&
        !ctx.locals.has(expr.callee.object.name)) {
        const type = ctx.signals.get(expr.callee.property) ?? ctx.computeds.get(expr.callee.property)
        if (type !== undefined) return type
      }

      // `Object.keys(<object-typed expr>)` → static `[String]` of the
      // struct field names. A synthesized struct's keys are statically
      // known at compile time, so the rewrite lowers the call to a plain
      // string-array literal and the result type is precisely
      // `Array<String>`. Inferring the rewritten array (rather than
      // hard-coding the type here) keeps ONE source of truth for the
      // detection + lowering (the emitters call the same `rewriteObjectKeys`).
      {
        if (rewriteObjectIs(expr, ctx) !== null) return { kind: 'boolean' }
        const rw = rewriteObjectMapCall(expr, ctx) ?? rewriteObjectKeys(expr, ctx)
        if (rw !== null) return inferType(rw, ctx)
      }
      // `Object.values(<object-typed expr>)` → same one-source-of-truth
      // shape: infer the rewritten member-access array (its element type
      // is the struct's homogeneous field type).
      {
        const rw = rewriteObjectValues(expr, ctx)
        if (rw !== null) return inferType(rw, ctx)
      }
      // A method call on a plugin declaration's container whose return the runtimes declare optional —
      // `secrets.read('k')` → `string | null` — so a local seeded from it classifies for the optional-condition
      // lowering: typed by the declaration's owner (`DeclEmitter.typing.methodReturn`).
      if (expr.callee.kind === 'member' && expr.callee.object.kind === 'identifier') {
        const ext = ctx.extDecls?.get(expr.callee.object.name)
        const ret = ext === undefined ? undefined : pluginMethodReturnType(ext, expr.callee.property)
        if (ret !== undefined) return ret
      }
      // Zero-arg call on a bare identifier is the canonical signal /
      // computed read shape: `count()` reads signal `count`. Walk the
      // callee identifier and look up the type.
      if (expr.callee.kind === 'identifier' && expr.args.length === 0) {
        const sig = ctx.signals.get(expr.callee.name)
        if (sig) return sig
        const cmp = ctx.computeds.get(expr.callee.name)
        if (cmp) return cmp
        // …and the bare call of a CALLABLE plugin declaration (`tags()` on a `useUrlState`), typed by its owner.
        const ext = ctx.extDecls?.get(expr.callee.name)
        const declared = ext === undefined ? undefined : pluginValueType(ext)
        if (declared !== undefined) return declared
        // …and a zero-arg HELPER call. The helper lookup below was gated on
        // `args.length >= 1`, so `f()` on a no-argument helper fell through
        // to `unknown` — the arity gate was an accident of where the helper
        // branch was written, not a rule: the signal/computed lookups above
        // already claim the shapes a zero-arg call can shadow.
        const zeroArgHelper = ctx.helperReturns?.get(expr.callee.name)
        if (zeroArgHelper) return zeroArgHelper
      }
      // Numeric-cast globals: `parseInt(x)` → Int, `parseFloat(x)` /
      // `Number(x)` → Double. Without this they degraded to `Any` (the emit
      // — `(Int(x) ?? 0)` etc. — typechecks, but the computed annotation was
      // `Any` instead of the precise number type, losing it for downstream
      // arithmetic / typed positions). `Number` coerces to a float-capable
      // number, so it maps to the Double (float) shape like parseFloat.
      // A call through a FUNCTION-typed binding — a parameter (`measure: MeasureText`, the alias substituted at
      // parse) or a local arrow with a declared return type (`const f = (): Double => …; String(f())`) — returns
      // that type, whatever its arity.
      if (expr.callee.kind === 'identifier') {
        const calleeT = ctx.locals.get(expr.callee.name)
        // A Promise result is left untyped, as before: an async helper's result has no native value to type.
        const ret = calleeT?.kind === 'function' ? calleeT.returnType : undefined
        if (ret !== undefined && !(ret.kind === 'typeRef' && ret.name === 'Promise')) return normalizeNumericAlias(ret)
      }
      if (expr.callee.kind === 'identifier' && expr.args.length >= 1) {
        // A call to a file-scope pure-logic HELPER (`dbl(21)`) infers the
        // helper's declared return type — so a Swift computed over it gets a
        // precise annotation instead of `Any` (`String(dbl(21))` typechecks).
        const helperRet = ctx.helperReturns?.get(expr.callee.name)
        if (helperRet) return helperRet
        if (expr.callee.name === 'parseInt') return { kind: 'number' }
        if (expr.callee.name === 'parseFloat' || expr.callee.name === 'Number') {
          return { kind: 'number', float: true }
        }
        // Coercion constructors as VALUES: `String(x)` → string (both emits
        // are valid — Swift's `String(x)` initializer / Kotlin's `.toString()`
        // rewrite — but with no inference case the RESULT typed `Any`, which
        // broke any typed consumer: `["v", String(n)]` degraded the whole
        // array literal to `[Any]` → `.length` failed on Swift). `Boolean(x)`
        // → boolean (paired with the truthiness-lowering emit both targets).
        if (expr.callee.name === 'String') return { kind: 'string' }
        // The `PyreonDate` runtime functions a JS `Date` lowers to (date-lowering.ts).
        const dateResult = Object.hasOwn(DATE_RUNTIME_RESULTS, expr.callee.name) ? DATE_RUNTIME_RESULTS[expr.callee.name] : undefined
        if (dateResult === 'number') return { kind: 'number', float: true }
        if (dateResult === 'string') return { kind: 'string' }
        // A timer id (`PyreonTimers` returns an Int / Long).
        if (expr.callee.name === 'setTimeout' || expr.callee.name === 'setInterval') return { kind: 'number' }
        // `untrack(() => x)` / `batch(() => x)` lower to `x` (their plain evaluation), so they type as `x`.
        if ((expr.callee.name === 'untrack' || expr.callee.name === 'batch') && expr.args.length === 1) {
          const fn = expr.args[0]!
          if (fn.kind === 'arrow' && fn.params.length === 0 && fn.stmts === undefined) return inferType(fn.body, ctx)
        }
        if (expr.callee.name === 'Boolean') return { kind: 'boolean' }
      }
      // `Array.from(x)` / `Array.from(x, fn)` / `Array.isArray(x)` — the
      // emitters lower these; mirror their result type here (array copy /
      // mapped array / boolean) so a computed over them isn't annotated `Any`.
      {
        const a = inferArrayStaticCall(expr, ctx)
        if (a !== null) return a
      }
      // `sig.peek()` is the signal's read (an untracked one on the web; native has no tracking).
      if (
        expr.args.length === 0 &&
        expr.callee.kind === 'member' &&
        expr.callee.property === 'peek' &&
        expr.callee.optional !== true
      ) {
        return inferType({ kind: 'call', callee: expr.callee.object, args: [] }, ctx)
      }
      // `Date.now()` — JS ms-since-epoch as a Number. The value (~1.7e12)
      // OVERFLOWS Kotlin's 32-bit Int (PMTC's `number` → Int default), so the
      // one lossless cross-target carrier is Double (exact for ms < 2^53) —
      // float: true maps to Swift Double / Kotlin Double, and the
      // Int×Double coercion machinery makes mixed arithmetic
      // (`Date.now() - start()`) work. Paired with the faithful emits
      // (Swift `Date().timeIntervalSince1970 * 1000` / Kotlin
      // `System.currentTimeMillis().toDouble()`).
      if (
        expr.callee.kind === 'member' &&
        expr.callee.object.kind === 'identifier' &&
        expr.callee.object.name === 'Date' &&
        expr.callee.property === 'now' &&
        expr.args.length === 0
      ) {
        return { kind: 'number', float: true }
      }
      // `crypto.randomUUID()` → string (paired with the per-target UUID emit).
      if (
        expr.callee.kind === 'member' &&
        expr.callee.object.kind === 'identifier' &&
        expr.callee.object.name === 'crypto' &&
        expr.callee.property === 'randomUUID' &&
        expr.args.length === 0
      ) {
        return { kind: 'string' }
      }
      // `Number.isInteger(x)` → boolean (paired with the per-target
      // remainder-check emit; without this the computed annotated `Any`).
      if (
        expr.callee.kind === 'member' &&
        expr.callee.object.kind === 'identifier' &&
        expr.callee.object.name === 'Number' &&
        expr.callee.property === 'isInteger' &&
        expr.args.length === 1
      ) {
        return { kind: 'boolean' }
      }
      // `isNaN(x)` / `isFinite(x)` → boolean (paired with the per-target lowerings; the parser canonicalizes the
      // `Number.` spellings to these).
      if (
        expr.callee.kind === 'identifier' &&
        (expr.callee.name === 'isNaN' || expr.callee.name === 'isFinite') &&
        expr.args.length === 1
      ) {
        return { kind: 'boolean' }
      }
      // Map/Set method results — typed off the receiver's inferred kind.
      if (expr.callee.kind === 'member') {
        const msT = inferType(expr.callee.object, ctx)
        if (msT.kind === 'map') {
          if (expr.callee.property === 'get') {
            return { kind: 'union', branches: [msT.value, { kind: 'undefined' }] }
          }
          if (expr.callee.property === 'has' || expr.callee.property === 'delete') {
            return { kind: 'boolean' }
          }
          // `m.keys()` / `m.values()` lower to the keys / values as an ARRAY, in insertion order.
          if (expr.callee.property === 'keys' && expr.args.length === 0) return { kind: 'array', element: msT.key }
          if (expr.callee.property === 'values' && expr.args.length === 0) {
            return { kind: 'array', element: msT.value }
          }
        }
        if (msT.kind === 'set') {
          if (
            expr.callee.property === 'has' ||
            expr.callee.property === 'delete' ||
            expr.callee.property === 'add'
          ) {
            return { kind: 'boolean' }
          }
        }
      }
      // Math.* numeric builtins — see `inferMathCall`.
      {
        const m = inferMathCall(expr, ctx)
        if (m !== null) return m
      }
      // A zero-arg call read on a plugin declaration's container (`s.events()` on a `useStream`):
      // typed by the declaration's owner (`DeclEmitter.typing`).
      if (
        expr.args.length === 0 &&
        expr.callee.kind === 'member' &&
        expr.callee.object.kind === 'identifier'
      ) {
        const ext = ctx.extDecls?.get(expr.callee.object.name)
        const typed = ext === undefined ? undefined : pluginCallReadType(ext, expr.callee.property)
        if (typed !== undefined) return typed
      }
      // Phase 2 follow-up — method calls on known-typed objects. Lets
      // computed-property return types flow through common TS method
      // chains like `arr.filter(...).length` (→ number) and
      // `arr.some(p)` (→ boolean). Closes the
      // "Any cannot conform to RandomAccessCollection" typecheck blocker
      // by making `private var remaining: Int { ... }` instead of
      // `private var remaining: Any { ... }`.
      if (expr.callee.kind === 'member') {
        const objType = inferType(expr.callee.object, ctx)
        const method = expr.callee.property
        // `.fill(v)` → Array<typeof v>. Handled BEFORE the array-type gate
        // because the canonical `Array(n).fill(v)` shape has `Array(n)` as
        // the object, which does NOT infer as an array — so gating on
        // `objType.kind === 'array'` would miss it (→ `Any`). A generic
        // `arr.fill(v)` on a real array also lands here with the same result.
        if (method === 'fill' && expr.args.length === 1) {
          return { kind: 'array', element: inferType(expr.args[0]!, ctx) }
        }
        // A date's `toJSON()` (no JavaScript number has one) is its ISO string; `valueOf()` is the receiver itself
        // (the emitters' lowering of both). An untyped receiver is a date too (a signal seeded with `new Date(…)`),
        // unless it is a plugin binding whose runtime defines its own `toJSON` (a flow's snapshot).
        if (method === 'toJSON' && expr.args.length === 0 && (objType.kind === 'number' || (objType.kind === 'unknown' && !rootedAtExtDecl(expr.callee.object, ctx)))) {
          return { kind: 'string' }
        }
        if (method === 'valueOf' && expr.args.length === 0 && objType.kind !== 'unknown') return objType
        if (objType.kind === 'array') {
          switch (method) {
            case 'at':
              // JS `.at(i)` → `T | undefined` (Optional). Mirror find/findLast
              // so the computed is annotated `T?`, not `Any`.
              return { kind: 'union', branches: [objType.element, { kind: 'undefined' }] }
            // The removed element, or `undefined` on an empty array (in-place-methods.ts).
            case 'pop':
            case 'shift':
              return expr.args.length === 0 ? { kind: 'union', branches: [objType.element, { kind: 'undefined' }] } : { kind: 'unknown' }
            // The new length.
            case 'push':
            case 'unshift':
              return { kind: 'number' }
            case 'filter':
            case 'concat':
            case 'slice':
            case 'reverse':
            case 'sort':
              // `.sort(cmp)` keeps the element type (Swift `.sorted(by:)` /
              // Kotlin `.sortedWith` both return the same array). It was
              // MISSING here, so a sort inferred `Any` and broke any CHAINED
              // method after it — `[...xs].sort(cmp).slice(0, n)` emitted a
              // bare `.slice(...)` because the slice lowering gates on
              // `objType.kind === 'array'`. `.sort` was already in the EMIT
              // switch; this aligns inference with it.
              return objType // Array<T> → Array<T>
            case 'map': {
              // Element type is the arrow's RETURN type. Bind the callback's
              // param to the source's element type, then infer the body —
              // `nums.map(n => n * 2)` → Array<Int>; `objs.map(o => o.field)`
              // → Array<fieldType> when the element is object-typed. Falls
              // back to Array<unknown> when the body can't be inferred.
              const cb = expr.args[0]
              if (cb !== undefined && cb.kind === 'arrow' && cb.params.length >= 1) {
                const scratch: InferenceCtx = { ...ctx, locals: new Map(ctx.locals) }
                scratch.locals.set(cb.params[0]!, objType.element)
                let bodyType: TypeIR = { kind: 'unknown' }
                if (cb.stmts !== undefined) {
                  const ret = findFirstReturnExpr(cb.stmts, scratch)
                  if (ret) bodyType = inferType(ret, scratch)
                } else {
                  bodyType = inferType(cb.body, scratch)
                }
                if (bodyType.kind !== 'unknown') return { kind: 'array', element: bodyType }
              }

              return { kind: 'array', element: { kind: 'unknown' } }
            }
            case 'flatMap': {
              // `.flatMap(x => [E])` flattens one level → `[E]` (the callback's
              // ARRAY body type ITSELF, unlike `.map(x => [E])` which wraps it →
              // `[[E]]`). Bind the param to the element type + infer the body; if
              // it's a concrete array, return it directly (the flattened result).
              // The emit is the generic native `flatMap` (both targets have it) —
              // only the inference lagged (result degraded to `Any`, so a chained
              // `.length` / typed use failed). The `cond ? [x] : []` filter-map
              // idiom infers through the ternary case's empty-array unification.
              const cb = expr.args[0]
              if (cb !== undefined && cb.kind === 'arrow' && cb.params.length >= 1) {
                const scratch: InferenceCtx = { ...ctx, locals: new Map(ctx.locals) }
                scratch.locals.set(cb.params[0]!, objType.element)
                let bodyType: TypeIR = { kind: 'unknown' }
                if (cb.stmts !== undefined) {
                  const ret = findFirstReturnExpr(cb.stmts, scratch)
                  if (ret) bodyType = inferType(ret, scratch)
                } else {
                  bodyType = inferType(cb.body, scratch)
                }
                if (bodyType.kind === 'array') return bodyType
              }

              return { kind: 'array', element: { kind: 'unknown' } }
            }
            case 'some':
            case 'every':
            case 'includes':
              return { kind: 'boolean' }
            case 'find':
              // JS `.find` returns `T | undefined` — Swift `.first(where:)`
              // and Kotlin `.find` BOTH return Optional. Annotating the
              // result `T` (non-optional) made `private var x: Item` while
              // the value is `Item?` → swiftc "cannot convert 'Item?' to
              // 'Item'". The nullable union maps to `Item?` / `Item?` via
              // swiftUnionType / kotlinUnionType, matching the real return.
              return { kind: 'union', branches: [objType.element, { kind: 'undefined' }] }
            case 'findLast':
              // JS `.findLast` returns `T | undefined` — Swift `last(where:)`
              // and Kotlin `findLast` BOTH return Optional. Mirror the `.find`
              // Optional shape so the computed is annotated `T?` (not the
              // `Any` it degraded to with no case), matching the real return.
              return { kind: 'union', branches: [objType.element, { kind: 'undefined' }] }
            case 'indexOf':
            case 'findIndex':
            case 'lastIndexOf':
              return { kind: 'number' }
            case 'join':
              return { kind: 'string' }
            case 'flat':
              // `arr.flat()` (depth 1) — array-of-array → the inner array.
              // Without this the computed degraded to `Any` and the emitted
              // `flatMap { $0 }` couldn't type its receiver LITERAL.
              if (expr.args.length === 0 && objType.element.kind === 'array') {
                return objType.element
              }

              return { kind: 'unknown' }
            case 'reduce': {
              // `arr.reduce((acc, x) => body, seed)` → the accumulator type.
              // Infer the reducer body with `acc` bound to the seed's type
              // and the element param bound to the array element type;
              // fall back to the seed's own type. Without this, a computed
              // over a reduce degraded to `unknown` → `Any` → `String(<Any>)`
              // fails swiftc (`no exact matches in call to initializer`).
              const reducer = expr.args[0]
              const seed = expr.args[1]
              // Seeded → the seed's type; SEEDLESS (`reduce(fn)`) → JS seeds the
              // accumulator with the FIRST element, so the accumulator (and
              // result) type is the array's ELEMENT type (`objType.element`).
              // Without this a seedless reduce degraded to `unknown` → `Any`
              // (e.g. the max idiom `(a, b) => a > b ? a : b`).
              const seedType: TypeIR =
                seed !== undefined ? inferType(seed, ctx) : objType.element
              if (reducer !== undefined && reducer.kind === 'arrow' && reducer.params.length >= 1) {
                const scratch: InferenceCtx = { ...ctx, locals: new Map(ctx.locals) }
                scratch.locals.set(reducer.params[0]!, seedType)
                if (reducer.params.length >= 2) {
                  scratch.locals.set(reducer.params[1]!, objType.element)
                }
                let bodyType: TypeIR = { kind: 'unknown' }
                if (reducer.stmts !== undefined) {
                  const ret = findFirstReturnExpr(reducer.stmts, scratch)
                  if (ret) bodyType = inferType(ret, scratch)
                } else {
                  bodyType = inferType(reducer.body, scratch)
                }
                if (bodyType.kind !== 'unknown') return bodyType
              }

              return seedType
            }
          }
        }
        if (objType.kind === 'string') {
          switch (method) {
            case 'trim':
            case 'toLowerCase':
            case 'toUpperCase':
            case 'substring':
            case 'slice':
            case 'replace':
            // `replaceAll` and `repeat` both LOWER on the emitters but were
            // absent here, so a helper wrapping one — `const shout = () =>
            // s.replaceAll('-', '+')` — inferred `unknown` and emitted a Swift
            // `private func shout()` with NO return type, i.e. returning Void.
            // The emitted call still typechecks inside a string interpolation
            // (Swift will interpolate `()`), which is how it stayed hidden;
            // assigning the result anywhere typed is where it breaks.
            case 'replaceAll':
            case 'repeat':
            case 'concat':
            case 'charAt': // 1-char string
            case 'padStart':
            case 'padEnd':
              return { kind: 'string' }
            case 'split':
              return { kind: 'array', element: { kind: 'string' } }
            case 'includes':
            case 'startsWith':
            case 'endsWith':
              return { kind: 'boolean' }
            case 'indexOf':
            case 'localeCompare': // -1 / 0 / 1 on both targets
              return { kind: 'number' }
            case 'charCodeAt':
              // emitted as Double on both targets (the JS number)
              return { kind: 'number', float: true }
          }
        }
      }

      return { kind: 'unknown' }
    }
    case 'index': {
      const half = pairRead(expr, ctx)
      if (half !== undefined) return inferType(half, ctx)
      // `xs[i]` on an array-typed object → the element type. The OPTIONAL
      // form (`xs?.[i]`, the safe-index lowering) → `element | undefined` so
      // a chained `?? fallback` collapses to the non-optional type (#1957).
      const idxObj = inferType(expr.object, ctx)
      if (idxObj.kind === 'array') {
        if (indexReadsOptionally(expr, idxObj)) {
          return { kind: 'union', branches: [idxObj.element, { kind: 'undefined' }] }
        }

        return idxObj.element
      }
      // `r[k]` on a map (`Record<string, V>`) → `V | undefined`: both targets' subscript returns an optional
      // (`[String: V]` / `Map<String, V>`), and a missing key is `undefined` on the web. Typed, an enum value read
      // back from a map reaches the enum String positions (its raw value, the `??` fallback, the comparison) like
      // any other optional enum; untyped it was a bare `V?` that compiled nowhere it met a String.
      if (idxObj.kind === 'map') return { kind: 'union', branches: [idxObj.value, { kind: 'undefined' }] }

      return { kind: 'unknown' }
    }
    case 'member': {
      if (expr.object.kind === 'identifier' && expr.object.name === ctx.signalReceiver &&
        !ctx.locals.has(expr.object.name)) {
        const type = ctx.signals.get(expr.property) ?? ctx.computeds.get(expr.property)
        if (type !== undefined) return type
      }
      // EVERY Math constant is a Double on both targets (`PI` was the only
      // one inferred before `math-lowering.ts` taught the emitters the rest;
      // the others bound as `Any`/`let x: Any`).
      if (expr.object.kind === 'identifier' && expr.object.name === 'Number' && isNumberStatic(expr.property)) {
        return { kind: 'number', float: true }
      }
      if (
        expr.object.kind === 'identifier' &&
        expr.object.name === 'Math' &&
        ECMASCRIPT_MATH_CONSTANTS.includes(expr.property)
      ) {
        return { kind: 'number', float: true }
      }
      // A member read on a plugin's own expression, typed by its owner (`ExprEmitter.typing.member`).
      if (expr.object.kind === 'ext-expr') {
        const typed = pluginExprMemberType(expr.object, expr.property)
        if (typed !== undefined) return typed
      }
      // `m.size` on a Map/Set → number.
      if (expr.property === 'size') {
        const szT = inferType(expr.object, ctx)
        if (szT.kind === 'map' || szT.kind === 'set') return { kind: 'number' }
      }
      // A property read on a plugin declaration's container (`q.data`, the native shape): typed by the declaration's owner
      // (`DeclEmitter.typing.member`). Checked before the optional-field table below, which is how a declaration's own
      // optional members (`f.error`) used to be reached.
      if (expr.object.kind === 'identifier') {
        const ext = ctx.extDecls?.get(expr.object.name)
        const typed = ext === undefined ? undefined : pluginMemberReadType(ext, expr.property)
        if (typed !== undefined) return typed
      }
      // Optional field on a service container (`geo.latitude`, `ws.lastMessage`,
      // `f.error`). Returned as a nullable union so `typeIsOptional` fires and
      // BOTH emitters wrap the interpolation — without this they render
      // `Optional(37.3349)` on Swift and `null` on Kotlin where web renders
      // `37.3349` and nothing.
      if (expr.object.kind === 'identifier') {
        const svcKind = ctx.services.get(expr.object.name)
        const field = svcKind ? serviceOptionalField(svcKind, expr.property) : undefined
        // A field declared as a union names its absent value itself (`error` is `undefined` on the web); any other is `null`.
        if (field) return field.kind === 'union' ? field : { kind: 'union', branches: [field, { kind: 'null' }] }
      }
      // Component props read through the param (`props.qty`) — the
      // declared prop type. Checked BEFORE the generic object walk: the
      // props param identifier has no type of its own in the ctx, so
      // without this the read degraded to `unknown`.
      if (
        ctx.props !== undefined &&
        ctx.propsParamName !== undefined &&
        expr.object.kind === 'identifier' &&
        expr.object.name === ctx.propsParamName
      ) {
        const pt = ctx.props.get(expr.property)
        if (pt) return pt
      }
      // `item.label` on an object-typed signal returns the field's
      // declared type. Used when an object signal is destructured in
      // a computed body (`item.price * item.qty` etc.).
      // Member access on an OPTIONAL base (`selected().name` where `selected`
      // is `computed(() => items().find(…))` → `T | undefined`, a union): unwrap
      // to the non-nullish branch so the field lookup resolves the real type.
      // Without this the read degraded to `unknown` and the computed's type
      // collapsed to `Any` — which compiles for a bare `Text(detail)`
      // interpolation but breaks `String(detailQty())` / arithmetic
      // ("no exact matches in call to initializer"). The find-then-field idiom
      // is the dominant master-detail shape; the EMIT lowers it to
      // optional-chaining (`optionalMemberTernary`), and this resolves its TYPE.
      // Field access on an INLINE object literal — `({ count: nums().length,
      // label: s() }).count`. Resolve the field's type directly from the
      // literal's own fields: we don't need the (nameless, counter-synthesized
      // `__ObjN`) struct TYPE, only the field's. This deliberately does NOT add
      // a general `expr.kind === 'object'` return to inferType — that would flow
      // into the computed-return-annotation path, which renders `{kind:'object'}`
      // as a tuple and would mismatch the `__ObjN` struct VALUE the emitter
      // produces. A spread (`{ ...base, x }`) can't be field-typed without the
      // spread's own type, so it bails (→ falls through to the safe `unknown`).
      // `({ … }).count` wraps the literal in a `paren` node, so unwrap parens
      // to reach the object literal.
      let objLit: ExprIR = expr.object
      while (objLit.kind === 'paren') objLit = objLit.inner
      if (objLit.kind === 'object' && (objLit.spreads?.length ?? 0) === 0) {
        const f = objLit.fields.find((fld) => fld.name === expr.property)
        if (f) {
          const t = inferType(f.value, ctx)
          if (t.kind !== 'unknown') return t
        }
      }
      // Field access on a body-local object-literal const — `const o = { count:
      // … }; return o.count`. Resolve the FIELD's type from the recorded literal
      // (see `objectLocals`), so the intermediate-const shape (the common
      // `const o = compute(); return o.field`) types like the inline form. A
      // bare `return o` is unaffected — `o`'s own type stays whatever `locals`
      // holds (never the nameless object type).
      if (objLit.kind === 'identifier') {
        const own = ctx.locals.get(objLit.name)
        const rec = ctx.objectLocals.get(objLit.name) ?? (own?.kind === 'unknown' ? literalFieldTypes.get(own) : undefined)
        if (rec) {
          const f = rec.fields.find((fld) => fld.name === expr.property)
          if (f) {
            const t = inferType(f.value, ctx)
            if (t.kind !== 'unknown') return t
          }
        }
      }
      // Field access through a chain of body-local literals (`o.inner.n`, `xs[0].n`).
      if (objLit.kind === 'member' || objLit.kind === 'index') {
        const src = literalSource(objLit, ctx)
        const f = src?.kind === 'object' && (src.spreads?.length ?? 0) === 0 ? src.fields.find((fld) => fld.name === expr.property) : undefined
        if (f) {
          const t = inferType(f.value, ctx)
          if (t.kind !== 'unknown') return t
        }
      }
      // Field access on a TERNARY of two object literals — `(cond ? { v: 1 } :
      // { v: 2 }).v`. Both branches synthesize the SAME struct (the emit is
      // `(cond ? __Obj0(v:1) : __Obj0(v:2)).v`), so resolve the field from a
      // branch (paren-unwrapping each). The field must exist in BOTH branches —
      // a mixed ternary (`cond ? {v:1} : {w:2}`) bails to the safe `Any`. Same
      // surgical shape as the object-literal case above (field type, not name).
      if (objLit.kind === 'ternary') {
        const unwrap = (e: ExprIR): ExprIR => {
          let x = e
          while (x.kind === 'paren') x = x.inner
          return x
        }
        const th = unwrap(objLit.then)
        const ot = unwrap(objLit.otherwise)
        if (
          th.kind === 'object' &&
          ot.kind === 'object' &&
          (th.spreads?.length ?? 0) === 0 &&
          (ot.spreads?.length ?? 0) === 0
        ) {
          const tf = th.fields.find((fld) => fld.name === expr.property)
          const of = ot.fields.find((fld) => fld.name === expr.property)
          if (tf && of) {
            const t = inferType(tf.value, ctx)
            if (t.kind !== 'unknown') return t
          }
        }
      }
      const objType = unwrapOptionalType(inferType(expr.object, ctx))
      if (objType.kind === 'object') {
        const field = objType.fields.find((f) => f.name === expr.property)
        if (field) return field.type
      }
      // `t.id` where `t: Todo` (a declared `type Todo = { ... }`). The
      // element type of a typed object array is a `typeRef`, so this is
      // the path that makes `todos().map(t => t.id)` infer `[Int]`
      // instead of `[Any]` — the dominant real-app shape. Without it the
      // member read returned `unknown` and the `.map` element collapsed.
      if (objType.kind === 'typeRef') {
        // `ev.data` / `ev.type` / `ev.id` on an `SseEvent<T>` stream item.
        if (objType.name === 'SseEvent' && objType.args.length === 1 && !ctx.structs.has('SseEvent')) {
          if (expr.property === 'data') return objType.args[0]!
          if (expr.property === 'type' || expr.property === 'id') return { kind: 'string' }
        }
        const field = ctx.structs.get(objType.name)?.get(expr.property)
        if (field) return field
        // A plugin runtime generic (`PyreonValidateResult<Pet>`) stored in a local: its owner types the read.
        if (!ctx.structs.has(objType.name)) {
          const typed = pluginResultTypeMember(objType, expr.property)
          if (typed !== undefined) return typed
        }
      }
      if (objType.kind === 'array') {
        // Property reads only: `length` is the sole array property. Methods
        // such as `.at()` are typed in the call branch.
        if (expr.property === 'length') return { kind: 'number' }
      }
      // `s.length` on a string → number (Swift `.count`). Without this,
      // `words().map(w => w.length)` over a `string[]` inferred the element as
      // `unknown` → the map result became `[Any]`, which `swiftc -typecheck`
      // rejects the moment it's consumed (`.reduce`, indexing, …). The `array`
      // case above already covered array `.length`; strings were the gap.
      if (objType.kind === 'string' && expr.property === 'length') {
        return { kind: 'number' }
      }
      // `.length` on a receiver the compiler cannot type (a plugin's read: `flow.nodes().length`) is still a number: every
      // value the web reads `.length` of (array, string, function, typed array) answers one, and both emitters lower it
      // to `.count` / `.size`. Typed `unknown`, the computed around it became Swift `Any` for no reason.
      if (objType.kind === 'unknown' && expr.property === 'length') {
        return { kind: 'number' }
      }

      return { kind: 'unknown' }
    }
    case 'template':
      // A template literal always produces a string (native interpolation).
      return { kind: 'string' }
    case 'binary': {
      // The `Double`/`Float` ALIAS arrives as an unresolved typeRef (an
      // annotated param / helper return) — normalize it to number+float
      // HERE so arithmetic over alias-typed operands infers numerically:
      // without this, `const r = Math.round(v * 100.0) / 100.0` over a
      // `v: Double` param seeded `r` as UNKNOWN, which defeated every
      // downstream type-gated lowering (Number.isInteger warned raw).
      const left = normalizeNumericAlias(inferType(expr.left, ctx))
      const right = normalizeNumericAlias(inferType(expr.right, ctx))
      // String concat: `'a' + name` or `name + 'b'` — if EITHER side
      // is a string and the op is `+`, the result is a string.
      if (expr.op === '+' && (left.kind === 'string' || right.kind === 'string')) {
        return { kind: 'string' }
      }
      // Division is ALWAYS fractional in JS — `7 / 2 === 3.5`, never 3.
      // Swift/Kotlin integer `/` truncates, so the result type MUST be
      // Double (and the emit coerces to float division — see emit-swift /
      // emit-kotlin binary `/`). Applies whenever a numeric is involved;
      // a non-numeric `/` is invalid TS anyway.
      if (expr.op === '/' && (left.kind === 'number' || right.kind === 'number')) {
        return { kind: 'number', float: true }
      }
      // Exponent is Double-domain too — `pow(...)` / `Math.pow(...)` return
      // Double on both targets (and JS `**` yields a Number). So the result
      // type MUST be `{ float: true }` or a `var x: Int { pow(...) }` Swift
      // computed mismatches its Double body.
      if (expr.op === '**' && (left.kind === 'number' || right.kind === 'number')) {
        return { kind: 'number', float: true }
      }
      // A bitwise operator's result is a 32-bit integer on the web, whatever its operands (`2.5 | 0` is 2), so it is
      // an integer natively too (`integer-arithmetic.ts`).
      if (expr.op === '&' || expr.op === '|' || expr.op === '^' || expr.op === '<<' || expr.op === '>>' || expr.op === '>>>') {
        return { kind: 'number' }
      }
      // Numeric arithmetic: both sides numeric ⇒ number. Float is
      // contagious — Int + Double is Double on both targets, so if EITHER
      // side is fractional the result is fractional. (Drives the
      // reduce-seed refinement: `s + m.growth` over a Double field infers
      // `{ float: true }` so the seed flips to `0.0`.)
      if (left.kind === 'number' && right.kind === 'number') {
        return left.float === true || right.float === true
          ? { kind: 'number', float: true }
          : { kind: 'number' }
      }
      // One side unknown but other side concrete numeric/string — fall
      // through to the other side's type (best-effort). Aligned with
      // TypeScript's behavior for `x + 1` where `x: number`. Preserve the
      // concrete side's float-ness; omit `float` when not true
      // (`exactOptionalPropertyTypes` forbids an explicit `undefined`).
      if (left.kind === 'number') {
        return left.float === true ? { kind: 'number', float: true } : { kind: 'number' }
      }
      if (right.kind === 'number') {
        return right.float === true ? { kind: 'number', float: true } : { kind: 'number' }
      }

      return { kind: 'unknown' }
    }
    case 'paren':
      return inferType(expr.inner, ctx)
    case 'await':
      // M4.5: `await X` has the type of the awaited value X.
      return inferType(expr.expr, ctx)
    case 'json-stringify':
      // `JSON.stringify(x)` serializes to a String on both targets.
      return { kind: 'string' }
    case 'json-parse':
      // The type the source named for the decode (`as T`, an annotation, a helper's return type).
      return expr.type ?? { kind: 'unknown' }
    case 'comparison':
    case 'logical':
      // `===` / `!==` / `<` / `>` and `&&` / `||` produce boolean.
      // Pyreon source uses these in if-conditions + filter predicates;
      // returning `boolean` here lets downstream inference flow.
      // `??` is the exception: `a ?? b` produces the (unwrapped)
      // operand type — try the left side first, fall back to the
      // right (the fallback expression is usually the more literal,
      // e.g. `quotes.data ?? []`).
      if (expr.kind === 'logical' && expr.op === '??') {
        // `a ?? b` yields the NON-nullish form of `a` — the fallback only fires
        // when `a` is null/undefined, so the result is `NonNullable<a> | b`.
        // (The old code was `inferType(left) ?? inferType(right)` — a JS `??`
        // on the results, but `inferType` NEVER returns null/undefined, so it
        // ALWAYS returned the LEFT type INCLUDING its optional branch. So
        // `nums().at(-1) ?? 0` typed `Int?` instead of `Int`, and consuming it
        // — `String(out())`, arithmetic, a typed position — failed on Swift
        // ("value of optional type 'Int?' must be unwrapped"). This affects the
        // whole idiomatic optional-consumption family: `.at()`, `.find()`,
        // `.findLast()`, `fetch.data() ?? []`, a store/optional read `?? def`.)
        const unwrapped = unwrapOptionalType(inferType(expr.left, ctx))
        // When the left resolves to a concrete non-optional type, that's the
        // result. Otherwise the fallback (right) carries the type — the more
        // literal side (`quotes.data() ?? []` → the `[]` array type).
        // `a ?? null` (the web's undefined → null) is still optional: the fallback IS the absence. `a ?? undefined`
        // (null → undefined) is too, with the nil the source wrote.
        if (expr.right.kind === 'literal' && expr.right.value === null && unwrapped.kind !== 'unknown') {
          return { kind: 'union', branches: [unwrapped, expr.right.undefined === true ? { kind: 'undefined' } : { kind: 'null' }] }
        }
        const fallback = inferType(expr.right, ctx)
        if (unwrapped.kind !== 'unknown' && !typeIsOptional(unwrapped)) {
          // `s ?? maybe(1)`: a fallback that may be a nil leaves the result one, with the fallback's nils.
          const nils = nilKindsOf(fallback)

          return withNils(unwrapped, nils)
        }

        return fallback
      }
      if (expr.kind === 'logical' && expr.op === '||') {
        // A value-producing `a || b` the emitters lower (see `logicalOrValueKind`) has the operands' type, not Bool.
        const k = logicalOrValueKind(inferType(expr.left, ctx), inferType(expr.right, ctx))
        if (k === 'string') return { kind: 'string' }
        if (k === 'int') return { kind: 'number' }
        if (k === 'double') return { kind: 'number', float: true }
      }

      return { kind: 'boolean' }
    case 'unary': {
      // `!x` → boolean; `-x` / `+x` → number, PRESERVING the argument's
      // float-ness (`-rate()` over a Double stays Double; was always Int →
      // a wrong Int annotation / coercion downstream).
      if (expr.op === '!') return { kind: 'boolean' }
      if (expr.op === 'typeof') return { kind: 'string' }
      // `~x` is a 32-bit integer on the web whatever `x` is (`integer-arithmetic.ts`).
      if (expr.op === '~') return { kind: 'number' }
      // `x!` has x's type with null and undefined removed.
      if (expr.op === 'non-null') return unwrapOptionalType(inferType(expr.argument, ctx))
      // Alias-normalized for the same reason the binary and ternary cases are:
      // `-rect.w` over a `Double`-typed field is a Double, and reading the
      // unresolved `typeRef` as "not a number" typed it Int — which put a
      // redundant `Double(...)` back around the negation.
      const at = normalizeNumericAlias(inferType(expr.argument, ctx))
      // `+'0'` / `-s` convert a string the way `Number(s)` does: a Double (NaN when it is not a number).
      if (at.kind === 'string') return { kind: 'number', float: true }
      // Only attach `float` when true — `exactOptionalPropertyTypes` forbids
      // an explicit `float: undefined`.
      return at.kind === 'number' && at.float === true
        ? { kind: 'number', float: true }
        : { kind: 'number' }
    }
    case 'ternary': {
      // `cond ? a : b` — return the type of either branch (assuming
      // both branches have the same type). If they differ, degrade
      // to unknown.
      // Normalize the Double/Float alias FIRST: `cond ? 1.0 : someDouble` mixes
      // a `number` with a `typeRef`, which the kind comparison below reads as
      // two unrelated types and degrades to `unknown`.
      // The branch the condition proves PRESENT reads a tested local unwrapped, as TypeScript narrows it and as both
      // emitters bind it (`v.map { v in … } ?? d` / smart cast). Without it `v === undefined ? 0.0 : v` joined
      // `Double` with `Double?` into `unknown`, and `String(…)` / a template fell back to native number formatting
      // (`2.0` where the web prints `2`).
      const narrowed = ternaryNarrowing(expr.cond, ctx)
      const branchCtx = (present: boolean): InferenceCtx => {
        if (narrowed === null || narrowed.presentWhenTrue !== present) return ctx
        return { ...ctx, locals: new Map(ctx.locals).set(narrowed.name, narrowed.unwrapped) }
      }
      const t = normalizeNumericAlias(inferType(expr.then, branchCtx(true)))
      const o = normalizeNumericAlias(inferType(expr.otherwise, branchCtx(false)))
      // `c ? v : undefined` / `c ? v : null` (and nested, parenthesised, `as`-cast forms) is `T | undefined` /
      // `T | null`, as TypeScript types it: the nil branch typed nothing, so the ternary degraded to `unknown`, and a
      // const holding it lost its optionality (a schema read its nil as neither).
      const withNil = ternaryWithNil(expr.then, t, expr.otherwise, o)
      if (withNil !== undefined) return withNil
      if (t.kind === o.kind) {
        // Mixed Int/Double numeric branches — `cond ? 1 : 2.5` unifies to
        // Double in JS (and Swift, which types both integer + float LITERAL
        // branches to Double). Returning the `then` branch's floatness left
        // `cond ? 1 : 2.5` typed Int, so the computed's Swift annotation was
        // `Int` while the value was `Double` ("cannot convert return
        // expression of type 'Double' to return type 'Int'"). A fractional
        // branch anywhere makes the whole ternary Double. Strictly additive:
        // all-integer branches stay `number` (float:false), unchanged.
        if (t.kind === 'number' && o.kind === 'number') {
          return { kind: 'number', float: t.float === true || o.float === true }
        }

        return t
      }
      // Empty-array-literal branch unification — `cond ? [x] : []` (the
      // conditional filter-map idiom, esp. as a `.flatMap` body) and the
      // mirrored `cond ? [] : [x]`. A bare `[]` carries no element type so
      // it infers `unknown`, degrading the whole ternary (and the computed's
      // annotation) to `Any` — but the VALUE is statically an empty array,
      // and JS types `cond ? T[] : []` as `T[]`. Both emits already compile
      // under the unified annotation (Swift types `[]` bidirectionally from
      // context; Kotlin's `listOf()` is `List<Nothing>`, a subtype). Gated on
      // the branch EXPR being an untyped empty array LITERAL — never on a
      // mere `unknown` type, which could be anything.
      const isEmptyArrayLit = (x: ExprIR): boolean =>
        x.kind === 'array' && x.elements.length === 0 && x.elementType === undefined
      if (t.kind === 'array' && isEmptyArrayLit(expr.otherwise)) return t
      if (o.kind === 'array' && isEmptyArrayLit(expr.then)) return o
      // A declared struct against an object LITERAL that names a subset of its fields (`isLog ? logBounds(s) : { min:
      // 1.0, max: 10.0 }`, where `Domain` also has optional fields the literal omits): the literal is constructed as
      // that struct in the branch, so the ternary is the struct. Without it `lb.min` inferred unknown.
      const literalFitsStruct = (st: TypeIR, x: ExprIR): boolean => {
        const lit = x.kind === 'paren' ? x.inner : x
        if (st.kind !== 'typeRef' || lit.kind !== 'object' || (lit.spreads?.length ?? 0) > 0) return false
        const fields = ctx.structs.get(st.name)

        return fields !== undefined && lit.fields.length > 0 && lit.fields.every((f) => fields.has(f.name))
      }
      if (literalFitsStruct(t, expr.otherwise)) return t
      if (literalFitsStruct(o, expr.then)) return o

      return { kind: 'unknown' }
    }
    case 'update':
      // `x++` / `x--` — operates on numbers in valid JS; result is
      // number. An assignment yields what it wrote to.
      return expr.value === undefined ? { kind: 'number' } : inferType(expr.argument, ctx)
    case 'spread':
      // Bare spread outside a context — degrade. The array case
      // handles the common path.
      return { kind: 'unknown' }
    case 'arrow':
      // An arrow whose parameters and return are all annotated is a value of a known function type, so a local bound
      // to it (`const grow = (d: Domain): Domain => …`) types the calls made through it.
      if (
        expr.returnAnnot !== undefined &&
        expr.params.length === (expr.paramTypes?.length ?? 0) &&
        (expr.paramTypes ?? []).every((t) => t !== undefined)
      ) {
        return {
          kind: 'function',
          params: expr.params.map((name, i) => ({ name, type: expr.paramTypes![i]! })),
          returnType: expr.returnAnnot,
        }
      }
      // A parameterless expression-bodied arrow (`() => 1`) is a function returning its body's type: an array of them
      // types its elements, so `fs.map((f) => f())` calls each one (#5161) instead of reading it as a signal.
      if (expr.params.length === 0 && expr.stmts === undefined && expr.async !== true) {
        const returnType = inferType(expr.body, ctx)
        if (returnType.kind !== 'unknown') return { kind: 'function', params: [], returnType }
      }

      return { kind: 'unknown' }
    case 'jsx-element':
    case 'jsx-fragment':
      // Not a value-typed expression in this context — degrade. (Kept
      // separate from `array` below so the `array` case narrows to the
      // array variant; falling through would widen `expr` and `.elements`
      // would not typecheck.)
      return { kind: 'unknown' }
    case 'array': {
      // Infer the element type from an array expression used inside a
      // computed — the dominant shape is the spread-copy `[...xs]` (the
      // idiomatic non-mutating sort is `[...xs].sort(cmp)`). Without this the
      // spread degraded to `Any`, breaking any chained method after it
      // (`[...xs].sort(cmp).slice(0, n)`). Each element contributes: a spread
      // `...x` → x's ELEMENT type (when x is an array); a plain value → its
      // own type. If every element agrees on one non-unknown element type the
      // array is `[that]`; a heterogeneous / un-inferrable / empty array
      // degrades to `unknown` (safe — the prior behaviour).
      const els = expr.elements
      // A TYPED-EMPTY array (`[] as T[]`) carries its element type — mirror it so
      // a computed / reduce-seed over it types `[T]` instead of degrading to `Any`.
      if (els.length === 0) {
        return expr.elementType !== undefined
          ? { kind: 'array', element: expr.elementType }
          : { kind: 'unknown' }
      }
      let elemType: TypeIR | undefined
      // The nils an element can only be (`[u(1), 'x']`, a nil-only helper's result beside a string): the array is
      // of the others' type made optional (`(string | undefined)[]`), as the web's is.
      const nils = new Set<'null' | 'undefined'>()
      for (const el of els) {
        let t: TypeIR
        if (el.kind !== 'spread') {
          const own = inferType(el, ctx)
          const literalNil = el.kind === 'literal' && el.value === null
          const literalKind = el.kind === 'literal' && el.undefined === true ? 'undefined' : 'null'
          const nk = nilOnlyKind(own) ?? (literalNil ? literalKind : undefined)
          if (nk !== undefined) {
            if (nk !== 'null') nils.add('undefined')
            if (nk !== 'undefined') nils.add('null')
            continue
          }
        }
        if (el.kind === 'spread') {
          const src = inferType(el.argument, ctx)
          // `[...str]` is the string's code points, each a string.
          if (src.kind === 'string') t = { kind: 'string' }
          else if (src.kind !== 'array') return { kind: 'unknown' }
          else t = src.element
        } else {
          t = elementTypeOf(el, ctx)
        }
        // An element that may be a nil (`[on ? maybe(1) : 'x', 'b']`) makes the elements optional, as an only-nil one does.
        const own = nilKindsOf(t)
        if (own.null) nils.add('null')
        if (own.undefined) nils.add('undefined')
        t = unwrapOptionalType(t)
        if (t.kind === 'unknown') return { kind: 'unknown' }
        if (elemType === undefined) elemType = t
        // An integer beside a fractional number (`[0.5, 2]`) is one JS number: the array is fractional (#5199).
        else if (elemType.kind === 'number' && t.kind === 'number') elemType = elemType.float === true || t.float === true ? { kind: 'number', float: true } : elemType
        else if (JSON.stringify(elemType) !== JSON.stringify(t)) {
          // Two functions that differ in their parameters or result are both something to call.
          if (elemType.kind !== 'function' || t.kind !== 'function') return { kind: 'unknown' }
          elemType = ANY_FUNCTION
        }
      }
      if (nils.size > 0) {
        const present = elemType === undefined ? [] : elemType.kind === 'union' ? elemType.branches : [elemType]

        return { kind: 'array', element: { kind: 'union', branches: [...present, ...[...nils].map((kind): TypeIR => ({ kind }))] } }
      }

      return elemType !== undefined ? { kind: 'array', element: elemType } : { kind: 'unknown' }
    }
    case 'object': {
      // Match the literal's field-set against a DECLARED struct — mirrors the
      // emit's `_structFieldsToName` first-wins lookup (emit-swift/kotlin) — so
      // a computed returning the literal (or a `.reduce`/`.map`/… producing it)
      // types the struct instead of `Any`, and a downstream `x.field` resolves.
      // A literal matching NO declared struct stays `unknown` (the emit
      // synthesizes an anonymous struct for it, but inference can't name that
      // without the emitter's per-run registry — a separate follow-up).
      if (expr.spreads === undefined || expr.spreads.length === 0) {
        const fieldSet = expr.fields.map((f) => f.name).sort().join(',')
        // …and whose properties hold its values (`literalValuesFit`), as the emitters pick.
        const matches = [...ctx.structs].filter(
          ([name, fields]) =>
            [...fields.keys()].sort().join(',') === fieldSet &&
            literalValuesFit(expr.fields, { name, fields: [...fields].map(([n, type]) => ({ name: n, type })) }, (x) => inferType(x, ctx)),
        )
        // Of several, the one that declares the nils the literal writes (#5079) — the emitters' pick, one rule.
        const holding =
          matches.length < 2
            ? undefined
            : structHoldingWrittenNils(
                expr.fields,
                matches.map(([name, fields]) => ({ name, fields: [...fields].map(([n, type]) => ({ name: n, type })) })),
                (x) => inferType(x, ctx),
              )
        const picked = holding ?? matches[0]?.[0]

        return picked !== undefined ? { kind: 'typeRef', name: picked, args: [] } : { kind: 'unknown' }
      }
      // `{ ...src, k: v }` has the type of `src` when every source is the same struct and every written field is
      // one of its fields — exactly the case the spread lowering emits as a copy / override of the source
      // (spread-lowering.ts), so the type and the emitted value cannot disagree. Without this a computed returning
      // a spread typed `Any`, and the first field read on it failed to compile.
      const sources = expr.spreads.map((sp) => inferType(sp, ctx))
      const first = sources[0]
      // Record sources merge into a record of the first one's type (map-spread.ts), entries added or not.
      const merged = spreadMapType(sources)
      if (merged !== undefined) return merged
      if (
        first?.kind === 'typeRef' &&
        sources.every((t) => t.kind === 'typeRef' && t.name === first.name)
      ) {
        const fields = ctx.structs.get(first.name)
        if (fields !== undefined && expr.fields.every((f) => fields.has(f.name))) return first
      }

      return { kind: 'unknown' }
    }
  }
}

/**
 * `Object.keys(<object-literal-typed expr>)` → a static string-array ExprIR
 * of the object's field names (declaration order).
 *
 * JS runtime key enumeration has no native analog — Swift structs and Kotlin
 * data classes carry no runtime key reflection (you'd need `Mirror`). But a
 * synthesized struct's field names ARE statically known at compile time, so
 * the keys lower to a plain `["a","b"]` / `listOf("a","b")` literal, which
 * both targets accept as a homogeneous `[String]` / `List<String>`.
 *
 * Returns `null` (→ generic path, which warns; see the emitters) when:
 *   - the call isn't `Object.keys(...)` (covers `.values` / `.entries`,
 *     whose value arrays are heterogeneous → `[Any]`, deliberately out of
 *     scope), or
 *   - the single arg's inferred type isn't a known object/struct shape
 *     (a dictionary / unknown value can't enumerate keys at compile time).
 *
 * ONE source of truth for the detection + lowering: `inferType`'s `call`
 * case calls it for the result TYPE, and both emitters call it to recurse
 * into the array VALUE emit — so the type annotation and the emitted value
 * can never disagree.
 */
/**
 * `Object.keys(r)` / `Object.values(r)` on a MAP-typed value (a `Record<string, T>`, a `Map`) → the map's own
 * `r.keys()` / `r.values()`, which both emitters lower to the keys / values in insertion order. The struct-shaped
 * forms stay with `rewriteObjectKeys` / `rewriteObjectValues`.
 */
export function rewriteObjectMapCall(expr: ExprIR, ctx: InferenceCtx): ExprIR | null {
  if (
    expr.kind !== 'call' ||
    expr.args.length !== 1 ||
    expr.callee.kind !== 'member' ||
    expr.callee.object.kind !== 'identifier' ||
    expr.callee.object.name !== 'Object' ||
    (expr.callee.property !== 'keys' && expr.callee.property !== 'values')
  )
    return null
  const arg = expr.args[0]!
  if (unwrapOptionalType(inferType(arg, ctx)).kind !== 'map') return null

  return { kind: 'call', callee: { kind: 'member', object: arg, property: expr.callee.property }, args: [] }
}

/**
 * `Object.keys(record)` / `Object.values(record)` on a STRING-keyed map, which only a `Record` can be (`Object.keys` of
 * a `Map` lists nothing on the web): the runtime function that lists them in a JavaScript object's own-property order
 * — array-index keys ascending, then insertion order (`pyreonRecordKeys` / `pyreonRecordValues`, PyreonCollections.swift
 * and PyreonJson.kt). The map itself keeps insertion order, because a `Map` lowers to the same type. `null` for
 * anything else; the result's TYPE is still `rewriteObjectMapCall`'s (inference reads that).
 */
export function recordObservation(expr: ExprIR, ctx: InferenceCtx): { fn: string; arg: ExprIR } | null {
  const rw = rewriteObjectMapCall(expr, ctx)
  if (rw === null || rw.kind !== 'call' || rw.callee.kind !== 'member') return null
  const arg = rw.callee.object
  // An optional record keeps the member spelling (`r?.keys`), which carries the optionality.
  const t = inferType(arg, ctx)
  if (t.kind !== 'map' || t.key.kind !== 'string') return null

  return { fn: rw.callee.property === 'keys' ? 'pyreonRecordKeys' : 'pyreonRecordValues', arg }
}

export function rewriteObjectKeys(expr: ExprIR, ctx: InferenceCtx): ExprIR | null {
  if (expr.kind !== 'call') return null
  const callee = expr.callee
  if (
    callee.kind !== 'member' ||
    callee.object.kind !== 'identifier' ||
    callee.object.name !== 'Object' ||
    callee.property !== 'keys'
  ) {
    return null
  }
  if (expr.args.length !== 1) return null
  const arg = expr.args[0]!
  // Inline object literal — `Object.keys({ a: 1, b: 2 })`. The field names
  // are read straight off the ExprIR, no type resolution needed, so this
  // works regardless of whether signal-of-object type inference has landed.
  // A spread (`{ ...x }`) makes the key set non-static → bail (degrade-warn).
  // The `schemaName` object variant carries no `fields` → also bails.
  if (arg.kind === 'object' && 'fields' in arg && (arg.spreads?.length ?? 0) === 0) {
    return {
      kind: 'array',
      elements: arg.fields.map((f) => ({ kind: 'literal', value: f.name })),
    }
  }
  // Otherwise resolve the arg's type — a signal / computed / local of a
  // known struct shape (`Object.keys(cfg())`). This path activates once
  // object-literal *type* inference (signal → struct type) is in place;
  // until then such a signal infers as `Any` and the call degrade-warns.
  const fields = objectFieldsOf(arg, ctx)
  if (fields === null) return null
  const all = fields.map((f): ExprIR => ({ kind: 'literal', value: f.name }))
  if (!fields.some(canBeAbsent)) return { kind: 'array', elements: all }
  if (!isReReadableExpr(arg)) return null

  // A field that is not there is no key: `[o.a !== undefined ? 'a' : '', 'b'].filter((key) => key !== '')`.
  const nothing: ExprIR = { kind: 'literal', value: '' }
  const there = (f: { name: string }): ExprIR => ({ kind: 'comparison', op: '!=', left: { kind: 'member', object: arg, property: f.name }, right: { kind: 'literal', value: null, undefined: true } })
  const elements = fields.map((f, i): ExprIR => (canBeAbsent(f) ? { kind: 'ternary', cond: there(f), then: all[i]!, otherwise: nothing } : all[i]!))
  const isKey: ExprIR = { kind: 'arrow', params: ['key'], body: { kind: 'comparison', op: '!=', left: madeIdentifier('key'), right: nothing } }

  return { kind: 'call', callee: { kind: 'member', object: { kind: 'array', elements }, property: 'filter' }, args: [isKey] }
}

/** `a?: T`, and `a: T | undefined`. */
const canBeAbsent = (f: { readonly type: TypeIR }): boolean => f.type.kind === 'union' && f.type.branches.some((b) => b.kind === 'undefined')

/**
 * The FIELD list of an object-shaped value: an inline `object` type
 * carries them directly; a `typeRef` (the dominant declared-struct shape,
 * `signal<P>`) resolves through the module's struct registry; a local of a
 * function body without a named type has the ones of the literal it was made
 * from (`const p = { x: 1 }`). Null for anything else. Shared by the `Object.keys` / `Object.values` rewrites —
 * pre-fix, keys() only handled the inline shape, so `Object.keys(p())` on a
 * DECLARED type silently degrade-warned.
 */
function objectFieldsOf(
  e: ExprIR,
  ctx: InferenceCtx,
): { name: string; type: TypeIR }[] | null {
  const t = inferType(e, ctx)
  if (t.kind === 'object') return t.fields
  if (t.kind === 'typeRef') {
    const m = ctx.structs.get(t.name)
    if (m !== undefined) {
      return [...m.entries()].map(([name, type]) => ({ name, type }))
    }
  }
  const written = t.kind === 'unknown' ? literalSource(e, ctx) : undefined

  return written?.kind === 'object' && (written.spreads?.length ?? 0) === 0 ? written.fields.map(({ name, value }) => ({ name, type: inferType(value, ctx) })) : null
}

/**
 * `Object.values(<object-typed expr>)` → a static member-access array
 * (`[p.a, p.b]` — field order = declaration order, matching JS's
 * insertion-order guarantee for string keys). Two gates keep it faithful:
 *   - ALL field types must be IDENTICAL (JSON.stringify equality — JS's
 *     mixed `(string|number)[]` values array has no native analog), and
 *   - the arg must be RE-READABLE (`isReReadableExpr` — it's named once per
 *     field; a chained method receiver would re-run work).
 * The inline-literal form (`Object.values({a: 1, b: 2})`) lowers to the
 * value exprs directly under the same homogeneity gate. Anything else
 * returns null → the emitters' existing degrade-warn (never a silent drop).
 * `Object.entries` stays degrade-warn: tuple arrays don't map cleanly to
 * either target's idioms.
 */
export function rewriteObjectValues(expr: ExprIR, ctx: InferenceCtx): ExprIR | null {
  if (expr.kind !== 'call') return null
  const callee = expr.callee
  if (
    callee.kind !== 'member' ||
    callee.object.kind !== 'identifier' ||
    callee.object.name !== 'Object' ||
    callee.property !== 'values'
  ) {
    return null
  }
  if (expr.args.length !== 1) return null
  const arg = expr.args[0]!
  const homogeneous = (types: TypeIR[]): boolean => {
    if (types.length === 0) return false
    const first = JSON.stringify(types[0])
    return types.every((t) => JSON.stringify(t) === first)
  }
  if (arg.kind === 'object' && 'fields' in arg && (arg.spreads?.length ?? 0) === 0) {
    const valueTypes = arg.fields.map((f) => inferType(f.value, ctx))
    if (!homogeneous(valueTypes)) return null
    return { kind: 'array', elements: arg.fields.map((f) => f.value) }
  }
  const fields = objectFieldsOf(arg, ctx)
  if (fields === null || !homogeneous(fields.map((f) => f.type))) return null
  if (!isReReadableExpr(arg)) return null

  return {
    kind: 'array',
    elements: fields.map((f) => ({ kind: 'member', object: arg, property: f.name })),
  }
}

/** `Object.<method>(…)`, with its arguments. */
function objectCallOf(e: ExprIR, ctx: InferenceCtx): { method: string; args: readonly ExprIR[] } | undefined {
  if (e.kind !== 'call' || e.callee.kind !== 'member' || e.callee.object.kind !== 'identifier' || e.callee.object.name !== 'Object' || ctx.locals.has('Object')) return undefined

  return { method: e.callee.property, args: e.args }
}

const pairType = (key: TypeIR, value: TypeIR): TypeIR => ({ kind: 'object', fields: [{ name: 'key', type: key }, { name: 'value', type: value }] })

/** What a loop walks over when it walks over pairs: where they come from, and the type of one (`key`, `value`). */
export type WalkedPairs =
  | { readonly from: 'map' | 'record' | 'list'; readonly of: ExprIR; readonly pair: TypeIR }
  | { readonly from: 'fields'; readonly keys: ExprIR; readonly values: ExprIR; readonly pair: TypeIR }

/**
 * A `Map`, `xs.entries()`, `Object.entries(record)`: `for (const [k, v] of …)` gets a pair. Both platforms name its two
 * halves `key` and `value`, so `pairRead` can write `pair[0]` as `pair.key`.
 */
export function walkedPairs(iterable: ExprIR, ctx: InferenceCtx): WalkedPairs | undefined {
  const called = objectCallOf(iterable, ctx)
  if (called?.method === 'entries' && called.args.length === 1) return entriesOf(called.args[0]!, ctx)
  const own = inferType(iterable, ctx)
  if (own.kind === 'map') return { from: 'map', of: iterable, pair: pairType(own.key, own.value) }
  if (own.kind === 'array' || iterable.kind !== 'call' || iterable.callee.kind !== 'member' || iterable.callee.property !== 'entries' || iterable.args.length > 0) return undefined
  const of = iterable.callee.object
  const t = inferType(of, ctx)
  if (t.kind === 'map') return { from: 'map', of, pair: pairType(t.key, t.value) }

  return t.kind === 'array' ? { from: 'list', of, pair: pairType({ kind: 'number' }, t.element) } : undefined
}

function entriesOf(of: ExprIR, ctx: InferenceCtx): WalkedPairs | undefined {
  const t = inferType(of, ctx)
  if (t.kind === 'map') return t.key.kind === 'string' ? { from: 'record', of, pair: pairType(t.key, t.value) } : undefined
  // Of a field that is not there the web has no entry, and a list of them on a platform has one.
  if (objectFieldsOf(of, ctx)?.some(canBeAbsent) === true) return undefined
  const listed = (method: string): ExprIR => ({ kind: 'call', callee: { kind: 'member', object: madeIdentifier('Object'), property: method }, args: [of] })
  const keys = rewriteObjectKeys(listed('keys'), ctx)
  const values = rewriteObjectValues(listed('values'), ctx)
  const element = values === null ? undefined : inferType(values, ctx)

  return keys === null || values === null || element?.kind !== 'array' ? undefined : { from: 'fields', keys, values, pair: pairType({ kind: 'string' }, element.element) }
}

/** The type of what a loop over `iterable` gets each turn. */
export function walkedItemType(iterable: ExprIR, ctx: InferenceCtx): TypeIR | undefined {
  const pairs = walkedPairs(iterable, ctx)
  if (pairs !== undefined) return pairs.pair
  const t = inferType(iterable, ctx)

  return t.kind === 'array' ? t.element : undefined
}

/** `pair[0]` and `pair[1]` of what `walkedPairs` gives, as the `pair.key` and `pair.value` that both platforms have. */
export function pairRead(e: Extract<ExprIR, { kind: 'index' }>, ctx: InferenceCtx): ExprIR | undefined {
  if (e.index.kind !== 'literal' || (e.index.value !== 0 && e.index.value !== 1)) return undefined
  const t = inferType(e.object, ctx)
  if (t.kind !== 'object' || t.fields.length !== 2 || t.fields[0]!.name !== 'key' || t.fields[1]!.name !== 'value') return undefined

  return { kind: 'member', object: e.object, property: t.fields[e.index.value]!.name }
}

/** Why `xs.entries()` has no form yet: a list, a `Map` and a `Set` have one each, and nothing says which of them `xs` is. */
function entriesOfUnknown(iterable: ExprIR, ctx: InferenceCtx): string | undefined {
  if (iterable.kind !== 'call' || iterable.callee.kind !== 'member' || iterable.callee.property !== 'entries' || iterable.args.length > 0) return undefined
  const of = iterable.callee.object
  if (of.kind !== 'identifier' || inferType(of, ctx).kind !== 'unknown') return undefined

  return (
    `a loop over \`${of.name}.entries()\` has to know what \`${of.name}\` is on iOS and Android, and nothing says so here. ` +
    `Give it its type: \`const ${of.name}: Row[] = …\`, or \`Map<string, Row>\`.`
  )
}

/** Why a loop over `iterable` has nothing to walk over: `Object.keys(x)` of something whose names nobody knows here. */
export function walksNothing(iterable: ExprIR, ctx: InferenceCtx): string | undefined {
  const called = objectCallOf(iterable, ctx)
  if (walkedPairs(iterable, ctx) !== undefined) return undefined
  if (called === undefined) return entriesOfUnknown(iterable, ctx)
  const isShort = called.method === 'values' && called.args.length === 1 && objectFieldsOf(called.args[0]!, ctx)?.some(canBeAbsent) === true
  if (!isShort && (rewriteObjectMapCall(iterable, ctx) ?? rewriteObjectKeys(iterable, ctx) ?? rewriteObjectValues(iterable, ctx)) !== null) return undefined

  return (
    `a loop over \`Object.${called.method}(…)\`, which is also what \`for (… in …)\` walks over, needs a \`Record<string, …>\` or an object of a known type on iOS and Android, ` +
    'and for the values one type for all of them and no field that can be absent. Give the object such a type. For the positions of a list write `for (const [i, x] of list.entries())`.'
  )
}

/**
 * `Object.is(a, b)` as what both platforms have, `null` when `e` is something else. `'numbers'`: two numbers, or values of
 * an unknown type, which could be `0` and `-0`. The web tells them apart, and a whole number has no `-0` on a platform.
 */
export function rewriteObjectIs(e: ExprIR, ctx: InferenceCtx): ExprIR | 'numbers' | null {
  const called = objectCallOf(e, ctx)
  if (called?.method !== 'is' || called.args.length !== 2) return null
  const [left, right] = [called.args[0]!, called.args[1]!]
  const isNaNName = (x: ExprIR): boolean => (x.kind === 'identifier' && x.name === 'NaN') || (x.kind === 'member' && x.property === 'NaN' && x.object.kind === 'identifier' && x.object.name === 'Number')
  if (isNaNName(left) || isNaNName(right)) {
    return { kind: 'call', callee: madeIdentifier('isNaN'), args: [isNaNName(left) ? right : left] }
  }
  const known = (x: ExprIR): boolean => {
    if (x.kind === 'unary' && x.op === '-') return known(x.argument) && x.argument.kind === 'literal'
    if (x.kind === 'literal' && typeof x.value === 'number') return x.value !== 0
    const { kind } = unwrapOptionalType(inferType(x, ctx))

    return kind === 'string' || kind === 'boolean' || kind === 'null' || kind === 'undefined'
  }

  return known(left) || known(right) ? { kind: 'comparison', op: '==', left, right, strict: true } : 'numbers'
}

export const OBJECT_IS_NUMBERS =
  '`Object.is` with two numbers tells `0` from `-0`, and a whole number has no `-0` on iOS and Android. Write `a === b`, and `Number.isNaN(a)` where it can be NaN.'

/** What is said about a default in a pattern whose field can be `null`, which the web keeps and a platform cannot tell from a missing one. */
export function refusedPatternDefault(e: Extract<ExprIR, { kind: 'logical' }>, ctx: InferenceCtx): string | undefined {
  if (e.isPatternDefault !== true) return undefined
  const type = inferType(e.left, ctx)
  if (type.kind !== 'null' && !(type.kind === 'union' && type.branches.some((b) => b.kind === 'null'))) return undefined
  const field = e.left.kind === 'member' ? `\`${e.left.property}\`` : 'an entry of the list'

  return `a default in a pattern is not used for \`null\` on the web, and ${field} can be \`null\`, which is the same as a missing value on iOS and Android. Write \`const a = o.a ?? 1\`, which is used for both.`
}

/** Whether `e` is a read rooted at a plugin declaration's binding (`flow`, `flow.nodes`, `flow()`). */
export function rootedAtExtDecl(e: ExprIR, ctx: InferenceCtx): boolean {
  let root: ExprIR = e
  while (root.kind === 'member' || root.kind === 'call') root = root.kind === 'member' ? root.object : root.callee
  return root.kind === 'identifier' && ctx.extDecls?.has(root.name) === true
}

/** The nils a branch can only be: `undefined` / `null` for the literal, both through a ternary of nils (under parentheses). */
function nilOnlyKinds(e: ExprIR): ReadonlySet<'undefined' | 'null'> | undefined {
  const x = e.kind === 'paren' ? e.inner : e
  if (x.kind === 'paren') return nilOnlyKinds(x)
  if (x.kind === 'literal' && x.value === null) return new Set([x.undefined === true ? 'undefined' : 'null'])
  if (x.kind !== 'ternary') return undefined
  const a = nilOnlyKinds(x.then)
  const b = nilOnlyKinds(x.otherwise)

  return a && b ? new Set([...a, ...b]) : undefined
}

/**
 * A ternary with a nil branch, typed as the union of the other branch's type and that nil (`T | undefined`,
 * `T | null`, both through a nested ternary of nils). Undefined when neither branch is only nil or the other is untyped.
 */
function ternaryWithNil(thenE: ExprIR, t: TypeIR, otherE: ExprIR, o: TypeIR): TypeIR | undefined {
  // A branch typed only nils (a nil-only helper's result, nil-only.ts) counts as its nil literals do.
  const kindsOf = (x: TypeIR): ReadonlySet<'undefined' | 'null'> | undefined => {
    const k = nilOnlyKind(x)
    return k === undefined ? undefined : new Set(k === 'either' ? (['undefined', 'null'] as const) : [k])
  }
  const tn = nilOnlyKinds(thenE) ?? kindsOf(t)
  const on = nilOnlyKinds(otherE) ?? kindsOf(o)
  if ((tn === undefined) === (on === undefined)) return undefined
  const value = tn === undefined ? t : o
  const nils = (tn ?? on)!
  if (value.kind === 'unknown') return undefined
  const branches = value.kind === 'union' ? value.branches : [value]
  const added = [...nils].filter((n) => !branches.some((b) => b.kind === n)).map((n): TypeIR => ({ kind: n }))

  return added.length === 0 ? value : { kind: 'union', branches: [...branches, ...added] }
}
