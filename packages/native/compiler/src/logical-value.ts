/**
 * `a && b` and `a || b` as a value: JavaScript gives one of the two operands, chosen by the truth of the first. Swift and
 * Kotlin join only booleans, so natively the operator is the choice it stands for, `a ? b : a` and `a ? a : b`: its test
 * is the truth of every condition (`truthiness.ts`), and `b` reads the `a` that the test found present
 * (`optional-narrowing.ts`).
 *
 * The value has one native type or none: what is left of `a` when the test fails (`''`, `0`, `undefined`), or when it
 * holds (`string | undefined` is a string), beside the type of `b`. Two booleans stay the operator. Operands of two kinds
 * (`false | string`) are a value of several kinds (`severalKinds`). An object beside a text or a boolean has no native
 * value: the emitters name it (`nonBooleanLogicalWarning`).
 */

import { madeIdentifier } from './binding'
import { hasEmptyCase, inferType, isLiteralOfStruct, namedEnum, narrowedByTruth, narrowedWhen, normalizeNumericAlias, spellsEnumCase, typeIsOptional, unwrapOptionalType, type InferenceCtx } from './infer-type'
import { nilKindsOf, nilLiteralKind, nilOnlyKind } from './nil-only'
import { isNarrowablePath } from './optional-narrowing'
import { unparenExpr } from './render-slots'
import { truthTest } from './truthiness'
import { ANY, isAny, severalKinds, unifyTypes } from './type-unify'
import type { ExprIR, TypeIR } from './types'

type Logical = Extract<ExprIR, { kind: 'logical' }>

export interface LogicalValue {
  /** The choice the operator makes. */
  readonly choice: ExprIR
  readonly type: TypeIR
  /** The first operand, when reading it again is not free: it is evaluated once, and `choice` reads it by `name`. */
  readonly bound?: { readonly name: string; readonly value: ExprIR; readonly type: TypeIR } | undefined
}

/** `(a && b) && c` is `a && (b && c)`, and `(a || b) || c` is `a || (b || c)`: the same value, and each test is of one operand. */
function firstOperandFirst(e: Logical): Logical {
  const left = unparenExpr(e.left)
  if (e.op === '??' || left.kind !== 'logical' || left.op !== e.op) return e

  return firstOperandFirst({ ...e, left: left.left, right: { ...e, left: left.right, right: e.right } })
}

/** The values of `t` that are falsy, by type: a string can be `''` and an object cannot. Undefined for a type nobody knows. */
function falsyPart(t: TypeIR, ctx: InferenceCtx): readonly TypeIR[] | undefined {
  if (isAny(t)) return [t]
  switch (t.kind) {
    case 'unknown':
      return undefined
    case 'union': {
      const parts = t.branches.map((branch) => falsyPart(normalizeNumericAlias(branch), ctx))

      return parts.some((part) => part === undefined) ? undefined : parts.flatMap((part) => part ?? [])
    }
    case 'boolean':
    case 'null':
    case 'number':
    case 'string':
    case 'undefined':
      return [t]
    default:
      return hasEmptyCase(t, ctx.enums) ? [t] : []
  }
}

/** The values of `t` that are truthy, by type. */
function truthyPart(t: TypeIR): readonly TypeIR[] {
  if (isAny(t)) return [ANY]
  if (t.kind === 'union') return t.branches.flatMap(truthyPart)

  return t.kind === 'null' || t.kind === 'undefined' ? [] : [t]
}

/** The truth of a first operand written as a literal: `true && load()`. */
function literalTruth(left: ExprIR): boolean | undefined {
  const x = unparenExpr(left)

  return x.kind === 'literal' ? Boolean(x.value) : undefined
}

/**
 * `(a && b) || c`: what `a` holds when it is falsy never comes out, so it is a choice between `b` and `c`. `a ? b : c` where
 * `b` is truthy whatever it holds (`(n > 1 && 'many') || 'few'`), and `a ? b || c : c` where `c` can be written twice.
 */
