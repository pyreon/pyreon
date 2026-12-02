// The names a lowered schema SYNTHESIZES: the types of a nested object, an array item, a map value and a union case,
// and the member and local names its struct and `parse()` declare for each key. And the schema a shape with no
// lowered field becomes. Every name is built from an object key, which is spec-controlled when lathe wrote the
// schema, so each is reduced to an identifier, kept to a length every toolchain can write to disk, and made unique
// where it is declared: a type across the whole module, a member or local within its struct.

import {
  kotlinMember,
  localBase,
  swiftIdent,
  type ModuleParseContext,
} from '@pyreon/native-compiler/plugin-api'
import type { ZodSchemaDefnIR } from './ir'

/**
 * Gap 4 v3.2 — capitalize the first character of an identifier.
 * Used to synthesize aux schema names: `userSchema` + `address` →
 * `userSchema_Address`.
 */
function capitalizeFirst(s: string): string {
  if (s.length === 0) return s
  return s[0]!.toUpperCase() + s.slice(1)
}

/**
 * Names a nested type may not take: the members every emitted schema type already declares in the same scope (a
 * Kotlin sealed class's `companion object` is the class `Companion`).
 */
const SYNTHESIZED_TYPE_RESERVED: ReadonlySet<string> = new Set(['Companion'])

/**
 * One segment of a SYNTHESIZED type name, built from an object key. The key is spec-controlled (an OpenAPI property
 * name reaches here through lathe: `x-rate-limit`, `2fa`, or anything at all), and it lands in a Swift struct / Kotlin
 * class name, a `let` / `val` binding and every reference to them — so it is reduced to ASCII letters, digits and `_`
 * (hyphens camelCased, as for a field). Everything else about the name is the caller's: it is always prefixed by its
 * parent's name, so it never starts with a digit and is never a reserved word.
 */
export function typeNameSegment(key: string): string {
  return capitalizeFirst(localBase(key)) || '_'
}

/**
 * The longest name a synthesized TYPE may have. Kotlin compiles every class to `<Name>.class` (a nested one to
 * `<Outer>$<Name>.class`, a companion to `<Name>$Companion.class`), and a file name over 255 bytes cannot be written:
 * a 260-character key made `kotlinc` fail with "error while writing … .class". The emitted type is
 * `PyreonZodSchema_<name>`, so a name of at most 96 characters leaves room for every suffix.
 */
export const MAX_SYNTHESIZED_NAME = 96

/** FNV-1a over UTF-16 units, as 8 hex digits: a deterministic, dependency-free digest for a shortened name. */
function digest(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }

  return h.toString(16).padStart(8, '0')
}

/**
 * `name`, or — when it is longer than `max` — its first characters and a digest of the WHOLE name
 * (`Thing_Kkkk…_1a2b3c4d`). Deterministic, and two long names that share a prefix still differ.
 */
export function capName(name: string, max = MAX_SYNTHESIZED_NAME): string {
  return name.length <= max ? name : `${name.slice(0, max - 9)}_${digest(name)}`
}

/**
 * The type names this module's schemas have synthesized so far. Per FILE (`fileState`), and shared by every plugin
 * that lowers schemas (`@pyreon/validate` reuses this walker), because the types are declared at module scope: a
 * nested `A` + `b` → `A_B` beside a top-level schema `A_B` was "ambiguous use of 'PyreonZodSchema_A_B'".
 */
const SYNTHESIZED_TYPES_KEY = 'pyreon-validation:synthesized-types'

/**
 * `candidate`, or `candidate_2`, `candidate_3`, … — the first one nothing in this MODULE took: no type an earlier
 * schema synthesized (`ctx` given) or `taken` holds, and no module-scope binding (a schema's own name, or a
 * hand-written `const Thing_A_Value`, which the synthesized `let Thing_A_Value` would redeclare). Two keys that
 * reduce to one segment (`x-m` / `xM` / `x_m`), or a key that spells another synthesized name (`a` + `_Item` versus
 * a key `a_Item`), would otherwise declare one type twice. A long name is shortened first (`capName`).
 * Deterministic: names are taken in walk order.
 */
