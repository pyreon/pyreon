// The names of the types a schema walk SYNTHESIZES (a nested object, an array item, a map value, a union case), and
// the schema a shape with no lowered field becomes. A name is built from an object key, which is spec-controlled when
// lathe wrote the schema, so every segment is reduced to an identifier and made unique within the schema tree.

import { localBase, type ModuleParseContext } from '@pyreon/native-compiler/plugin-api'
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
 * `candidate`, or `candidate_2`, `candidate_3`, … — the first one no type in this schema tree took. Two keys that
 * reduce to one segment (`x-m` / `xM` / `x_m`), or a key that spells another synthesized name (`a` + `_Item` versus a
 * key `a_Item`), would otherwise declare one type twice. Deterministic: names are taken in walk order.
 */
export function uniqueTypeName(candidate: string, taken: Set<string>): string {
  let name = candidate
  for (let i = 2; taken.has(name) || SYNTHESIZED_TYPE_RESERVED.has(name); i++) name = `${candidate}_${i}`
  taken.add(name)

  return name
}

/** The name of the type synthesized for `key` of `parent` (`Thing` + `x-m` + `_Value` → `Thing_XM_Value`). */
export function auxTypeName(parent: string, key: string, suffix: string, taken: Set<string>): string {
  return uniqueTypeName(`${parent}_${typeNameSegment(key)}${suffix}`, taken)
}

/**
 * A discriminated-union case: a Swift enum case and a Kotlin nested class. Identifier-safe, not starting with a
 * digit, not all underscores (`_` is no Swift case name, and Kotlin reserves `_` / `__`, so an empty or all-symbol
 * literal is `Variant`), and unique among the variants (`a-b` and `a_b` are two literals but one sanitised name).
 */
export function variantCaseName(literal: string, caseNames: Set<string>): string {
  const segment = typeNameSegment(literal)

  return uniqueTypeName(/^_*$/.test(segment) ? 'Variant' : /^[0-9]/.test(segment) ? `_${segment}` : segment, caseNames)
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
