/**
 * A union of texts beside a text: `isOpen ? mode : 'none'`, `mode ?? 'none'`, `[mode, 'none']`.
 *
 * On the web both are a string. Natively the union is an enum, so the two have one type only when one of them is written
 * as the other: a text that is a member is its case (`b ? mode : 'grid'` is a `Mode`), and beside any other text the
 * union is its raw value (`b ? mode.rawValue : "none"` is a String).
 */
import { annotatedBindingType, inferType, namedEnum, narrowedWhen, spellsEnumCase, typeIsOptional, unwrapOptionalType, type InferenceCtx } from './infer-type'
import { nilKindsOf, nilOnlyKind, withNils } from './nil-only'
import { coalesceNeverFires, narrowingFor, samePath } from './optional-narrowing'
import { unparenExpr } from './render-slots'
import type { ExprIR, TypeIR } from './types'

/** One side of the choice: what the source says, and its type. */
export interface ChoiceSide {
  readonly value: ExprIR
  readonly type: TypeIR
}

const STRING: TypeIR = { kind: 'string' }

/**
 * The branches of a written union. Beside another type (`Size | number`, `Mode | 'none'`) a union of texts is the string
 * it is: its enum holds nothing but its own cases.
 */
export function besideOthers(branches: readonly TypeIR[], isUnionOfTexts: (name: string) => boolean): readonly TypeIR[] {
  const values = new Set(branches.flatMap((b) => (b.kind === 'null' || b.kind === 'undefined' ? [] : [b.kind === 'typeRef' ? b.name : b.kind])))

  return values.size < 2 ? branches : branches.map((b) => (b.kind === 'typeRef' && b.args.length === 0 && isUnionOfTexts(b.name) ? STRING : b))
}

/** The type of a choice between `a` and `b`, one of them a union of texts and the other a text or another union. Undefined for any other two. */
export function enumOrText(a: ChoiceSide, b: ChoiceSide, ctx: InferenceCtx): TypeIR | undefined {
  const [first, second] = [namedEnum(a.type, ctx.enums), namedEnum(b.type, ctx.enums)]
  const name = first ?? second
  if (name === undefined || first === second) return undefined
  const other = first === undefined ? a : b
  const isText = unwrapOptionalType(other.type).kind === 'string' || (first !== undefined && second !== undefined)
  if (!isText) return undefined
  const own = spellsEnumCase(other.value, name, ctx) ? unwrapOptionalType(first === undefined ? b.type : a.type) : STRING

  return withNils(withNils(own, nilKindsOf(a.type)), nilKindsOf(b.type))
}

/** `value`, a union of texts, as the text it is; one that may be missing stays missing. */
const asText = (value: ExprIR, type: TypeIR): ExprIR => ({ kind: 'member', object: value, property: 'rawValue', ...(typeIsOptional(type) ? { optional: true } : {}) })

/** A side of a choice as the text it is: `value` itself when it is no union of texts. */
const side = (value: ExprIR, type: TypeIR, ctx: InferenceCtx): ExprIR => (namedEnum(type, ctx.enums) === undefined ? value : asText(value, type))

/** `e` with each side that is a union of texts written as its text, when the choice is a String. Undefined when nothing changes. */
export function choiceAsText(e: ExprIR, ctx: InferenceCtx, hidden: ReadonlySet<string>): ExprIR | undefined {
  if (e.kind !== 'ternary' && (e.kind !== 'logical' || e.op !== '??')) return undefined
  if (unwrapOptionalType(inferType(e, ctx)).kind !== 'string') return undefined
  if (e.kind === 'logical') return defaulted(e, ctx, hidden)
  const [then, otherwise] = [side(e.then, branchType(e, true, ctx), ctx), side(e.otherwise, branchType(e, false, ctx), ctx)]

  return then === e.then && otherwise === e.otherwise ? undefined : { ...e, then, otherwise }
}

/** `mode ?? 'grid'`, which is a mode itself, where its text is read: `mode?.rawValue ?? 'grid'`. Undefined for any other value. */
export function defaultedAsText(value: ExprIR, ctx: InferenceCtx, hidden: ReadonlySet<string>): ExprIR | undefined {
  const e = unparenExpr(value)
  if (e.kind !== 'logical' || e.op !== '??') return undefined
  const type = inferType(e, ctx)

  return namedEnum(type, ctx.enums) === undefined || typeIsOptional(type) ? undefined : defaulted(e, ctx, hidden)
}

/** The sides of a `??` as texts. A left side that is never absent is the whole of it. */
function defaulted(e: Extract<ExprIR, { kind: 'logical' }>, ctx: InferenceCtx, hidden: ReadonlySet<string>): ExprIR | undefined {
  const fallback = inferType(e.right, ctx)
  const [left, right] = [side(e.left, inferType(e.left, ctx), ctx), side(e.right, fallback, ctx)]
  if (left === e.left && right === e.right) return undefined
  const sure = typeIsOptional(fallback) ? null : coalesceNeverFires(e.left, ctx, hidden)

  return sure === null ? { ...e, left, right } : side(sure, inferType(sure, ctx), ctx)
}

/** The type of a side of a conditional. What the condition found there is there: `mode() ? mode() : 'none'`. */
function branchType(e: Extract<ExprIR, { kind: 'ternary' }>, holds: boolean, ctx: InferenceCtx): TypeIR {
  const value = holds ? e.then : e.otherwise
  const type = inferType(value, narrowedWhen(e.cond, holds, ctx))
  const tested = narrowingFor(e.cond, ctx, ctx.propsParamName)

  return tested?.presentWhenTrue === holds && samePath(value, tested.subject) ? unwrapOptionalType(type) : type
}

/** What a list of unions of texts and texts holds: modes for `[mode, 'grid']`, Strings for `[mode, 'none']`. Undefined for any other list. */
export function elementOfTexts(elements: readonly ExprIR[], ctx: InferenceCtx): TypeIR | undefined {
  const names = new Set<string>()
  const texts: ExprIR[] = []
  for (const element of elements) {
    const type = elementType(element, ctx)
    const name = namedEnum(type, ctx.enums)
    if (name !== undefined) names.add(name)
    else if (unwrapOptionalType(type).kind === 'string') texts.push(element)
    else if (!isNil(element, type)) return undefined
  }
  const [name, ...others] = names
  if (name === undefined) return undefined

  return others.length === 0 && texts.every((text) => spellsEnumCase(text, name, ctx)) ? { kind: 'typeRef', name, args: [] } : STRING
}

/**
 * The type a list literal is written for where a variable declares a list of a union of texts: Strings, because a
 * variable is never retyped (#4972), unless an element is a value of the union already. Any other declared type as it is.
 */
export function listOfTextsType(declared: TypeIR, value: ExprIR, ctx: InferenceCtx): TypeIR {
  if (declared.kind !== 'array' || namedEnum(declared.element, ctx.enums) === undefined || value.kind !== 'array') return declared

  return elementOfTexts(value.elements, ctx) === undefined ? { kind: 'array', element: annotatedBindingType(declared.element, ctx.enums) } : declared
}

const isNil = (e: ExprIR, type: TypeIR): boolean => nilOnlyKind(type) !== undefined || (e.kind === 'literal' && e.value === null)

function elementType(element: ExprIR, ctx: InferenceCtx): TypeIR {
  if (element.kind !== 'spread') return inferType(element, ctx)
  const list = unwrapOptionalType(inferType(element.argument, ctx))

  return list.kind === 'array' ? list.element : { kind: 'unknown' }
}
