// A JSON `null`, an absent key and a value, for every field kind and every presence modifier — the native `parse()`
// must give the web's verdict AND the web's value, on both targets, by EXECUTION (#4975).
//
// The web rule (zod and `@pyreon/validate` agree, pinned below): `.optional()` accepts an absent key and REJECTS
// `null`; `.nullable()` accepts `null` and still REQUIRES the key; `.nullish()` (or `.nullable().optional()`) accepts
// both. Natively all three are `T?`; before the fix every one of them read as "optional": `{"f": null}` failed every
// `.nullable()` / `.nullish()` field (Swift bound `NSNull` and failed the cast, Kotlin's `containsKey` branch read the
// null and failed the type check), `.nullish()` was not lowered at all (a warning, and a REQUIRED non-null field), and
// an absent `.nullable()` key parsed to nil where the web fails it.
//
// The matrix: 10 field kinds (string, number, int, boolean, nested object, array, array of objects, record, a record
// with nullable values, and a field INSIDE a nested object) × 5 modifier chains (none, optional, nullable, nullish,
// nullable().optional()) × 4 inputs (absent, null, a value, a value of the wrong type). Each cell is `ok:<value>` —
// the parsed field rendered as JSON, `nil` for no value — or `fail:<field>`.
//
// Not compared: whether a nil came from `null` or from an absent key. The native field is one `T?`, so a `.nullish()`
// field cannot carry the difference the web keeps (`{"f": null}` re-serialises with `"f": null` on the web; natively the
// encoder omits a nil). Re-serialisation is outside this spec, see the PR.

import { describe, expect, it } from 'vitest'
import { s } from '@pyreon/validate'
import { z } from 'zod'
import {
  canRunKotlinSchema,
  canRunSwiftSchema,
  kotlinLit,
  runKotlinSchema,
  runSwiftSchema,
  schemaCode,
  swiftLit,
} from './schema-native-harness'

interface Kind {
  readonly name: string
  /** The field's schema in the `z` / `s` DSL (the two spell these kinds identically), before the modifier chain. */
  readonly schema: string
  readonly value: unknown
  readonly wrong: unknown
  /** The parsed value `x` (non-optional) as JSON text, in Swift and in Kotlin. */
  readonly swift: string
  readonly kotlin: string
  /** The field lives inside `box: X.object({ … })` instead of at the top. */
  readonly nested?: true
}

const q = '"\\""'

const KINDS: readonly Kind[] = [
  { name: 'string', schema: 'X.string()', value: 'v', wrong: 7, swift: `${q} + x + ${q}`, kotlin: `${q} + x + ${q}` },
  { name: 'number', schema: 'X.number()', value: 1.5, wrong: 'v', swift: '"\\(x)"', kotlin: 'x.toString()' },
  { name: 'int', schema: 'X.number().int()', value: 3, wrong: 1.5, swift: '"\\(x)"', kotlin: 'x.toString()' },
  { name: 'boolean', schema: 'X.boolean()', value: true, wrong: 'true', swift: '"\\(x)"', kotlin: 'x.toString()' },
  {
    name: 'object',
    schema: 'X.object({ y: X.string() })',
    value: { y: 'q' },
    wrong: 'q',
    swift: '"{\\"y\\":\\"" + x.y + "\\"}"',
    kotlin: '"{\\"y\\":\\"" + x.y + "\\"}"',
  },
  {
    name: 'array',
    schema: 'X.array(X.string())',
    value: ['a', 'b'],
    wrong: ['a', 1],
    swift: `"[" + x.map { ${q} + $0 + ${q} }.joined(separator: ",") + "]"`,
    kotlin: `x.joinToString(",", "[", "]") { ${q} + it + ${q} }`,
  },
  {
    name: 'objects',
    schema: 'X.array(X.object({ k: X.string() }))',
    value: [{ k: 'a' }],
    wrong: [{ k: 'a' }, 'b'],
    swift: '"[" + x.map { "{\\"k\\":\\"" + $0.k + "\\"}" }.joined(separator: ",") + "]"',
    kotlin: 'x.joinToString(",", "[", "]") { "{\\"k\\":\\"" + it.k + "\\"}" }',
  },
  {
    name: 'record',
    schema: 'X.record(X.string(), X.number())',
    value: { a: 2.5 },
    wrong: { a: 'b' },
    swift: `"{" + x.map { ${q} + $0.key + "\\":\\($0.value)" }.joined(separator: ",") + "}"`,
    kotlin: `x.entries.joinToString(",", "{", "}") { ${q} + it.key + "\\":" + it.value }`,
  },
  {
    name: 'nullableValues',
    schema: 'X.record(X.string(), X.string().nullable())',
    value: { a: null },
    wrong: { a: 7 },
    swift: `"{" + x.map { ${q} + $0.key + "\\":" + ($0.value.map { ${q} + $0 + ${q} } ?? "null") }.joined(separator: ",") + "}"`,
    kotlin: `x.entries.joinToString(",", "{", "}") { ${q} + it.key + "\\":" + (it.value?.let { v -> ${q} + v + ${q} } ?: "null") }`,
  },
  { name: 'inNested', schema: 'X.string()', value: 'w', wrong: false, swift: `${q} + x + ${q}`, kotlin: `${q} + x + ${q}`, nested: true },
]

