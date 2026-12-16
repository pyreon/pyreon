// CLOSURE of the "which nil reaches the schema" class where the literal reaches the parse through a BINDING or a CALL,
// or the whole input is nil (the cells, oracle and judge are `nil-matrix.ts`):
//
//   shape:                    `const o = lit; S.parse(o)` (a declared struct, picked exactly or by subset) ·
//                             `const o = { …lit, zz: 1 }; S.parse(o)` (a synthesized struct) · `S.parse(mk(v))` (a
//                             helper returning the literal) · `S.parse(mk(b))` for a helper whose literal writes
//                             `b.f`, `b.f ?? null` or `get(b)` (its values typed in the helper's scope) ·
//                             `S.parse(c ? lit : undefined)` · `S.parse(m)` with `m: Q | undefined` (a nil whole input)
//   written value (in `lit`): the 7 nils of the shape matrix, and the key OMITTED (`{ id: 'i' }`)
//   declared struct property: `f: T` · `f: T | null` · `f?: T` · `f: T | null | undefined`, ONE per compile unit, so a
//                             literal that omits the key resolves to it by subset exactly where TypeScript allows
//   reader:                   required · `.optional()` · `.nullable()` · `.nullish()` · `.default('d')` (`id` optional,
//                             so a nil whole input is not rejected by a required field by accident)
//   target:                   Swift · Kotlin (real kotlinx)
//
// The rule under test: a nil the compiler did not PROVE `null` from the source is an absent key, a nil whole input is
// not an object, and anything the build cannot settle is warned by code about the operand that reaches the parse.

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'
import { BINDING_MATRIX, DECLARED, judge, KOTLIN_HELPERS, kotlinMain, SWIFT_HELPERS, swiftLine, unitSource, webVerdict, type Fn, type Target } from './nil-matrix'
import { canRunKotlinTypedSchema, canRunSwiftSchema, runKotlinTypedSchema, runSwiftSchema, schemaCode } from './schema-native-harness'

const M = BINDING_MATRIX

/** Each function's own build warnings: the function emitted alone with its struct's declarations. */
function warningsOf(target: Target): (fn: Fn) => readonly string[] {
  const all = new Map(M.fns.map((f) => [f.name, transform(unitSource(M, [f]), { target }).warnings]))
  return (fn) => all.get(fn.name) ?? []
}

/** The outputs, one compile per declared struct (its cells are not contiguous, so each is put back at its index). */
function outputs(target: Target): string[] {
  const out: string[] = new Array(M.cells.length)
  for (const d of DECLARED) {
    const fns = M.fns.filter((f) => f.d === d)
    const indices = M.cells.flatMap((c, i) => (c.fn.d === d ? [i] : []))
    const cells = indices.map((i) => M.cells[i]!)
    let lines: string[]
    if (target === 'swift') {
      const { code } = schemaCode(unitSource(M, fns), 'swift')
      lines = runSwiftSchema(code, `${SWIFT_HELPERS}\n${cells.map(swiftLine).join('\n')}`, { collections: true }).out
    } else {
      const { code } = schemaCode(unitSource(M, fns), 'kotlin', { keepSerialization: true })
      const { decls, calls } = kotlinMain(cells)
      lines = runKotlinTypedSchema(`${code}\n\n${KOTLIN_HELPERS}\n\n${decls}`, calls).out
    }
    expect(lines, d.struct).toHaveLength(cells.length)
    indices.forEach((at, j) => (out[at] = lines[j]!))
  }

  return out
}

function report(target: Target, r: ReturnType<typeof judge>): void {
  console.log(`[nil-bindings] ${target}: ${M.cells.length} cells, ${M.cells.length - r.warned} not warned (all equal to the web), ${r.warned} warned (${r.warnedDiffering.length} of them differ), codes ${JSON.stringify(r.codes)}`)
  for (const d of r.warnedDiffering) console.log(`  warned+differs ${d}`)
}

describe('nil closure: binding shape × written value × declared property × reader', () => {
  it('generates the cells combinatorially', () => {
    // Per reader (× 5): `stored` lowers the literal to the declared struct, which builds for the omitted key of `Qa`
    // and the 6 written values that are not a bare `undefined` / `null` variable for each of `Qb`/`Qc`/`Qd` (19);
    // `helper` the same (19: the omitted key returns a struct of the helper's own, #5111); `storedSynth` builds for a written variable or the omitted key
    // (4 × 4); `wholeTernary` for every written value (8 × 4); `wholeTyped` writes none (4), nor do the helpers reading
    // `b` (`b.f` and `get(b)` for each struct, 4 each; `b.f ?? null` for the three whose `f` can hold a `null`, 3).
    // The combinations left out fail the build, warned by name (`lowers`).
    expect(M.fns).toHaveLength(5 * (19 + 16 + 19 + 4 + 3 + 4 + 32 + 4))
    expect(M.cells).toHaveLength(1145)
    const at = (shape: string, key: string, w: string, reader: string) =>
      M.cells.find((c) => c.fn.shape.name === shape && c.fn.d.key === key && c.fn.w.name === w && c.fn.reader === reader)!
    // The reviewer's M1 shape: `const o = { id: 'i' }; Nul.parse(o)` fails on the web (`fb` missing).
    expect(webVerdict(M, at('stored', 'fb', 'omitted', 'nul'))).toBe('fail:fb')
    // A nil whole input fails even with no required field.
    expect(webVerdict(M, M.cells.find((c) => c.fn.shape.name === 'wholeTyped' && c.run.m === 'nil')!)).toBe('fail:')
  })

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every cell gives the web verdict, or an operand it takes is warned by code',
    () => {
      const r = judge(M, warningsOf('swift'), outputs('swift'))
      report('swift', r)
      expect(r.silent).toEqual([])
    },
    1_200_000,
  )

  it.skipIf(!canRunKotlinTypedSchema())(
    'Kotlin: every cell gives the web verdict, or an operand it takes is warned by code (the real kotlinx serializer)',
    () => {
      const r = judge(M, warningsOf('kotlin'), outputs('kotlin'))
      report('kotlin', r)
      expect(r.silent).toEqual([])
    },
    1_200_000,
  )
})
