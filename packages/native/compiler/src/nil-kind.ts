// What a nil IS on the web, read from the TypeScript source: the ONE rule every native lowering that writes or reads a
// nil goes through (the emitters' struct-literal and spread-copy checks here, the schema plugins' input lowering through
// `@pyreon/native-compiler/plugin-api`).
//
// The web keeps two nils apart: `undefined` (also a missing property, `f?: T`) and `null`. Natively a value holds ONE
// nil (`nil` / `null`), and a struct property's nil means what the property's DECLARED type says. So wherever an object
// literal becomes a named struct, the nil each key WRITES has to be the nil the struct's property DECLARES, or the value
// silently changes meaning (a schema parse, the value's JSON and its text read the declared one). `nilKind` is the
// declared side, `writtenNil` the written side, `nilMismatches` the comparison.

import { irSideTable } from './source-location'
import { typesClash } from './type-unify'
import type { ExprIR, StatementIR, StructIR, TypeIR } from './types'

/** `undefined` (also absent), `null`, or `either` (a type with both: natively one nil that cannot say which). */
export type NilKind = 'undefined' | 'null' | 'either'

/**
 * What a nil of type `t` is on the web, or undefined when `t` has no nil. A type that is EXACTLY a nil counts
 * (`v: undefined` writes `undefined`, `v: null` writes `null`), as does a union with one or both.
 */
export function nilKind(t: TypeIR): NilKind | undefined {
  if (t.kind === 'undefined') return 'undefined'
  if (t.kind === 'null') return 'null'
  if (t.kind !== 'union') return undefined
  const undef = t.branches.some((b) => b.kind === 'undefined')
  const nul = t.branches.some((b) => b.kind === 'null')
  if (undef && nul) return 'either'

  return undef ? 'undefined' : nul ? 'null' : undefined
}

const unparen = (e: ExprIR): ExprIR => (e.kind === 'paren' ? unparen(e.inner) : e)

/** The nil a value written in the source makes: a `null` / `undefined` literal's own, else its type's. */
export function writtenNil(v: ExprIR, typeOf: (e: ExprIR) => TypeIR): NilKind | undefined {
  const x = unparen(v)
  if (x.kind !== 'literal' || x.value !== null) return nilKind(typeOf(x))

  return x.undefined === true ? 'undefined' : 'null'
}

const spell = (k: NilKind | undefined): string =>
  k === undefined ? 'no nil' : k === 'either' ? '`null` or `undefined`' : `\`${k}\``

/**
 * The stable code of each warning about a nil the native lowering cannot settle from the source, carried at the end of
 * the warning as `[code: subject]` (`subject`: the value the warning is about, as written, so a reader can tell which
 * operand of a `?:` / `??` / spread it concerns). Tests match these codes, never the prose.
 *
 * - `nil-struct`: an object literal lowered to a declared struct writes a nil the struct declares differently.
 * - `nil-either`: a value or a property typed both `| null` and `| undefined` (its nil is read as an absent key).
 * - `nil-unknown`: a value whose type the compiler does not know (its nil is read as an absent key).
 * - `nil-spread-order`: a spread with an optional property after a part that writes the same key.
 * - `nil-condition`: a conditional holding an object literal whose condition is not a boolean.
 */
export type NilWarningCode = 'nil-struct' | 'nil-either' | 'nil-unknown' | 'nil-spread-order' | 'nil-condition'

/** The trailing `[code: subject]` of a nil warning (see {@link NilWarningCode}). */
export function nilWarningTag(code: NilWarningCode, subject?: string): string {
  return ` [${code}${subject !== undefined && subject !== '' ? `: ${subject}` : ''}]`
}

/**
 * The keys of an object literal whose written nil is not the nil the target struct declares for them, described
 * (`` `tag` (written `undefined`, declared to hold `null`) ``). A key is a mismatch when it writes a nil and the declared
 * property holds a different one or none (none does not compile natively; named so the cause is the source line), or
 * writes `either` into a property that is not typed both. A key the literal OMITS (`omitted`: the struct's other
 * properties) is written `undefined`: a mismatch where the struct declares it to hold `null`. A property typed both
 * (`f?: T | null`) is warned where it is read (a schema parse), not here; a value with no nil, or of unknown type, is
 * not a mismatch.
 */
export function nilMismatches(
  fields: readonly { readonly name: string; readonly value: ExprIR }[],
  declared: (name: string) => TypeIR | undefined,
  typeOf: (e: ExprIR) => TypeIR,
  omitted: readonly string[] = [],
): string[] {
  const written = fields.flatMap((f) => {
    const kind = writtenNil(f.value, typeOf)
    if (kind === undefined) return []
    const declaredType = declared(f.name)
    if (declaredType === undefined) return []
    // `unknown` takes both.
    const holds = declaredType.kind === 'unknown' && declaredType.isAny === true ? 'either' : nilKind(declaredType)
    if (holds === 'either' || holds === kind) return []

    return [`\`${f.name}\` (written ${spell(kind)}, declared to hold ${spell(holds)})`]
  })
  const absent = omitted.flatMap((name) => {
    const declaredType = declared(name)
    return declaredType !== undefined && nilKind(declaredType) === 'null' ? [`\`${name}\` (omitted, so \`undefined\`, declared to hold \`null\`)`] : []
  })

  return [...written, ...absent]
}

