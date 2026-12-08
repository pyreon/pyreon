// A JSON `null`, an absent key and a value, for every field kind and every presence modifier — the native `parse()`
// must give the web's verdict AND the web's value, on both targets, by EXECUTION (#4975).
//
// The web rule (zod and `@pyreon/validate` agree, pinned below): `.optional()` accepts an absent key and REJECTS
// `null`; `.nullable()` accepts `null` and still REQUIRES the key; `.nullish()` (or `.nullable().optional()`) accepts
// both. `.default(d)` makes an absent key parse to `d` wherever it sits in the chain (`.nullable().default(d)` still
// accepts `null`, `.optional().default(d)` still rejects it), and `.catch(d)` makes an absent key `d` as well.
//
// Input reaches `parse` in FOUR shapes, each a path of its own natively:
//   - JSON TEXT (a decoded response): Swift `JSONSerialization` (`null` is `NSNull`), Kotlin the runtime's reader.
//   - an object LITERAL of constants (`S.parse({ f: null, id: 'i' })`): a `[String: Any]` / `Map<String, Any?>` literal.
//   - an object literal holding a VARIABLE (`S.parse({ f: v, id: 'i' })`, the everyday `{ name: name() }`): what a nil
//     `v` is comes from its TypeScript type, settled at emit: `T | undefined` leaves the key out, `T | null` writes
//     `null`, and `T | null | undefined` writes `null` with a build warning (its nil may be either on the web).
//   - a TYPED value (`S.parse(pet)` with `pet: Pet`): a struct / data class converted by `pyreonSchemaInput`, told per
//     property by the emit what the TypeScript type says a nil is: `f?: T` → an absent key, `f: T | null` → `null`.
//     Only `f?: T | null` stays ambiguous: its nil reaches `parse` as a typed nil, read as the `null` when the field
//     accepts one and else as an absent key, with a build warning at the parse site.
//
// The matrix: 10 field kinds (string, number, int, boolean, nested object, array, array of objects, record, a record
// with nullable values, and a field INSIDE a nested object) × 10 modifier chains, × 4 inputs (absent, null, a value, a
// value of the wrong type) on the JSON and literal paths, and × every TypeScript shape (`f: T`, `f?: T`, `f: T | null`,
// `f?: T | null`; for a variable `T | undefined`, `T | null`, `T | null | undefined`) holding a value and each nil it
// allows on the typed and variable paths, crossed against every chain. Each cell is `ok:<value>` — the parsed field
// rendered as JSON, `nil` for no value — or `fail:<field>`.
//
// Known, pinned differences (each asserted to give its documented native result, not skipped, and warned at build time):
//   - `.catch(d)` substitutes `d` for a `null` or a wrong-typed value on the web; natively only the absent key is
//     lowered, so those cells fail.
//   - an object `.default({ … })` / `.catch({ … })` is not lowered: the absent key parses to nil.
//   - a nil whose TypeScript type is both optional and nullable is read as described above, which differs from the web
//     where the web's value was the other one.

// Not compared: whether a nil came from `null` or from an absent key in the PARSED value. The native field is one `T?`,
// so a `.nullish()` field cannot carry the difference the web keeps on re-serialisation (see the PR).

import { describe, expect, it } from 'vitest'
import { s } from '@pyreon/validate'
import { z } from 'zod'
import {
  canRunKotlinSchema,
  canRunKotlinTypedSchema,
  canRunSwiftSchema,
  kotlinLit,
  runKotlinSchema,
  runKotlinTypedSchema,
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
  /** A `.default()` / `.catch()` argument for the kind, as source text. */
  readonly dflt: string
  /** The parsed value `x` (non-optional) as JSON text, in Swift and in Kotlin. */
  readonly swift: string
  readonly kotlin: string
  /** The property's TypeScript type on the typed path. */
  readonly ts: string
  /** The typed value of the `value` cell: its JS value (for the web oracle) and its native construction. */
  readonly typed: { readonly value: unknown; readonly swift: string; readonly kotlin: string }
  /** The field lives inside `box: X.object({ … })` instead of at the top. */
  readonly nested?: true
}

const q = '"\\""'

