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
import { inferType, mayBeNoMember, namedEnum, typeIsOptional, unwrapOptionalType } from './infer-type'
import type { InferenceCtx } from './infer-type'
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
      : e.kind === 'identifier' && !ctx.locals.has(e.name) && !ctx.signals.has(e.name)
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

const SEARCHES = new Set(['includes', 'indexOf', 'lastIndexOf'])
const TAKES_AN_ELEMENT = new Set([...SEARCHES, 'push', 'unshift', 'fill'])

/** The union whose members the list holds that `callee` is a method of (`modes.push`). */
function unionOfList({ callee }: Extract<ExprIR, { kind: 'call' }>, ctx: InferenceCtx): { element: TypeIR; name: string } | undefined {
  if (callee.kind !== 'member' || !TAKES_AN_ELEMENT.has(callee.property)) return undefined
  const list = unwrapOptionalType(inferType(callee.object, ctx))
  const name = list.kind === 'array' ? namedEnum(list.element, ctx.enums) : undefined

  return list.kind !== 'array' || name === undefined ? undefined : { element: list.element, name }
}

/**
 * The type of `arg` in `modes.includes('a')` or `modes.push(mode)`, where the list holds members of a union: a text that
 * is given to it becomes the member. `undefined` for every other call.
 */
export function elementArgument(e: Extract<ExprIR, { kind: 'call' }>, arg: ExprIR, ctx: InferenceCtx): TypeIR | undefined {
  const union = unionOfList(e, ctx)
  if (union === undefined) return undefined

  return typeIsOptional(inferType(arg, ctx)) ? { kind: 'union', branches: [union.element, { kind: 'null' }] } : union.element
}

/**
 * `modes.includes(name())`, where the text may be no member: it is looked for among the texts of the list,
 * `modes.map((m) => String(m)).includes(name())`. As a member it would be the first one of the union, and be found.
 */
export function searchAmongTexts(e: ExprIR, ctx: InferenceCtx): ExprIR | undefined {
  if (e.kind !== 'call' || e.callee.kind !== 'member' || !SEARCHES.has(e.callee.property) || e.args[0] === undefined) return undefined
  const union = unionOfList(e, ctx)
  if (union === undefined || !mayBeNoMember(e.args[0], union.name, ctx)) return undefined
  const member = 'pyreonMember'
  const text: ExprIR = { kind: 'arrow', params: [member], body: asStringExpr(madeIdentifier(member)) }

  return { ...e, callee: { ...e.callee, object: { kind: 'call', callee: { ...e.callee, property: 'map' }, args: [text] } } }
}

/** `e` as the String TypeScript reads it: `String(e)`, which each target lowers to the raw value of an enum. */
export function asStringExpr(e: ExprIR): ExprIR {
  return { kind: 'call', callee: madeIdentifier('String'), args: [e] }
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
 * `m ?? 'none'` (through parens) with an optional enum `m` and a string-literal fallback, read as a String: TypeScript
 * types it `Mode | 'none'`, a String on the web. Emitted against the enum it spelled a case the enum may not have
 * (`m ?? .none`), which did not compile; read as a String it is `m?.rawValue ?? "none"`. The parts, else undefined.
 */
export function enumWithStringFallback(e: ExprIR, enumOf: (x: ExprIR) => string | undefined): { left: ExprIR; text: string } | undefined {
  if (e.kind === 'paren') return enumWithStringFallback(e.inner, enumOf)
  if (e.kind !== 'logical' || e.op !== '??' || e.right.kind !== 'literal' || typeof e.right.value !== 'string') return undefined

  return enumOf(e.left) === undefined ? undefined : { left: e.left, text: e.right.value }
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
