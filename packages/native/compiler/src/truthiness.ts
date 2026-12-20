/**
 * JavaScript truthiness, one rule for every position that coerces a value to a boolean: `!v`, `!!v`, `Boolean(v)`,
 * and the condition of an `if`, a `while` or a ternary. JS falsy values are `false`, `0`, `NaN`, `''`, `null` and
 * `undefined`; Swift and Kotlin test only a `Bool`, so each emitter spells the test per inferred type through
 * `swiftTruth` / `kotlinTruth` here. Before this, each position had its own table and they disagreed: `!v` on an
 * optional string or boolean tested presence only (`!''` and `!false` gave `false`), `Boolean(v)` on an optional
 * boolean likewise, and no form saw `NaN`.
 */
import type { ExprIR, TypeIR } from './types'
import { inferType, normalizeNumericAlias, typeIsOptional, unwrapOptionalType, type InferenceCtx } from './infer-type'
import { unparenExpr } from './render-slots'

/** How a value's truthiness is tested: by its own value (`int`, `double`, `string`, `boolean`) or by presence. */
export type TruthKind = 'boolean' | 'int' | 'double' | 'string' | 'presence'

export interface TruthTest {
  /** The value tested, with every leading `!` stripped. */
  subject: ExprIR
  /** True when the whole expression is "subject is truthy", false when it is "subject is falsy" (an odd count of `!`). */
  truthy: boolean
  kind: TruthKind
  optional: boolean
}

/**
 * The truthiness test `e` performs, or null when its type is not known well enough to choose one (the caller keeps
 * its own emit). A literal subject is left to the caller.
 */
export function truthTest(e: ExprIR, ctx: InferenceCtx): TruthTest | null {
  let subject = unparenExpr(e)
  let truthy = true
  while (subject.kind === 'unary' && subject.op === '!') {
    truthy = !truthy
    subject = unparenExpr(subject.argument)
  }
  if (subject.kind === 'literal') return null
  const t = inferType(subject, ctx)
  const optional = typeIsOptional(t)
  const kind = truthKindOf(normalizeNumericAlias(optional ? unwrapOptionalType(t) : t), optional)

  return kind === null ? null : { subject, truthy, kind, optional }
}

/** The test for an optional `subject` whose unwrapped type is known (a condition the narrowing pass classified). */
export function optionalTruthTest(subject: ExprIR, truthy: boolean, unwrapped: TypeIR): TruthTest {
  return { subject, truthy, kind: truthKindOf(normalizeNumericAlias(unwrapped), true) ?? 'presence', optional: true }
}

function truthKindOf(t: TypeIR, optional: boolean): TruthKind | null {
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
    case 'double':
      // `pyreonTruthy` (PyreonNumber.swift) reads 0, NaN and nil as falsy, evaluating its argument once.
      return yes ? `pyreonTruthy(${s.raw})` : `!pyreonTruthy(${s.raw})`
    case 'string':
      if (t.optional) return yes ? `${p}?.isEmpty == false` : `${p}?.isEmpty != false`
      return yes ? `!(${s.raw}).isEmpty` : `(${s.raw}).isEmpty`
    case 'presence':
      return yes ? `${p} != nil` : `${p} == nil`
  }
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
    case 'double':
      // `pyreonTruthy` (PyreonNumber.kt) reads 0, NaN and null as falsy.
      if (t.optional && s.stable) return yes ? `${p} != null && pyreonTruthy(${p})` : `${p} == null || !pyreonTruthy(${p})`
      return yes ? `pyreonTruthy(${s.raw})` : `!pyreonTruthy(${s.raw})`
    case 'string':
      return kotlinStringTruth(t, p, s)
    case 'presence':
      return yes ? `${p} != null` : `${p} == null`
  }
}

function kotlinIntTruth(t: TruthTest, p: string, s: { stable: boolean; zero: string }): string {
  const yes = t.truthy
  if (!t.optional) return yes ? `${p} != ${s.zero}` : `${p} == ${s.zero}`
  if (s.stable) return yes ? `${p} != null && ${p}.toDouble() != 0.0` : `${p} == null || ${p}.toDouble() == 0.0`
  // Coalesced first: `x?.toDouble() != 0.0` would read an absent value as truthy.
  return yes ? `(${p}?.toDouble() ?: 0.0) != 0.0` : `(${p}?.toDouble() ?: 0.0) == 0.0`
}

function kotlinStringTruth(t: TruthTest, p: string, s: TruthSubject & { stable: boolean }): string {
  const yes = t.truthy
  if (!t.optional) return yes ? `(${s.raw}).isNotEmpty()` : `(${s.raw}).isEmpty()`
  if (s.stable) return yes ? `${p} != null && ${p}.isNotEmpty()` : `${p} == null || ${p}.isEmpty()`

  return yes ? `${p}?.isNotEmpty() == true` : `${p}?.isNotEmpty() != true`
}