const KINDS: readonly Kind[] = [
  {
    name: 'string',
    schema: 'X.string()',
    value: 'v',
    wrong: 7,
    dflt: `'d'`,
    swift: `${q} + x + ${q}`,
    kotlin: `${q} + x + ${q}`,
    ts: 'string',
    typed: { value: 'v', swift: '"v"', kotlin: '"v"' },
  },
  {
    name: 'number',
    schema: 'X.number()',
    value: 1.5,
    wrong: 'v',
    dflt: '2.5',
    swift: 'num(x)',
    kotlin: 'num(x)',
    ts: 'number',
    // A TS `number` property is an integer natively (PMTC's default), so the typed value is a whole one.
    typed: { value: 2, swift: '2', kotlin: '2L' },
  },
  {
    name: 'int',
    schema: 'X.number().int()',
    value: 3,
    wrong: 1.5,
    dflt: '4',
    swift: '"\\(x)"',
    kotlin: 'x.toString()',
    ts: 'number',
    typed: { value: 3, swift: '3', kotlin: '3L' },
  },
  {
    name: 'boolean',
    schema: 'X.boolean()',
    value: true,
    wrong: 'true',
    dflt: 'false',
    swift: '"\\(x)"',
    kotlin: 'x.toString()',
    ts: 'boolean',
    typed: { value: true, swift: 'true', kotlin: 'true' },
  },
  {
    name: 'object',
    schema: 'X.object({ y: X.string() })',
    value: { y: 'q' },
    wrong: 'q',
    dflt: `{ y: 'z' }`,
    swift: '"{\\"y\\":\\"" + x.y + "\\"}"',
    kotlin: '"{\\"y\\":\\"" + x.y + "\\"}"',
    ts: 'Y',
    typed: { value: { y: 'q' }, swift: 'Y(y: "q")', kotlin: 'Y(y = "q")' },
  },
  {
    name: 'array',
    schema: 'X.array(X.string())',
    value: ['a', 'b'],
    wrong: ['a', 1],
    dflt: '[]',
    swift: `"[" + x.map { ${q} + $0 + ${q} }.joined(separator: ",") + "]"`,
    kotlin: `x.joinToString(",", "[", "]") { ${q} + it + ${q} }`,
    ts: 'string[]',
    typed: { value: ['a', 'b'], swift: '["a", "b"]', kotlin: 'listOf("a", "b")' },
  },
  {
    name: 'objects',
    schema: 'X.array(X.object({ k: X.string() }))',
    value: [{ k: 'a' }],
    wrong: [{ k: 'a' }, 'b'],
    dflt: '[]',
    swift: '"[" + x.map { "{\\"k\\":\\"" + $0.k + "\\"}" }.joined(separator: ",") + "]"',
    kotlin: 'x.joinToString(",", "[", "]") { "{\\"k\\":\\"" + it.k + "\\"}" }',
    ts: 'O[]',
    typed: { value: [{ k: 'a' }], swift: '[O(k: "a")]', kotlin: 'listOf(O(k = "a"))' },
  },
  {
    name: 'record',
    schema: 'X.record(X.string(), X.number())',
    value: { a: 2.5 },
    wrong: { a: 'b' },
    dflt: '{}',
    swift: `"{" + x.map { ${q} + $0.key + "\\":" + num($0.value) }.joined(separator: ",") + "}"`,
    kotlin: `x.entries.joinToString(",", "{", "}") { ${q} + it.key + "\\":" + num(it.value) }`,
    ts: 'Record<string, number>',
    typed: { value: { a: 2 }, swift: '["a": 2]', kotlin: 'mutableMapOf("a" to 2L)' },
  },
  {
    name: 'nullableValues',
    schema: 'X.record(X.string(), X.string().nullable())',
    value: { a: null },
    wrong: { a: 7 },
    dflt: '{}',
    swift: `"{" + x.map { ${q} + $0.key + "\\":" + ($0.value.map { ${q} + $0 + ${q} } ?? "null") }.joined(separator: ",") + "}"`,
    kotlin: `x.entries.joinToString(",", "{", "}") { ${q} + it.key + "\\":" + (it.value?.let { v -> ${q} + v + ${q} } ?: "null") }`,
    ts: 'Record<string, string | null>',
    typed: { value: { a: null }, swift: '["a": nil]', kotlin: 'mutableMapOf<String, String?>("a" to null)' },
  },
  {
    name: 'inNested',
    schema: 'X.string()',
    value: 'w',
    wrong: false,
    dflt: `'d'`,
    swift: `${q} + x + ${q}`,
    kotlin: `${q} + x + ${q}`,
    nested: true,
    ts: 'string',
    typed: { value: 'w', swift: '"w"', kotlin: '"w"' },
  },
]

interface Chain {
  readonly name: string
  readonly mod: (k: Kind) => string
  /** Whether the chain accepts a `null` (what a typed or literal nil the type cannot place reads as, see the header). */
  readonly null: boolean
}

const CHAINS: readonly Chain[] = [
  { name: ' (required)', mod: () => '', null: false },
  { name: '.optional()', mod: () => '.optional()', null: false },
  { name: '.nullable()', mod: () => '.nullable()', null: true },
  { name: '.nullish()', mod: () => '.nullish()', null: true },
  { name: '.nullable().optional()', mod: () => '.nullable().optional()', null: true },
  { name: '.default(d)', mod: (k) => `.default(${k.dflt})`, null: false },
  { name: '.nullable().default(d)', mod: (k) => `.nullable().default(${k.dflt})`, null: true },
  { name: '.default(d).nullable()', mod: (k) => `.default(${k.dflt}).nullable()`, null: true },
  { name: '.optional().default(d)', mod: (k) => `.optional().default(${k.dflt})`, null: false },
  { name: '.catch(d)', mod: (k) => `.catch(${k.dflt})`, null: false },
]

