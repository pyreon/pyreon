// A JSON `null`, an absent key and a value, for every field kind and every presence modifier — the native `parse()`
// must give the web's verdict AND the web's value, on both targets, by EXECUTION (#4975).
//
// The web rule (zod and `@pyreon/validate` agree, pinned below): `.optional()` accepts an absent key and REJECTS
// `null`; `.nullable()` accepts `null` and still REQUIRES the key; `.nullish()` (or `.nullable().optional()`) accepts
// both. `.default(d)` makes an absent key parse to `d` wherever it sits in the chain (`.nullable().default(d)` still
// accepts `null`, `.optional().default(d)` still rejects it), and `.catch(d)` makes an absent key `d` as well.
//
// Input reaches `parse` in FIVE shapes, each a path of its own natively:
//   - JSON TEXT (a decoded response): Swift `JSONSerialization` (`null` is `NSNull`), Kotlin the runtime's reader.
//   - an object LITERAL of constants (`S.parse({ f: null, id: 'i' })`): a `[String: Any]` / `Map<String, Any?>` literal.
//     `{ f: undefined }` is an absent key, as on the web: the key is left out.
//   - an object literal holding a VARIABLE (`S.parse({ f: v, id: 'i' })`, the everyday `{ name: name() }`): what a nil
//     `v` is comes from its TypeScript type, settled at emit: `T | undefined` leaves the key out, `T | null` writes
//     `null`, and `T | null | undefined` writes `null` with a build warning (its nil may be either on the web). A
//     `Record` of structs held in a variable is a typed value (below).
//   - an object literal holding an EXPRESSION that makes its own nil (`b ? v : undefined`, `b ? v : null`,
//     `v ?? undefined`, a nested ternary under parentheses and an `as` cast): its nil is read from its branches, with
//     the same three rules.
//   - a TYPED value (`S.parse(pet)` with `pet: Pet`): a struct / data class converted by `pyreonSchemaInput`, told per
//     property by the emit what the TypeScript type says a nil is: `f?: T` → an absent key, `f: T | null` → `null`.
//     Only `f?: T | null` stays ambiguous: its nil reaches `parse` as a typed nil, read as the `null` when the field
//     accepts one and else as an absent key, with a build warning at the parse site.
//
// The matrix: 11 field kinds (string, number, int, boolean, nested object, array, array of objects, record, a record
// with nullable values, a field INSIDE a nested object, and a field inside every value of a RECORD of objects) × 10
// modifier chains, × 4 inputs (absent, null, a value, a value of the wrong type) on the JSON path and those plus
// `undefined` on the literal path, × every TypeScript shape (`f: T`, `f?: T`, `f: T | null`, `f?: T | null`; for a
// variable `T | undefined`, `T | null`, `T | null | undefined`) holding a value and each nil it allows on the typed and
// variable paths, and × every expression form holding a value and each nil it makes. Each cell is `ok:<value>` — the
// parsed field rendered as JSON, `nil` for no value — or `fail:<field>`.
//
// Known, pinned differences (each asserted to give its documented native result, not skipped, and warned at build time):
//   - `.catch(d)` substitutes `d` for a `null` or a wrong-typed value on the web; natively only the absent key is
//     lowered, so those cells fail.
//   - an object `.default({ … })` / `.catch({ … })` is not lowered: the absent key parses to nil.
//   - a nil whose TypeScript type is both optional and nullable (or an expression that can make both) is read as
//     described above, which differs from the web where the web's value was the other one; warned only where the
//     schema parses an absent key and a `null` differently.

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
  /** The field lives inside every value of `byId: X.record(X.string(), X.object({ … }))` (the cells use one key, `a`). */
  readonly inRecord?: true
}

const q = '"\\""'

