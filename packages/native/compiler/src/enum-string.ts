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
 * The other direction: a binding is never retyped (`const m: Mode = 'x'` is a String natively, as it always was), so a
 * String reaches an enum-TYPED position (a parameter, prop, struct field, `.set`, a return) and becomes the case there:
 * a case literal directly, any other String by a lookup of its raw value (`enumFromRawValue`).
 */
import { madeIdentifier } from './binding'
import { inferType, isNearerName, isTextOfEnum, namedEnum, spellsEnumCase, typeIsOptional, unwrapOptionalType } from './infer-type'
import type { EnumTyping, InferenceCtx } from './infer-type'
import type { ExprIR, TypeIR } from './types'

/**
 * The case of the enum `enumName` whose raw value is the String `raw.text` (already emitted), for a String written into an
 * enum-typed position. A string that is no member of the union (only reachable through a cast, `x as Mode`) is the
 * union's FIRST member, `first` (its case name), on both targets: there is no third value to give it, and before #4972
 * such a line did not compile at all. `raw.optional`: the String is optional (the lookup maps over it); `raw.wantOptional`:
 * the position accepts an absent value, else an absent one is `first` too.
 */
export function enumFromRawValue(
  target: 'swift' | 'kotlin',
  enumName: string,
  first: string,
  raw: { text: string; optional: boolean; wantOptional: boolean },
): string {
  const { text: rawText, optional: rawOptional, wantOptional } = raw
  if (target === 'swift') {
    const lookup = `${enumName}(rawValue: ${rawOptional ? '$0' : rawText}) ?? ${enumName}.${first}`
    if (!rawOptional) return `(${lookup})`

    return wantOptional ? `(${rawText}).map { ${lookup} }` : `((${rawText}).map { ${lookup} } ?? ${enumName}.${first})`
  }
  const lookup = `{ pyreonRaw -> ${enumName}.entries.firstOrNull { it.rawValue == pyreonRaw } ?: ${enumName}.${first} }`
  if (!rawOptional) return `(${rawText}).let ${lookup}`

  return wantOptional ? `(${rawText})?.let ${lookup}` : `((${rawText})?.let ${lookup} ?: ${enumName}.${first})`
}

/**
 * The string `value` is known to hold at compile time (a string literal, through parens and `as` casts the IR has
 * already dropped, or a module `const` initialised with one) when it is NO member of the union `enumName`. Such a
 * value reaches an enum-typed position only through a cast (`'tiles' as Mode`), and natively becomes the union's
 * first member there (`enumFromRawValue`) while the web keeps the string: the emitters name it
 * (`nonMemberEnumWarning`). Undefined for a member, and for a String not known until run time.
 */
export function knownNonMemberString(value: ExprIR, enumName: string, ctx: InferenceCtx): string | undefined {
  const cases = ctx.enums?.cases.get(enumName)
  if (cases === undefined) return undefined
  if (value.kind === 'paren') return knownNonMemberString(value.inner, enumName, ctx)
  const e = value
  const known =
    e.kind === 'literal' && typeof e.value === 'string'
      ? e.value
      : e.kind === 'identifier' && !isNearerName(e, ctx) && !ctx.signals.has(e.name)
        ? ctx.enums?.constStrings.get(e.name)
        : undefined

  return known !== undefined && !cases.has(known) ? known : undefined
}

/** The warning for `knownNonMemberString`: which union, which value, what each platform does, and the fix. */
export function nonMemberEnumWarning(enumName: string, value: string, cases: Iterable<string>): string {
  const members = [...cases]
  const union = members.map((c) => JSON.stringify(c)).join(' | ')
  const first = JSON.stringify(members[0] ?? '')
  const v = JSON.stringify(value)

  return `${v} is not a member of the union ${enumName} (${union}) but reaches a position typed ${enumName} (through a cast, \`${v} as ${enumName}\`, or a fallback, \`m ?? ${v}\`). Natively ${enumName} is an enum with no case for ${v}, so iOS and Android use its first member ${first} there, while the web keeps ${v}. Add ${v} to ${enumName}, or map it to a member explicitly before it reaches the ${enumName}.`
}

/**
 * The raw value of an enum value that the target spells `emitted`: `.rawValue` on both (Swift's `RawRepresentable`;
 * the property Kotlin's `enum class X(val rawValue: String)` declares, never `.name`, which is the entry's mangled
 * name).
 */
export function enumRawValue(emitted: string, optional: boolean): string {
  const receiver = /^[A-Za-z_$][\w$]*(\.[A-Za-z_$`][\w$`-]*)*$/.test(emitted) ? emitted : `(${emitted})`

  return `${receiver}${optional ? '?.' : '.'}rawValue`
}

/**
 * `e`, a list of unions of texts where a list of Strings is wanted (`const texts: string[] = modes`), or the other way
 * round (`modes: names as Mode[]`), as the list of its elements written for `element`: `modes.map((mode) => mode)`. In a
 * conditional, a `??` and a `||` each side that needs it. Undefined where nothing does. A list literal writes its elements
 * for their place already.
 */
export function listForPlace(e: ExprIR, element: TypeIR, typeOf: (x: ExprIR) => TypeIR, enums: EnumTyping | undefined): ExprIR | undefined {
  const side = (x: ExprIR): ExprIR | undefined => listForPlace(x, element, typeOf, enums)
  if (e.kind === 'paren') {
    const inner = side(e.inner)

    return inner === undefined ? undefined : { ...e, inner }
  }
  if (e.kind === 'ternary') {
    const [then, otherwise] = [side(e.then), side(e.otherwise)]

    return then === undefined && otherwise === undefined ? undefined : { ...e, then: then ?? e.then, otherwise: otherwise ?? e.otherwise }
  }
  if (e.kind === 'logical') {
    const [left, right] = [side(e.left), side(e.right)]

    return left === undefined && right === undefined ? undefined : { ...e, left: left ?? e.left, right: right ?? e.right }
  }
  const type = typeOf(e)
  const list = unwrapOptionalType(type)
  if (e.kind === 'array' || list.kind !== 'array') return undefined
  if (!isTextOfEnum(element, list.element, enums) && !isTextOfEnum(list.element, element, enums)) return undefined

  return {
    kind: 'call',
    callee: { kind: 'member', object: e, property: 'map', ...(typeIsOptional(type) ? { optional: true } : {}) },
    args: [{ kind: 'arrow', params: ['pyreonElement'], paramTypes: [list.element], returnAnnot: element, body: madeIdentifier('pyreonElement') }],
  }
}

/** `e` as the String TypeScript reads it: `String(e)`, which each target lowers to the raw value of an enum. */
export function asStringExpr(e: ExprIR): ExprIR {
  return { kind: 'call', callee: madeIdentifier('String'), args: [e] }
}

/**
 * A member read or call on a value of an enum (`m.length`, `m.toUpperCase()`), rewritten onto `String(receiver)`:
 * TypeScript has no member on a string-literal union but String's, so the receiver is its raw value and the member
 * lowers exactly as it does on any String. Undefined when `e` is not such a member (an optional receiver is left alone, and
 * so is the raw value itself).
 */
export function stringMemberOfEnum(e: ExprIR, enumOf: (x: ExprIR) => string | undefined): ExprIR | undefined {
  const onString = (m: Extract<ExprIR, { kind: 'member' }>): Extract<ExprIR, { kind: 'member' }> | undefined =>
    m.optional !== true && m.property !== 'rawValue' && enumOf(m.object) !== undefined ? { ...m, object: asStringExpr(m.object) } : undefined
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