/** The chains `@pyreon/validate`'s `s` lowers the same way as zod (its `.catch()` is a different, terminal rule). */
const SHARED_CHAINS = CHAINS.filter((c) => !c.name.startsWith('.catch')).map((c) => c.name)

type Path = 'json' | 'literal' | 'typed' | 'litvar'
type Input = 'absent' | 'null' | 'value' | 'wrong type'
/**
 * What the TypeScript type of a typed property / a literal's variable says a nil is: `required` (no nil), `absent`
 * (`f?: T`, `T | undefined`), `null` (`T | null`) or `either` (`f?: T | null`, `T | null | undefined`).
 */
type Shape = 'required' | 'absent' | 'null' | 'either'

interface Cell {
  readonly path: Path
  readonly kind: Kind
  readonly chain: Chain
  readonly binding: string
  readonly input: Input
  /** The typed and litvar paths: the property's / variable's TypeScript shape. */
  readonly shape?: Shape
  /** The object the web parses, as a JS value. */
  readonly object: Record<string, unknown>
  readonly label: string
}

const ABSENT = Symbol('absent')
const binding = (k: Kind, m: number): string => `S_${k.name}_${m}`

/** The object a cell parses: the field set to `v` (or left out, or present as `undefined`), plus a required `id`. */
function objectFor(k: Kind, v: unknown, undefinedKey = false): Record<string, unknown> {
  const field: Record<string, unknown> = undefinedKey ? { f: undefined } : v === ABSENT ? {} : { f: v }
  return k.nested ? { id: 'i', box: field } : { ...field, id: 'i' }
}

/** Marks a key that is present and holds `undefined` (a literal's `T | undefined` variable holding nothing). */
const UNDEFINED = Symbol('undefined')

/** The object a cell parses, with `f` set to `undefined` (key present) for {@link UNDEFINED}. */
function objectWith(k: Kind, v: unknown): Record<string, unknown> {
  return v === UNDEFINED ? objectFor(k, ABSENT, true) : objectFor(k, v)
}

const fourInputs = (kind: Kind, value: unknown): (readonly [Input, unknown])[] => [
  ['absent', ABSENT],
  ['null', null],
  ['value', value],
  ['wrong type', kind.wrong],
]

/** The inputs a typed property of `shape` can hold: a value, and the nil(s) its type allows. */
const TYPED_INPUTS: Record<Shape, readonly Input[]> = {
  required: ['value'],
  absent: ['value', 'absent'],
  null: ['value', 'null'],
  either: ['value', 'absent', 'null'],
}

const SHAPES: readonly Shape[] = ['required', 'absent', 'null', 'either']
const VAR_SHAPES: readonly Shape[] = ['absent', 'null', 'either']

interface CellSpec {
  readonly path: Path
  readonly kind: Kind
  readonly chain: Chain
  readonly m: number
  readonly input: Input
  readonly v: unknown
  readonly shape?: Shape
}

const cellOf = ({ path, kind, chain, m, input, v, shape }: CellSpec): Cell => ({
  path,
  kind,
  chain,
  binding: binding(kind, m),
  input,
  ...(shape ? { shape } : {}),
  object: objectWith(kind, v),
  label: `[${path}] ${kind.name}${chain.name}${shape ? ` {${shape}}` : ''} ← ${input}`,
})

const JSON_CELLS: Cell[] = KINDS.flatMap((kind) =>
  CHAINS.flatMap((chain, m) => fourInputs(kind, kind.value).map(([input, v]) => cellOf({ path: 'json', kind, chain, m, input, v }))),
)

const LITERAL_CELLS: Cell[] = JSON_CELLS.map((c) => ({ ...c, path: 'literal', label: c.label.replace('[json]', '[literal]') }))

/** A typed property of every shape, crossed against every chain, holding a value and each nil its type allows. */
const TYPED_CELLS: Cell[] = KINDS.flatMap((kind) =>
  CHAINS.flatMap((chain, m) =>
    SHAPES.flatMap((shape) =>
      TYPED_INPUTS[shape].map((input) =>
        cellOf({ path: 'typed', kind, chain, m, input, v: input === 'value' ? kind.typed.value : input === 'null' ? null : ABSENT, shape }),
      ),
    ),
  ),
)

/**
 * A literal whose `f` is a VARIABLE: `T | undefined` (its nil is `undefined`, the key present), `T | null`, or both
 * (its nil may be either on the web), holding a value or its nil.
 */
