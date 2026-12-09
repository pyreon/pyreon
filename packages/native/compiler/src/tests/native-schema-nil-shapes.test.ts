// CLOSURE of the "which nil reaches the schema" class, generated combinatorially instead of one review shape at a time.
//
// The class: a nil reaching a native schema `parse` must be settled as an ABSENT key (`undefined`) or a `null` from
// the TypeScript source, or WARNED by name. Every member found in review rounds 1–8 was the same thing at a new SHAPE
// of the argument: an object literal written inside a `?:` / `??` / spread / nested field that the emit lowered to a
// named struct picked by its field names (`Q(…)`), whose declared nil differs from the nil the literal wrote; or a nil
// whose kind cannot be settled at build time and was not warned. So this spec crosses the SHAPE axis with every other:
//
//   shape (the argument's form):  direct literal · `c ? lit : b` · `c ? lit : undefined` · `m ?? lit` ·
//                                 `{ ...b, f: W }` · `{ f: W, ...b }` · `{ ...(m ?? lit) }` · `{ box: m ?? lit }` ·
//                                 `{ box: c ? lit : undefined }`
//   written nil W (in `lit`):     `undefined` · `null` · `v: T | undefined` · `v: T | null` · `v: T | null | undefined` ·
//                                 `v: undefined` · `v: null` (each variable holding a value and every nil it allows)
//   declared struct property:     `f: T` · `f: T | null` · `f?: T` · `f: T | null | undefined` (the ONLY struct with the
//                                 literal's field names, so a struct lowering of `lit` picks it)
//   spread / `??` base:           the struct holding a value, and each nil its type allows (`{}`, `{ f: undefined }`,
//                                 `{ f: null }`)
//   reader:                       required · `.optional()` · `.nullable()` · `.nullish()` · `.default('d')`
//   target:                       Swift · Kotlin (real kotlinx)
//
// Each cell is EXECUTED natively and compared with zod on the same JavaScript expression: the native verdict must be
// the web's (`ok:<id>:<f>` or `fail:<field>`), OR the function the cell runs must have been warned at compile time
// with one of the nil-class warnings below. A cell that differs from the web SILENTLY fails the spec.

import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  canRunKotlinTypedSchema,
  canRunSwiftSchema,
  kotlinLit,
  runKotlinTypedSchema,
  runSwiftSchema,
  schemaCode,
  swiftLit,
} from './schema-native-harness'
import { transform } from './first-party-plugins'

type Target = 'swift' | 'kotlin'
type BaseState = 'missing' | 'undefined' | 'null' | 'value'
type VInput = 'undefined' | 'null' | 'value'

interface Declared {
  readonly key: string
  readonly struct: string
  readonly prop: string
  /** The states a value of the struct can hold for the key, on the web (`missing` only where the key is optional). */
  readonly bases: readonly BaseState[]
}

const DECLARED: readonly Declared[] = [
  { key: 'fa', struct: 'Qa', prop: 'fa: string', bases: ['value'] },
  { key: 'fb', struct: 'Qb', prop: 'fb: string | null', bases: ['null', 'value'] },
  { key: 'fc', struct: 'Qc', prop: 'fc?: string', bases: ['missing', 'undefined', 'value'] },
  { key: 'fd', struct: 'Qd', prop: 'fd: string | null | undefined', bases: ['undefined', 'null', 'value'] },
]

interface Written {
  readonly name: string
  /** The value written in the literal: a nil literal, or the variable `v`. */
  readonly src: string
  /** The type of `v` (a nil literal still takes a `v: string`, unused, so every function has one signature). */
  readonly vType: string
  readonly inputs: readonly VInput[]
}

