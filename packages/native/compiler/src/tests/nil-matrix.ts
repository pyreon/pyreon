// The generated nil matrices (`native-schema-nil-shapes`, `native-schema-nil-bindings`), as data: the cells, the web
// oracle (zod on the same JavaScript expression), the native program lines and the judge. A module of its own so the
// two specs share one judge, and a comparison run can execute the same cells against another tree's compiler and
// runtime (the main-vs-branch table in the PR).
//
// The class: a nil reaching a native schema `parse` must be settled as an ABSENT key (`undefined`) or a `null` from the
// TypeScript source, or WARNED by name. Natively an unproven nil is an absent key; only a nil the source proves `null`
// is a `null`.
//
// A cell is EXECUTED natively and compared with the web verdict (`ok:<id>:<f>`, or `fail:<field>`, `fail:` for the
// whole input). It may differ only when the build warned about a value that REACHES the parse in that cell: every nil
// warning ends `[<code>: <subject>]`, and a cell lists the subjects whose warnings can excuse it (the operands its run
// takes: `b` for `c ? lit : b` with `c` false, `v` and the literal's struct when the literal is taken). A warning about
// another operand, or an unrelated warning, excuses nothing.

import { z } from 'zod'
import { kotlinLit, swiftLit } from './schema-native-harness'

export type Target = 'swift' | 'kotlin'
export type BaseState = 'missing' | 'undefined' | 'null' | 'value'
export type VInput = 'undefined' | 'null' | 'value'

export interface Declared {
  readonly key: string
  readonly struct: string
  readonly prop: string
  /** The states a value of the struct can hold for the key, on the web (`missing` only where the key is optional). */
  readonly bases: readonly BaseState[]
}

export const DECLARED: readonly Declared[] = [
  { key: 'fa', struct: 'Qa', prop: 'fa: string', bases: ['value'] },
  { key: 'fb', struct: 'Qb', prop: 'fb: string | null', bases: ['null', 'value'] },
  { key: 'fc', struct: 'Qc', prop: 'fc?: string', bases: ['missing', 'undefined', 'value'] },
  { key: 'fd', struct: 'Qd', prop: 'fd: string | null | undefined', bases: ['undefined', 'null', 'value'] },
]

export interface Written {
  readonly name: string
  /** The value written in the literal: a nil literal, or the variable `v`; `null` writes no key at all. */
  readonly src: string | null
  /** The type of `v` (a nil literal still takes a `v: string`, unused, so every function has one signature). */
  readonly vType: string
  readonly inputs: readonly VInput[]
}

export const WRITTEN: readonly Written[] = [
  { name: 'undefined', src: 'undefined', vType: 'string', inputs: ['value'] },
  { name: 'null', src: 'null', vType: 'string', inputs: ['value'] },
  { name: 'vU', src: 'v', vType: 'string | undefined', inputs: ['value', 'undefined'] },
  { name: 'vN', src: 'v', vType: 'string | null', inputs: ['value', 'null'] },
  { name: 'vNU', src: 'v', vType: 'string | null | undefined', inputs: ['value', 'undefined', 'null'] },
  { name: 'bareU', src: 'v', vType: 'undefined', inputs: ['undefined'] },
  { name: 'bareN', src: 'v', vType: 'null', inputs: ['null'] },
]

/** The key not written at all (`{ id: 'i' }`): the bindings matrix's extra written value. */
export const OMITTED: Written = { name: 'omitted', src: null, vType: 'string', inputs: ['value'] }

export const READERS: readonly (readonly [string, string])[] = [
  ['req', ''],
  ['opt', '.optional()'],
  ['nul', '.nullable()'],
  ['nsh', '.nullish()'],
  ['dft', ".default('d')"],
]

/** One runtime input of a function: the condition, the `??` operand (or the whole typed argument), the spread base. */
export interface Run {
  readonly c: boolean
  /** `nil` for an undefined `m`. */
  readonly m: BaseState | 'nil'
  readonly b: BaseState
}