const LITVAR_CELLS: Cell[] = KINDS.flatMap((kind) =>
  CHAINS.flatMap((chain, m) =>
    VAR_SHAPES.flatMap((shape) =>
      TYPED_INPUTS[shape].map((input) =>
        cellOf({ path: 'litvar', kind, chain, m, input, v: input === 'value' ? kind.typed.value : input === 'null' ? null : UNDEFINED, shape }),
      ),
    ),
  ),
)

/** The field declaration of one schema, in the `X` DSL. */
const shapeOf = (k: Kind, chain: Chain): string =>
  k.nested
    ? `{ id: X.string(), box: X.object({ f: ${k.schema}${chain.mod(k)} }) }`
    : `{ f: ${k.schema}${chain.mod(k)}, id: X.string() }`

const zodDecls = (): string =>
  KINDS.flatMap((k) => CHAINS.map((c, m) => `export const ${binding(k, m)} = zodSchema(z.object(${shapeOf(k, c).replace(/X\./g, 'z.')}))`)).join('\n')

const ZOD_SRC = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
${zodDecls()}
`

const S_SRC = `import { s } from '@pyreon/validate'
${KINDS.flatMap((k) => CHAINS.map((c, m) => (SHARED_CHAINS.includes(c.name) ? `export const ${binding(k, m)} = s.object(${shapeOf(k, c).replace(/X\./g, 's.')})` : ''))).filter(Boolean).join('\n')}
`

const ZOD_SHARED_SRC = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
${KINDS.flatMap((k) => CHAINS.map((c, m) => (SHARED_CHAINS.includes(c.name) ? `export const ${binding(k, m)} = zodSchema(z.object(${shapeOf(k, c).replace(/X\./g, 'z.')}))` : ''))).filter(Boolean).join('\n')}
`

/**
 * The literal path: one function per cell, parsing the cell's object written as a source literal. It takes a (unused)
 * parameter: an exported zero-parameter function is lowered as a component.
 */
const LITERAL_SRC = `${ZOD_SRC}
${LITERAL_CELLS.map((c, i) => `export function lit_${i}(n: number) { return ${c.binding}.parse(${JSON.stringify(c.object)}) }`).join('\n')}
`

/** A property / variable type of `shape` over the kind's TypeScript type. */
const tsType = (k: Kind, shape: Shape): string => `${k.ts}${shape === 'null' || shape === 'either' ? ' | null' : ''}`

/** The typed path's property declaration. */
const tsProp = (k: Kind, shape: Shape): string => `f${shape === 'absent' || shape === 'either' ? '?' : ''}: ${tsType(k, shape)}`

const typedName = (k: Kind, m: number, shape: Shape): string => `${k.name}_${m}_${shape}`

const TYPED_SRC = `${ZOD_SRC}
export interface Y { y: string }
export interface O { k: string }
${KINDS.flatMap((k) =>
  CHAINS.flatMap((c, m) =>
    SHAPES.map((shape) => {
      const n = typedName(k, m, shape)
      return k.nested
        ? `export interface B_${n} { ${tsProp(k, shape)} }\nexport interface I_${n} { id: string; box: B_${n} }`
        : `export interface I_${n} { ${tsProp(k, shape)}; id: string }`
    }),
  ),
).join('\n')}
${KINDS.flatMap((k) => CHAINS.flatMap((_, m) => SHAPES.map((shape) => `export function typed_${typedName(k, m, shape)}(p: I_${typedName(k, m, shape)}) { return ${binding(k, m)}.parse(p) }`))).join('\n')}
`

/** A literal-with-variable function's parameter type: `T | undefined`, `T | null`, or both. */
const varType = (k: Kind, shape: Shape): string =>
  shape === 'absent' ? `${k.ts} | undefined` : shape === 'null' ? `${k.ts} | null` : `${k.ts} | null | undefined`

const LITVAR_SRC = `${ZOD_SRC}
export interface Y { y: string }
export interface O { k: string }
${KINDS.flatMap((k) =>
  CHAINS.flatMap((_, m) =>
    VAR_SHAPES.map(
      (shape) =>
        `export function litvar_${typedName(k, m, shape)}(v: ${varType(k, shape)}) { return ${binding(k, m)}.parse(${k.nested ? `{ id: 'i', box: { f: v } }` : `{ f: v, id: 'i' }`}) }`,
    ),
  ),
).join('\n')}
`