const WRITTEN: readonly Written[] = [
  { name: 'undefined', src: 'undefined', vType: 'string', inputs: ['value'] },
  { name: 'null', src: 'null', vType: 'string', inputs: ['value'] },
  { name: 'vU', src: 'v', vType: 'string | undefined', inputs: ['value', 'undefined'] },
  { name: 'vN', src: 'v', vType: 'string | null', inputs: ['value', 'null'] },
  { name: 'vNU', src: 'v', vType: 'string | null | undefined', inputs: ['value', 'undefined', 'null'] },
  { name: 'bareU', src: 'v', vType: 'undefined', inputs: ['undefined'] },
  { name: 'bareN', src: 'v', vType: 'null', inputs: ['null'] },
]

const READERS: readonly (readonly [string, string])[] = [
  ['req', ''],
  ['opt', '.optional()'],
  ['nul', '.nullable()'],
  ['nsh', '.nullish()'],
  ['dft', ".default('d')"],
]

/** One runtime input of a function: the condition, the `??` operand, the spread base. */
interface Run {
  readonly c: boolean
  /** `nil` for an undefined `m`. */
  readonly m: BaseState | 'nil'
  readonly b: BaseState
}

interface Shape {
  readonly name: string
  /** The argument of the parse, `lit` being the object literal `{ id: 'i', <key>: <W> }`. */
  readonly arg: (lit: string, key: string, w: string) => string
  readonly nested: boolean
  readonly runs: (d: Declared) => readonly Run[]
}

const VALUE_B: Run = { c: true, m: 'nil', b: 'value' }

const SHAPES: readonly Shape[] = [
  { name: 'direct', arg: (lit) => lit, nested: false, runs: () => [VALUE_B] },
  { name: 'ternary', arg: (lit) => `c ? ${lit} : b`, nested: false, runs: (d) => [VALUE_B, ...d.bases.map((b) => ({ c: false, m: 'nil' as const, b }))] },
  { name: 'nilTernary', arg: (lit) => `c ? ${lit} : undefined`, nested: false, runs: () => [VALUE_B, { ...VALUE_B, c: false }] },
  { name: 'coalesce', arg: (lit) => `m ?? ${lit}`, nested: false, runs: (d) => [VALUE_B, ...d.bases.map((m) => ({ ...VALUE_B, m }))] },
  { name: 'spreadOver', arg: (_lit, key, w) => `{ ...b, ${key}: ${w} }`, nested: false, runs: (d) => d.bases.map((b) => ({ ...VALUE_B, b })) },
  { name: 'spreadUnder', arg: (_lit, key, w) => `{ ${key}: ${w}, ...b }`, nested: false, runs: (d) => d.bases.map((b) => ({ ...VALUE_B, b })) },
  { name: 'spreadCoalesce', arg: (lit) => `{ ...(m ?? ${lit}) }`, nested: false, runs: (d) => [VALUE_B, ...d.bases.map((m) => ({ ...VALUE_B, m }))] },
  { name: 'nestedCoalesce', arg: (lit) => `{ box: m ?? ${lit} }`, nested: true, runs: (d) => [VALUE_B, ...d.bases.map((m) => ({ ...VALUE_B, m }))] },
  { name: 'nestedNilTernary', arg: (lit) => `{ box: c ? ${lit} : undefined }`, nested: true, runs: () => [VALUE_B, { ...VALUE_B, c: false }] },
]

/**
 * The nil-class warnings, by code: a cell may differ from the web only when its function got one of these. Each is the
 * distinctive phrase of one warning; anything else (an unrelated warning) does not excuse a difference.
 */
const NIL_WARNINGS: Readonly<Record<string, RegExp>> = {
  // A struct lowering of an object literal (or a spread copy) writes a nil the struct's declared type does not hold.
  structNil: /writes a nil (?:its type|the struct) cannot hold/,
  // A spread whose property is optional after a part that writes the same key (`{ f: x, ...p }`).
  spreadOrder: /an explicit `undefined` replaces it/,
  // A value / property typed both `| null` and `| undefined` where the reader parses the two differently.
  either: /may be `null` or `undefined`|both optional and nullable/,
  // A value / spread whose type the compiler does not know.
  unknown: /cannot be settled at build time/,
}

