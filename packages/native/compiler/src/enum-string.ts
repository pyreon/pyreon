/**
 * The boundary between a string-literal union and a String (#4972).
 *
 * `type Mode = 'list-view' | 'grid'` is a native enum on both targets (`enum Mode: String` / `enum class Mode`), but
 * on the web a `Mode` value IS the string. So every use TypeScript makes of it as a string (concatenation, a template,
 * a text child, a `string` parameter or prop, a String method, a comparison with a string, a map key) reads the
 * ORIGINAL string: its raw value. Emitting the case there either fails to compile (`"mode: " + m`, `send(m)`,
 * `m.uppercased()` on Swift; `send(m)`, `m.uppercase()` on Kotlin) or, worse, compiles and shows the case NAME
 * (`"\(m)"` prints `listView` on iOS). Each emitter applies this one rule at its String positions, whatever made the
 * value an enum: a signal, a parameter, a prop, an annotated const, a cast, a computed.
 *
 * The other direction, a String computed at runtime reaching an enum position, has no conversion yet (it would be a
 * failable lookup, `Mode(rawValue:)` / `entries.find`, with a defined fallback): it is named, never emitted silently.
 */
import { inferType, namedEnum, spellsEnumCase, unwrapOptionalType } from './infer-type'
import type { InferenceCtx } from './infer-type'
import type { ExprIR, TypeIR } from './types'

/**
 * The raw value of an enum value that the target spells `emitted`: `.rawValue` on both (Swift's `RawRepresentable`;
 * the property Kotlin's `enum class X(val rawValue: String)` declares, never `.name`, which is the entry's mangled
 * name).
 */
export function enumRawValue(emitted: string, optional: boolean): string {
  const receiver = /^[A-Za-z_$][\w$]*(\.[A-Za-z_$`][\w$`-]*)*$/.test(emitted) ? emitted : `(${emitted})`

  return `${receiver}${optional ? '?.' : '.'}rawValue`
}

/** `e` as the String TypeScript reads it: `String(e)`, which each target lowers to the raw value of an enum. */
export function asStringExpr(e: ExprIR): ExprIR {
  return { kind: 'call', callee: { kind: 'identifier', name: 'String' }, args: [e] }
}

/**
 * A conditional read as a String whose branches mix an enum and a String (`s === '' ? 'none' : s`): each enum branch
 * as `String(branch)`, its raw value, so both branches are Strings natively as they are on the web. Undefined when no
 * branch (through parens and nested conditionals) is an enum.
 */
export function enumBranchesAsString(e: ExprIR, enumOf: (x: ExprIR) => string | undefined): ExprIR | undefined {
  const branch = (b: ExprIR): ExprIR | undefined => (enumOf(b) !== undefined ? asStringExpr(b) : enumBranchesAsString(b, enumOf))
  if (e.kind === 'paren') {
    const inner = enumBranchesAsString(e.inner, enumOf)
    return inner === undefined ? undefined : { ...e, inner }
  }
  if (e.kind !== 'ternary') return undefined
  const then = branch(e.then)
  const otherwise = branch(e.otherwise)

  return then === undefined && otherwise === undefined ? undefined : { ...e, then: then ?? e.then, otherwise: otherwise ?? e.otherwise }
}

/**
 * A member read or call on a value of an enum (`m.length`, `m.toUpperCase()`), rewritten onto `String(receiver)`:
 * TypeScript has no member on a string-literal union but String's, so the receiver is its raw value and the member
 * lowers exactly as it does on any String. Undefined when `e` is not such a member (an optional receiver is left alone).
 */
export function stringMemberOfEnum(e: ExprIR, enumOf: (x: ExprIR) => string | undefined): ExprIR | undefined {
  const onString = (m: Extract<ExprIR, { kind: 'member' }>): Extract<ExprIR, { kind: 'member' }> | undefined =>
    m.optional !== true && enumOf(m.object) !== undefined ? { ...m, object: asStringExpr(m.object) } : undefined
  if (e.kind === 'member') return onString(e)
  if (e.kind !== 'call' || e.callee.kind !== 'member') return undefined
  const callee = onString(e.callee)

  return callee === undefined ? undefined : { ...e, callee }
}

/**
 * Whether `x` names a signal or computed itself (`s` in `s.set(v)`), not a read of it: its members are the signal's
 * API, never String members, though its inferred type is its value's.
 */
export function isSignalRef(x: ExprIR, ctx: InferenceCtx, signalNames: ReadonlySet<string>): boolean {
  return x.kind === 'identifier' && (signalNames.has(x.name) || ctx.signals.has(x.name) || ctx.computeds.has(x.name))
}

/** Whether `e` indexes a map keyed by String (`Record<string, T>`), where an enum key reads as its raw value. */
export function isStringKeyedIndex(e: Extract<ExprIR, { kind: 'index' }>, ctx: InferenceCtx): boolean {
  const t = unwrapOptionalType(inferType(e.object, ctx))

  return t.kind === 'map' && unwrapOptionalType(t.key).kind === 'string'
}

/**
 * The warning for a runtime String reaching a position typed by the enum `expected` names, or undefined when the
 * value is fine there (a literal spelling a case, a value already of the enum, anything not a String).
 */
export function runtimeStringIntoEnumWarning(
  expected: TypeIR | undefined,
  value: ExprIR,
  where: string,
  ctx: InferenceCtx,
): string | undefined {
  const name = namedEnum(expected, ctx.enums)
  if (name === undefined) return undefined
  const t = inferType(value, ctx)
  if (t.kind !== 'string' || spellsEnumCase(value, name, ctx)) return undefined
  const cases = [...(ctx.enums?.cases.get(name) ?? [])].map((c) => `'${c}'`).join(' | ')

  return `A string computed at runtime reaches ${where}, typed \`${name}\`: the string-literal union \`${name}\` is a native enum on iOS and Android, and a runtime String is not converted to it (a failable lookup is not lowered yet), so swiftc / kotlinc reject this line. Pass one of its literals (${cases}), or a value already typed \`${name}\`.`
}
