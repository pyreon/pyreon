/**
 * JavaScript truthiness, one rule for every position that coerces a value to a boolean: `!v`, `!!v`, `Boolean(v)`,
 * and the condition of an `if`, a `while` or a ternary. JS falsy values are `false`, `0`, `NaN`, `''`, `null` and
 * `undefined`; Swift and Kotlin test only a `Bool`, so each emitter spells the test per inferred type through
 * `swiftTruth` / `kotlinTruth` here. Before this, each position had its own table and they disagreed: `!v` on an
 * optional string or boolean tested presence only (`!''` and `!false` gave `false`), `Boolean(v)` on an optional
 * boolean likewise, and no form saw `NaN`.
 */
import { isAny } from './type-unify'
import type { ExprIR, TypeIR } from './types'
import { hasEmptyCase, inferType, isNearerName, namedEnum, normalizeNumericAlias, typeIsOptional, unwrapOptionalType, type InferenceCtx } from './infer-type'
import { isNarrowablePath, type Narrowing } from './optional-narrowing'
import { unparenExpr } from './render-slots'

/**
 * How a value's truthiness is tested: by its own value (`int`, `double`, `string`, `boolean`), by presence, or not at
 * all (`constant`: a literal, folded at compile time). `any`: the value says itself what it is when the program runs.
 * `case`: a string union with the case `''`, tested by its string.
 */
export type TruthKind = 'any' | 'boolean' | 'case' | 'int' | 'double' | 'string' | 'presence' | 'constant'

export interface TruthTest {
  /** The value tested, with every leading `!` stripped. */
  subject: ExprIR
  /** True when the whole expression is "subject is truthy", false when it is "subject is falsy" (an odd count of `!`). */
  truthy: boolean
  kind: TruthKind
  optional: boolean
  /** For `constant`: the subject's own JS truth value. */
  value?: boolean
}

/**
 * The truthiness test `e` performs, or null when its type is not known well enough to choose one (the caller keeps
 * its own emit). A literal subject folds to its JS truth value (`!0` is `true`, `if ('')` never runs).
 */
export function truthTest(e: ExprIR, ctx: InferenceCtx): TruthTest | null {
  let subject = unparenExpr(e)
  let truthy = true
  while (subject.kind === 'unary' && subject.op === '!') {
    truthy = !truthy
    subject = unparenExpr(subject.argument)
  }
  const value = literalTruth(subject, ctx)
  if (value !== undefined) return { subject, truthy, kind: 'constant', optional: false, value }
  const t = inferType(subject, ctx)
  const optional = typeIsOptional(t)
  const kind = hasEmptyCase(t, ctx.enums) ? 'case' : truthKindOf(normalizeNumericAlias(optional ? unwrapOptionalType(t) : t), optional)
  // A present array, map, set, object, function or struct is truthy on the web whatever it holds (`[]`, `{}`), so `!obj`
  // folds to `false`. Only for a name, a property path or a signal read: folding a call would drop its effects.
  if (kind === null && !optional && alwaysTruthy(t, ctx) && isNarrowablePath(subject, ctx.propsParamName, ctx)) {
    return { subject, truthy, kind: 'constant', optional: false, value: true }
  }

  return kind === null ? null : { subject, truthy, kind, optional }
}

const ALWAYS_TRUTHY: ReadonlySet<string> = new Set(['array', 'map', 'set', 'object', 'function'])

/** A collection, an object, a function, a declared struct, or a string union (its empty case is tested before). */
function alwaysTruthy(t: TypeIR, ctx: InferenceCtx): boolean {
  return ALWAYS_TRUTHY.has(t.kind) || (t.kind === 'typeRef' && ctx.structs.has(t.name)) || namedEnum(t, ctx.enums) !== undefined
}

/** The test for an optional whose unwrapped type is known (a condition the narrowing pass classified). */
export function optionalTruthTest({ subject, presentWhenTrue, unwrapped, truth }: Narrowing): TruthTest {
  return { subject, truthy: presentWhenTrue, kind: truth === 'case' ? truth : (truthKindOf(normalizeNumericAlias(unwrapped), true) ?? 'presence'), optional: true }
}

/**
 * The JS truth value of a literal subject, or undefined when it is not one. Falsy: `0`, `-0`, `''`, `null`,
 * `undefined`, `false`, `NaN`, and a template literal with no substitutions whose text is empty.
 */
/** The truth of a signed operand: a number literal or `NaN` / `Infinity` keeps its own; anything else converts first. */
function signedLiteralTruth(a: ExprIR, ctx: InferenceCtx): boolean | undefined {
  const numeric = (a.kind === 'literal' && typeof a.value === 'number') || (a.kind === 'identifier' && (a.name === 'NaN' || a.name === 'Infinity'))

  return numeric ? literalTruth(a, ctx) : undefined
}

function literalTruth(e: ExprIR, ctx: InferenceCtx): boolean | undefined {
  if (e.kind === 'literal') {
    const v = e.value
    if (v === null) return false
    if (typeof v === 'number') return v !== 0 && !Number.isNaN(v)
    if (typeof v === 'string') return v !== ''

    return v
  }
  if (e.kind === 'template' && e.exprs.length === 0) return e.quasis.join('') !== ''
  // `-1`, `+0`, `-Infinity`: a sign keeps a NUMBER's truth. On anything else it converts first (`+'0'` is 0, `-''` is
  // -0, `+[]` is 0), so it is not folded.
  if (e.kind === 'unary' && (e.op === '-' || e.op === '+')) return signedLiteralTruth(unparenExpr(e.argument), ctx)
  // The global names, unless a local shadows them.
  if (e.kind === 'identifier' && !isNearerName(e, ctx)) {
    if (e.name === 'undefined' || e.name === 'NaN') return false
    if (e.name === 'Infinity') return true
  }

  return undefined
}

