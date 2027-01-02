/**
 * A choice between two kinds: `` `${age ?? '-'}` ``, `String(isOpen && 'open')`, `<Text>{count() && 'new'}</Text>`.
 *
 * Neither Swift nor Kotlin has a type for a number or a string. Where only the text is asked for, none is needed: each
 * operand becomes text on its own (`age == null ? '-' : String(age)`), and the choice is between two strings. As a child
 * of JSX a boolean, `null` and `undefined` are no text. Everywhere else the value is of any type (`Any?`), and becomes
 * text when the program runs.
 */

import { madeIdentifier } from './binding'
import { isUntypedEmptyArray } from './expr-utils'
import { inferType, namedEnum, narrowedByTruth, normalizeNumericAlias, typeIsOptional, unwrapOptionalType, type InferenceCtx } from './infer-type'
import { logicalValueType, plainType, type LogicalValue } from './logical-value'
import { isNarrowablePath } from './optional-narrowing'
import { unparenExpr } from './render-slots'
import { truthTest } from './truthiness'
import { ANY, isAny, unifyTypes } from './type-unify'
import type { ExprIR, TypeIR } from './types'

/** Where the value goes: into a string, to the screen as a child of an element, or where a value of any type is held. */
export type MixedPlace = 'string' | 'child' | 'value'

const STRING: TypeIR = { kind: 'string' }
const literal = (value: string | boolean): ExprIR => ({ kind: 'literal', value })
const stringOf = (e: ExprIR): ExprIR => ({ kind: 'call', callee: madeIdentifier('String'), args: [e] })
const isPresent = (e: ExprIR): ExprIR => ({ kind: 'comparison', op: '!=', left: e, right: { kind: 'literal', value: null } })
/** Whether `e` can stand twice in the output. */
const canReadTwice = (e: ExprIR, ctx: InferenceCtx): boolean => isNarrowablePath(e, ctx.propsParamName, ctx)
const inParens = (inner: ExprIR): ExprIR => ({ kind: 'paren', inner })

const SCALARS: ReadonlySet<string> = new Set(['boolean', 'null', 'number', 'string', 'undefined'])
const isScalar = (t: TypeIR): boolean => !isAny(t) && (t.kind === 'union' ? t.branches.every(isScalar) : SCALARS.has(t.kind))

/** The type of `e` as far as its text is concerned: a case of a string union is a string. */
const typeOf = (e: ExprIR, ctx: InferenceCtx): TypeIR => plainType(inferType(e, ctx), ctx)

/** Whether `e` chooses between a boolean, a number and a string, so that its value has no kind of its own. */
export function isMixed(written: ExprIR, ctx: InferenceCtx): boolean {
  const e = unparenExpr(written)
  if (e.kind !== 'ternary' && e.kind !== 'logical') return false
  const joined = e.kind === 'logical' ? logicalValueType(e, ctx) : undefined
  if (joined !== undefined && !isAny(joined)) return false
  const test = e.kind === 'ternary' ? e.cond : e.left
  const inRight = e.kind === 'logical' && e.op !== '&&' ? ctx : narrowedByTruth(test, ctx)
  const [a, b, inA, inB] = e.kind === 'ternary' ? [e.then, e.otherwise, inRight, ctx] : [e.left, e.right, ctx, inRight]
  if (isMixed(a, inA) || isMixed(b, inB)) return true
  const type = typeOf(a, inA)
  if (e.kind === 'logical' && e.op === '??' && !typeIsOptional(type)) return false
  const kept = e.kind === 'logical' && e.op === '??' ? unwrapOptionalType(type) : type
  const other = typeOf(b, inB)

  return isScalar(kept) && isScalar(other) && unifyTypes([kept, other]) === undefined
}