/** The same schemas as live web values, built from the same text. */
function webParse(lib: 'z' | 's', cell: Cell): { ok: true; value: unknown } | { ok: false; field: string } {
  const schema = new Function(lib, `return ${lib}.object(${shapeOf(cell.kind, cell.chain).replace(/X\./g, `${lib}.`)})`)(lib === 'z' ? z : s)
  // The native error names the failing FIELD of the struct that threw (`f`, also inside `box`), not an element index
  // or a map key below it: the path entry at the field's depth.
  const depth = cell.kind.nested ? 1 : 0
  // A fresh copy (keeping a key that holds `undefined`): a web parse must not see another cell's mutation.
  const input = structuredClone(cell.object) as unknown
  if (lib === 'z') {
    const r = (schema as z.ZodType).safeParse(input)
    if (r.success) return { ok: true, value: r.data }
    return { ok: false, field: String(r.error.issues[0]!.path[depth]) }
  }
  const r = (schema as { parse: (x: unknown) => { ok: boolean; value?: unknown; issues?: { path?: (string | number)[] }[] } }).parse(input)
  if (r.ok) return { ok: true, value: r.value }

  return { ok: false, field: String(r.issues?.[0]?.path?.[depth]) }
}

/** `ok:<field as JSON>` (`nil` for null or absent), or `fail:<the failing key>`. */
function webVerdict(lib: 'z' | 's', cell: Cell): string {
  const r = webParse(lib, cell)
  if (!r.ok) return `fail:${r.field}`
  const parsed = r.value as { f?: unknown; box?: { f?: unknown } }
  const f = cell.kind.nested ? parsed.box?.f : parsed.f

  return `ok:${f === null || f === undefined ? 'nil' : JSON.stringify(f)}`
}

/**
 * The cell native code actually sees. A typed `either` property's nil cannot say which it was: it reads as the `null`
 * when the chain accepts one, else as an absent key. A literal's `either` variable's nil is written as `null`.
 */
function effective(c: Cell): Cell {
  if (c.shape !== 'either' || c.input === 'value') return c
  const asNull = c.path === 'litvar' || c.chain.null
  return { ...c, input: asNull ? 'null' : 'absent', object: objectFor(c.kind, asNull ? null : ABSENT) }
}

/**
 * The documented native result of a cell the native lowering does not reproduce (see the header), or undefined when
 * the native result must be the web's.
 */
function knownDifference(cell: Cell): string | undefined {
  const c = effective(cell)
  const lowersDefault = c.kind.name !== 'object'
  if (c.chain.name === '.catch(d)' && (c.input === 'null' || c.input === 'wrong type')) return 'fail:f'
  if (!lowersDefault && c.input === 'absent' && (c.chain.name.includes('.default(') || c.chain.name === '.catch(d)')) return 'ok:nil'
  // An `either` nil: whatever the web gives for what native code reads it as.
  if (c !== cell) return webVerdict('z', c)

  return undefined
}

const expectedOf = (cells: readonly Cell[]): string[] => cells.map((c) => knownDifference(c) ?? webVerdict('z', c))

/** Every cell whose native result is not the expected one, named. */
const mismatches = (cells: readonly Cell[], got: readonly string[]): string[] => {
  const expected = expectedOf(cells)
  return cells.flatMap((c, i) => (got[i] === expected[i] ? [] : [`${c.label}: expected=${expected[i]} web=${webVerdict('z', c)} native=${got[i]}`]))
}

const swiftHelpers = `/// The field as JSON text, "nil" for no value (a required field is promoted to the optional).
func show<T>(_ x: T?, _ render: (T) -> String) -> String { x.map(render) ?? "nil" }
/// A Double as JSON.stringify writes it: a whole value without ".0".
func num(_ x: Double) -> String { x == x.rounded() && abs(x) < 1e15 ? String(Int(x)) : "\\(x)" }
func json(_ text: String) -> [String: Any] {
    (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] ?? [:]
}
func failure(_ e: Error) -> String { "fail:" + pyreonIssueField(e) }
func verdict<T>(_ r: PyreonValidationResult<T>, _ ok: (T) -> String) -> String {
    r.ok ? "ok:" + ok(r.value) : "fail:" + (r.issues.first?.path ?? "?")
}`

const readOf = (c: Cell): string => (c.kind.nested ? 'v.box.f' : 'v.f')

const swiftJsonMain = (): string =>
  JSON_CELLS.map(
    (c) => `switch PyreonZodSchema_${c.binding}.safeParse(json(${swiftLit(JSON.stringify(c.object))})) {
case .success(let v): print("ok:" + show(${readOf(c)}) { x in ${c.kind.swift} })
case .failure(let e): print(failure(e))
}`,
  ).join('\n')

const swiftLiteralMain = (): string =>
  LITERAL_CELLS.map((c, i) => `print(verdict(lit_${i}(0)) { v in show(${readOf(c)}) { x in ${c.kind.swift} } })`).join('\n')