const MODIFIERS = ['', '.optional()', '.nullable()', '.nullish()', '.nullable().optional()'] as const

interface Cell {
  readonly kind: Kind
  readonly binding: string
  readonly input: string
  readonly label: string
}

const ABSENT = Symbol('absent')
const binding = (k: Kind, m: number): string => `S_${k.name}_${m}`

/** The object a cell parses: the field set to `v` (or left out), plus a required `id`. */
function inputFor(k: Kind, v: unknown): string {
  const field: Record<string, unknown> = v === ABSENT ? {} : { f: v }
  return JSON.stringify(k.nested ? { id: 'i', box: field } : { ...field, id: 'i' })
}

const CELLS: Cell[] = KINDS.flatMap((kind) =>
  MODIFIERS.flatMap((mod, m) =>
    (
      [
        ['absent', ABSENT],
        ['null', null],
        ['value', kind.value],
        ['wrong type', kind.wrong],
      ] as const
    ).map(([what, v]) => ({
      kind,
      binding: binding(kind, m),
      input: inputFor(kind, v),
      label: `${kind.name}${mod || ' (required)'} ← ${what}`,
    })),
  ),
)

/** The field declaration of one schema, in the `X` DSL. */
const shapeOf = (k: Kind, mod: string): string =>
  k.nested ? `{ id: X.string(), box: X.object({ f: ${k.schema}${mod} }) }` : `{ f: ${k.schema}${mod}, id: X.string() }`

const ZOD_SRC = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
${KINDS.flatMap((k) => MODIFIERS.map((mod, m) => `export const ${binding(k, m)} = zodSchema(z.object(${shapeOf(k, mod).replace(/X\./g, 'z.')}))`)).join('\n')}
`

const S_SRC = `import { s } from '@pyreon/validate'
${KINDS.flatMap((k) => MODIFIERS.map((mod, m) => `export const ${binding(k, m)} = s.object(${shapeOf(k, mod).replace(/X\./g, 's.')})`)).join('\n')}
`

/** The same schemas as live web values, built from the same text. */
function webSchemas(lib: 'z' | 's'): Map<string, (x: unknown) => { ok: true; value: unknown } | { ok: false; field: string }> {
  const out = new Map<string, (x: unknown) => { ok: true; value: unknown } | { ok: false; field: string }>()
  for (const k of KINDS) {
    // The native error names the failing FIELD of the struct that threw (`f`, also inside `box`), not an element index
    // or a map key below it: the path entry at the field's depth.
    const depth = k.nested ? 1 : 0
    for (const [m, mod] of MODIFIERS.entries()) {
      const schema = new Function(lib, `return ${lib}.object(${shapeOf(k, mod).replace(/X\./g, `${lib}.`)})`)(lib === 'z' ? z : s)
      out.set(binding(k, m), (x) => {
        if (lib === 'z') {
          const r = (schema as z.ZodType).safeParse(x)
          if (r.success) return { ok: true, value: r.data }
          return { ok: false, field: String(r.error.issues[0]!.path[depth]) }
        }
        const r = (schema as { parse: (x: unknown) => { ok: boolean; value?: unknown; issues?: { path?: (string | number)[] }[] } }).parse(x)
        if (r.ok) return { ok: true, value: r.value }

        return { ok: false, field: String(r.issues?.[0]?.path?.[depth]) }
      })
    }
  }

  return out
}

/** `ok:<field as JSON>` (`nil` for null or absent), or `fail:<the failing key>`. */
function webVerdicts(lib: 'z' | 's'): string[] {
  const schemas = webSchemas(lib)
  return CELLS.map((c) => {
    const r = schemas.get(c.binding)!(JSON.parse(c.input))
    if (!r.ok) return `fail:${r.field}`
    const parsed = r.value as { f?: unknown; box?: { f?: unknown } }
    const f = c.kind.nested ? parsed.box?.f : parsed.f

    return `ok:${f === null || f === undefined ? 'nil' : JSON.stringify(f)}`
  })
}

const WEB = webVerdicts('z')

const swiftMain = (): string => `/// The field as JSON text, "nil" for no value (a required field is promoted to the optional).
func show<T>(_ x: T?, _ render: (T) -> String) -> String { x.map(render) ?? "nil" }
func json(_ text: String) -> [String: Any] {
    (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] ?? [:]
}
func failure(_ e: PyreonSchemaError) -> String {
    switch e {
    case .missingOrWrongType(let field, _): return "fail:" + field
    case .constraintViolation(let field, _): return "fail:" + field
    default: return "fail:?"
    }
}
${CELLS.map((c) => {
  const read = c.kind.nested ? 'v.box.f' : 'v.f'
  return `switch PyreonZodSchema_${c.binding}.safeParse(json(${swiftLit(c.input)})) {
case .success(let v): print("ok:" + show(${read}) { x in ${c.kind.swift} })
case .failure(let e): print(failure(e))
}`
}).join('\n')}`

const kotlinHelpers = `/** The field as JSON text, "nil" for no value (a required field is passed as the nullable type). */
fun <T : Any> show(x: T?, render: (T) -> String): String = if (x == null) "nil" else render(x)