/** `e` as what it gives at `place`, or null when that cannot be written. */
function partOf(e: ExprIR, ctx: InferenceCtx, place: MixedPlace): ExprIR | null {
  if (isMixed(e, ctx)) {
    const inner = mixedValue(e, ctx, place)

    return inner === null || inner.bound !== undefined ? null : inParens(inner.choice)
  }
  if (place === 'value') return e
  const type = typeOf(e, ctx)
  if (place === 'string' || type.kind === 'number' || type.kind === 'string') return type.kind === 'string' && inferType(e, ctx).kind === 'string' ? e : stringOf(e)
  if (type.kind !== 'union') return literal('')
  const present = unwrapOptionalType(type)
  if (present.kind === 'string') return inParens({ kind: 'logical', op: '??', left: e, right: literal('') })
  if (present.kind !== 'number') return literal('')

  return canReadTwice(e, ctx) ? inParens({ kind: 'ternary', cond: isPresent(e), then: stringOf(e), otherwise: literal('') }) : null
}

/** `written` at `place` as a choice between two texts (between two values), or null when its value has one native type. */
export function mixedValue(written: ExprIR, ctx: InferenceCtx, place: MixedPlace): LogicalValue | null {
  if (!isMixed(written, ctx)) return null
  const choiceOf = place === 'value' ? choice.bind(null, ANY) : choice.bind(null, STRING)
  const e = unparenExpr(written)
  if (e.kind === 'ternary') return choiceOf(e.cond, partOf(e.then, narrowedByTruth(e.cond, ctx), place), partOf(e.otherwise, ctx, place))
  if (e.kind !== 'logical' || isMixed(e.left, ctx)) return null
  const left = typeOf(e.left, ctx)
  // A boolean is its own answer, so it is not read again.
  const isTrue = e.op === '||'
  const known = left.kind !== 'boolean' ? undefined : place === 'value' ? literal(isTrue) : literal(place === 'child' ? '' : String(isTrue))
  const isFree = known !== undefined || canReadTwice(e.left, ctx)
  const read: ExprIR = isFree ? e.left : madeIdentifier('pyreonValue')
  const bound = isFree ? undefined : { name: 'pyreonValue', value: e.left, type: left }
  const inner = isFree ? ctx : { ...ctx, locals: new Map(ctx.locals).set('pyreonValue', left) }
  if (e.op === '??') return choiceOf(isPresent(read), partOf(read, { ...inner, locals: withPresent(read, left, inner) }, place), partOf(e.right, ctx, place), bound)
  if (known === undefined && truthTest(read, inner) === null) return null
  const kept = known ?? partOf(read, inner, place)
  if (e.op === '||') return choiceOf(read, kept, partOf(e.right, ctx, place), bound)

  return choiceOf(read, partOf(e.right, narrowedByTruth(e.left, ctx), place), kept, bound)
}

const choice = (type: TypeIR, cond: ExprIR, then: ExprIR | null, otherwise: ExprIR | null, bound?: LogicalValue['bound']): LogicalValue | null =>
  then === null || otherwise === null ? null : { choice: { kind: 'ternary', cond, then, otherwise }, type, bound }

/**
 * The type of a list whose elements have no common native type (`[n, 'x', true]`, `[on && 'a', 'b']`): it holds any value,
 * and so does an element that is itself such a list. A list with an element that nobody can type stays unknown.
 */
export function listOfSeveralKinds(elements: readonly ExprIR[], ctx: InferenceCtx): TypeIR {
  const isPlain = (t: TypeIR): boolean => {
    if (t.kind === 'array') return isPlain(t.element)

    return t.kind === 'union' ? t.branches.every((b) => isPlain(normalizeNumericAlias(b))) : SCALARS.has(t.kind) || isAny(t) || namedEnum(t, ctx.enums) !== undefined
  }
  const isKnown = elements.every((e) => {
    if (e.kind === 'literal' || isUntypedEmptyArray(e)) return true
    if (e.kind !== 'spread') return isMixed(e, ctx) || isPlain(normalizeNumericAlias(inferType(e, ctx)))
    const list = inferType(e.argument, ctx)

    return list.kind === 'array' && isPlain(normalizeNumericAlias(list.element))
  })

  return isKnown ? { kind: 'array', element: ANY } : { kind: 'unknown' }
}

/** The locals where `read` of type `type` is there. */
function withPresent(read: ExprIR, type: TypeIR, ctx: InferenceCtx): Map<string, TypeIR> {
  return read.kind === 'identifier' && ctx.locals.has(read.name) ? new Map(ctx.locals).set(read.name, unwrapOptionalType(type)) : ctx.locals
}