/** The typed value of a cell, constructed natively (`f` left out for an absent key, nil for `null`). */
function typedValue(c: Cell, target: 'swift' | 'kotlin'): string {
  const n = typedName(c.kind, CHAINS.indexOf(c.chain), c.shape!)
  const lit = c.input === 'null' ? (target === 'swift' ? 'nil' : 'null') : target === 'swift' ? c.kind.typed.swift : c.kind.typed.kotlin
  const f = c.input === 'absent' ? '' : target === 'swift' ? `f: ${lit}` : `f = ${lit}`
  if (c.kind.nested) {
    return target === 'swift' ? `I_${n}(id: "i", box: B_${n}(${f}))` : `I_${n}(id = "i", box = B_${n}(${f}))`
  }
  const id = target === 'swift' ? 'id: "i"' : 'id = "i"'

  return `I_${n}(${f ? `${f}, ` : ''}${id})`
}

/** The argument a litvar cell passes: the kind's typed value, or nil. */
const litvarArg = (c: Cell, target: 'swift' | 'kotlin'): string =>
  c.input === 'value' ? (target === 'swift' ? c.kind.typed.swift : c.kind.typed.kotlin) : target === 'swift' ? 'nil' : 'null'

const litvarCall = (c: Cell, target: 'swift' | 'kotlin'): string =>
  `litvar_${typedName(c.kind, CHAINS.indexOf(c.chain), c.shape!)}(${litvarArg(c, target)})`

const swiftTypedMain = (): string =>
  TYPED_CELLS.map(
    (c) => `print(verdict(typed_${typedName(c.kind, CHAINS.indexOf(c.chain), c.shape!)}(${typedValue(c, 'swift')})) { v in show(${readOf(c)}) { x in ${c.kind.swift} } })`,
  ).join('\n')

const swiftLitvarMain = (): string =>
  LITVAR_CELLS.map((c) => `print(verdict(${litvarCall(c, 'swift')}) { v in show(${readOf(c)}) { x in ${c.kind.swift} } })`).join('\n')

const kotlinHelpers = `/** The field as JSON text, "nil" for no value (a required field is passed as the nullable type). */
fun <T : Any> show(x: T?, render: (T) -> String): String = if (x == null) "nil" else render(x)

/** A Double as JSON.stringify writes it: a whole value without ".0". */
fun num(x: Double): String = if (x == Math.rint(x) && Math.abs(x) < 1e15) x.toLong().toString() else x.toString()

fun json(text: String): Map<String, Any?> =
    (pyreonSchemaJson(text) as? Map<*, *>)?.entries?.associate { (k, v) -> k.toString() to v } ?: emptyMap()

fun failure(e: Throwable?): String = if (e == null) "fail:?" else "fail:" + pyreonIssueField(e)

fun <T : Any> verdict(r: PyreonValidationResult<T>, ok: (T) -> String): String =
    if (r.ok) "ok:" + ok(r.value) else "fail:" + (r.issues.firstOrNull()?.path ?: "?")`

/**
 * The cases as `fun <prefix>N()` functions of 40 cases each, plus the calls. One `main` of hundreds of statements is
 * slow for kotlinc (and close to the JVM's method size limit); small functions compile quickly.
 */
function kotlinChunks(prefix: string, cases: readonly string[]): { decls: string; calls: string } {
  const decls: string[] = []
  const calls: string[] = []
  for (let i = 0; i < cases.length; i += 40) {
    const name = `${prefix}${i / 40}`
    decls.push(`fun ${name}() {\n${cases.slice(i, i + 40).join('\n')}\n}`)
    calls.push(`    ${name}()`)
  }

  return { decls: decls.join('\n\n'), calls: calls.join('\n') }
}

// Per case, so one case that throws past `safeParse` (a cast that failed late) is named and the rest still run.
const kotlinGuard = (body: string): string => `    try { println(${body}) } catch (e: Throwable) { println("<THROW " + e.javaClass.simpleName + ">") }`

const kotlinJsonCases = (): string[] =>
  JSON_CELLS.map((c) =>
    kotlinGuard(
      `PyreonZodSchema_${c.binding}.safeParse(json(${kotlinLit(JSON.stringify(c.object))})).let { r -> r.getOrNull()?.let { v -> "ok:" + show(${readOf(c)}) { x -> ${c.kind.kotlin} } } ?: failure(r.exceptionOrNull()) }`,
    ),
  )

const kotlinLiteralCases = (): string[] =>
  LITERAL_CELLS.map((c, i) => kotlinGuard(`verdict(lit_${i}(0)) { v -> show(${readOf(c)}) { x -> ${c.kind.kotlin} } }`))

const kotlinTypedCases = (): string[] =>
  TYPED_CELLS.map((c) =>
    kotlinGuard(
      `verdict(typed_${typedName(c.kind, CHAINS.indexOf(c.chain), c.shape!)}(${typedValue(c, 'kotlin')})) { v -> show(${readOf(c)}) { x -> ${c.kind.kotlin} } }`,
    ),
  )