const codesOf = (warnings: readonly string[]): string[] =>
  Object.entries(NIL_WARNINGS).flatMap(([code, re]) => (warnings.some((w) => re.test(w)) ? [code] : []))

interface Fn {
  readonly name: string
  readonly shape: Shape
  readonly d: Declared
  readonly w: Written
  readonly reader: string
  readonly schema: string
  readonly arg: string
}

const FNS: readonly Fn[] = SHAPES.flatMap((shape, si) =>
  DECLARED.flatMap((d) =>
    WRITTEN.flatMap((w, wi) =>
      READERS.map(([reader]) => {
        const lit = `{ id: 'i', ${d.key}: ${w.src} }`
        return {
          name: `n${si}_${d.key}_${wi}_${reader}`,
          shape,
          d,
          w,
          reader,
          schema: `${shape.nested ? 'B' : 'S'}_${d.key}_${reader}`,
          arg: shape.arg(lit, d.key, w.src),
        }
      }),
    ),
  ),
)

interface Cell {
  readonly fn: Fn
  readonly run: Run
  readonly v: VInput
  readonly label: string
}

const CELLS: readonly Cell[] = FNS.flatMap((fn) =>
  fn.shape.runs(fn.d).flatMap((run) =>
    fn.w.inputs.map((v) => ({
      fn,
      run,
      v,
      label: `[${fn.shape.name}] ${fn.d.prop} ← ${fn.w.name}=${v} reader=${fn.reader} c=${run.c} m=${run.m} b=${run.b}`,
    })),
  ),
)

