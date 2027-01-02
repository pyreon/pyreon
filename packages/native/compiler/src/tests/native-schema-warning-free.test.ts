// The emitted schema code builds WITHOUT A WARNING on either toolchain, for every shape the schema lowering emits (#4951).
//
// A warning in emitted code is in every app's build log, once per schema: a lathe client with `validator: 'zod'` got one
// `'catch' block is unreachable because no errors are thrown in 'do' block` per model, from a `validateField` whose
// fields carry no check. The class is "a construct the emit writes whatever the schema holds": the `do` / `catch` of
// `validateField` (no string field with a check), the `var result` of `parse` (a schema with no field), and on Kotlin
// the unchecked generic casts `as? List<String>` / `as? Map<String, Any?>` (which also accepted `["a", 1]` as a list of
// strings, see native-schema-null-presence.test.ts). The corpus covers every field kind, every presence modifier, every
// constraint, all four authoring libraries, a discriminated union, an empty object and an inline `.safeParse`.

import { describe, expect, it } from 'vitest'
import { canRunKotlinSchema, canRunSwiftSchema, runKotlinSchema, runSwiftSchema, schemaCode } from './schema-native-harness'

/** The shapes, one module per library (each plugin lowers its own declarations into the same struct model). */
const ZOD = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
// The issue's model: a lathe \`validator: 'zod'\` client, fields with no constraint.
export const Item = zodSchema(z.object({ id: z.string(), name: z.string() }))
export const Plain = zodSchema(z.object({ id: z.string(), n: z.number().int(), d: z.number(), b: z.boolean() }))
export const NoString = zodSchema(z.object({ n: z.number(), b: z.boolean() }))
export const SomeChecked = zodSchema(z.object({ id: z.string().uuid(), name: z.string(), mail: z.string().email().optional() }))
export const Checks = zodSchema(z.object({
  a: z.string().min(1).max(9), u: z.string().url(), r: z.string().regex(/^[a-z]+$/i), n: z.number().min(0).max(5),
}))
export const Presence = zodSchema(z.object({
  o: z.string().optional(), nl: z.number().nullable(), ns: z.boolean().nullish(), both: z.string().min(2).nullable().optional(),
}))
export const Nested = zodSchema(z.object({ inner: z.object({ x: z.string() }), maybe: z.object({ y: z.number() }).nullish() }))
export const Lists = zodSchema(z.object({
  tags: z.array(z.string()), ints: z.array(z.number().int()), flags: z.array(z.boolean()).nullable(),
  items: z.array(z.object({ k: z.string() })), checked: z.array(z.string().min(2)).optional(),
}))
export const Maps = zodSchema(z.object({
  m: z.record(z.string(), z.number()), o: z.record(z.string(), z.object({ v: z.string() })).optional(),
  nv: z.record(z.string(), z.string().nullable()), no: z.record(z.string(), z.object({ w: z.number() }).nullable()),
}))
export const Union = zodSchema(z.discriminatedUnion('type', [
  z.object({ type: z.literal('a'), x: z.string() }),
  z.object({ type: z.literal('b'), y: z.number().nullable() }),
]))
export const Empty = zodSchema(z.object({}))
`

const VALIBOT = `import { valibotSchema } from '@pyreon/validation'
import * as v from 'valibot'
export const VPlain = valibotSchema(v.object({ id: v.string(), n: v.number() }), v.safeParse)
`

const ARKTYPE = `import { arktypeSchema } from '@pyreon/validation'
import { type } from 'arktype'
export const APlain = arktypeSchema(type({ id: 'string', n: 'number', b: 'boolean' }))
`

const VALIDATE = `import { s } from '@pyreon/validate'
export const SPlain = s.object({ id: s.string(), name: s.string() })
export const SChecked = s.object({ mail: s.string().email(), site: s.string().url().nullish(), n: s.number().int().min(1) })
export const SLists = s.object({ tags: s.array(s.string()), m: s.record(s.string(), s.number()).nullable() })
export function check(name: string): boolean {
  return s.object({ name: s.string() }).safeParse({ name }).ok
}
`

/** A value whose type the compiler does not know is an optional on both targets. */
const UNTYPED = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
export const Named = zodSchema(z.object({ name: z.string().optional() }))
export function given(v: unknown) { return Named.parse({ name: v }).value.name ?? 'none' }
export function chosen(v: unknown) { return Named.parse({ name: v ?? undefined }).value.name ?? 'none' }
`

const CORPUS: readonly [string, string][] = [
  ['zod', ZOD],
  ['valibot', VALIBOT],
  ['arktype', ARKTYPE],
  ['@pyreon/validate', VALIDATE],
]

describe('schema emit is warning-free on both toolchains', () => {
  it('the plugins lower every shape in the corpus without a diagnostic of their own', () => {
    for (const [, src] of CORPUS) {
      for (const target of ['swift', 'kotlin'] as const) expect(schemaCode(src, target).warnings).toEqual([])
    }
  })

  it('a schema whose string fields carry no check emits no do / catch (the issue)', () => {
    const swift = schemaCode(ZOD, 'swift').code
    const item = swift.slice(swift.indexOf('struct PyreonZodSchema_Item:'), swift.indexOf('let Item ='))
    expect(item).toContain('static func validateField(_ field: String, _ value: String) -> String {\n        return ""\n    }')
    expect(item).not.toContain('catch let e as PyreonSchemaError {\n            if case')
    // …and a field WITH a check keeps the do / catch, holding only the checked fields.
    const some = swift.slice(swift.indexOf('struct PyreonZodSchema_SomeChecked:'), swift.indexOf('let SomeChecked ='))
    expect(some).toContain('case "id":')
    expect(some).not.toContain('case "name":')
  })

  for (const [name, src] of CORPUS) {
    it.skipIf(!canRunSwiftSchema())(
      `Swift (${name}): swiftc reports no warning for the emitted file`,
      () => {
        const { out, warnings } = runSwiftSchema(schemaCode(src, 'swift').code, 'print("built")')
        expect(out).toEqual(['built'])
        expect(warnings).toEqual([])
      },
      300_000,
    )

    it.skipIf(!canRunKotlinSchema())(
      `Kotlin (${name}): kotlinc reports no warning for the emitted file`,
      () => {
        const { out, warnings } = runKotlinSchema(schemaCode(src, 'kotlin').code, '    println("built")')
        expect(out).toEqual(['built'])
        expect(warnings).toEqual([])
      },
      300_000,
    )
  }

  it.skipIf(!canRunSwiftSchema())(
    'Swift: a value without a known type keeps its value or its nil, and swiftc reports no warning',
    () => {
      const { out, warnings } = runSwiftSchema(schemaCode(UNTYPED, 'swift').code, 'print(given("a"), given(nil), chosen("b"), chosen(nil))')
      expect(out).toEqual(['a none b none'])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunKotlinSchema())(
    'Kotlin: a value without a known type keeps its value or its nil, and kotlinc reports no warning',
    () => {
      const { out, warnings } = runKotlinSchema(schemaCode(UNTYPED, 'kotlin').code, '    println(listOf(given("a"), given(null), chosen("b"), chosen(null)).joinToString(" "))')
      expect(out).toEqual(['a none b none'])
      expect(warnings).toEqual([])
    },
    300_000,
  )
})