const kotlinLitvarCases = (): string[] =>
  LITVAR_CELLS.map((c) => kotlinGuard(`verdict(${litvarCall(c, 'kotlin')}) { v -> show(${readOf(c)}) { x -> ${c.kind.kotlin} } }`))

describe('null / absent / value × presence modifier — the web oracle', () => {
  it('zod and @pyreon/validate agree on every cell of the chains both lower (one rule, two libraries)', () => {
    const shared = JSON_CELLS.filter((c) => SHARED_CHAINS.includes(c.chain.name))
    expect(shared.map((c) => webVerdict('s', c))).toEqual(shared.map((c) => webVerdict('z', c)))
  })

  it('pins the rule by hand, so a broken harness cannot agree on nothing', () => {
    const at = (label: string): string => {
      const c = JSON_CELLS.find((x) => x.label === `[json] ${label}`)
      if (!c) throw new Error(`no cell ${label}`)
      return webVerdict('z', c)
    }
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
    expect(at('string.nullable().default(d) ← absent')).toBe('ok:"d"')
    expect(at('string.nullable().default(d) ← null')).toBe('ok:nil')
    expect(at('string.default(d).nullable() ← absent')).toBe('ok:"d"')
    expect(at('string.optional().default(d) ← null')).toBe('fail:f')
    expect(at('number.default(d) ← absent')).toBe('ok:2.5')
    expect(at('string.catch(d) ← wrong type')).toBe('ok:"d"')
  })

  it('counts the cells of each path', () => {
    expect([JSON_CELLS.length, LITERAL_CELLS.length, TYPED_CELLS.length, LITVAR_CELLS.length]).toEqual([400, 400, 800, 700])
  })

  it('expects the WEB verdict wherever the TypeScript type says what a nil is (review cases A, B, C)', () => {
    const find = (cells: readonly Cell[], label: string): Cell => {
      const c = cells.find((x) => x.label === label)
      if (!c) throw new Error(`no cell ${label}`)
      return c
    }
    const expected = (c: Cell): string => expectedOf([c])[0]!
    // A: `.optional()` + typed `{ tag: string | null }` holding null: rejected, as on the web.
    const a = find(TYPED_CELLS, '[typed] string.optional() {null} ← null')
    expect([expected(a), webVerdict('z', a)]).toEqual(['fail:f', 'fail:f'])
    // B: `.nullable()` + typed `{ tag?: string }` left out: rejected, as on the web.
    const b = find(TYPED_CELLS, '[typed] string.nullable() {absent} ← absent')
    expect([expected(b), webVerdict('z', b)]).toEqual(['fail:f', 'fail:f'])
    // C: `.optional()` + literal `{ tag }` with `tag: string | undefined` holding undefined: accepted, as on the web.
    const cc = find(LITVAR_CELLS, '[litvar] string.optional() {absent} ← absent')
    expect([expected(cc), webVerdict('z', cc)]).toEqual(['ok:nil', 'ok:nil'])
    // A typed `.nullable().default(d)` property `f?: T` left out now takes the default; only `f?: T | null` cannot.
    expect(expected(find(TYPED_CELLS, '[typed] string.nullable().default(d) {absent} ← absent'))).toBe('ok:"d"')
    expect(expected(find(TYPED_CELLS, '[typed] string.nullable().default(d) {either} ← absent'))).toBe('ok:nil')
  })
})