const KINDS: readonly Kind[] = [
  {
    name: 'string',
    schema: 'X.string()',
    value: 'v',
    wrong: 7,
    dflt: `'d'`,
    swift: 'q(x)',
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
    swift: 'obj("y", x.y)',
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
    swift: 'list(x.map(q))',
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
    swift: 'list(x.map { obj("k", $0.k) })',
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
    swift: 'record(x.mapValues(num))',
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
    swift: 'record(x.mapValues { v in v.map(q) ?? "null" })',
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
    swift: 'q(x)',
    kotlin: `${q} + x + ${q}`,
    nested: true,
    ts: 'string',
    typed: { value: 'w', swift: '"w"', kotlin: '"w"' },
  },
  {
    name: 'inRecord',
    schema: 'X.string()',
    value: 'r',
    wrong: 4,
    dflt: `'d'`,
    swift: 'q(x)',
    kotlin: `${q} + x + ${q}`,
    inRecord: true,
    ts: 'string',
    typed: { value: 'r', swift: '"r"', kotlin: '"r"' },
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

type Path = 'json' | 'literal' | 'typed' | 'litvar' | 'litexpr' | 'typedmap' | 'untyped' | 'lithoist' | 'spread'
/** `undefined`: the key is present and holds `undefined` (only a source literal can write it; JSON cannot). */
type Input = 'absent' | 'undefined' | 'null' | 'value' | 'wrong type'
/**
 * What the TypeScript type of a typed property / a literal's variable says a nil is: `required` (no nil), `absent`
 * (`f?: T`, `T | undefined`), `null` (`T | null`) or `either` (`f?: T | null`, `T | null | undefined`).
 */
type Shape = 'required' | 'absent' | 'null' | 'either'

/**
 * The expressions that make their own nil, on the `litexpr` path: what they write in place of `f`, and the shape of the
 * nil they make (`either`: both, by a nested ternary under parentheses and an `as` cast).
 */
type ExprForm = 'tern-undefined' | 'tern-null' | 'coalesce-undefined' | 'nested-both'

const EXPR_FORMS: readonly { readonly form: ExprForm; readonly shape: Shape }[] = [
  { form: 'tern-undefined', shape: 'absent' },
  { form: 'tern-null', shape: 'null' },
  { form: 'coalesce-undefined', shape: 'absent' },
  { form: 'nested-both', shape: 'either' },
]

interface Cell {
  readonly path: Path
  readonly kind: Kind
  readonly chain: Chain
  readonly binding: string
  readonly input: Input
  /** The typed and litvar paths: the property's / variable's TypeScript shape. */
  readonly shape?: Shape
  /** The litexpr path: the expression. */
  readonly form?: ExprForm
  /** The object the web parses, as a JS value. */
  readonly object: Record<string, unknown>
  readonly label: string
}

const ABSENT = Symbol('absent')
const binding = (k: Kind, m: number): string => `S_${k.name}_${m}`

/** Where the field sits: at the top, inside `box`, or inside the record value `byId.a`. */
function place(k: Kind, field: Record<string, unknown>): Record<string, unknown> {
  if (k.nested) return { id: 'i', box: field }
  if (k.inRecord) return { id: 'i', byId: { a: field } }

  return { ...field, id: 'i' }
}

/** The object a cell parses: the field set to `v` (or left out, or present as `undefined`), plus a required `id`. */
function objectFor(k: Kind, v: unknown, undefinedKey = false): Record<string, unknown> {
  return place(k, undefinedKey ? { f: undefined } : v === ABSENT ? {} : { f: v })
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
  readonly form?: ExprForm
}

const cellOf = ({ path, kind, chain, m, input, v, shape, form }: CellSpec): Cell => ({
  path,
  kind,
  chain,
  binding: binding(kind, m),
  input,
  ...(shape ? { shape } : {}),
  ...(form ? { form } : {}),
  object: objectWith(kind, v),
  label: `[${path}] ${kind.name}${chain.name}${form ? ` <${form}>` : shape ? ` {${shape}}` : ''} ← ${input}`,
})

const JSON_CELLS: Cell[] = KINDS.flatMap((kind) =>
  CHAINS.flatMap((chain, m) => fourInputs(kind, kind.value).map(([input, v]) => cellOf({ path: 'json', kind, chain, m, input, v }))),
)

/** The literal path: the JSON path's inputs, plus a key written as `undefined` (`{ f: undefined }`, an absent key on the web). */
const LITERAL_CELLS: Cell[] = KINDS.flatMap((kind) =>
  CHAINS.flatMap((chain, m) =>
    [...fourInputs(kind, kind.value), ['undefined', UNDEFINED] as const].map(([input, v]) => cellOf({ path: 'literal', kind, chain, m, input, v })),
  ),
)

/** The nil value of a typed / variable cell: absent → the key left out (typed) or holding `undefined` (a literal). */
const nilOf = (input: Input, absent: unknown): unknown => (input === 'null' ? null : absent)

/** A typed property of every shape, crossed against every chain, holding a value and each nil its type allows. */
const TYPED_CELLS: Cell[] = KINDS.flatMap((kind) =>
  CHAINS.flatMap((chain, m) =>
    SHAPES.flatMap((shape) =>
      TYPED_INPUTS[shape].map((input) =>
        cellOf({ path: 'typed', kind, chain, m, input, v: input === 'value' ? kind.typed.value : nilOf(input, ABSENT), shape }),
      ),
    ),
  ),
)

/**
 * A literal whose `f` is a VARIABLE: `T | undefined` (its nil is `undefined`, the key present), `T | null`, or both
 * (its nil may be either on the web), holding a value or its nil. For the record kind the variable is the whole
 * `Record` (`{ id, byId: r }`, `r: Record<string, B>`), whose values' `f` has each typed property shape: a typed
 * value inside a literal, read with the typed path's rules.
 */
const LITVAR_CELLS: Cell[] = KINDS.flatMap((kind) =>
  CHAINS.flatMap((chain, m) =>
    (kind.inRecord ? SHAPES : VAR_SHAPES).flatMap((shape) =>
      TYPED_INPUTS[shape].map((input) =>
        cellOf({
          path: 'litvar',
          kind,
          chain,
          m,
          input,
          v: input === 'value' ? kind.typed.value : nilOf(input, kind.inRecord ? ABSENT : UNDEFINED),
          shape,
        }),
      ),
    ),
  ),
)

/** A literal whose `f` is an EXPRESSION that makes its own nil (see {@link ExprForm}), holding a value or each nil. */
const LITEXPR_CELLS: Cell[] = KINDS.flatMap((kind) =>
  CHAINS.flatMap((chain, m) =>
    EXPR_FORMS.flatMap(({ form, shape }) =>
      TYPED_INPUTS[shape].map((input) =>
        cellOf({ path: 'litexpr', kind, chain, m, input, v: input === 'value' ? kind.typed.value : nilOf(input, UNDEFINED), shape, form }),
      ),
    ),
  ),
)

/**
 * A typed value whose `box` is a `Record<string, string | null>` (`null`) or `Record<string, string | undefined>`
 * (`absent`) read by the nested-object kind's `z.object` FIELD: a map value is never a missing property, and both
 * converters write a map like a struct (review 5, finding 2).
 */
const MAP_KIND = KINDS.find((k) => k.nested)!

const TYPEDMAP_CELLS: Cell[] = CHAINS.flatMap((chain, m) =>
  (['null', 'absent'] as const).flatMap((shape) =>
    (['value', shape] as const).map((input) =>
      cellOf({ path: 'typedmap', kind: MAP_KIND, chain, m, input, v: input === 'value' ? MAP_KIND.typed.value : nilOf(input, UNDEFINED), shape }),
    ),
  ),
)

/**
 * A literal holding a variable typed `any`: its nil cannot be settled at build time, so on both targets it is a JSON
 * `null` (`pyreonSchemaUntyped`; a Swift nil arrives as a boxed optional), pinned and warned.
 */
const UNTYPED_KINDS = KINDS.filter((k) => k.name === 'string' || k.nested)

const UNTYPED_CELLS: Cell[] = UNTYPED_KINDS.flatMap((kind) =>
  CHAINS.flatMap((chain, m) =>
    (['value', 'undefined', 'null'] as const).map((input) =>
      cellOf({ path: 'untyped', kind, chain, m, input, v: input === 'value' ? kind.typed.value : input === 'null' ? null : UNDEFINED }),
    ),
  ),
)

/**
 * The same expressions stored in a `const` first (`const t = b ? v : undefined; S.parse({ f: t })`): the const's
 * inferred type carries the nil (review 5, finding 1). A form the inference cannot type (the nested one) is untyped,
 * written as `null` and warned, the same as inline.
 */
const HOIST_KINDS = KINDS.filter((k) => ['string', 'object', 'inNested', 'inRecord'].includes(k.name))

const LITHOIST_CELLS: Cell[] = LITEXPR_CELLS.filter((c) => HOIST_KINDS.includes(c.kind)).map((c) => ({
  ...c,
  path: 'lithoist',
  label: c.label.replace('[litexpr]', '[lithoist]'),
}))

/** The field declaration of one schema, in the `X` DSL. */
function shapeOf(k: Kind, chain: Chain): string {
  const f = `f: ${k.schema}${chain.mod(k)}`
  if (k.nested) return `{ id: X.string(), box: X.object({ ${f} }) }`
  if (k.inRecord) return `{ id: X.string(), byId: X.record(X.string(), X.object({ ${f} })) }`

  return `{ ${f}, id: X.string() }`
}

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
 * A JS value as SOURCE text. Not `JSON.stringify`: it drops a key holding `undefined`, and the literal path must write
 * `{ f: undefined }` as such.
 */
function sourceOf(v: unknown): string {
  if (v === undefined) return 'undefined'
  if (Array.isArray(v)) return `[${v.map(sourceOf).join(', ')}]`
  if (v !== null && typeof v === 'object') {
    return `{ ${Object.entries(v as Record<string, unknown>)
      .map(([k, x]) => `${k}: ${sourceOf(x)}`)
      .join(', ')} }`
  }

  return JSON.stringify(v)
}

/**
 * The literal path: one function per cell, parsing the cell's object written as a source literal. It takes a (unused)
 * parameter: an exported zero-parameter function is lowered as a component.
 */
const LITERAL_SRC = `${ZOD_SRC}
${LITERAL_CELLS.map((c, i) => `export function lit_${i}(n: number) { return ${c.binding}.parse(${sourceOf(c.object)}) }`).join('\n')}
`

/** A property / variable type of `shape` over the kind's TypeScript type. */
const tsType = (k: Kind, shape: Shape): string => `${k.ts}${shape === 'null' || shape === 'either' ? ' | null' : ''}`

/** The typed path's property declaration. */
const tsProp = (k: Kind, shape: Shape): string => `f${shape === 'absent' || shape === 'either' ? '?' : ''}: ${tsType(k, shape)}`

const typedName = (k: Kind, m: number, shape: Shape): string => `${k.name}_${m}_${shape}`

/** The interfaces of a typed cell: the value `I_<n>`, and the `B_<n>` holding `f` for a nested or record kind. */
function typedDecls(k: Kind, m: number, shape: Shape): string {
  const n = typedName(k, m, shape)
  if (k.nested) return `export interface B_${n} { ${tsProp(k, shape)} }\nexport interface I_${n} { id: string; box: B_${n} }`
  if (k.inRecord) return `export interface B_${n} { ${tsProp(k, shape)} }\nexport interface I_${n} { id: string; byId: Record<string, B_${n}> }`

  return `export interface I_${n} { ${tsProp(k, shape)}; id: string }`
}

const TYPED_SRC = `${ZOD_SRC}
export interface Y { y: string }
export interface O { k: string }
${KINDS.flatMap((k) => CHAINS.flatMap((_, m) => SHAPES.map((shape) => typedDecls(k, m, shape)))).join('\n')}
${KINDS.flatMap((k) => CHAINS.flatMap((_, m) => SHAPES.map((shape) => `export function typed_${typedName(k, m, shape)}(p: I_${typedName(k, m, shape)}) { return ${binding(k, m)}.parse(p) }`))).join('\n')}
`

/** A literal-with-variable function's parameter type: `T | undefined`, `T | null`, or both. */
const varType = (k: Kind, shape: Shape): string =>
  shape === 'absent' ? `${k.ts} | undefined` : shape === 'null' ? `${k.ts} | null` : `${k.ts} | null | undefined`

/** The literal a variable / expression cell writes around `f`'s value text. */
function literalAround(k: Kind, value: string): string {
  if (k.nested) return `{ id: 'i', box: { f: ${value} } }`
  if (k.inRecord) return `{ id: 'i', byId: { a: { f: ${value} } } }`

  return `{ f: ${value}, id: 'i' }`
}

function litvarFn(k: Kind, m: number, shape: Shape): string {
  const n = typedName(k, m, shape)
  if (k.inRecord) return `export function litvar_${n}(r: Record<string, B_${n}>) { return ${binding(k, m)}.parse({ id: 'i', byId: r }) }`

  return `export function litvar_${n}(v: ${varType(k, shape)}) { return ${binding(k, m)}.parse(${literalAround(k, 'v')}) }`
}

const LITVAR_SRC = `${ZOD_SRC}
export interface Y { y: string }
export interface O { k: string }
${KINDS.filter((k) => k.inRecord)
  .flatMap((k) => CHAINS.flatMap((_, m) => SHAPES.map((shape) => `export interface B_${typedName(k, m, shape)} { ${tsProp(k, shape)} }`)))
  .join('\n')}
${KINDS.flatMap((k) => CHAINS.flatMap((_, m) => (k.inRecord ? SHAPES : VAR_SHAPES).map((shape) => litvarFn(k, m, shape)))).join('\n')}
`

/** The source of an {@link ExprForm} over `v` (typed `T`, or `T | null` for `??`), `b` and `c`. */
function exprOf(k: Kind, form: ExprForm): string {
  if (form === 'tern-undefined') return 'b ? v : undefined'
  if (form === 'tern-null') return 'b ? v : null'
  if (form === 'coalesce-undefined') return 'v ?? undefined'

  return `(b ? v : (c ? null : undefined)) as ${k.ts} | null | undefined`
}

const exprName = (k: Kind, m: number, form: ExprForm): string => `litexpr_${k.name}_${m}_${form.replace(/-/g, '_')}`

const LITEXPR_SRC = `${ZOD_SRC}
export interface Y { y: string }
export interface O { k: string }
${KINDS.flatMap((k) =>
  CHAINS.flatMap((_, m) =>
    EXPR_FORMS.map(
      ({ form }) =>
        `export function ${exprName(k, m, form)}(v: ${form === 'coalesce-undefined' ? `${k.ts} | null` : k.ts}, b: boolean, c: boolean) { return ${binding(k, m)}.parse(${literalAround(k, exprOf(k, form))}) }`,
    ),
  ),
).join('\n')}
`

const mapName = (m: number, shape: Shape): string => `M_${m}_${shape}`

const TYPEDMAP_SRC = `${ZOD_SRC}
${CHAINS.flatMap((_, m) =>
  (['null', 'absent'] as const).map(
    (shape) =>
      `export interface ${mapName(m, shape)} { id: string; box: Record<string, string | ${shape === 'null' ? 'null' : 'undefined'}> }\nexport function typedmap_${mapName(m, shape)}(p: ${mapName(m, shape)}) { return ${binding(MAP_KIND, m)}.parse(p) }`,
  ),
).join('\n')}
`

const UNTYPED_SRC = `${ZOD_SRC}
${UNTYPED_KINDS.flatMap((k) =>
  CHAINS.map((_, m) => `export function untyped_${k.name}_${m}(v: any) { return ${binding(k, m)}.parse(${literalAround(k, 'v')}) }`),
).join('\n')}
`

const hoistName = (k: Kind, m: number, form: ExprForm): string => exprName(k, m, form).replace('litexpr_', 'lithoist_')

const LITHOIST_SRC = `${ZOD_SRC}
export interface Y { y: string }
export interface O { k: string }
${HOIST_KINDS.flatMap((k) =>
  CHAINS.flatMap((_, m) =>
    EXPR_FORMS.map(
      ({ form }) =>
        `export function ${hoistName(k, m, form)}(v: ${form === 'coalesce-undefined' ? `${k.ts} | null` : k.ts}, b: boolean, c: boolean) { const t = ${exprOf(k, form)}; return ${binding(k, m)}.parse(${literalAround(k, 't')}) }`,
    ),
  ),
).join('\n')}
`

/**
 * An object literal with SPREADS (review 7): every part keeps its own nil rule, merged in source order as JS spreads
 * merge. `b` / `b2` are typed values (the whole input for a top-level kind, the `box` for the nested one) of a shape
 * (`absent` `f?: T`, `null` `f: T | null`, `either` `f?: T | null`); `v` a variable of a shape; `r` a `Record`.
 *   - `over-undefined` / `over-null`: `{ ...b, f: undefined | null }` — the override's nil, whatever `b`'s type says.
 *   - `over-var`: `{ ...b, f: v }` — `v`'s type says what its nil is (both: written as `null`, warned).
 *   - `under-undefined` / `under-null`: `{ f: undefined | null, ...b }` — `b` wins when it has the key; a nil its type
 *     says is absent is a missing key, so the earlier field stays (the web value has no such key).
 *   - `multi`: `{ ...b, ...b2 }` — the later spread's keys win, the same rule.
 *   - `record`: `{ ...r, id: 'i' }` — a `Record`'s nil value is what its value type says.
 *   - `cond`: `c ? { ...b, f: undefined } : b` — a conditional with an object-literal branch, branch by branch.
 */
type SpreadForm = 'over-undefined' | 'over-null' | 'over-var' | 'under-undefined' | 'under-null' | 'multi' | 'record' | 'cond'
type BaseInput = 'value' | 'absent' | 'null'

interface SpreadCell extends Cell {
  /** The function's parameters, in TypeScript, and its argument text. */
  readonly params: string
  readonly arg: string
  /** The native arguments of the call. */
  readonly swift: string
  readonly kotlin: string
}

const SPREAD_KINDS = KINDS.filter((k) => ['string', 'object', 'inNested'].includes(k.name))
const BASE_SHAPES: readonly Shape[] = ['absent', 'null', 'either']

/** A base's type name: the whole input (a top-level kind) or the `box` (the nested kind). */
const spreadBase = (k: Kind, shape: Shape): string => `SP_${k.name}_${shape}`

/** A base as a JS value: `f` set, left out (`absent`), or `null`. */
function baseJs(k: Kind, input: BaseInput): Record<string, unknown> {
  const f = input === 'absent' ? {} : { f: input === 'null' ? null : k.typed.value }
  return k.nested ? f : { ...f, id: 'i' }
}

/** A base constructed natively (`f` left out for an absent key, nil for `null`). */
function baseNative(k: Kind, shape: Shape, input: BaseInput, target: 'swift' | 'kotlin'): string {
  const lit = varNative(k, input === 'null' ? 'null' : 'value', target)
  const parts = [...(input === 'absent' ? [] : [target === 'swift' ? `f: ${lit}` : `f = ${lit}`]), ...(k.nested ? [] : [target === 'swift' ? 'id: "i"' : 'id = "i"'])]

  return `${spreadBase(k, shape)}(${parts.join(', ')})`
}

/** The value a variable of `shape` holds: the kind's value, or its nil. */
function varNative(k: Kind, input: Input, target: 'swift' | 'kotlin'): string {
  if (input === 'value') return target === 'swift' ? k.typed.swift : k.typed.kotlin

  return target === 'swift' ? 'nil' : 'null'
}

/** What `f` is in the object the web parses: a value, a missing key, a key holding `undefined`, or `null`. */
function fInputOf(k: Kind, object: Record<string, unknown>): Input {
  const holder = (k.nested ? object.box : object) as Record<string, unknown>
  if (!('f' in holder)) return 'absent'
  return holder.f === undefined ? 'undefined' : holder.f === null ? 'null' : 'value'
}

let spreadIndex = 0

/** One spread cell: `inner` is the spread object (for the nested kind, the `box`), `innerJs` its JS value. */
function spreadCell(
  k: Kind,
  chain: Chain,
  m: number,
  detail: string,
  spec: { params: string; inner: string; innerJs: Record<string, unknown>; swift: string; kotlin: string; shape?: Shape },
): SpreadCell {
  const object = k.nested ? { id: 'i', box: spec.innerJs } : spec.innerJs
  const input = fInputOf(k, object)
  const i = spreadIndex++

  return {
    path: 'spread',
    kind: k,
    chain,
    binding: binding(k, m),
    input,
    ...(spec.shape ? { shape: spec.shape } : {}),
    object,
    label: `[spread] ${k.name}${chain.name} <${detail}> ← ${input} #${i}`,
    params: spec.params,
    arg: k.nested ? `{ id: 'i', box: ${spec.inner} }` : spec.inner,
    swift: spec.swift,
    kotlin: spec.kotlin,
  }
}

const NIL_INPUT: Record<Shape, readonly BaseInput[]> = { required: ['value'], absent: ['value', 'absent'], null: ['value', 'null'], either: ['value', 'absent', 'null'] }

/** The parameter declaring a base `b` of `shape`. */
const baseParam = (k: Kind, shape: Shape): string => `b: ${spreadBase(k, shape)}`

/** A base constructed natively on both targets. */
const baseBoth = (k: Kind, shape: Shape, input: BaseInput): { swift: string; kotlin: string } => ({
  swift: baseNative(k, shape, input, 'swift'),
  kotlin: baseNative(k, shape, input, 'kotlin'),
})

/** `{ ...b, f: undefined | null }` over every base shape (holding a value), and `{ ...b, f: v }` over every variable shape. */
function overCells(k: Kind, chain: Chain, m: number): SpreadCell[] {
  const cells: SpreadCell[] = []
  for (const nil of ['undefined', 'null'] as const) {
    for (const shape of BASE_SHAPES) {
      cells.push(spreadCell(k, chain, m, `over-${nil} {${shape}}`, { params: baseParam(k, shape), inner: `{ ...b, f: ${nil} }`, innerJs: { ...baseJs(k, 'value'), f: nil === 'null' ? null : undefined }, ...baseBoth(k, shape, 'value') }))
    }
  }
  // The variable's shape decides, never the base's.
  for (const shape of ['absent', 'null'] as const) {
    for (const vShape of VAR_SHAPES) {
      for (const input of TYPED_INPUTS[vShape]) {
        const n = baseBoth(k, shape, 'value')
        cells.push(
          spreadCell(k, chain, m, `over-var {${shape}} v{${vShape}}`, {
            params: `${baseParam(k, shape)}, v: ${varType(k, vShape)}`,
            inner: '{ ...b, f: v }',
            innerJs: { ...baseJs(k, 'value'), f: input === 'value' ? k.typed.value : nilOf(input, undefined) },
            swift: `${n.swift}, ${varNative(k, input, 'swift')}`,
            kotlin: `${n.kotlin}, ${varNative(k, input, 'kotlin')}`,
            shape: vShape,
          }),
        )
      }
    }
  }

  return cells
}

/** `{ f: undefined | null, ...b }`: the base wins where it has the key. */
function underCells(k: Kind, chain: Chain, m: number): SpreadCell[] {
  return (['undefined', 'null'] as const).flatMap((nil) =>
    (['absent', 'null'] as const).flatMap((shape) =>
      NIL_INPUT[shape].map((input) =>
        spreadCell(k, chain, m, `under-${nil} {${shape}}`, { params: baseParam(k, shape), inner: `{ f: ${nil}, ...b }`, innerJs: { f: nil === 'null' ? null : undefined, ...baseJs(k, input) }, ...baseBoth(k, shape, input) }),
      ),
    ),
  )
}

/** `{ ...b, ...b2 }`: the later spread's keys win. */
function multiCells(k: Kind, chain: Chain, m: number): SpreadCell[] {
  return ([['absent', 'null'], ['null', 'absent']] as const).flatMap(([first, second]) =>
    NIL_INPUT[second].map((input) => {
      const a = baseBoth(k, first, 'value')
      const b2 = baseBoth(k, second, input)
      return spreadCell(k, chain, m, `multi {${first}} {${second}}`, {
        params: `${baseParam(k, first)}, b2: ${spreadBase(k, second)}`,
        inner: '{ ...b, ...b2 }',
        innerJs: { ...baseJs(k, 'value'), ...baseJs(k, input) },
        swift: `${a.swift}, ${b2.swift}`,
        kotlin: `${a.kotlin}, ${b2.kotlin}`,
      })
    }),
  )
}

/** `c ? { ...b, f: undefined } : b`, the whole input or the `box`. */
function condCells(k: Kind, chain: Chain, m: number): SpreadCell[] {
  return (['absent', 'null'] as const).flatMap((shape) =>
    ([[true, 'value'], ...NIL_INPUT[shape].map((x) => [false, x] as const)] as const).map(([c, input]) => {
      const n = baseBoth(k, shape, input)
      return spreadCell(k, chain, m, `cond {${shape}} ${c}`, {
        params: `${baseParam(k, shape)}, c: boolean`,
        inner: 'c ? { ...b, f: undefined } : b',
        innerJs: c ? { ...baseJs(k, input), f: undefined } : baseJs(k, input),
        swift: `${n.swift}, ${c}`,
        kotlin: `${n.kotlin}, ${c}`,
      })
    }),
  )
}

/** `{ ...r, id: 'i' }`: a `Record`'s nil value (the top-level string kind). */
function recordCells(k: Kind, chain: Chain, m: number): SpreadCell[] {
  return (['absent', 'null'] as const).flatMap((shape) =>
    TYPED_INPUTS[shape].map((input) => {
      const nil = (t: 'swift' | 'kotlin'): string => (input === 'value' ? '"v"' : t === 'swift' ? 'nil' : 'null')
      return spreadCell(k, chain, m, `record {${shape}}`, {
        params: `r: Record<string, string | ${shape === 'null' ? 'null' : 'undefined'}>`,
        inner: `{ ...r, id: 'i' }`,
        innerJs: { ...{ f: input === 'value' ? 'v' : nilOf(input, undefined) }, id: 'i' },
        swift: `["f": ${nil('swift')}]`,
        kotlin: `mutableMapOf<String, String?>("f" to ${nil('kotlin')})`,
      })
    }),
  )
}

function spreadCellsOf(k: Kind, chain: Chain, m: number): SpreadCell[] {
  if (k.name === 'object') return overCells(k, chain, m)

  return [
    ...overCells(k, chain, m),
    ...underCells(k, chain, m),
    ...multiCells(k, chain, m),
    ...condCells(k, chain, m),
    ...(k.name === 'string' ? recordCells(k, chain, m) : []),
  ]
}

const SPREAD_CELLS: SpreadCell[] = SPREAD_KINDS.flatMap((k) => CHAINS.flatMap((chain, m) => spreadCellsOf(k, chain, m)))

/** The kinds with `under` / `multi` cells: a spread typed `f?: T` after a part that writes `f`. */
const UNDER_KINDS = SPREAD_KINDS.filter((k) => k.name !== 'object')

const spreadFn = (c: SpreadCell): string => `spread_${SPREAD_CELLS.indexOf(c)}`

const SPREAD_SRC = `${ZOD_SRC}
export interface Y { y: string }
${SPREAD_KINDS.flatMap((k) => BASE_SHAPES.map((shape) => `export interface ${spreadBase(k, shape)} { ${tsProp(k, shape)}${k.nested ? '' : '; id: string'} }`)).join('\n')}
${SPREAD_CELLS.map((c) => `export function ${spreadFn(c)}(${c.params}) { return ${c.binding}.parse(${c.arg}) }`).join('\n')}
`

/** Where the failing field sits in the web's issue path: `f`, `box.f`, `byId.a.f`. */
const depthOf = (k: Kind): number => (k.nested ? 1 : k.inRecord ? 2 : 0)

/** The same schemas as live web values, built from the same text. */
function webParse(lib: 'z' | 's', cell: Cell): { ok: true; value: unknown } | { ok: false; field: string } {
  const schema = new Function(lib, `return ${lib}.object(${shapeOf(cell.kind, cell.chain).replace(/X\./g, `${lib}.`)})`)(lib === 'z' ? z : s)
  // The native error names the failing FIELD of the struct that threw (`f`, also inside `box`), not an element index
  // or a map key below it: the path entry at the field's depth.
  const depth = depthOf(cell.kind)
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
  const parsed = r.value as { f?: unknown; box?: { f?: unknown }; byId?: { a?: { f?: unknown } } }
  const f = cell.kind.nested ? parsed.box?.f : cell.kind.inRecord ? parsed.byId?.a?.f : parsed.f

  return `ok:${f === null || f === undefined ? 'nil' : JSON.stringify(f)}`
}

/**
 * The cell native code actually sees. A typed `either` property's nil cannot say which it was: it reads as the `null`
 * when the chain accepts one, else as an absent key (so does one inside a `Record` variable of a literal). A literal's
 * `either` variable or expression's nil is written as `null`.
 */
function effective(c: Cell): Cell {
  // An `any` variable's nil is a `null` on both targets, whichever the web held.
  if (c.path === 'untyped' && c.input === 'undefined') return { ...c, input: 'null', object: objectFor(c.kind, null) }
  if (c.shape !== 'either' || c.input === 'value') return c
  const literalNil = c.path === 'litexpr' || c.path === 'lithoist' || c.path === 'spread' || (c.path === 'litvar' && c.kind.inRecord !== true)
  const asNull = literalNil || c.chain.null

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
  const absentKey = c.input === 'absent' || c.input === 'undefined'
  if (!lowersDefault && absentKey && (c.chain.name.includes('.default(') || c.chain.name === '.catch(d)')) return 'ok:nil'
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
// Renderers as small typed functions: one long inline chain per cell is more than Xcode's swiftc type-checks "in
// reasonable time" on a loaded CI runner.
func q(_ s: String) -> String { "\\"" + s + "\\"" }
func list(_ items: [String]) -> String { "[" + items.joined(separator: ",") + "]" }
func obj(_ key: String, _ value: String) -> String { "{" + q(key) + ":" + q(value) + "}" }
/// A record with its values already rendered.
func record(_ x: [String: String]) -> String {
    var parts: [String] = []
    for (k, v) in x { parts.append(q(k) + ":" + v) }
    return "{" + parts.joined(separator: ",") + "}"
}
func verdict<T>(_ r: PyreonValidationResult<T>, _ ok: (T) -> String) -> String {
    r.ok ? "ok:" + ok(r.value) : "fail:" + (r.issues.first?.path ?? "?")
}`

const readOf = (c: Cell, target: 'swift' | 'kotlin' = 'swift'): string =>
  c.kind.nested ? 'v.box.f' : c.kind.inRecord ? (target === 'swift' ? 'v.byId["a"]!.f' : 'v.byId["a"]!!.f') : 'v.f'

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
/** The `B_<n>` value holding a typed cell's `f` (left out for an absent key, nil for `null`). */
function innerValue(c: Cell, target: 'swift' | 'kotlin'): string {
  const n = typedName(c.kind, CHAINS.indexOf(c.chain), c.shape!)
  const lit = c.input === 'null' ? (target === 'swift' ? 'nil' : 'null') : target === 'swift' ? c.kind.typed.swift : c.kind.typed.kotlin
  const f = c.input === 'absent' ? '' : target === 'swift' ? `f: ${lit}` : `f = ${lit}`

  return `B_${n}(${f})`
}

/** The typed value of a cell, constructed natively (`f` left out for an absent key, nil for `null`). */
function typedValue(c: Cell, target: 'swift' | 'kotlin'): string {
  const n = typedName(c.kind, CHAINS.indexOf(c.chain), c.shape!)
  if (c.kind.nested) {
    return target === 'swift' ? `I_${n}(id: "i", box: ${innerValue(c, target)})` : `I_${n}(id = "i", box = ${innerValue(c, target)})`
  }
  if (c.kind.inRecord) {
    return target === 'swift'
      ? `I_${n}(id: "i", byId: ["a": ${innerValue(c, target)}])`
      : `I_${n}(id = "i", byId = mutableMapOf("a" to ${innerValue(c, target)}))`
  }
  const lit = c.input === 'null' ? (target === 'swift' ? 'nil' : 'null') : target === 'swift' ? c.kind.typed.swift : c.kind.typed.kotlin
  const f = c.input === 'absent' ? '' : target === 'swift' ? `f: ${lit}` : `f = ${lit}`
  const id = target === 'swift' ? 'id: "i"' : 'id = "i"'

  return `I_${n}(${f ? `${f}, ` : ''}${id})`
}

/** The argument a litvar cell passes: the kind's typed value, or nil (for the record kind, the whole `Record`). */
function litvarArg(c: Cell, target: 'swift' | 'kotlin'): string {
  if (c.kind.inRecord) return target === 'swift' ? `["a": ${innerValue(c, target)}]` : `mutableMapOf("a" to ${innerValue(c, target)})`

  return c.input === 'value' ? (target === 'swift' ? c.kind.typed.swift : c.kind.typed.kotlin) : target === 'swift' ? 'nil' : 'null'
}

const litvarCall = (c: Cell, target: 'swift' | 'kotlin'): string =>
  `litvar_${typedName(c.kind, CHAINS.indexOf(c.chain), c.shape!)}(${litvarArg(c, target)})`

/**
 * The call of a litexpr cell: `v` (the kind's value, or nil for `??`), `b` (take `v`) and `c` (the nested form's `null`
 * branch over its `undefined` one).
 */
function litexprCall(c: Cell, target: 'swift' | 'kotlin'): string {
  const value = target === 'swift' ? c.kind.typed.swift : c.kind.typed.kotlin
  const nil = target === 'swift' ? 'nil' : 'null'
  const v = c.form === 'coalesce-undefined' && c.input !== 'value' ? nil : value
  const b = c.input === 'value'
  const cc = c.input === 'null'

  return `${exprName(c.kind, CHAINS.indexOf(c.chain), c.form!)}(${v}, ${b}, ${cc})`
}

const swiftTypedMain = (): string =>
  TYPED_CELLS.map(
    (c) => `print(verdict(typed_${typedName(c.kind, CHAINS.indexOf(c.chain), c.shape!)}(${typedValue(c, 'swift')})) { v in show(${readOf(c)}) { x in ${c.kind.swift} } })`,
  ).join('\n')

const swiftLitvarMain = (): string =>
  LITVAR_CELLS.map((c) => `print(verdict(${litvarCall(c, 'swift')}) { v in show(${readOf(c)}) { x in ${c.kind.swift} } })`).join('\n')

/** The typed-map value of a cell: `box` holding `f` (a value, or a nil map value). */
function typedmapCall(c: Cell, target: 'swift' | 'kotlin'): string {
  const n = mapName(CHAINS.indexOf(c.chain), c.shape!)
  const v = c.input === 'value' ? MAP_KIND.typed.swift : target === 'swift' ? 'nil' : 'null'

  return target === 'swift'
    ? `typedmap_${n}(${n}(id: "i", box: ["f": ${v}]))`
    : `typedmap_${n}(${n}(id = "i", box = mutableMapOf<String, String?>("f" to ${v})))`
}

const swiftTypedmapMain = (): string =>
  TYPEDMAP_CELLS.map((c) => `print(verdict(${typedmapCall(c, 'swift')}) { v in show(${readOf(c)}) { x in ${c.kind.swift} } })`).join('\n')

/** An untyped cell's call: the value, or a nil boxed as `Any` (what an untyped Swift variable holding nil is). */
const untypedCall = (c: Cell, target: 'swift' | 'kotlin'): string => {
  const name = `untyped_${c.kind.name}_${CHAINS.indexOf(c.chain)}`
  if (c.input === 'value') return `${name}(${target === 'swift' ? c.kind.typed.swift : c.kind.typed.kotlin})`

  return target === 'swift' ? `${name}(Optional<String>.none as Any)` : `${name}(null)`
}

const swiftUntypedMain = (): string =>
  UNTYPED_CELLS.map((c) => `print(verdict(${untypedCall(c, 'swift')}) { v in show(${readOf(c)}) { x in ${c.kind.swift} } })`).join('\n')

const hoistCall = (c: Cell, target: 'swift' | 'kotlin'): string => litexprCall(c, target).replace('litexpr_', 'lithoist_')

const swiftLithoistMain = (): string =>
  LITHOIST_CELLS.map((c) => `print(verdict(${hoistCall(c, 'swift')}) { v in show(${readOf(c)}) { x in ${c.kind.swift} } })`).join('\n')

const swiftLitexprMain = (): string =>
  LITEXPR_CELLS.map((c) => `print(verdict(${litexprCall(c, 'swift')}) { v in show(${readOf(c)}) { x in ${c.kind.swift} } })`).join('\n')

const swiftSpreadMain = (): string =>
  SPREAD_CELLS.map((c) => `print(verdict(${spreadFn(c)}(${c.swift})) { v in show(${readOf(c)}) { x in ${c.kind.swift} } })`).join('\n')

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
      `PyreonZodSchema_${c.binding}.safeParse(json(${kotlinLit(JSON.stringify(c.object))})).let { r -> r.getOrNull()?.let { v -> "ok:" + show(${readOf(c, 'kotlin')}) { x -> ${c.kind.kotlin} } } ?: failure(r.exceptionOrNull()) }`,
    ),
  )

const kotlinLiteralCases = (): string[] =>
  LITERAL_CELLS.map((c, i) => kotlinGuard(`verdict(lit_${i}(0)) { v -> show(${readOf(c, 'kotlin')}) { x -> ${c.kind.kotlin} } }`))

const kotlinTypedCases = (): string[] =>
  TYPED_CELLS.map((c) =>
    kotlinGuard(
      `verdict(typed_${typedName(c.kind, CHAINS.indexOf(c.chain), c.shape!)}(${typedValue(c, 'kotlin')})) { v -> show(${readOf(c, 'kotlin')}) { x -> ${c.kind.kotlin} } }`,
    ),
  )

const kotlinLitvarCases = (): string[] =>
  LITVAR_CELLS.map((c) => kotlinGuard(`verdict(${litvarCall(c, 'kotlin')}) { v -> show(${readOf(c, 'kotlin')}) { x -> ${c.kind.kotlin} } }`))

const kotlinTypedmapCases = (): string[] =>
  TYPEDMAP_CELLS.map((c) => kotlinGuard(`verdict(${typedmapCall(c, 'kotlin')}) { v -> show(${readOf(c, 'kotlin')}) { x -> ${c.kind.kotlin} } }`))

/** Kotlin types an `any` parameter `Any` (non-null): no caller can pass a nil, so only the value cells exist there. */
const KOTLIN_UNTYPED_CELLS = UNTYPED_CELLS.filter((c) => c.input === 'value')

const kotlinUntypedCases = (): string[] =>
  KOTLIN_UNTYPED_CELLS.map((c) => kotlinGuard(`verdict(${untypedCall(c, 'kotlin')}) { v -> show(${readOf(c, 'kotlin')}) { x -> ${c.kind.kotlin} } }`))

const kotlinLithoistCases = (): string[] =>
  LITHOIST_CELLS.map((c) => kotlinGuard(`verdict(${hoistCall(c, 'kotlin')}) { v -> show(${readOf(c, 'kotlin')}) { x -> ${c.kind.kotlin} } }`))

const kotlinLitexprCases = (): string[] =>
  LITEXPR_CELLS.map((c) => kotlinGuard(`verdict(${litexprCall(c, 'kotlin')}) { v -> show(${readOf(c, 'kotlin')}) { x -> ${c.kind.kotlin} } }`))

const kotlinSpreadCases = (): string[] =>
  SPREAD_CELLS.map((c) => kotlinGuard(`verdict(${spreadFn(c)}(${c.kotlin})) { v -> show(${readOf(c, 'kotlin')}) { x -> ${c.kind.kotlin} } }`))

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

  it('counts the cells of the spread path, and pins the review cases by hand', () => {
    const per = (k: string): number => SPREAD_CELLS.filter((c) => c.kind.name === k).length
    expect([per('string'), per('object'), per('inNested'), SPREAD_CELLS.length]).toEqual([420, 200, 380, 1000])
    const find = (label: string): Cell => {
      const c = SPREAD_CELLS.find((x) => x.label.replace(/ #\d+$/, '') === label)
      if (!c) throw new Error(`no cell ${label}`)
      return c
    }
    const both = (label: string): string[] => {
      const c = find(label)
      return [expectedOf([c])[0]!, webVerdict('z', c)]
    }
    // `Opt.parse({ ...q, tag: undefined })` passes and `Opt.parse({ ...p, tag: null })` fails, whatever `q` / `p` declare.
    expect(both('[spread] string.optional() <over-undefined {null}> ← undefined')).toEqual(['ok:nil', 'ok:nil'])
    expect(both('[spread] string.optional() <over-null {absent}> ← null')).toEqual(['fail:f', 'fail:f'])
    expect(both('[spread] string.nullable() <over-null {absent}> ← null')).toEqual(['ok:nil', 'ok:nil'])
    expect(both('[spread] string.optional() <over-var {null} v{absent}> ← undefined')).toEqual(['ok:nil', 'ok:nil'])
    // The base wins where it has the key, and only there.
    expect(both('[spread] string.optional() <under-undefined {null}> ← null')).toEqual(['fail:f', 'fail:f'])
    expect(both('[spread] string.nullable() <under-null {absent}> ← null')).toEqual(['ok:nil', 'ok:nil'])
    expect(both('[spread] inNested.optional() <over-undefined {null}> ← undefined')).toEqual(['ok:nil', 'ok:nil'])
  })

  it('counts the cells of each path', () => {
    expect([JSON_CELLS.length, LITERAL_CELLS.length, TYPED_CELLS.length, LITVAR_CELLS.length, LITEXPR_CELLS.length, TYPEDMAP_CELLS.length, UNTYPED_CELLS.length, LITHOIST_CELLS.length]).toEqual([
      440, 550, 880, 780, 990, 40, 60, 360,
    ])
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
    // A nil an EXPRESSION makes is the web's: `{ f: undefined }`, `b ? v : undefined`, `v ?? undefined` are absent keys,
    // `b ? v : null` is a `null` (round-4 review, finding 3).
    const web = (cells: readonly Cell[], label: string): string[] => {
      const c = find(cells, label)
      return [expected(c), webVerdict('z', c)]
    }
    expect(web(LITERAL_CELLS, '[literal] string.optional() ← undefined')).toEqual(['ok:nil', 'ok:nil'])
    expect(web(LITEXPR_CELLS, '[litexpr] string.optional() <tern-undefined> ← absent')).toEqual(['ok:nil', 'ok:nil'])
    expect(web(LITEXPR_CELLS, '[litexpr] string.optional() <coalesce-undefined> ← absent')).toEqual(['ok:nil', 'ok:nil'])
    expect(web(LITEXPR_CELLS, '[litexpr] string.nullable() <tern-null> ← null')).toEqual(['ok:nil', 'ok:nil'])
    // A `Record` of structs: a typed `{ f: string | null }` value holding null fails `.optional()`, as on the web
    // (finding 1), on the typed path and as a `Record` variable in a literal.
    expect(web(TYPED_CELLS, '[typed] inRecord.optional() {null} ← null')).toEqual(['fail:f', 'fail:f'])
    expect(web(LITVAR_CELLS, '[litvar] inRecord.nullable() {absent} ← absent')).toEqual(['fail:f', 'fail:f'])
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

  it('warns at the parse site for a nil typed both optional and nullable, only where the schema parses its two nils differently', () => {
    // Where an absent key and a `null` give different results natively (the JSON cells): `.optional()`, `.nullable()`, a
    // lowered `.default()`, `.catch()`. Not a required field (both fail) or `.nullish()` without a default (both nil).
    const verdict = (k: Kind, chain: Chain, input: Input): string =>
      expectedOf([JSON_CELLS.find((c) => c.kind === k && c.chain === chain && c.input === input)!])[0]!
    const sensitive = KINDS.flatMap((k) => CHAINS.filter((c) => verdict(k, c, 'absent') !== verdict(k, c, 'null')).map((c) => binding(k, CHAINS.indexOf(c))))
    // 7 of 10 chains for a kind whose default lowers; the object kind's two nullable unlowered defaults read nil both ways.
    expect(sensitive).toHaveLength(KINDS.length * 7 - 2)
    const at = (k: Kind, literal = false): string => (k.nested ? 'box.f' : k.inRecord ? (literal ? 'byId.a.f' : 'byId.*.f') : 'f')
    // A record value is `*` where the warning names a typed value's property, its key where a literal writes it.
    const expectedFor = (kinds: readonly Kind[], literal = false): string[] =>
      kinds.flatMap((k) => CHAINS.map((_, m) => binding(k, m)).filter((b) => sensitive.includes(b)).map((b) => `${b} ${at(k, literal)}`)).sort()
    for (const target of ['swift', 'kotlin'] as const) {
      const extra = (src: string): string[] => {
        const base = new Set(schemaCode(ZOD_SRC, target).warnings)
        return schemaCode(src, target).warnings.filter((w) => !base.has(w))
      }
      // `S_x_m.parse(…)`: property `<path>` → `S_x_m <path>`.
      const named = (ws: readonly string[]): string[] =>
        ws.map((w) => `${/`(S_\w+)\.parse/.exec(w)?.[1]} ${/(?:property|value of) `([\w.*]+)`/.exec(w)?.[1]}`).sort()
      const typed = extra(TYPED_SRC)
      expect(typed.every((w) => w.includes('both optional and nullable'))).toBe(true)
      expect(named(typed)).toEqual(expectedFor(KINDS))
      const litvar = extra(LITVAR_SRC)
      expect(named(litvar)).toEqual(expectedFor(KINDS))
      const litexpr = extra(LITEXPR_SRC)
      expect(litexpr.every((w) => w.includes('may be `null` or `undefined`'))).toBe(true)
      expect(named(litexpr)).toEqual(expectedFor(KINDS, true))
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

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every cell of the literal-with-expression path gives the web verdict and value',
    () => {
      const { code } = schemaCode(LITEXPR_SRC, 'swift')
      const { out, warnings } = runSwiftSchema(code, `${swiftHelpers}\n${swiftLitexprMain()}`, { collections: true })
      expect(out).toHaveLength(LITEXPR_CELLS.length)
      expect(mismatches(LITEXPR_CELLS, out)).toEqual([])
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

  it.skipIf(!canRunKotlinTypedSchema())(
    'Kotlin: every cell of the literal-with-expression path gives the web verdict and value (the real kotlinx serializer)',
    () => {
      const { code } = schemaCode(LITEXPR_SRC, 'kotlin', { keepSerialization: true })
      const { decls, calls } = kotlinChunks('litexprCells', kotlinLitexprCases())
      const { out, warnings } = runKotlinTypedSchema(`${code}\n\n${kotlinHelpers}\n\n${decls}`, calls)
      expect(out).toHaveLength(LITEXPR_CELLS.length)
      expect(mismatches(LITEXPR_CELLS, out)).toEqual([])
      // A form that does not read `b` / `c` (see LITEXPR_SRC) is the only diagnostic allowed.
      expect(warnings.filter((w) => !/Parameter '[bc]' is never used/.test(w))).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunSwiftSchema())(
    'Swift: a Record-typed value read by a z.object field gives the web verdict and value',
    () => {
      const { code } = schemaCode(TYPEDMAP_SRC, 'swift')
      const { out, warnings } = runSwiftSchema(code, `${swiftHelpers}\n${swiftTypedmapMain()}`, { collections: true })
      expect(out).toHaveLength(TYPEDMAP_CELLS.length)
      expect(mismatches(TYPEDMAP_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunKotlinTypedSchema())(
    'Kotlin: a Record-typed value read by a z.object field gives the web verdict and value (the real kotlinx serializer)',
    () => {
      const { code } = schemaCode(TYPEDMAP_SRC, 'kotlin', { keepSerialization: true })
      const { decls, calls } = kotlinChunks('typedmapCells', kotlinTypedmapCases())
      const { out, warnings } = runKotlinTypedSchema(`${code}\n\n${kotlinHelpers}\n\n${decls}`, calls)
      expect(out).toHaveLength(TYPEDMAP_CELLS.length)
      expect(mismatches(TYPEDMAP_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it('warns by name for every untyped literal value the schema reads', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const base = new Set(schemaCode(ZOD_SRC, target).warnings)
      const extra = schemaCode(UNTYPED_SRC, target).warnings.filter((w) => !base.has(w))
      expect(extra).toHaveLength(UNTYPED_KINDS.length * CHAINS.length)
      expect(extra.every((w) => w.includes('does not know') && /value of `(box\.)?f`/.test(w))).toBe(true)
    }
  })

  it.skipIf(!canRunSwiftSchema())(
    'Swift: a literal holding an untyped variable reads its nil as null (pinned), its value as the web does',
    () => {
      const { code } = schemaCode(UNTYPED_SRC, 'swift')
      const { out, warnings } = runSwiftSchema(code, `${swiftHelpers}\n${swiftUntypedMain()}`)
      expect(out).toHaveLength(UNTYPED_CELLS.length)
      expect(mismatches(UNTYPED_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunKotlinSchema())(
    'Kotlin: a literal holding an untyped variable reads its value as the web does (an `Any` parameter holds no nil)',
    () => {
      const { code } = schemaCode(UNTYPED_SRC, 'kotlin')
      const { decls, calls } = kotlinChunks('untypedCells', kotlinUntypedCases())
      const { out, warnings } = runKotlinSchema(`${code}\n\n${kotlinHelpers}\n\n${decls}`, calls)
      expect(out).toHaveLength(KOTLIN_UNTYPED_CELLS.length)
      expect(mismatches(KOTLIN_UNTYPED_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every cell of the literal-with-a-hoisted-expression path gives the web verdict and value',
    () => {
      const { code } = schemaCode(LITHOIST_SRC, 'swift')
      const { out, warnings } = runSwiftSchema(code, `${swiftHelpers}\n${swiftLithoistMain()}`, { collections: true })
      expect(out).toHaveLength(LITHOIST_CELLS.length)
      expect(mismatches(LITHOIST_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunKotlinTypedSchema())(
    'Kotlin: every cell of the literal-with-a-hoisted-expression path gives the web verdict and value (the real kotlinx serializer)',
    () => {
      const { code } = schemaCode(LITHOIST_SRC, 'kotlin', { keepSerialization: true })
      const { decls, calls } = kotlinChunks('lithoistCells', kotlinLithoistCases())
      const { out, warnings } = runKotlinTypedSchema(`${code}\n\n${kotlinHelpers}\n\n${decls}`, calls)
      expect(out).toHaveLength(LITHOIST_CELLS.length)
      expect(mismatches(LITHOIST_CELLS, out)).toEqual([])
      expect(warnings.filter((w) => !/Parameter '[bc]' is never used/.test(w))).toEqual([])
    },
    300_000,
  )
  it('warns for a spread literal only where an override value is typed both ways and the schema parses its nils differently', () => {
    const verdict = (k: Kind, chain: Chain, input: Input): string =>
      expectedOf([JSON_CELLS.find((c) => c.kind === k && c.chain === chain && c.input === input)!])[0]!
    const sensitive = (k: Kind, m: number): boolean => verdict(k, CHAINS[m]!, 'absent') !== verdict(k, CHAINS[m]!, 'null')
    const expected = SPREAD_KINDS.flatMap((k) => CHAINS.flatMap((_, m) => (sensitive(k, m) ? [`${binding(k, m)} ${k.nested ? 'box.f' : 'f'}`] : []))).sort()
    for (const target of ['swift', 'kotlin'] as const) {
      const base = new Set(schemaCode(ZOD_SRC, target).warnings)
      const all = schemaCode(SPREAD_SRC, target).warnings.filter((w) => !base.has(w))
      // A spread whose optional `f` comes after a part that writes `f` (`{ f: …, ...b }`, `{ ...b, ...b2 }` with `b2`
      // typed `f?: T`) cannot be settled at build time: warned once per such site, whatever the chain.
      const order = all.filter((w) => w.includes('an explicit `undefined` replaces it'))
      const orderNamed = [...new Set(order.map((w) => `${/`(S_\w+)\.parse/.exec(w)?.[1]} ${/the spread `(\w+)`/.exec(w)?.[1]}`))].sort()
      expect(orderNamed).toEqual(UNDER_KINDS.flatMap((k) => CHAINS.flatMap((_, m) => [`${binding(k, m)} b`, `${binding(k, m)} b2`])).sort())
      const extra = all.filter((w) => !order.includes(w))
      // Only the `either` variable written over a base: an `either` BASE property the literal replaces is never read.
      expect(extra.every((w) => w.includes('may be `null` or `undefined`'))).toBe(true)
      const named = [...new Set(extra.map((w) => `${/`(S_\w+)\.parse/.exec(w)?.[1]} ${/value of `([\w.*]+)`/.exec(w)?.[1]}`))].sort()
      expect(named).toEqual(expected)
    }
  })

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every cell of the spread path gives the web verdict and value',
    () => {
      const { code } = schemaCode(SPREAD_SRC, 'swift')
      const { out, warnings } = runSwiftSchema(code, `${swiftHelpers}\n${swiftSpreadMain()}`, { collections: true })
      expect(out).toHaveLength(SPREAD_CELLS.length)
      expect(mismatches(SPREAD_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunKotlinTypedSchema())(
    'Kotlin: every cell of the spread path gives the web verdict and value (the real kotlinx serializer)',
    () => {
      const { code } = schemaCode(SPREAD_SRC, 'kotlin', { keepSerialization: true })
      const { decls, calls } = kotlinChunks('spreadCells', kotlinSpreadCases())
      const { out, warnings } = runKotlinTypedSchema(`${code}\n\n${kotlinHelpers}\n\n${decls}`, calls)
      expect(out).toHaveLength(SPREAD_CELLS.length)
      expect(mismatches(SPREAD_CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    300_000,
  )
})