fun json(text: String): Map<String, Any?> =
    (pyreonSchemaJson(text) as? Map<*, *>)?.entries?.associate { (k, v) -> k.toString() to v } ?: emptyMap()

fun failure(e: Throwable?): String = when (e) {
    is PyreonSchemaError.MissingOrWrongType -> "fail:" + e.field
    is PyreonSchemaError.ConstraintViolation -> "fail:" + e.field
    else -> "fail:?"
}`

const kotlinMain = (): string =>
  CELLS.map((c) => {
    const read = c.kind.nested ? 'v.box.f' : 'v.f'
    // Per case, so one case that throws past `safeParse` (a cast that failed late) is named and the rest still run.
    return `    try { PyreonZodSchema_${c.binding}.safeParse(json(${kotlinLit(c.input)})).let { r -> println(r.getOrNull()?.let { v -> "ok:" + show(${read}) { x -> ${c.kind.kotlin} } } ?: failure(r.exceptionOrNull())) } } catch (e: Throwable) { println("<THROW " + e.javaClass.simpleName + ">") }`
  }).join('\n')

const mismatches = (got: string[]): string[] =>
  CELLS.flatMap((c, i) => (got[i] === WEB[i] ? [] : [`${c.label}: web=${WEB[i]} native=${got[i]}`]))

describe('null / absent / value × presence modifier — the web oracle', () => {
  it('zod and @pyreon/validate agree on every cell (one rule, two libraries)', () => {
    expect(webVerdicts('s')).toEqual(WEB)
  })

  it('pins the rule by hand, so a broken harness cannot agree on nothing', () => {
    const at = (label: string): string => WEB[CELLS.findIndex((c) => c.label === label)]!
    expect(at('string.optional() ← absent')).toBe('ok:nil')
    expect(at('string.optional() ← null')).toBe('fail:f')
    expect(at('string.nullable() ← null')).toBe('ok:nil')
    expect(at('string.nullable() ← absent')).toBe('fail:f')
    expect(at('string.nullish() ← null')).toBe('ok:nil')
    expect(at('string.nullish() ← absent')).toBe('ok:nil')
    expect(at('object.nullable().optional() ← null')).toBe('ok:nil')
    expect(at('string (required) ← null')).toBe('fail:f')
    expect(at('array.nullish() ← wrong type')).toBe('fail:f')
    expect(at('nullableValues (required) ← value')).toBe('ok:{"a":null}')
  })
})

describe('null / absent / value × presence modifier — the native emit', () => {
  it('lowers every chain with no warning (.nullish() is lowered, not dropped), and the s DSL emits the same structs', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const zod = schemaCode(ZOD_SRC, target)
      expect(zod.warnings).toEqual([])
      const sd = schemaCode(S_SRC, target)
      expect(sd.warnings).toEqual([])
      expect(sd.code).toBe(zod.code)
    }
  })

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every cell gives the web verdict and value (JSONSerialization input, NSNull for null)',
    () => {
      const { code } = schemaCode(ZOD_SRC, 'swift')
      const { out, warnings } = runSwiftSchema(code, swiftMain())
      expect(out).toHaveLength(CELLS.length)
      expect(mismatches(out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunKotlinSchema())(
    'Kotlin: every cell gives the web verdict and value (the runtime JSON reader, null for null)',
    () => {
      const { code } = schemaCode(ZOD_SRC, 'kotlin')
      const { out, warnings } = runKotlinSchema(`${code}\n\n${kotlinHelpers}`, kotlinMain())
      expect(out).toHaveLength(CELLS.length)
      expect(mismatches(out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )
})