export interface Built {
  /** Statements before the parse (TypeScript), and the parse argument. */
  readonly pre: string
  readonly arg: string
  /** A top-level helper the function calls (TypeScript), and its JavaScript twin for the oracle. */
  readonly helper?: { readonly ts: string; readonly js: string }
}

export interface Shape {
  readonly name: string
  /** The function body for the literal `lit` (`{ id: 'i', <key>: <w> }`, or `{ id: 'i' }` for an omitted key). */
  readonly build: (lit: string, key: string, w: string | null, fn: string, vType: string, struct: string) => Built
  readonly nested: boolean
  /** The shape writes no value of its own (it reads `m` or `b`): one function per reader, not one per written value. */
  readonly writesNone?: boolean
  readonly runs: (d: Declared) => readonly Run[]
  /** The subjects whose nil warnings may excuse a cell of this run (`lit`: the literal's own, its value `v` and struct). */
  readonly reaches: (run: Run) => readonly ('lit' | 'b' | 'm' | 'o' | 'helper')[]
  /**
   * Whether the native build of this shape compiles for `d` and `w` at all. Not, where the literal becomes a struct
   * that cannot be built: a nil written into a property with no nil (`Qa(fa: nil)`), a variable typed exactly
   * `undefined` / `null` (an untyped `Any?` natively), a nil literal in a struct the compiler must synthesize (it has
   * no type). Each is warned by name at build time and fails the build: loud, never a silent verdict.
   */
  readonly lowers?: (d: Declared, w: Written) => boolean
}

/** A literal lowered to the declared struct of `d` (exactly, or by subset when it omits the key). */
const declaredStructBuilds = (d: Declared, w: Written): boolean => w.src === null || (d.key !== 'fa' && !w.name.startsWith('bare'))

const VALUE_B: Run = { c: true, m: 'nil', b: 'value' }
const plain = (arg: string): Built => ({ pre: '', arg })
const fieldOf = (key: string, w: string | null): string => (w === null ? '' : `, ${key}: ${w}`)

/** The argument-shape matrix: an object literal in every form a parse argument can take. */
export const SHAPES: readonly Shape[] = [
  { name: 'direct', build: (lit) => plain(lit), nested: false, runs: () => [VALUE_B], reaches: () => ['lit'] },
  {
    name: 'ternary',
    build: (lit) => plain(`c ? ${lit} : b`),
    nested: false,
    runs: (d) => [VALUE_B, ...d.bases.map((b) => ({ c: false, m: 'nil' as const, b }))],
    reaches: (r) => (r.c ? ['lit'] : ['b']),
  },
  { name: 'nilTernary', build: (lit) => plain(`c ? ${lit} : undefined`), nested: false, runs: () => [VALUE_B, { ...VALUE_B, c: false }], reaches: (r) => (r.c ? ['lit'] : []) },
  {
    name: 'coalesce',
    build: (lit) => plain(`m ?? ${lit}`),
    nested: false,
    runs: (d) => [VALUE_B, ...d.bases.map((m) => ({ ...VALUE_B, m }))],
    reaches: (r) => (r.m === 'nil' ? ['lit'] : ['m']),
  },
  { name: 'spreadOver', build: (_lit, key, w) => plain(`{ ...b${fieldOf(key, w)} }`), nested: false, runs: (d) => d.bases.map((b) => ({ ...VALUE_B, b })), reaches: () => ['lit', 'b'] },
  { name: 'spreadUnder', build: (_lit, key, w) => plain(`{ ${w === null ? '' : `${key}: ${w}, `}...b }`), nested: false, runs: (d) => d.bases.map((b) => ({ ...VALUE_B, b })), reaches: () => ['lit', 'b'] },
  {
    name: 'spreadCoalesce',
    build: (lit) => plain(`{ ...(m ?? ${lit}) }`),
    nested: false,
    runs: (d) => [VALUE_B, ...d.bases.map((m) => ({ ...VALUE_B, m }))],
    reaches: (r) => (r.m === 'nil' ? ['lit'] : ['m']),
  },
  {
    name: 'nestedCoalesce',
    build: (lit) => plain(`{ box: m ?? ${lit} }`),
    nested: true,
    runs: (d) => [VALUE_B, ...d.bases.map((m) => ({ ...VALUE_B, m }))],
    reaches: (r) => (r.m === 'nil' ? ['lit'] : ['m']),
  },
  { name: 'nestedNilTernary', build: (lit) => plain(`{ box: c ? ${lit} : undefined }`), nested: true, runs: () => [VALUE_B, { ...VALUE_B, c: false }], reaches: (r) => (r.c ? ['lit'] : []) },
]

