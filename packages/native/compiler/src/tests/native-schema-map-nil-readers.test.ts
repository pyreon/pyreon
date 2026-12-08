// A `Record`'s nil VALUE, read by every schema reader a map value can reach, on every input path, on both targets —
// by EXECUTION (#4975, review round 6).
//
// A map value is never a missing property, and the web keeps what it was: `{ tag: undefined }` (the key PRESENT,
// holding `undefined`) and `{ tag: null }`. Every reader decides from that:
//   - a `z.object` FIELD reads `{ tag: undefined }` as an absent key (`.optional()` accepts it, `.nullable()` rejects it,
//     a `.default()` applies) and `{ tag: null }` as a `null`;
//   - a `z.record` VALUE rejects `undefined` whatever its value schema (zod 4: `z.record(z.string(), z.string())` and its
//     `.nullable()` values both reject `{ a: undefined }`), and accepts `null` only for `.nullable()` values;
//   - a list ELEMENT that is an object reads its own fields as a `z.object` does.
// Natively a nil cannot say which it was, so the emit settles it from the TypeScript type: `T | undefined` → the
// runtime's `PyreonUndefined` marker (an object field reads it as an absent key, any other reader rejects it), `T | null`
// → a JSON `null`. `T | null | undefined` cannot be settled: a typed nil, read as the `null` where the reader accepts
// one and as an absent key otherwise, warned at the parse site where the reader parses the two differently (pinned).
//
// Paths: a typed value (`S.parse(p)`, `p: { m: Record<…> }`), the map held in a variable in a literal (`S.parse({ m })`),
// an expression over it (`{ m: b ? m : undefined }`), an inline literal map (`{ m: { tag: v } }`, an expression in it
// `{ m: { tag: b ? v : undefined } }`, and the constants `{ tag: undefined }` / `{ tag: null }`), an untyped value in an
// inline map, and the map as the whole input (`D.parse(m)`, object readers).

import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { canRunKotlinTypedSchema, canRunSwiftSchema, runKotlinTypedSchema, runSwiftSchema, schemaCode } from './schema-native-harness'

interface Chain {
  readonly name: string
  readonly mod: string
}

const CHAINS: readonly Chain[] = [
  { name: '(required)', mod: '' },
  { name: '.optional()', mod: '.optional()' },
  { name: '.nullable()', mod: '.nullable()' },
  { name: '.nullish()', mod: '.nullish()' },
  { name: '.nullable().optional()', mod: '.nullable().optional()' },
  { name: '.default(d)', mod: `.default('d')` },
  { name: '.nullable().default(d)', mod: `.nullable().default('d')` },
  { name: '.default(d).nullable()', mod: `.default('d').nullable()` },
  { name: '.optional().default(d)', mod: `.optional().default('d')` },
  { name: '.catch(d)', mod: `.catch('d')` },
]

/** What reads the map's value `tag`: an object field, a record value, or an object field of a list element. */
interface Reader {
  readonly name: string
  readonly kind: 'object' | 'record' | 'list'
  /** `m`'s schema, in zod. */
  readonly schema: string
  /** The value's type: a string, or the struct `Y` (`{ y: string }`). */
  readonly value: 'string' | 'Y'
  /** An object reader's chain (rendered: the parsed `tag`). */
  readonly chain?: Chain
}

const READERS: readonly Reader[] = [
  ...CHAINS.map((chain, i): Reader => ({ name: `obj${i}`, kind: 'object', schema: `z.object({ tag: z.string()${chain.mod} })`, value: 'string', chain })),
  { name: 'rec', kind: 'record', schema: 'z.record(z.string(), z.string())', value: 'string' },
  { name: 'recN', kind: 'record', schema: 'z.record(z.string(), z.string().nullable())', value: 'string' },
  { name: 'recY', kind: 'record', schema: 'z.record(z.string(), z.object({ y: z.string() }))', value: 'Y' },
  { name: 'recYN', kind: 'record', schema: 'z.record(z.string(), z.object({ y: z.string() }).nullable())', value: 'Y' },
  { name: 'listO', kind: 'list', schema: 'z.array(z.object({ tag: z.string().optional() }))', value: 'string' },
  { name: 'listN', kind: 'list', schema: 'z.array(z.object({ tag: z.string().nullable() }))', value: 'string' },
]