function choiceWithout(e: Logical, ctx: InferenceCtx): LogicalValue | undefined {
  const left = unparenExpr(e.left)
  if (e.op !== '||' || left.kind !== 'logical' || left.op !== '&&' || inferType(left, ctx).kind === 'boolean') return undefined
  const both = firstOperandFirst(left)
  const isTruthy = literalTruth(both.right) ?? falsyPart(normalizeNumericAlias(inferType(both.right, narrowedByTruth(both.left, ctx))), ctx)?.length === 0
  if (!isTruthy && unparenExpr(e.right).kind !== 'literal' && !isNarrowablePath(e.right, ctx.propsParamName, ctx)) return undefined
  const choice: ExprIR = { kind: 'ternary', cond: both.left, then: isTruthy ? both.right : { ...e, left: both.right }, otherwise: e.right }
  const type = inferType(choice, ctx)

  return type.kind === 'unknown' && !isAny(type) ? undefined : { choice, type }
}

/** The type of `a && b` or `a || b`, or undefined for two booleans and for operands that no native type holds. */
export function logicalValueType(logical: Logical, ctx: InferenceCtx): TypeIR | undefined {
  const e = firstOperandFirst(logical)
  if (e.op === '??') return undefined
  const decided = literalTruth(e.left)
  if (decided !== undefined) return inferType(decided === (e.op === '&&') ? e.right : e.left, ctx)
  const without = choiceWithout(e, ctx)
  if (without !== undefined) return without.type
  const left = normalizeNumericAlias(inferType(e.left, ctx))
  const nil = nilLiteralKind(unparenExpr(e.right))
  const right: TypeIR = nil === undefined ? normalizeNumericAlias(inferType(e.right, e.op === '&&' ? narrowedByTruth(e.left, ctx) : ctx)) : { kind: nil }
  if (left.kind === 'boolean' && right.kind === 'boolean') return undefined
  const falsy = falsyPart(left, ctx)
  if (falsy === undefined) return undefined
  const kept = e.op === '&&' ? falsy : truthyPart(left)
  if (e.op === '||' && falsy.length === 0) return left
  if (kept.length === 0) return right.kind === 'unknown' ? undefined : right
  const slot = unifyTypes(kept)
  if (slot !== undefined && isWrittenFor(slot, e.right, ctx)) return slot

  const types = [...kept, right]

  return unifyTypes(types) ?? severalKinds(types.map((t) => plainType(t, ctx)))
}

/** `t` by its plain names: a case of a string union is the string it is, and `Double` a number. */
export function plainType(t: TypeIR, ctx: InferenceCtx): TypeIR {
  if (namedEnum(t, ctx.enums) !== undefined) return typeIsOptional(t) ? { kind: 'union', branches: [{ kind: 'string' }, { kind: 'undefined' }] } : { kind: 'string' }

  return t.kind === 'union' ? { kind: 'union', branches: t.branches.map(normalizeNumericAlias) } : normalizeNumericAlias(t)
}

/** The type of a value that is an `a` or a `b` of another kind (`n > 1 ? n : 'few'`), or undefined when one native type holds both. */
export function choiceOfKinds(a: TypeIR, b: TypeIR, ctx: InferenceCtx): TypeIR | undefined {
  const types = [a, b].map((t) => plainType(t, ctx))

  return unifyTypes(types) === undefined ? severalKinds(types) : undefined
}

/** Whether `value` is a literal written for `slot`: a case of its string union, an object of its struct. */
function isWrittenFor(slot: TypeIR, value: ExprIR, ctx: InferenceCtx): boolean {
  const enumName = namedEnum(slot, ctx.enums)

  return enumName === undefined ? isLiteralOfStruct(unwrapOptionalType(slot), value, ctx) : spellsEnumCase(value, enumName, ctx)
}

/** The first operand, where the choice reads it twice. */
const LEFT = 'pyreonLeft'