/**
 * The binding matrix: the literal reaches the parse through a binding or a call, so the parse sees a struct value the
 * emitter picked for it (declared, by subset, or synthesized), or the whole input is nil.
 */
export const BINDING_SHAPES: readonly Shape[] = [
  { name: 'stored', build: (lit) => ({ pre: `const o = ${lit}; `, arg: 'o' }), nested: false, runs: () => [VALUE_B], reaches: () => ['lit', 'o'], lowers: declaredStructBuilds },
  {
    name: 'storedSynth',
    build: (_lit, key, w) => ({ pre: `const o = { id: 'i'${fieldOf(key, w)}, zz: 1 }; `, arg: 'o' }),
    nested: false,
    runs: () => [VALUE_B],
    reaches: () => ['lit', 'o'],
    lowers: (_d, w) => w.src !== 'undefined' && w.src !== 'null' && !w.name.startsWith('bare'),
  },
  {
    name: 'helper',
    build: (lit, _key, _w, fn, vType) => ({
      pre: '',
      arg: `${fn}_mk(v)`,
      helper: { ts: `export function ${fn}_mk(v: ${vType}) { return ${lit} }`, js: `function ${fn}_mk(v) { return ${lit} }` },
    }),
    nested: false,
    runs: () => [VALUE_B],
    reaches: () => ['lit', 'helper'],
    // A helper returning `{ id: 'i' }` matches no declared struct by its fields, so its return type is not inferred:
    // the helper is skipped, warned by name, and its call does not build (#5111).
    lowers: (d, w) => w.src !== null && declaredStructBuilds(d, w),
  },
  // A helper whose literal reads its parameter (`b.f`), coalesces it (`b.f ?? null`) or calls another helper with it:
  // the value the literal wrote is typed in the helper's scope, by the parameter's declared struct.
  ...(
    [
      ['helperMember', (key: string) => `b.${key}`],
      ['helperCoalesce', (key: string) => `b.${key} ?? null`],
      ['helperCall', (key: string, fn: string) => `${fn}_get(b)`],
    ] as const
  ).map(
    ([name, value]): Shape => ({
      name,
      build: (_lit, key, _w, fn, _vType, struct) => {
        const get = name === 'helperCall' ? { ts: `export function ${fn}_get(b: ${struct}) { return b.${key} }\n`, js: `function ${fn}_get(b) { return b.${key} }\n` } : { ts: '', js: '' }
        const body = `return { id: 'i', ${key}: ${value(key, fn)} }`
        return { pre: '', arg: `${fn}_mk(b)`, helper: { ts: `${get.ts}export function ${fn}_mk(b: ${struct}) { ${body} }`, js: `${get.js}function ${fn}_mk(b) { ${body} }` } }
      },
      nested: false,
      writesNone: true,
      runs: (d) => d.bases.map((b) => ({ ...VALUE_B, b })),
      reaches: () => ['lit', 'helper'],
      // `b.fa ?? null` is `string | null`, which `Qa.fa: string` cannot hold: warned by name, does not build.
      lowers: (d) => name !== 'helperCoalesce' || d.key !== 'fa',
    }),
  ),
  { name: 'wholeTernary', build: (lit) => plain(`c ? ${lit} : undefined`), nested: false, runs: () => [VALUE_B, { ...VALUE_B, c: false }], reaches: (r) => (r.c ? ['lit'] : []) },
  {
    name: 'wholeTyped',
    build: () => plain('m'),
    nested: false,
    writesNone: true,
    runs: (d) => [VALUE_B, ...d.bases.map((m) => ({ ...VALUE_B, m }))],
    reaches: () => ['m'],
  },
]