/** What the value's TypeScript type says its nil is. */
type Shape = 'undefined' | 'null' | 'either'
const SHAPES: readonly Shape[] = ['undefined', 'null', 'either']

type Input = 'value' | 'undefined' | 'null'

const INPUTS: Record<Shape, readonly Input[]> = {
  undefined: ['value', 'undefined'],
  null: ['value', 'null'],
  either: ['value', 'undefined', 'null'],
}

type Path = 'typed' | 'litvar' | 'litexpr' | 'literal' | 'inlexpr' | 'const' | 'direct' | 'untyped'

interface Cell {
  readonly path: Path
  readonly reader: Reader
  readonly shape: Shape
  readonly input: Input
  readonly label: string
}

const cell = (path: Path, reader: Reader, shape: Shape, input: Input): Cell => ({
  path,
  reader,
  shape,
  input,
  label: `[${path}] ${reader.name} ${reader.chain?.name ?? reader.schema} {${shape}} ← ${input}`,
})

const shaped = (path: Path, readers: readonly Reader[]): Cell[] =>
  readers.flatMap((r) => SHAPES.flatMap((shape) => INPUTS[shape].map((input) => cell(path, r, shape, input))))

const OBJECT_READERS = READERS.filter((r) => r.kind === 'object')

const CELLS: readonly Cell[] = [
  ...shaped('typed', READERS),
  ...shaped('litvar', READERS),
  ...shaped('litexpr', READERS),
  ...shaped('literal', READERS),
  // An inline literal map whose value is an EXPRESSION making its own nil: `b ? v : undefined`, `b ? v : null`, or both.
  ...shaped('inlexpr', READERS),
  // The constants `{ tag: undefined }` / `{ tag: null }`: no variable, so no shape (`either` keeps the label unique).
  ...READERS.flatMap((r) => (['undefined', 'null'] as const).map((input) => cell('const', r, 'either', input))),
  ...shaped('direct', OBJECT_READERS),
  // An inline literal map whose value is typed `any`: its nil cannot be settled (a JSON `null` on both targets, warned),
  // and a struct in it is not converted (the reader fails it, warned). No shape (`either` keeps the label unique).
  ...READERS.flatMap((r) => (['value', 'undefined', 'null'] as const).map((input) => cell('untyped', r, 'either', input))),
]

/** Kotlin types an `any` parameter `Any` (non-null): no caller can pass a nil, so only the value cells exist there. */
const KOTLIN_CELLS = CELLS.filter((c) => c.path !== 'untyped' || c.input === 'value')

const tsValue = (r: Reader): string => r.value

const tsValueType = (r: Reader, shape: Shape): string =>
  `${tsValue(r)}${shape === 'undefined' ? ' | undefined' : shape === 'null' ? ' | null' : ' | null | undefined'}`

const tsMapType = (r: Reader, shape: Shape): string =>
  `Record<string, ${tsValueType(r, shape)}>${r.kind === 'list' ? '[]' : ''}`

const fnName = (c: Cell): string =>
  c.path === 'untyped' ? `untyped_${c.reader.name}` : `${c.path}_${c.reader.name}_${c.shape}${c.path === 'const' ? `_${c.input}` : ''}`

/** The inline literal map around a value text: `{ tag: v }`, or a list of it. */
const inlineMap = (r: Reader, v: string): string => (r.kind === 'list' ? `[{ tag: ${v} }]` : `{ tag: ${v} }`)

function declsOf(c: Cell): string {
  const s = `S_${c.reader.name}`
  const n = fnName(c)
  const t = tsMapType(c.reader, c.shape)
  switch (c.path) {
    case 'typed':
      return `export interface P_${n} { m: ${t} }\nexport function ${n}(p: P_${n}) { return ${s}.parse(p) }`
    case 'litvar':
      return `export function ${n}(m: ${t}) { return ${s}.parse({ m }) }`
    case 'litexpr':
      return `export function ${n}(m: ${t}, b: boolean) { return ${s}.parse({ m: b ? m : undefined }) }`
    case 'literal':
      return `export function ${n}(v: ${tsValueType(c.reader, c.shape)}) { return ${s}.parse({ m: ${inlineMap(c.reader, 'v')} }) }`
    case 'inlexpr': {
      const e =
        c.shape === 'undefined'
          ? 'b ? v : undefined'
          : c.shape === 'null'
            ? 'b ? v : null'
            : `(b ? v : (k ? null : undefined)) as ${tsValueType(c.reader, 'either')}`

      return `export function ${n}(v: ${tsValue(c.reader)}, b: boolean, k: boolean) { return ${s}.parse({ m: ${inlineMap(c.reader, e)} }) }`
    }
    case 'const':
      // A parameter: an exported zero-parameter function is lowered as a component.
      return `export function ${n}(n: number) { return ${s}.parse({ m: ${inlineMap(c.reader, c.input)} }) }`
    case 'direct':
      return `export function ${n}(m: ${t}) { return D_${c.reader.name}.parse(m) }`
    case 'untyped':
      return `export function ${n}(v: any) { return ${s}.parse({ m: ${inlineMap(c.reader, 'v')} }) }`
  }
}

