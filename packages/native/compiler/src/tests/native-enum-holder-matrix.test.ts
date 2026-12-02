// #4972, round 4 (review): a string-literal union is an enum natively, and round 1–3 RETYPED every binding annotated
// with one (`const m: Mode = 'x'` became `let m: Mode = .x`). That broke every use of such a binding that compiled on
// main as a String, with zero warnings: `tags.includes(m)` on a `string[]`, `Map<string, …>.get(m)`, `Set<string>.has`,
// `s === '' ? m : s`, `m || 'none'`, `[m, 'x'].join(',')`, a reassigned `let`, `m === LV` against a `const LV`. Patching
// the read positions one at a time did not converge.
//
// Now a binding keeps the type it had on main, and the enum appears only where the TYPE requires it: an enum-typed
// parameter, prop, struct field, `.set`, signal seed, array element, return or default (`emitSwiftAgainst` /
// `emitKotlinAgainst`). A case literal there is the case; any other String is looked up by its raw value
// (`Mode(rawValue:) ?? first` / `entries.firstOrNull { … } ?: first`).
//
// This is the matrix: {plain-identifier union, renamed-value union} × {const, reassigned let, enum parameter, struct
// field} × every use position, run on the web, compiled with swiftc and kotlinc and RUN, each cell printing exactly
// what the web prints. The signal and prop holders are compile-checked in a component (no simulator / emulator here).
import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'
import { componentCorpus, matrixCorpus, UNIONS } from './enum-holder-matrix'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

/**
 * Cells that do not compile on at least one target, here AND on main (checked by compiling this matrix with main's
 * compiler before its 26th use was added: main failed 135 cells, this branch these 34 and no other). Each holds a value that IS the enum on
 * main too (a `Mode` parameter, a struct field), read where a generic String collection or a String-typed expression
 * expects a String. They are pre-existing gaps, not part of this change; `recordUnionKey` (`Record<Mode, number>`
 * indexed by a String binding) fails on Swift for every holder on main as well.
 */
const PRE_EXISTING = new Set(
  [
    ...['const', 'letReassigned', 'param', 'structField'].map((h) => `${h}_recordUnionKey`),
    ...['includes', 'indexOf', 'mapGet', 'setHas', 'mixedJoin', 'orFallback'].flatMap((p) => [`param_${p}`, `structField_${p}`]),
    'structField_ternaryWithString',
  ].flatMap((cell) => UNIONS.map((u) => `c_${u.key}_${cell}`)),
)

const CORPUS = matrixCorpus(PRE_EXISTING)

describe('#4972: every holder × every use of a union value compiles and prints what the web prints', () => {
  const web = runWeb(CORPUS)
  const names = caseNames(CORPUS)

  it('covers both unions, four holders and every position (minus the pre-existing gaps)', () => {
    expect(names.length).toBe(2 * 4 * 26 + 2 - PRE_EXISTING.size)
    expect(web).not.toContain('<THROW')
    // The web's strings, never a case name.
    expect(web).not.toContain('<listView>')
  })

  it('emits no warning on either target', () => {
    expect(emitCorpus(CORPUS, 'swift').warnings).toEqual([])
    expect(emitCorpus(CORPUS, 'kotlin').warnings).toEqual([])
  })

  it('keeps an annotated binding the String it was on main (no retyping)', () => {
    const swift = emitCorpus(CORPUS, 'swift').code
    const kotlin = emitCorpus(CORPUS, 'kotlin').code
    expect(swift).toContain('let m = "v1.0"')
    expect(swift).toContain('var m = "list-view"')
    expect(swift).not.toMatch(/let m: (Plain|Renamed) =/)
    expect(kotlin).toContain('val m = "v1.0"')
    expect(kotlin).not.toMatch(/val m = (Plain|Renamed)\./)
    // A String reaching an enum position is looked up by its raw value; a case literal is the case.
    expect(swift).toContain('showRenamed((Renamed(rawValue: m) ?? Renamed.listView))')
    expect(kotlin).toContain('showRenamed((m).let { pyreonRaw -> Renamed.entries.firstOrNull { it.rawValue == pyreonRaw } ?: Renamed.listView })')
    expect(swift).toContain('c_renamed_param_concat_inner(.v1_0)')
    expect(kotlin).toContain('c_renamed_param_concat_inner(Renamed.v1_0)')
  })

  it.runIf(canRunSwift())('Swift prints exactly what the web prints', () => {
    expect(mismatches(names, web, runSwift(CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlin())('Kotlin (real kotlinx-serialization) prints exactly what the web prints', () => {
    expect(mismatches(names, web, runKotlin(CORPUS))).toEqual([])
  }, 600_000)
})

describe('#4972: a String that is no member of the union, written into an enum position, is its first member', () => {
  const SRC = `type Mode = 'grid' | 'list-view'
function show(m: Mode): string { return 'v=' + m }
export function c_member(): string { const raw: string = 'list-view'; return show(raw as Mode) }
export function c_nonMember(): string { const raw: string = 'nope'; return show(raw as Mode) }
`
  // The web keeps the string; natively there is no third value, so it is defined as the union's first member.
  it.runIf(canRunSwift())('Swift', () => {
    expect(runSwift(SRC)).toEqual(['v=list-view', 'v=grid'])
  }, 300_000)

  it.runIf(canRunKotlin())('Kotlin', () => {
    expect(runKotlin(SRC)).toEqual(['v=list-view', 'v=grid'])
  }, 300_000)
})

describe('#4972: the signal and prop holders compile on both targets with no warning', () => {
  for (const u of UNIONS) {
    const src = componentCorpus(u)

    it(`${u.key} union`, () => {
      const swift = transform(src, { target: 'swift', filename: 'Screen.tsx' })
      const kotlin = transform(src, { target: 'kotlin', filename: 'Screen.tsx' })
      expect(swift.warnings).toEqual([])
      expect(kotlin.warnings).toEqual([])
      const s = validateSwiftWithStubs(swift.code)
      expect(s.ok, s.error).toBe(true)
      const k = validateKotlin(kotlin.code)
      expect(k.ok, k.error).toBe(true)
    }, 300_000)
  }
})