export interface Fn {
  readonly name: string
  readonly shape: Shape
  readonly d: Declared
  readonly w: Written
  readonly reader: string
  readonly schema: string
  readonly built: Built
}

export interface Cell {
  readonly fn: Fn
  readonly run: Run
  readonly v: VInput
  readonly label: string
}

/** One matrix: its functions, cells, declarations and the schema each function parses with. */
export interface Matrix {
  readonly name: string
  readonly fns: readonly Fn[]
  readonly cells: readonly Cell[]
  /** The declarations (structs, schemas) for the functions of `ds`. */
  readonly decls: (ds: readonly Declared[]) => string
  /** The web schema a function parses with. */
  readonly webSchema: (fn: Fn) => z.ZodType
}

const literalOf = (d: Declared, w: Written): string => `{ id: 'i'${fieldOf(d.key, w.src)} }`

function buildFns(prefix: string, shapes: readonly Shape[], written: readonly Written[], schemaOf: (shape: Shape, d: Declared, reader: string) => string): Fn[] {
  return shapes.flatMap((shape, si) =>
    DECLARED.flatMap((d) =>
      // The whole typed argument writes nothing: one function per reader.
      (shape.writesNone === true ? written.slice(0, 1) : written).flatMap((w, wi) =>
        shape.lowers !== undefined && !shape.lowers(d, w) ? [] : READERS.map(([reader]) => {
          const name = `${prefix}${si}_${d.key}_${wi}_${reader}`
          return { name, shape, d, w, reader, schema: schemaOf(shape, d, reader), built: shape.build(literalOf(d, w), d.key, w.src, name, w.vType, d.struct) }
        }),
      ),
    ),
  )
}

function buildCells(fns: readonly Fn[]): Cell[] {
  return fns.flatMap((fn) =>
    fn.shape.runs(fn.d).flatMap((run) =>
      fn.w.inputs.map((v) => ({
        fn,
        run,
        v,
        label: `[${fn.shape.name}] ${fn.d.prop} ← ${fn.w.name}=${v} reader=${fn.reader} c=${run.c} m=${run.m} b=${run.b}`,
      })),
    ),
  )
}

const chainOf = (reader: string): string => READERS.find(([r]) => r === reader)![1]
const fieldSchema = (chain: string): z.ZodType => new Function('z', `return z.string()${chain}`)(z) as z.ZodType

/** The shape matrix: 9 shapes × 4 declared properties × 7 written nils × 5 readers, `id` required. */
export const SHAPE_MATRIX: Matrix = (() => {
  const fns = buildFns('n', SHAPES, WRITTEN, (shape, d, reader) => `${shape.nested ? 'B' : 'S'}_${d.key}_${reader}`)
  return {
    name: 'nil-shapes',
    fns,
    cells: buildCells(fns),
    decls: (ds) => `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
${ds.map((d) => `export interface ${d.struct} { id: string; ${d.prop} }`).join('\n')}
${ds
  .flatMap((d) =>
    READERS.flatMap(([r, chain]) => [
      `export const S_${d.key}_${r} = zodSchema(z.object({ id: z.string(), ${d.key}: z.string()${chain} }))`,
      `export const B_${d.key}_${r} = zodSchema(z.object({ box: z.object({ id: z.string(), ${d.key}: z.string()${chain} }) }))`,
    ]),
  )
  .join('\n')}
`,
    webSchema: (fn) => {
      const inner = z.object({ id: z.string(), [fn.d.key]: fieldSchema(chainOf(fn.reader)) })
      return fn.shape.nested ? z.object({ box: inner }) : inner
    },
  }
})()

/**
 * The binding matrix: 5 shapes × 4 declared properties × 8 written values (the 7 above and an omitted key) × 5
 * readers, `id` OPTIONAL so a nil whole input is not rejected by a required field by accident. Compiled one declared
 * struct at a time, so a literal that omits the key resolves to that struct by subset where it may.
 */