const unique = (xs: readonly string[]): string[] => [...new Set(xs)]

const SRC = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
export interface Y { y: string }
${READERS.map((r) => `export const S_${r.name} = zodSchema(z.object({ m: ${r.schema} }))`).join('\n')}
${OBJECT_READERS.map((r) => `export const D_${r.name} = zodSchema(z.object({ tag: z.string()${r.chain!.mod} }))`).join('\n')}
${unique(CELLS.map(declsOf)).join('\n')}
`

const BASE_SRC = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
export interface Y { y: string }
${READERS.map((r) => `export const S_${r.name} = zodSchema(z.object({ m: ${r.schema} }))`).join('\n')}
${OBJECT_READERS.map((r) => `export const D_${r.name} = zodSchema(z.object({ tag: z.string()${r.chain!.mod} }))`).join('\n')}
`

// --- the web oracle -----------------------------------------------------------------------------------------------

const VALUE: Record<Reader['value'], unknown> = { string: 'v', Y: { y: 'q' } }

/** The JS value of `tag` for an input (`undefined` is a key that is PRESENT and holds `undefined`). */
const jsTag = (r: Reader, input: Input): unknown => (input === 'value' ? VALUE[r.value] : input === 'null' ? null : undefined)

/** `ok:<tag as JSON or nil>` for an object reader, `ok` for the rest, or `fail`. */
function webVerdict(c: Cell, input: Input = c.input): string {
  const tag = { tag: jsTag(c.reader, input) }
  const schema = new Function('z', `return ${c.path === 'direct' ? `z.object({ tag: z.string()${c.reader.chain!.mod} })` : `z.object({ m: ${c.reader.schema} })`}`)(z) as z.ZodType
  const object = c.path === 'direct' ? tag : { m: c.reader.kind === 'list' ? [tag] : tag }
  const r = schema.safeParse(object)
  if (!r.success) return 'fail'
  if (c.reader.kind !== 'object') return 'ok'
  const data = r.data as { tag?: unknown; m?: { tag?: unknown } }
  const parsed = c.path === 'direct' ? data.tag : data.m?.tag

  return `ok:${parsed === null || parsed === undefined ? 'nil' : JSON.stringify(parsed)}`
}

/** The native result of a settled input: the web's, except that `.catch(d)` substitutes only for an absent key. */
const settled = (c: Cell, input: Input): string => (c.reader.chain?.name === '.catch(d)' && input === 'null' ? 'fail' : webVerdict(c, input))

/**
 * The documented native result: the web's for a settled nil; an `either` nil reads as the `null` where the reader
 * accepts one natively and as `undefined` otherwise (an inline literal writes it as `null`).
 */
function expected(c: Cell): string {
  // An untyped value: its nil is a JSON `null`, and a struct in it is not converted, so a record of objects fails it.
  if (c.path === 'untyped') return c.input === 'value' && c.reader.value === 'Y' ? 'fail' : settled(c, c.input === 'value' ? 'value' : 'null')
  if (c.shape !== 'either' || c.path === 'const' || c.input === 'value') return settled(c, c.input)

  return settled(c, c.path === 'literal' || c.path === 'inlexpr' || settled(c, 'null') !== 'fail' ? 'null' : 'undefined')
}

/** Where a nil whose type is both changes the verdict: the reader parses its `undefined` and its `null` differently. */
const sensitive = (c: Cell): boolean => expected({ ...c, shape: 'undefined', input: 'undefined' }) !== expected({ ...c, shape: 'null', input: 'null' })

// --- native calls -------------------------------------------------------------------------------------------------