export function uniqueTypeName(candidate: string, taken: Set<string>, ctx?: ModuleParseContext): string {
  const moduleTaken = ctx?.fileState(SYNTHESIZED_TYPES_KEY, () => new Set<string>())
  const base = capName(candidate)
  const isTaken = (n: string): boolean =>
    taken.has(n) || SYNTHESIZED_TYPE_RESERVED.has(n) || moduleTaken?.has(n) === true || ctx?.binding(n) !== undefined
  let name = base
  for (let i = 2; isTaken(name); i++) name = `${base}_${i}`
  taken.add(name)
  moduleTaken?.add(name)

  return name
}

/**
 * The name of a schema the plugin synthesizes with no binding of its own (an inline `s.object({…}).safeParse(x)`,
 * `zodSchema(z.object({…})).parse(x)`): `candidate` unless the module already has that name.
 */
export function synthesizedSchemaName(candidate: string, ctx: ModuleParseContext): string {
  return uniqueTypeName(candidate, new Set(), ctx)
}

/** The name of the type synthesized for `key` of `parent` (`Thing` + `x-m` + `_Value` → `Thing_XM_Value`). */
export function auxTypeName(
  parent: string,
  key: string,
  suffix: string,
  taken: Set<string>,
  ctx?: ModuleParseContext,
): string {
  return uniqueTypeName(`${parent}_${typeNameSegment(key)}${suffix}`, taken, ctx)
}

/**
 * A discriminated-union case: a Swift enum case and a Kotlin nested class. Identifier-safe, not starting with a
 * digit, not all underscores (`_` is no Swift case name, and Kotlin reserves `_` / `__`, so an empty or all-symbol
 * literal is `Variant`), unique among the variants (`a-b` and `a_b` are two literals but one sanitised name), and
 * no longer than a nested class file name allows (`capName`).
 */
export function variantCaseName(literal: string, caseNames: Set<string>): string {
  // A literal with no ASCII letter or digit (`''`, `-`, `é`) names nothing: `Variant`.
  const segment = /[A-Za-z0-9]/.test(literal) ? typeNameSegment(literal) : 'Variant'

  return uniqueTypeName(
    capName(/^[0-9]/.test(segment) ? `_${segment}` : segment, 64),
    caseNames,
  )
}

/** The three spellings of one schema key in the emitted code. The KEY itself stays the wire / coding key. */
export interface FieldNames {
  /** The object key, exactly: the JSON key, `CodingKeys` raw value and every error message. */
  readonly key: string
  /** The Swift property (backticked when it must be). */
  readonly swift: string
  /** The Kotlin property (backticked when it must be). */
  readonly kotlin: string
  /** The base of every `parse()` local for this field (`<local>Val`, `<local>Raw`, …). */
  readonly local: string
}

/**
 * The names the emitted Swift schema struct DECLARES or CALLS unqualified inside its own body (`swift.ts`): its nested
 * `CodingKeys` enum, and every name a static method reads in expression position — `Self()`, `PyreonSchemaError.…`,
 * `URL(string:)`, `UUID(uuidString:)`, `String(…)`, `Double.init`, `Int(…)`, `abs(…)`, `PyreonParseResult(…)`, plus
 * the `Result` / `NSNull` types it names. A property spelled like one of them is found FIRST by Swift's lookup inside
 * the struct, so `var Self` made `Self()` "cannot call value of non-function type 'String'", `var URL` made
 * `URL(string:)` "instance member 'URL' cannot be used on type", and `var CodingKeys` broke `Decodable`. So is every
 * `PyreonZodSchema_…` name (a nested schema's type). `native-validate-names.test.ts` (native-compiler) checks this set
 * against the identifiers the emitted Swift actually calls.
 */
export const SWIFT_SCHEMA_RESERVED: ReadonlySet<string> = new Set([
  'Self',
  'CodingKeys',
  'PyreonSchemaError',
  'PyreonParseResult',
  'URL',
  'UUID',
  'String',
  'Double',
  'Int',
  'abs',
  'Result',
  'NSNull',
])

/**
 * The Kotlin twin: a data class's `companion object` is the nested class `Companion`, which a property of that name
 * conflicts with ("conflicting declarations"). The companion's methods do not see the instance properties, so no
 * other name they call is shadowed.
 */
export const KOTLIN_SCHEMA_RESERVED: ReadonlySet<string> = new Set(['Companion'])