export const BINDING_MATRIX: Matrix = (() => {
  const fns = buildFns('k', BINDING_SHAPES, [...WRITTEN, OMITTED], (_shape, d, reader) => `A_${d.key}_${reader}`)
  return {
    name: 'nil-bindings',
    fns,
    cells: buildCells(fns),
    decls: (ds) => `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
${ds.map((d) => `export interface ${d.struct} { id: string; ${d.prop} }`).join('\n')}
${ds.flatMap((d) => READERS.map(([r, chain]) => `export const A_${d.key}_${r} = zodSchema(z.object({ id: z.string().optional(), ${d.key}: z.string()${chain} }))`)).join('\n')}
`,
    webSchema: (fn) => z.object({ id: z.string().optional(), [fn.d.key]: fieldSchema(chainOf(fn.reader)) }),
  }
})()

/** A function's TypeScript source (its helper first). */
export const fnSource = (f: Fn): string =>
  `${f.built.helper !== undefined ? `${f.built.helper.ts}\n` : ''}export function ${f.name}(c: boolean, m: ${f.d.struct} | undefined, b: ${f.d.struct}, v: ${f.w.vType}) { ${f.built.pre}return ${f.schema}.parse(${f.built.arg}) }`

/** The source of one compile unit: the declarations of its structs and its functions. */
export const unitSource = (m: Matrix, fns: readonly Fn[]): string =>
  `${m.decls([...new Set(fns.map((f) => f.d))])}${fns.map(fnSource).join('\n')}\n`

// ── the web oracle ──

const baseJs = (key: string, state: BaseState): Record<string, unknown> =>
  state === 'missing' ? { id: 'b' } : { id: 'b', [key]: state === 'undefined' ? undefined : state === 'null' ? null : 'v' }

const vJs = (v: VInput): unknown => (v === 'undefined' ? undefined : v === 'null' ? null : 'w')

/** zod's verdict on the same JavaScript: `ok:<id>:<f>` (`nil` for no value), `fail:<field>`, `fail:` for the whole input. */
export function webVerdict(m: Matrix, cell: Cell): string {
  const { fn, run } = cell
  const helper = fn.built.helper?.js ?? ''
  const call = new Function('S', 'c', 'm', 'b', 'v', `${helper}\n${fn.built.pre}return S.safeParse(${fn.built.arg})`) as (...a: unknown[]) => z.ZodSafeParseResult<unknown>
  const r = call(m.webSchema(fn), run.c, run.m === 'nil' ? undefined : baseJs(fn.d.key, run.m), baseJs(fn.d.key, run.b), vJs(cell.v))
  if (!r.success) return `fail:${r.error.issues[0]!.path.length === 0 ? '' : String(r.error.issues[0]!.path.at(-1))}`
  const data = r.data as Record<string, unknown>
  const obj = (fn.shape.nested ? data.box : data) as Record<string, unknown>
  const show = (x: unknown): string => (x === null || x === undefined ? 'nil' : String(x))

  return `ok:${show(obj.id)}:${show(obj[fn.d.key])}`
}

// ── the native program ──

const lit = (s: string, target: Target): string => (target === 'swift' ? swiftLit(s) : kotlinLit(s))

function baseNative(d: Declared, state: BaseState, target: Target): string {
  const sep = target === 'swift' ? ': ' : ' = '
  const value = state === 'value' ? lit('v', target) : target === 'swift' ? 'nil' : 'null'

  return `${d.struct}(id${sep}${lit('b', target)}, ${d.key}${sep}${value})`
}

function callOf(cell: Cell, target: Target): string {
  const nil = target === 'swift' ? 'nil' : 'null'
  const { fn, run } = cell
  const m = run.m === 'nil' ? nil : baseNative(fn.d, run.m, target)
  const v = cell.v === 'value' ? lit('w', target) : nil

  return `${fn.name}(${run.c}, ${m}, ${baseNative(fn.d, run.b, target)}, ${v})`
}

const readOf = (fn: Fn): string => (fn.shape.nested ? 'x.box' : 'x')

export const SWIFT_HELPERS = `func show(_ f: String?) -> String { f ?? "nil" }
func verdict<T>(_ r: PyreonValidationResult<T>, _ ok: (T) -> String) -> String {
    r.ok ? "ok:" + ok(r.value) : "fail:" + ((r.issues.first?.path ?? "?").components(separatedBy: ".").last ?? "?")
}`

