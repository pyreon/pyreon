// CLOSURE of the "which nil reaches the schema" class over the SHAPE of a parse argument, generated combinatorially
// (the cells, oracle and judge are `nil-matrix.ts`):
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
// the web's, OR the build must have warned (by code) about an operand that cell's run takes. A cell that differs from
// the web otherwise fails the spec; a warning about another operand of the same function excuses nothing.

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'
import { judge, KOTLIN_HELPERS, kotlinMain, SHAPE_MATRIX, SHAPES, SWIFT_HELPERS, swiftLine, unitSource, webVerdict, type Fn, type Target } from './nil-matrix'
import { canRunKotlinTypedSchema, canRunSwiftSchema, runKotlinTypedSchema, runSwiftSchema, schemaCode } from './schema-native-harness'

const M = SHAPE_MATRIX

/** Each function's own build warnings: the function emitted alone with the declarations. */
function warningsOf(target: Target): (fn: Fn) => readonly string[] {
  const all = new Map(M.fns.map((f) => [f.name, transform(unitSource(M, [f]), { target }).warnings]))
  return (fn) => all.get(fn.name) ?? []
}

/**
 * The Swift program per SHAPE (140 functions each): one file of all 1260 took longer than the harness's 240 s compile
 * limit on a CI macOS runner. A shape's cells are contiguous in the cells, so the outputs concatenate in cell order.
 */
function swiftOut(): string[] {
  return SHAPES.flatMap((shape) => {
    const fns = M.fns.filter((f) => f.shape === shape)
    const cells = M.cells.filter((c) => c.fn.shape === shape)
    const { code } = schemaCode(unitSource(M, fns), 'swift')
    const { out } = runSwiftSchema(code, `${SWIFT_HELPERS}\n${cells.map(swiftLine).join('\n')}`, { collections: true })
    expect(out, shape.name).toHaveLength(cells.length)

    return out
  })
}

function report(target: Target, r: ReturnType<typeof judge>): void {
  console.log(`[nil-shapes] ${target}: ${M.cells.length} cells, ${M.cells.length - r.warned} not warned (all equal to the web), ${r.warned} warned (${r.warnedDiffering.length} of them differ), codes ${JSON.stringify(r.codes)}`)
  for (const d of r.warnedDiffering) console.log(`  warned+differs ${d}`)
}

describe('nil closure: argument shape × written nil × declared property × base × reader', () => {
  it('generates the cells combinatorially', () => {
    // 9 shapes × 4 declared properties × 7 written nils × 5 readers.
    expect(M.fns).toHaveLength(9 * 4 * 7 * 5)
    // Per function the runs × the written variable's inputs: see SHAPES / WRITTEN.
    expect(M.cells).toHaveLength(4950)
    // The oracle is the web's own spread semantics: a later explicit `undefined` replaces an earlier key, a missing one
    // keeps it (`{ fc: null, ...b }` read by `.nullable()`).
    const at = (shape: string, w: string, b: string) =>
      M.cells.find((c) => c.fn.shape.name === shape && c.fn.d.key === 'fc' && c.fn.w.name === w && c.fn.reader === 'nul' && c.run.b === b)!
    expect(webVerdict(M, at('spreadUnder', 'null', 'undefined'))).toBe('fail:fc')
    expect(webVerdict(M, at('spreadUnder', 'null', 'missing'))).toBe('ok:b:nil')
    // A nil whole input is not an object: rejected with no field in the path.
    const nil = M.cells.find((c) => c.fn.shape.name === 'nilTernary' && !c.run.c)!
    expect(webVerdict(M, nil)).toBe('fail:')
  })

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every cell gives the web verdict, or an operand it takes is warned by code',
    () => {
      const out = swiftOut()
      expect(out).toHaveLength(M.cells.length)
      const r = judge(M, warningsOf('swift'), out)
      report('swift', r)
      expect(r.silent).toEqual([])
    },
    1_200_000,
  )

  it.skipIf(!canRunKotlinTypedSchema())(
    'Kotlin: every cell gives the web verdict, or an operand it takes is warned by code (the real kotlinx serializer)',
    () => {
      const { code } = schemaCode(unitSource(M, M.fns), 'kotlin', { keepSerialization: true })
      const { decls, calls } = kotlinMain(M.cells)
      const { out } = runKotlinTypedSchema(`${code}\n\n${KOTLIN_HELPERS}\n\n${decls}`, calls)
      expect(out).toHaveLength(M.cells.length)
      const r = judge(M, warningsOf('kotlin'), out)
      report('kotlin', r)
      expect(r.silent).toEqual([])
    },
    1_200_000,
  )
})