function nativeTag(r: Reader, input: Input, target: 'swift' | 'kotlin'): string {
  if (input !== 'value') return target === 'swift' ? 'nil' : 'null'
  if (r.value === 'Y') return target === 'swift' ? 'Y(y: "q")' : 'Y(y = "q")'

  return '"v"'
}

function nativeMap(r: Reader, input: Input, target: 'swift' | 'kotlin'): string {
  const tag = nativeTag(r, input, target)
  const map = target === 'swift' ? `["tag": ${tag}]` : `mutableMapOf<String, ${r.value === 'Y' ? 'Y' : 'String'}?>("tag" to ${tag})`
  if (r.kind !== 'list') return map

  return target === 'swift' ? `[${map}]` : `listOf(${map})`
}

function nativeCall(c: Cell, target: 'swift' | 'kotlin'): string {
  const n = fnName(c)
  const map = nativeMap(c.reader, c.input, target)
  switch (c.path) {
    case 'typed':
      return target === 'swift' ? `${n}(P_${n}(m: ${map}))` : `${n}(P_${n}(m = ${map}))`
    case 'litvar':
    case 'direct':
      return `${n}(${map})`
    case 'litexpr':
      return `${n}(${map}, true)`
    case 'literal':
      return `${n}(${nativeTag(c.reader, c.input, target)})`
    case 'inlexpr':
      return `${n}(${nativeTag(c.reader, 'value', target)}, ${c.input === 'value'}, ${c.input === 'null'})`
    case 'const':
      return `${n}(0)`
    case 'untyped': {
      if (c.input === 'value') return `${n}(${nativeTag(c.reader, 'value', target)})`
      return `${n}(Optional<${c.reader.value === 'Y' ? 'Y' : 'String'}>.none as Any)`
    }
  }
}

/** What a cell prints: the parsed `tag` of an object reader. */
const rendered = (c: Cell, target: 'swift' | 'kotlin'): string => {
  if (c.reader.kind !== 'object') return '""'
  const tag = c.path === 'direct' ? 'v.tag' : 'v.m.tag'

  return target === 'swift' ? `":" + show(${tag})` : `":" + show(${tag})`
}

const SWIFT_HELPERS = `func show(_ x: String?) -> String { x.map { "\\"" + $0 + "\\"" } ?? "nil" }
func verdict<T>(_ r: PyreonValidationResult<T>, _ ok: (T) -> String) -> String { r.ok ? "ok" + ok(r.value) : "fail" }`

const KOTLIN_HELPERS = `fun show(x: String?): String = if (x == null) "nil" else "\\"" + x + "\\""
fun <T : Any> verdict(r: PyreonValidationResult<T>, ok: (T) -> String): String = if (r.ok) "ok" + ok(r.value) else "fail"`

const swiftMain = (): string => CELLS.map((c) => `print(verdict(${nativeCall(c, 'swift')}) { v in ${rendered(c, 'swift')} })`).join('\n')

/** Kotlin cases in functions of 40 (one huge `main` is slow for kotlinc), each guarded so a throw is named. */
function kotlinMain(): { decls: string; calls: string } {
  const cases = KOTLIN_CELLS.map(
    (c) => `    try { println(verdict(${nativeCall(c, 'kotlin')}) { v -> ${rendered(c, 'kotlin')} }) } catch (e: Throwable) { println("<THROW " + e.javaClass.simpleName + ">") }`,
  )
  const decls: string[] = []
  const calls: string[] = []
  for (let i = 0; i < cases.length; i += 40) {
    decls.push(`fun cells${i / 40}() {\n${cases.slice(i, i + 40).join('\n')}\n}`)
    calls.push(`    cells${i / 40}()`)
  }

  return { decls: `${KOTLIN_HELPERS}\n\n${decls.join('\n\n')}`, calls: calls.join('\n') }
}

const mismatches = (cells: readonly Cell[], got: readonly string[]): string[] =>
  cells.flatMap((c, i) => (got[i] === expected(c) ? [] : [`${c.label}: expected=${expected(c)} web=${webVerdict(c)} native=${got[i]}`]))