/** A spelling with its backticks removed: the name the target actually declares. */
const bare = (ident: string): string => (ident.startsWith('`') ? ident.slice(1, -1) : ident)

/**
 * One name per key, unique by `identity`. A key whose spelling IS the key keeps it (so `xM` stays `xM` and the
 * rewritten `'x-m'` yields); every other key takes its spelling, or `<fallback>_2`, `_3`, … when that is taken.
 */
function allocate(
  keys: readonly string[],
  spell: (key: string) => string,
  identity: (ident: string) => string,
  fallback: (key: string) => string,
): string[] {
  const out: (string | undefined)[] = keys.map(() => undefined)
  const used = new Set<string>()
  keys.forEach((k, i) => {
    const ident = spell(k)
    if (bare(ident) !== k || used.has(identity(ident))) return
    used.add(identity(ident))
    out[i] = ident
  })
  keys.forEach((k, i) => {
    if (out[i] !== undefined) return
    let ident = spell(k)
    for (let n = 2; used.has(identity(ident)); n++) ident = `${fallback(k)}_${n}`
    used.add(identity(ident))
    out[i] = ident
  })

  return out as string[]
}

/**
 * The member and local names of a schema struct's fields, each unique in the struct. Two keys one target spells
 * alike — `'x-m'` and `xM` are both the Swift property and the local `xM`; `日本` and `😀` are both `__`; `a` and `A`
 * are both the Kotlin getter `getA` — would declare one member (or `parse()` local) twice, so a later key takes a
 * `_2` suffix in that target. The key itself is still what the struct reads, writes and reports.
 */
export function fieldNames(keys: readonly string[]): FieldNames[] {
  // A key of underscores only (`_`) is a legal identifier, but no property name: Swift's `var _` binds nothing and
  // Kotlin reserves every all-underscore name. It takes the `_empty` spelling a rewritten name with no identifier
  // character gets (`_` → `__empty`).
  const blank = (k: string): string | undefined => (/^_+$/.test(k) ? `${k}_empty` : undefined)
  // A key that names something the emitted struct itself declares or calls takes a trailing `_` (see the sets).
  const swiftSpell = (k: string): string =>
    blank(k) ?? (SWIFT_SCHEMA_RESERVED.has(k) || k.startsWith('PyreonZodSchema_') ? `${k}_` : swiftIdent(k))
  const kotlinSpell = (k: string): string => blank(k) ?? (KOTLIN_SCHEMA_RESERVED.has(k) ? `${k}_` : kotlinMember(k))
  const swift = allocate(keys, swiftSpell, bare, (k) => bare(swiftSpell(k)))
  const getter = (ident: string): string => {
    const b = bare(ident)

    return `get${b.charAt(0).toUpperCase()}${b.slice(1)}`
  }
  const kotlin = allocate(keys, kotlinSpell, getter, (k) => bare(kotlinSpell(k)))
  const local = allocate(keys, localBase, (ident) => ident, localBase)

  return keys.map((key, i) => ({ key, swift: swift[i]!, kotlin: kotlin[i]!, local: local[i]! }))
}

/**
 * A literal object shape none of whose fields lowered: a struct with NO fields, never a null.
 *
 * A null made the caller reproduce the whole declaration VERBATIM (`zodSchema(z.object({ … }))` in Swift and Kotlin,
 * which fail on `z`) under a warning that blamed the wrong thing ("the schema argument is not an inline literal").
 * An empty shape (`z.object({})`) accepts any object on the web, so the empty struct is its faithful lowering. A
 * shape whose every key was dropped is lowered the same way and says so BY NAME: each key was already reported, and
 * this names the consequence — the struct checks only that the input is an object.
 */
export function emptySchema(label: string, bindingName: string, keys: readonly string[], ctx: ModuleParseContext): ZodSchemaDefnIR {
  if (keys.length > 0) {
    ctx.report(
      `${label}: every field was dropped (${keys.map((k) => `\`${k}\``).join(', ')}), so the native struct has NO ` +
        `fields — it checks only that the input is an object, and accepts on iOS/Android any value of ` +
        `${keys.length === 1 ? 'that field' : 'those fields'} the web rejects. Each field's own warning says why it ` +
        `was dropped; validate ${keys.length === 1 ? 'it' : 'them'} in a web-only helper or reshape the schema.`,
    )
  }

  return { bindingName, fields: [] }
}