/**
 * Of the declared structs with exactly the literal's field names, the one whose properties declare the nil each key
 * WRITES (#5079) and hold each value it writes: `{ id, tag: null }` is a `Q { tag: string | null }`, not a
 * `P { tag?: string }` declared first, whose `tag` would read the `null` as an absent key; `{ id, n: 'y' }` is a
 * `B { n: string }`, not an `A { n: number }` (`typesClash`). Undefined when fewer than two structs have those names (the name index
 * decides) or none holds every written nil (the first is used, and the struct-literal check warns). The emitters'
 * literal construction and the return inference (`inferType`'s object case) pick through this one rule.
 */
export function structHoldingWrittenNils(
  fields: readonly { readonly name: string; readonly value: ExprIR }[],
  structs: readonly StructIR[],
  typeOf: (e: ExprIR) => TypeIR,
): string | undefined {
  const names = fields.map((f) => f.name).sort().join(',')
  const candidates = structs.filter((st) => st.fields.map((f) => f.name).sort().join(',') === names)
  if (candidates.length < 2) return undefined
  const declared = (st: StructIR) => (n: string) => st.fields.find((f) => f.name === n)?.type

  return candidates.find((st) => literalValuesFit(fields, st, typeOf) && nilMismatches(fields, declared(st), typeOf).length === 0)?.name
}

/**
 * Whether no value of a literal plainly contradicts the property it would fill in `struct` (`typesClash`): `{ v: 'x' }`
 * is not a `Row { v: number }`, whatever its field names say. Every struct pick by NAMES (the exact name index, a
 * subset, several candidates) passes through it, in both emitters and in the inference, so two structs of one file
 * with the same field names (a declared one and one lifted from a helper's literal) are told apart by their types.
 */
export function literalValuesFit(
  fields: readonly { readonly name: string; readonly value: ExprIR }[],
  struct: StructIR,
  typeOf: (e: ExprIR) => TypeIR,
): boolean {
  return fields.every((f) => {
    const type = struct.fields.find((p) => p.name === f.name)?.type

    return type === undefined || !typesClash(typeOf(f.value), type)
  })
}

/**
 * An object literal lowered to the named struct `struct` (picked by its field names, or by the position's type) that
 * writes a nil the struct cannot hold: named, never silent. Both emitters call this for every object literal they
 * construct as a DECLARED struct (`emit-swift.ts` / `emit-kotlin.ts`, locked by `native-struct-literal-nil-funnel`); a
 * struct the compiler synthesized takes its types from the literals, so it cannot disagree with them. `where` places
 * the literal (`12:7 in \`load\``); `omitted` are the struct's properties the literal does not write.
 */
export function structLiteralNilWarning(
  struct: string,
  fields: readonly { readonly name: string; readonly value: ExprIR }[],
  declared: (name: string) => TypeIR | undefined,
  typeOf: (e: ExprIR) => TypeIR,
  where: { readonly location?: string | undefined; readonly scope?: string | undefined; readonly omitted?: readonly string[] } = {},
): string | undefined {
  const mismatched = nilMismatches(fields, declared, typeOf, where.omitted)
  if (mismatched.length === 0) return undefined
  const at = [where.location, where.scope !== undefined ? `in \`${where.scope}\`` : undefined].filter((x) => x !== undefined).join(' ')

  return `${at !== '' ? `[${at}] ` : ''}An object literal lowered to the struct \`${struct}\` writes a nil the struct cannot hold: ${mismatched.join(', ')}. A struct property holds ONE native nil, read as its DECLARED type says, so a schema parse of the value, its JSON and its text see the declared nil where the web value holds the written one (and a nil written into a property with none does not compile). Give the literal a type that declares the nil it writes, or write the nil \`${struct}\` declares; a schema parse lowers a literal written in its argument (directly, as a branch of \`?:\` / \`??\`, or spread) with each key's own nil.${nilWarningTag('nil-struct', struct)}`
}

/**
 * An un-annotated `let x = undefined` / `= null` that nothing types (#5077): no optional return annotation returns it
 * and the values later written to it do not all fit one type. Swift's bare `nil` needs a contextual type and Kotlin types
 * `null` as `Nothing?`, so the declaration does not compile; named instead of left to a toolchain error.
 */
export function untypedNilLocalWarning(name: string): string {
  return (
    `The local \`${name}\` is initialised to \`undefined\` / \`null\` with no type annotation, and the values written ` +
    `to it later do not share one type (one could not be typed, one is written inside a callback, or two have different ` +
    `types), so its native declaration has no type (Swift \`var ${name} = nil\` does not ` +
    `compile; Kotlin types it \`Nothing?\`, which accepts no other value). Annotate it: ` +
    `\`let ${name}: string | undefined = undefined\`.`
  )
}

type LetStatement = Extract<StatementIR, { kind: 'let' }>

/**
 * Per `let`: the values later written to it with a plain `=`, resolved by scope (`markReassignedLocalsMutable`). An
 * un-annotated `let u = undefined` has no type of its own, and these are where it comes from (#5077). Kept beside the
 * IR rather than on it: derived facts must not move the module tag (`moduleTag` hashes the IR), which names every
 * synthesized struct. Weak, keyed on one transform's IR, so nothing outlives it.
 */
export const nilLocalWrites = irSideTable(new WeakMap<LetStatement, ExprIR[]>())

/** The `let`s a `return <binding>` of their own function reads, resolved by scope, for the same reason. */
export const nilLocalsReturned = irSideTable(new WeakSet<LetStatement>())
