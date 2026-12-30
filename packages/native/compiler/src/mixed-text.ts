/**
 * The text of a value that is one of two kinds: `` `${age ?? '-'}` ``, `String(isOpen && 'open')`, `<Text>{count() && 'new'}</Text>`.
 *
 * Neither Swift nor Kotlin has a value that is a number or a string. Where only its text is asked for, none is needed:
 * each operand becomes text on its own (`age == null ? '-' : String(age)`), and the choice is between two strings. As a
 * child of JSX a boolean, `null` and `undefined` are no text.
 */

import { madeIdentifier } from './binding'
import { inferType, namedEnum, narrowedByTruth, normalizeNumericAlias, typeIsOptional, unwrapOptionalType, type InferenceCtx } from './infer-type'
import { logicalValueType, type LogicalValue } from './logical-value'
import { isNarrowablePath } from './optional-narrowing'
import { unparenExpr } from './render-slots'
import { truthTest } from './truthiness'
import { unifyTypes } from './type-unify'
import type { ExprIR, TypeIR } from './types'

/** Where the text goes: into a string, or to the screen as a child of an element. */
type Place = 'string' | 'child'

const STRING: TypeIR = { kind: 'string' }
const text = (value: string): ExprIR => ({ kind: 'literal', value })
const stringOf = (e: ExprIR): ExprIR => ({ kind: 'call', callee: madeIdentifier('String'), args: [e] })
const isPresent = (e: ExprIR): ExprIR => ({ kind: 'comparison', op: '!=', left: e, right: { kind: 'literal', value: null } })
/** Whether `e` can stand twice in the output. */
const canReadTwice = (e: ExprIR, ctx: InferenceCtx): boolean => isNarrowablePath(e, ctx.propsParamName, ctx)
const inParens = (inner: ExprIR): ExprIR => ({ kind: 'paren', inner })

const SCALARS: ReadonlySet<string> = new Set(['boolean', 'null', 'number', 'string', 'undefined'])
const isScalar = (t: TypeIR): boolean => (t.kind === 'union' ? t.branches.every((b) => isScalar(normalizeNumericAlias(b))) : SCALARS.has(t.kind))

/** The type of `e` as far as its text is concerned: a case of a string union is a string. */
function typeOf(e: ExprIR, ctx: InferenceCtx): TypeIR {
  const type = normalizeNumericAlias(inferType(e, ctx))
  if (namedEnum(type, ctx.enums) === undefined) return type

  return typeIsOptional(type) ? { kind: 'union', branches: [STRING, { kind: 'undefined' }] } : STRING
}

/** Whether `e` gives a boolean, a number or a string by a choice, so that no native type holds its value. */
function isMixed(written: ExprIR, ctx: InferenceCtx): boolean {
  const e = unparenExpr(written)
  if (e.kind !== 'ternary' && e.kind !== 'logical') return false
  if (e.kind === 'logical' && logicalValueType(e, ctx) !== undefined) return false
  const test = e.kind === 'ternary' ? e.cond : e.left
  const inRight = e.kind === 'logical' && e.op !== '&&' ? ctx : narrowedByTruth(test, ctx)
  const [a, b, inA, inB] = e.kind === 'ternary' ? [e.then, e.otherwise, inRight, ctx] : [e.left, e.right, ctx, inRight]
  if (isMixed(a, inA) || isMixed(b, inB)) return true
  const type = typeOf(a, inA)
  const kept = e.kind === 'logical' && e.op === '??' ? unwrapOptionalType(type) : type
  const other = typeOf(b, inB)

  return isScalar(kept) && isScalar(other) && unifyTypes([kept, other]) === undefined
}

/** `e` as the text it gives at `place`, or null when that cannot be written. */
function textOf(e: ExprIR, ctx: InferenceCtx, place: Place): ExprIR | null {
  if (isMixed(e, ctx)) {
    const inner = mixedText(e, ctx, place)

    return inner === null || inner.bound !== undefined ? null : inParens(inner.choice)
  }
  const type = typeOf(e, ctx)
  if (place === 'string' || type.kind === 'number' || type.kind === 'string') return type.kind === 'string' && inferType(e, ctx).kind === 'string' ? e : stringOf(e)
  if (type.kind !== 'union') return text('')
  const present = unwrapOptionalType(type)
  if (present.kind === 'string') return inParens({ kind: 'logical', op: '??', left: e, right: text('') })
  if (present.kind !== 'number') return text('')

  return canReadTwice(e, ctx) ? inParens({ kind: 'ternary', cond: isPresent(e), then: stringOf(e), otherwise: text('') }) : null
}

/** The text of `written` at `place` as a choice between two texts, or null when its value has one native type. */
export function mixedText(written: ExprIR, ctx: InferenceCtx, place: Place): LogicalValue | null {
  if (!isMixed(written, ctx)) return null
  const e = unparenExpr(written)
  if (e.kind === 'ternary') return choiceOf(e.cond, textOf(e.then, narrowedByTruth(e.cond, ctx), place), textOf(e.otherwise, ctx, place))
  if (e.kind !== 'logical' || isMixed(e.left, ctx)) return null
  const left = typeOf(e.left, ctx)
  // A boolean is its own answer, so it is not read again.
  const known = left.kind === 'boolean' ? text(place === 'child' ? '' : String(e.op === '||')) : undefined
  const isFree = known !== undefined || canReadTwice(e.left, ctx)
  const read: ExprIR = isFree ? e.left : madeIdentifier('__value')
  const bound = isFree ? undefined : { name: '__value', value: e.left, type: left }
  const inner = isFree ? ctx : { ...ctx, locals: new Map(ctx.locals).set('__value', left) }
  if (e.op === '??') return choiceOf(isPresent(read), textOf(read, { ...inner, locals: withPresent(read, left, inner) }, place), textOf(e.right, ctx, place), bound)
  if (known === undefined && truthTest(read, inner) === null) return null
  const kept = known ?? textOf(read, inner, place)
  if (e.op === '||') return choiceOf(read, kept, textOf(e.right, ctx, place), bound)

  return choiceOf(read, textOf(e.right, narrowedByTruth(e.left, ctx), place), kept, bound)
}

const choiceOf = (cond: ExprIR, then: ExprIR | null, otherwise: ExprIR | null, bound?: LogicalValue['bound']): LogicalValue | null =>
  then === null || otherwise === null ? null : { choice: { kind: 'ternary', cond, then, otherwise }, type: STRING, bound }

/** The locals where `read` of type `type` is there. */
function withPresent(read: ExprIR, type: TypeIR, ctx: InferenceCtx): Map<string, TypeIR> {
  return read.kind === 'identifier' && ctx.locals.has(read.name) ? new Map(ctx.locals).set(read.name, unwrapOptionalType(type)) : ctx.locals
}