function truthKindOf(t: TypeIR, optional: boolean): TruthKind | null {
  if (isAny(t)) return 'any'
  if (t.kind === 'boolean') return 'boolean'
  if (t.kind === 'string') return 'string'
  // A native integer is never NaN; a `Double` may be.
  if (t.kind === 'number') return t.float === true ? 'double' : 'int'
  // An array, object or function is truthy whenever it is present (`[]` and `{}` are truthy on the web).
  if (optional) return 'presence'

  return null
}

/**
 * How the subject's text reads in the test. `raw` is its emitted text; `path` says it is a plain path
 * (`isNarrowablePath`), which needs no parentheses before an appended `?.x`, `??` or comparison.
 */
export interface TruthSubject {
  raw: string
  path: boolean
}

/** The Swift condition text (a `Bool`, no outer parentheses) for `t`. */
export function swiftTruth(t: TruthTest, s: TruthSubject): string {
  const p = s.path ? s.raw : `(${s.raw})`
  const yes = t.truthy
  switch (t.kind) {
    case 'boolean':
      if (t.optional) return yes ? `${p} == true` : `${p} != true`
      return yes ? s.raw : `!${p}`
    case 'int':
      if (t.optional) return yes ? `(${p} ?? 0) != 0` : `(${p} ?? 0) == 0`
      return yes ? `${p} != 0` : `${p} == 0`
    case 'any':
    case 'double':
      // `pyreonTruthy` (PyreonNumber.swift) reads 0, NaN and nil as falsy, evaluating its argument once.
      return yes ? `pyreonTruthy(${s.raw})` : `!pyreonTruthy(${s.raw})`
    case 'case':
      return t.optional ? swiftTextTruth(`${p}?.rawValue`, t) : swiftTextTruth(`(${p}.rawValue)`, t)
    case 'string':
      return t.optional ? swiftTextTruth(`${p}?`, t) : swiftTextTruth(`(${s.raw})`, t)
    case 'presence':
      return yes ? `${p} != nil` : `${p} == nil`
    case 'constant':
      return constantTruth(t)
  }
}

/** The test of a `String`. `text` is ready for a `.isEmpty` behind it. */
function swiftTextTruth(text: string, t: TruthTest): string {
  if (t.optional) return t.truthy ? `${text}.isEmpty == false` : `${text}.isEmpty != false`

  return t.truthy ? `!${text}.isEmpty` : `${text}.isEmpty`
}

function constantTruth(t: TruthTest): string {
  return (t.value === true) === t.truthy ? 'true' : 'false'
}

/**
 * The Kotlin condition text for `t`. `stable` marks a subject kotlinc smart-casts (a local, not a signal read), which
 * keeps the explicit `x != null && …` form so the branch can use it as non-null; `zero` is the integer zero literal of
 * its type (`0L`, `0`).
 */
export function kotlinTruth(t: TruthTest, s: TruthSubject & { stable: boolean; zero: string }): string {
  const p = s.path ? s.raw : `(${s.raw})`
  const yes = t.truthy
  switch (t.kind) {
    case 'boolean':
      if (t.optional) return yes ? `${p} == true` : `${p} != true`
      return yes ? s.raw : `!${p}`
    case 'int':
      return kotlinIntTruth(t, p, s)
    case 'any':
    case 'double':
      // `pyreonTruthy` (PyreonNumber.kt) reads 0, NaN and null as falsy.
      if (t.kind === 'double' && t.optional && s.stable) return yes ? `${p} != null && pyreonTruthy(${p})` : `${p} == null || !pyreonTruthy(${p})`
      return yes ? `pyreonTruthy(${s.raw})` : `!pyreonTruthy(${s.raw})`
    case 'case':
      return kotlinCaseTruth(t, p, s.stable)
    case 'string':
      return kotlinStringTruth(t, p, s)
    case 'presence':
      return yes ? `${p} != null` : `${p} == null`
    case 'constant':
      return constantTruth(t)
  }
}

function kotlinIntTruth(t: TruthTest, p: string, s: { stable: boolean; zero: string }): string {
  const yes = t.truthy
  if (!t.optional) return yes ? `${p} != ${s.zero}` : `${p} == ${s.zero}`
  if (s.stable) return yes ? `${p} != null && ${p}.toDouble() != 0.0` : `${p} == null || ${p}.toDouble() == 0.0`
  // Coalesced first: `x?.toDouble() != 0.0` would read an absent value as truthy.
  return yes ? `(${p}?.toDouble() ?: 0.0) != 0.0` : `(${p}?.toDouble() ?: 0.0) == 0.0`
}

function kotlinCaseTruth(t: TruthTest, p: string, stable: boolean): string {
  const yes = t.truthy
  if (!t.optional) return yes ? `(${p}.rawValue).isNotEmpty()` : `(${p}.rawValue).isEmpty()`
  if (stable) return yes ? `${p} != null && ${p}.rawValue.isNotEmpty()` : `${p} == null || ${p}.rawValue.isEmpty()`

  return yes ? `${p}?.rawValue?.isNotEmpty() == true` : `${p}?.rawValue?.isNotEmpty() != true`
}

function kotlinStringTruth(t: TruthTest, p: string, s: TruthSubject & { stable: boolean }): string {
  const yes = t.truthy
  if (!t.optional) return yes ? `(${s.raw}).isNotEmpty()` : `(${s.raw}).isEmpty()`
  if (s.stable) return yes ? `${p} != null && ${p}.isNotEmpty()` : `${p} == null || ${p}.isEmpty()`

  return yes ? `${p}?.isNotEmpty() == true` : `${p}?.isNotEmpty() != true`
}