describe('a Record nil value × every reader × every input path', () => {
  it('pins the web rule by hand (zod 4), so a broken oracle cannot agree on nothing', () => {
    const at = (label: string): string => {
      const c = CELLS.find((x) => x.label === label)
      if (!c) throw new Error(`no cell ${label}`)
      return webVerdict(c)
    }
    expect(at('[typed] rec z.record(z.string(), z.string()) {undefined} ← undefined')).toBe('fail')
    expect(at('[typed] recN z.record(z.string(), z.string().nullable()) {undefined} ← undefined')).toBe('fail')
    expect(at('[typed] recN z.record(z.string(), z.string().nullable()) {null} ← null')).toBe('ok')
    expect(at('[typed] obj1 .optional() {undefined} ← undefined')).toBe('ok:nil')
    expect(at('[typed] obj2 .nullable() {undefined} ← undefined')).toBe('fail')
    expect(at('[typed] obj6 .nullable().default(d) {undefined} ← undefined')).toBe('ok:"d"')
    expect(at('[typed] obj6 .nullable().default(d) {null} ← null')).toBe('ok:nil')
    expect(at('[typed] listO z.array(z.object({ tag: z.string().optional() })) {undefined} ← undefined')).toBe('ok')
  })

  it('counts the cells', () => {
    const per = (p: Path): number => CELLS.filter((c) => c.path === p).length
    expect([per('typed'), per('litvar'), per('litexpr'), per('literal'), per('inlexpr'), per('const'), per('direct'), per('untyped')]).toEqual([
      112, 112, 112, 112, 112, 32, 70, 48,
    ])
    expect([CELLS.length, KOTLIN_CELLS.length]).toEqual([710, 678])
  })

  it('warns at the parse site for a value typed both null and undefined, exactly where the reader parses the two differently', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const base = new Set(schemaCode(BASE_SRC, target).warnings)
      const all = schemaCode(SRC, target).warnings.filter((w) => !base.has(w))
      // Every untyped value is warned once, at the value it writes (`m.tag`), whichever reader reads it.
      const untyped = all.filter((w) => w.includes('does not know'))
      expect(untyped).toHaveLength(READERS.length)
      expect(untyped.every((w) => w.includes('value of `m.tag`'))).toBe(true)
      const extra = all.filter((w) => !untyped.includes(w))
      // Which function each warning is for: the schema it names, and the path it names.
      const warned = extra.map((w) => `${/`([SD]_\w+)\.parse/.exec(w)?.[1]} ${/(?:property|value of|values of) `([\w.*]+)`/.exec(w)?.[1]}`).sort()
      const expectedWarned = unique(
        CELLS.filter((c) => c.shape === 'either' && c.path !== 'const' && sensitive(c)).map(
          (c) =>
            `${c.path === 'direct' ? 'D' : 'S'}_${c.reader.name} ${c.path === 'direct' ? '*' : c.path === 'literal' || c.path === 'inlexpr' ? 'm.tag' : 'm.*'}`,
        ),
      )
      // One warning per parse site: the typed, litvar and litexpr paths name the values `m.*`, an inline map `m.tag`.
      const sites = CELLS.filter((c) => c.shape === 'either' && c.path !== 'const' && c.input === 'value' && sensitive(c))
      expect(extra).toHaveLength(sites.length)
      expect(unique(warned)).toEqual(expectedWarned.sort())
    }
  })

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every cell gives the web verdict (or its pinned, warned `either` reading)',
    () => {
      const { code } = schemaCode(SRC, 'swift')
      const { out, warnings } = runSwiftSchema(code, `${SWIFT_HELPERS}\n${swiftMain()}`, { collections: true })
      expect(out).toHaveLength(CELLS.length)
      expect(mismatches(CELLS, out)).toEqual([])
      expect(warnings).toEqual([])
    },
    600_000,
  )

  it.skipIf(!canRunKotlinTypedSchema())(
    'Kotlin: every cell gives the web verdict (or its pinned, warned `either` reading) (the real kotlinx serializer)',
    () => {
      const { code } = schemaCode(SRC, 'kotlin', { keepSerialization: true })
      const { decls, calls } = kotlinMain()
      const { out, warnings } = runKotlinTypedSchema(`${code}\n\n${decls}`, calls)
      expect(out).toHaveLength(KOTLIN_CELLS.length)
      expect(mismatches(KOTLIN_CELLS, out)).toEqual([])
      expect(warnings.filter((w) => !/Parameter '[nk]' is never used/.test(w))).toEqual([])
    },
    600_000,
  )
})