describe('null / absent / value × presence modifier — the native emit', () => {
  it('lowers every chain the s DSL shares with zod (warning only for an object default), and the s DSL emits the same structs', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const zod = schemaCode(ZOD_SHARED_SRC, target)
      expect(zod.warnings).toHaveLength(4)
      expect(zod.warnings.every((w) => w.includes('.default()') && w.includes('S_object_'))).toBe(true)
      const sd = schemaCode(S_SRC, target)
      expect(sd.warnings.map((w) => w.replace(/^s declaration/, 'zodSchema declaration'))).toEqual(zod.warnings)
      expect(sd.code).toBe(zod.code)
    }
  })

  it('warns by name for exactly what it does not lower: .catch() beyond an absent key, an object .default() / .catch()', () => {
    const { warnings } = schemaCode(ZOD_SRC, 'swift')
    const catches = warnings.filter((w) => w.includes('.catch()') && w.includes('ABSENT key only'))
    const notLiteral = warnings.filter((w) => w.includes('value is not a literal'))
    expect(catches).toHaveLength(KINDS.length)
    // The object kind's four `.default({ … })` chains and its `.catch({ … })`.
    expect(notLiteral).toHaveLength(5)
    expect(notLiteral.every((w) => w.includes('S_object_'))).toBe(true)
    expect(notLiteral.filter((w) => w.includes('.catch()'))).toHaveLength(1)
    expect(warnings).toHaveLength(catches.length + notLiteral.length)
  })

  it('warns at the parse site for a nil whose TypeScript type is both optional and nullable, and only there', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const extra = (src: string): string[] => {
        const base = new Set(schemaCode(ZOD_SRC, target).warnings)
        return schemaCode(src, target).warnings.filter((w) => !base.has(w))
      }
      const typed = extra(TYPED_SRC)
      expect(typed).toHaveLength(KINDS.length * CHAINS.length)
      expect(typed.every((w) => /property `(box\.)?f`/.test(w) && w.includes('both optional and nullable'))).toBe(true)
      const litvar = extra(LITVAR_SRC)
      expect(litvar).toHaveLength(KINDS.length * CHAINS.length)
      expect(litvar.every((w) => w.includes('`f`') && w.includes('both optional and nullable'))).toBe(true)
    }
  })

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every cell of the JSON-text path gives the web verdict and value',
    () => {
      const { code } = schemaCode(ZOD_SRC, 'swift')
      const { out, warnings } = runSwiftSchema(code, `${swiftHelpers}\n${swiftJsonMain()}`)
      expect(out).toHaveLength(JSON_CELLS.length)
      expect(mismatches(JSON_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every cell of the object-literal path gives the web verdict and value',
    () => {
      const { code } = schemaCode(LITERAL_SRC, 'swift')
      const { out, warnings } = runSwiftSchema(code, `${swiftHelpers}\n${swiftLiteralMain()}`)
      expect(out).toHaveLength(LITERAL_CELLS.length)
      expect(mismatches(LITERAL_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every cell of the typed path gives the web verdict and value',
    () => {
      const { code } = schemaCode(TYPED_SRC, 'swift')
      const { out, warnings } = runSwiftSchema(code, `${swiftHelpers}\n${swiftTypedMain()}`, { collections: true })
      expect(out).toHaveLength(TYPED_CELLS.length)
      expect(mismatches(TYPED_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every cell of the literal-with-variable path gives the web verdict and value',
    () => {
      const { code } = schemaCode(LITVAR_SRC, 'swift')
      const { out, warnings } = runSwiftSchema(code, `${swiftHelpers}\n${swiftLitvarMain()}`, { collections: true })
      expect(out).toHaveLength(LITVAR_CELLS.length)
      expect(mismatches(LITVAR_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunKotlinSchema())(
    'Kotlin: every cell of the JSON-text path gives the web verdict and value',
    () => {
      const { code } = schemaCode(ZOD_SRC, 'kotlin')
      const { decls, calls } = kotlinChunks('jsonCells', kotlinJsonCases())
      const { out, warnings } = runKotlinSchema(`${code}\n\n${kotlinHelpers}\n\n${decls}`, calls)
      expect(out).toHaveLength(JSON_CELLS.length)
      expect(mismatches(JSON_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunKotlinSchema())(
    'Kotlin: every cell of the object-literal path gives the web verdict and value',
    () => {
      const { code } = schemaCode(LITERAL_SRC, 'kotlin')
      const { decls, calls } = kotlinChunks('literalCells', kotlinLiteralCases())
      const { out, warnings } = runKotlinSchema(`${code}\n\n${kotlinHelpers}\n\n${decls}`, calls)
      expect(out).toHaveLength(LITERAL_CELLS.length)
      expect(mismatches(LITERAL_CELLS, out)).toEqual([])
      // The harness's own unused parameter (see LITERAL_SRC) is the only diagnostic allowed.
      expect(warnings.filter((w) => !/Parameter 'n' is never used/.test(w))).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunKotlinTypedSchema())(
    'Kotlin: every cell of the typed path gives the web verdict and value (the real kotlinx serializer)',
    () => {
      const { code } = schemaCode(TYPED_SRC, 'kotlin', { keepSerialization: true })
      const { decls, calls } = kotlinChunks('typedCells', kotlinTypedCases())
      const { out, warnings } = runKotlinTypedSchema(`${code}\n\n${kotlinHelpers}\n\n${decls}`, calls)
      expect(out).toHaveLength(TYPED_CELLS.length)
      expect(mismatches(TYPED_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunKotlinTypedSchema())(
    'Kotlin: every cell of the literal-with-variable path gives the web verdict and value (the real kotlinx serializer)',
    () => {
      const { code } = schemaCode(LITVAR_SRC, 'kotlin', { keepSerialization: true })
      const { decls, calls } = kotlinChunks('litvarCells', kotlinLitvarCases())
      const { out, warnings } = runKotlinTypedSchema(`${code}\n\n${kotlinHelpers}\n\n${decls}`, calls)
      expect(out).toHaveLength(LITVAR_CELLS.length)
      expect(mismatches(LITVAR_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )
})