/** `e` as the choice between its operands, or null when it is no value (see `logicalValueType`) or has no test natively. */
export function logicalValue(logical: Logical, ctx: InferenceCtx): LogicalValue | null {
  const e = firstOperandFirst(logical)
  const type = logicalValueType(e, ctx)
  if (type === undefined) return null
  const without = choiceWithout(e, ctx)
  if (without !== undefined) return without
  const leftType = inferType(e.left, ctx)
  const isBoth = e.op === '&&'
  const isFree = isNarrowablePath(e.left, ctx.propsParamName, ctx)
  const once = { name: LEFT, value: e.left, type: leftType }
  // Never there (`maybe()` that returns only `null` or `undefined`): `&&` gives it, and `||` gives the other operand after it.
  if (nilOnlyKind(leftType) !== undefined) return isBoth ? { choice: e.left, type } : { choice: e.right, type, bound: isFree ? undefined : { ...once, name: '_' } }
  if (!isBoth && falsyPart(leftType, ctx)?.length === 0) return { choice: e.left, type }
  const test = truthTest(e.left, ctx)
  // The first operand decides by itself, and reading it does nothing: a literal, or the name of an object.
  if (test?.kind === 'constant') return { choice: (test.value === test.truthy) === isBoth ? e.right : e.left, type }
  if (test === null) return null
  const read: ExprIR = isFree ? e.left : madeIdentifier(LEFT)
  const choice: ExprIR = isBoth ? { kind: 'ternary', cond: read, then: e.right, otherwise: absentOf(leftType, ctx) ?? read } : { kind: 'ternary', cond: read, then: read, otherwise: e.right }

  return { choice, type, bound: isFree ? undefined : once }
}

/** The one falsy value of a type whose values are all truthy (`Row | undefined`), written out. */
function absentOf(t: TypeIR, ctx: InferenceCtx): ExprIR | undefined {
  const falsy = falsyPart(unwrapOptionalType(t), ctx)
  if (!typeIsOptional(t) || falsy === undefined || falsy.length > 0) return undefined

  return { kind: 'literal', value: null, ...(nilKindsOf(t).undefined ? { undefined: true } : {}) }
}

/**
 * `a && b` or `a || b` where only its truth is read, with each side as a condition of its own: `!!a && !!b`. Null when both
 * are conditions already, or when the truth of one is not known natively.
 */
export function sidesAsConditions(e: ExprIR, ctx: InferenceCtx): ExprIR | null {
  const x = unparenExpr(e)
  if (x.kind !== 'logical' || x.op === '??') return null
  const left = asCondition(x.left, ctx)
  const right = asCondition(x.right, narrowedWhen(x.left, x.op === '&&', ctx))
  if (left === null || right === null || (left === x.left && right === x.right)) return null

  return { ...x, left, right }
}

/** `e` as a condition: itself when it is one, `!!e` when its truth can be tested. */
function asCondition(e: ExprIR, ctx: InferenceCtx): ExprIR | null {
  const x = unparenExpr(e)
  if (x.kind === 'logical' && x.op !== '??') {
    const sides = sidesAsConditions(x, ctx)
    if (sides !== null) return { kind: 'paren', inner: sides }
  }
  if (inferType(e, ctx).kind === 'boolean') return e
  if (truthTest(e, ctx) === null) return null

  return { kind: 'unary', op: '!', argument: { kind: 'unary', op: '!', argument: e } }
}

/**
 * The text of `value` in front of Swift's `as` or behind Kotlin's `to`, which bind closer than a comparison, `&&` and `||`:
 * `"a" to n > 1` is `("a" to n) > 1`.
 */
export function asOperand(text: string, value: ExprIR, ctx: InferenceCtx): string {
  const isCondition = value.kind === 'comparison' || (value.kind === 'logical' && inferType(value, ctx).kind === 'boolean')

  return isCondition ? `(${text})` : text
}