export const KOTLIN_HELPERS = `fun show(f: String?): String = f ?: "nil"
fun <T : Any> verdict(r: PyreonValidationResult<T>, ok: (T) -> String): String =
    if (r.ok) "ok:" + ok(r.value) else "fail:" + (r.issues.firstOrNull()?.path ?: "?").split(".").last()`

export const swiftLine = (c: Cell): string =>
  `print(verdict(${callOf(c, 'swift')}) { x in show(${readOf(c.fn)}.id) + ":" + show(${readOf(c.fn)}.${c.fn.d.key}) })`

const kotlinLine = (c: Cell): string =>
  `    try { println(verdict(${callOf(c, 'kotlin')}) { x -> show(${readOf(c.fn)}.id) + ":" + show(${readOf(c.fn)}.${c.fn.d.key}) }) } catch (e: Throwable) { println("<THROW " + e.javaClass.simpleName + ">") }`

/** The Kotlin `main` body for `cells`, in functions of 40 calls (one JVM method has a size limit). */
export function kotlinMain(cells: readonly Cell[]): { decls: string; calls: string } {
  const decls: string[] = []
  const calls: string[] = []
  for (let i = 0; i < cells.length; i += 40) {
    decls.push(`fun cells${i / 40}() {\n${cells.slice(i, i + 40).map(kotlinLine).join('\n')}\n}`)
    calls.push(`    cells${i / 40}()`)
  }

  return { decls: decls.join('\n\n'), calls: calls.join('\n') }
}

// ── the judge ──

/** A nil warning's code and subject, read from its trailing `[<code>: <subject>]`. */
export interface NilTag {
  readonly code: string
  readonly subject: string
}

export function nilTags(warnings: readonly string[]): NilTag[] {
  return warnings.flatMap((w) => {
    const m = /\[(nil-[a-z-]+)(?:: ([^\]]+))?\]$/.exec(w)
    return m === null ? [] : [{ code: m[1]!, subject: m[2] ?? '' }]
  })
}

/** The warning subjects that can excuse `cell`: the operands its run takes, as the warnings spell them. */
export function subjectsOf(cell: Cell): Set<string> {
  const out = new Set<string>()
  for (const r of cell.fn.shape.reaches(cell.run)) {
    if (r === 'lit') {
      // The literal's written variable, and the struct the literal may be lowered to.
      if (cell.fn.w.src === 'v') out.add('v')
      out.add(cell.fn.d.struct)
    } else if (r === 'helper') {
      out.add(`${cell.fn.name}_mk(…)`)
    } else {
      out.add(r)
    }
  }

  return out
}

export interface Verdicts {
  /** Cells differing from the web with no warning about an operand they take. */
  readonly silent: string[]
  /** Cells whose operand was warned about, and of those the ones that differ (label, web, native, codes). */
  readonly warned: number
  readonly warnedDiffering: string[]
  readonly codes: Record<string, number>
}

/** Judge `out` (one line per cell, in order) against the web, with each function's own build warnings. */
export function judge(m: Matrix, warningsOf: (fn: Fn) => readonly string[], out: readonly string[]): Verdicts {
  const silent: string[] = []
  const warnedDiffering: string[] = []
  const codes: Record<string, number> = {}
  let warned = 0
  m.cells.forEach((cell, i) => {
    const web = webVerdict(m, cell)
    const subjects = subjectsOf(cell)
    const excusing = nilTags(warningsOf(cell.fn)).filter((t) => subjects.has(t.subject))
    if (excusing.length > 0) {
      warned++
      for (const code of new Set(excusing.map((t) => t.code))) codes[code] = (codes[code] ?? 0) + 1
      if (out[i] !== web) warnedDiffering.push(`${cell.label}: web=${web} native=${out[i]} (${excusing.map((t) => `${t.code}: ${t.subject}`).join(', ')})`)

      return
    }
    if (out[i] !== web) silent.push(`${cell.label}: web=${web} native=${out[i]}`)
  })

  return { silent, warned, warnedDiffering, codes }
}