const DECLS = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
${DECLARED.map((d) => `export interface ${d.struct} { id: string; ${d.prop} }`).join('\n')}
${DECLARED.flatMap((d) =>
  READERS.flatMap(([r, chain]) => [
    `export const S_${d.key}_${r} = zodSchema(z.object({ id: z.string(), ${d.key}: z.string()${chain} }))`,
    `export const B_${d.key}_${r} = zodSchema(z.object({ box: z.object({ id: z.string(), ${d.key}: z.string()${chain} }) }))`,
  ]),
).join('\n')}
`

const fnSource = (f: Fn): string =>
  `export function ${f.name}(c: boolean, m: ${f.d.struct} | undefined, b: ${f.d.struct}, v: ${f.w.vType}) { return ${f.schema}.parse(${f.arg}) }`

const SOURCE = `${DECLS}${FNS.map(fnSource).join('\n')}\n`

/** Each function's own build warnings: the function emitted alone with the declarations, so a warning names its cells. */
function warningsOf(target: Target): Map<string, string[]> {
  return new Map(FNS.map((f) => [f.name, transform(`${DECLS}${fnSource(f)}\n`, { target }).warnings]))
}

// ── the web oracle: zod on the same JavaScript expression ──

const webSchema = (key: string, chain: string, nested: boolean): z.ZodType => {
  const inner = z.object({ id: z.string(), [key]: new Function('z', `return z.string()${chain}`)(z) as z.ZodType })
  return nested ? z.object({ box: inner }) : inner
}

const baseJs = (key: string, state: BaseState): Record<string, unknown> =>
  state === 'missing' ? { id: 'b' } : { id: 'b', [key]: state === 'undefined' ? undefined : state === 'null' ? null : 'v' }

const vJs = (v: VInput): unknown => (v === 'undefined' ? undefined : v === 'null' ? null : 'w')

function webVerdict(cell: Cell): string {
  const { fn, run } = cell
  const chain = READERS.find(([r]) => r === fn.reader)![1]
  const schema = webSchema(fn.d.key, chain, fn.shape.nested)
  const call = new Function('S', 'c', 'm', 'b', 'v', `return S.safeParse(${fn.arg})`) as (...a: unknown[]) => z.ZodSafeParseResult<unknown>
  const r = call(schema, run.c, run.m === 'nil' ? undefined : baseJs(fn.d.key, run.m), baseJs(fn.d.key, run.b), vJs(cell.v))
  // The whole input `undefined` (a nil branch taken): the web rejects the value itself, with no field in the path.
  // Natively a nil input is an empty dictionary, rejected at the first required field (`id` in every schema here). The
  // verdict is the same; a schema with NO required field would accept it natively (not lowered, see the PR).
  if (!r.success) return r.error.issues[0]!.path.length === 0 ? 'fail:id' : `fail:${String(r.error.issues[0]!.path.at(-1))}`
  const data = r.data as Record<string, unknown>
  const obj = (fn.shape.nested ? data.box : data) as Record<string, unknown>
  const f = obj[fn.d.key]

  return `ok:${String(obj.id)}:${f === null || f === undefined ? 'nil' : String(f)}`
}

// ── the native program ──

/** A string literal in the target's spelling. */
const lit = (s: string, target: Target): string => (target === 'swift' ? swiftLit(s) : kotlinLit(s))

function baseNative(d: Declared, state: BaseState, target: Target): string {
  const sep = target === 'swift' ? ': ' : ' = '
  const nil = target === 'swift' ? 'nil' : 'null'
  const value = state === 'value' ? lit('v', target) : nil

  return `${d.struct}(id${sep}${lit('b', target)}, ${d.key}${sep}${value})`
}

function callOf(cell: Cell, target: Target): string {
  const nil = target === 'swift' ? 'nil' : 'null'
  const { fn, run } = cell
  const m = run.m === 'nil' ? nil : baseNative(fn.d, run.m, target)
  const v = cell.v === 'value' ? lit('w', target) : nil

  return `${fn.name}(${run.c}, ${m}, ${baseNative(fn.d, run.b, target)}, ${v})`
}

const readOf = (fn: Fn): string => (fn.shape.nested ? `x.box` : 'x')

const SWIFT_HELPERS = `func show(_ f: String?) -> String { f ?? "nil" }
func verdict<T>(_ r: PyreonValidationResult<T>, _ ok: (T) -> String) -> String {
    r.ok ? "ok:" + ok(r.value) : "fail:" + ((r.issues.first?.path ?? "?").split(separator: ".").last.map(String.init) ?? "?")
}`

const KOTLIN_HELPERS = `fun show(f: String?): String = f ?: "nil"
fun <T : Any> verdict(r: PyreonValidationResult<T>, ok: (T) -> String): String =
    if (r.ok) "ok:" + ok(r.value) else "fail:" + (r.issues.firstOrNull()?.path ?: "?").split(".").last()`

const swiftLine = (c: Cell): string =>
  `print(verdict(${callOf(c, 'swift')}) { x in ${readOf(c.fn)}.id + ":" + show(${readOf(c.fn)}.${c.fn.d.key}) })`

const kotlinLine = (c: Cell): string =>
  `    try { println(verdict(${callOf(c, 'kotlin')}) { x -> ${readOf(c.fn)}.id + ":" + show(${readOf(c.fn)}.${c.fn.d.key}) }) } catch (e: Throwable) { println("<THROW " + e.javaClass.simpleName + ">") }`

function kotlinMain(cells: readonly Cell[]): { decls: string; calls: string } {
  const decls: string[] = []
  const calls: string[] = []
  for (let i = 0; i < cells.length; i += 40) {
    decls.push(`fun cells${i / 40}() {\n${cells.slice(i, i + 40).map(kotlinLine).join('\n')}\n}`)
    calls.push(`    cells${i / 40}()`)
  }

  return { decls: decls.join('\n\n'), calls: calls.join('\n') }
}

/**
 * The Swift program per SHAPE (140 functions each): one file of all 1260 took longer than the harness's 240 s compile
 * limit on a CI macOS runner. A shape's cells are contiguous in `CELLS`, so the outputs concatenate in cell order.
 */
function swiftOut(): string[] {
  return SHAPES.flatMap((shape) => {
    const fns = FNS.filter((f) => f.shape === shape)
    const cells = CELLS.filter((c) => c.fn.shape === shape)
    const { code } = schemaCode(`${DECLS}${fns.map(fnSource).join('\n')}\n`, 'swift')
    const { out } = runSwiftSchema(code, `${SWIFT_HELPERS}\n${cells.map(swiftLine).join('\n')}`, { collections: true })
    expect(out, shape.name).toHaveLength(cells.length)

    return out
  })
}

/** The verdict of every cell, and the silent differences (no nil-class warning on the cell's function). */
function judge(target: Target, out: readonly string[]): { silent: string[]; warned: number; warnedDiffering: number; codes: Record<string, number> } {
  const warnings = warningsOf(target)
  const silent: string[] = []
  const codes: Record<string, number> = {}
  let warned = 0
  let warnedDiffering = 0
  CELLS.forEach((cell, i) => {
    const web = webVerdict(cell)
    const fnCodes = codesOf(warnings.get(cell.fn.name) ?? [])
    if (fnCodes.length > 0) {
      warned++
      for (const code of fnCodes) codes[code] = (codes[code] ?? 0) + 1
      if (out[i] !== web) warnedDiffering++

      return
    }
    if (out[i] !== web) silent.push(`${cell.label}: web=${web} native=${out[i]}`)
  })

  return { silent, warned, warnedDiffering, codes }
}

describe('nil closure: argument shape × written nil × declared property × base × reader', () => {
  it('generates the cells combinatorially', () => {
    // 9 shapes × 4 declared properties × 7 written nils × 5 readers.
    expect(FNS).toHaveLength(9 * 4 * 7 * 5)
    // Per function the runs × the written variable's inputs: see SHAPES / WRITTEN.
    expect(CELLS).toHaveLength(4950)
    // The oracle is the web's own spread semantics: a later explicit `undefined` replaces an earlier key, a missing one
    // keeps it (`{ fc: null, ...b }` read by `.nullable()`).
    const under = CELLS.find((c) => c.fn.shape.name === 'spreadUnder' && c.fn.d.key === 'fc' && c.fn.w.name === 'null' && c.fn.reader === 'nul' && c.run.b === 'undefined')!
    expect(webVerdict(under)).toBe('fail:fc')
    const kept = CELLS.find((c) => c.fn.shape.name === 'spreadUnder' && c.fn.d.key === 'fc' && c.fn.w.name === 'null' && c.fn.reader === 'nul' && c.run.b === 'missing')!
    expect(webVerdict(kept)).toBe('ok:b:nil')
  })

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every cell gives the web verdict, or its function is warned by name',
    () => {
      const out = swiftOut()
      expect(out).toHaveLength(CELLS.length)
      const r = judge('swift', out)
      console.log(`[nil-shapes] swift: ${CELLS.length} cells, ${CELLS.length - r.warned} lowered (all equal to the web), ${r.warned} warned (${r.warnedDiffering} of them differ), codes ${JSON.stringify(r.codes)}`)
      expect(r.silent).toEqual([])
    },
    1_200_000,
  )

  it.skipIf(!canRunKotlinTypedSchema())(
    'Kotlin: every cell gives the web verdict, or its function is warned by name (the real kotlinx serializer)',
    () => {
      const { code } = schemaCode(SOURCE, 'kotlin', { keepSerialization: true })
      const { decls, calls } = kotlinMain(CELLS)
      const { out } = runKotlinTypedSchema(`${code}\n\n${KOTLIN_HELPERS}\n\n${decls}`, calls)
      expect(out).toHaveLength(CELLS.length)
      const r = judge('kotlin', out)
      console.log(`[nil-shapes] kotlin: ${CELLS.length} cells, ${CELLS.length - r.warned} lowered (all equal to the web), ${r.warned} warned (${r.warnedDiffering} of them differ), codes ${JSON.stringify(r.codes)}`)
      expect(r.silent).toEqual([])
    },
    1_200_000,
  )
})
