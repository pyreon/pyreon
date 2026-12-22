import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'

/**
 * A `number` that is whole in one place and a fraction in another builds, and gives the web's value (#5289).
 *
 * JS has one number type; the targets split it, and a binding is typed from its first use. Each case below was typed
 * `Int` / `Long` there and then met a fraction, and the emitted code failed in the toolchain with a type error naming
 * nothing in the author's source (or, for `c_frac_step_accumulates`, would have built with a different last digit).
 *
 * Text of a whole-valued Double (`String(2.0)`, a `join` over Doubles) is #5199 and not this file's subject, so the
 * cases print through `toFixed` or compare.
 */
const CORPUS = `
function half(n: number): number { return n / 2 }
export function c_local_gets_fraction(): string { let a = 0; a += 0.5; a += 0.5; a += 0.25; return a.toFixed(2) }
export function c_local_in_loop(): string { const xs = [1, 2, 3]; let acc = 0; for (const x of xs) { acc += half(x) } return acc.toFixed(2) }
function total(): number { let a = 0; a += half(3); return a }
export function c_local_returned(): string { return total().toFixed(2) + ',' + (total() + 1).toFixed(2) }
export function c_local_from_length(): string { const xs = [1, 2, 3]; let n = xs.length; n += 0.5; n -= 0.25; return n.toFixed(2) }
export function c_local_rem(): string { let a = 7; a += 0.5; a %= 2.5; const k = 2; a += k; return a.toFixed(2) }
export function c_local_gets_whole_variable(): string { const k = 3; let a = 0; a += 0.5; a += k; a *= k; return a.toFixed(2) }
export function c_local_stays_whole(): string { let n = 0; n += 2; n += 3; return String(n) }
export function c_minmax_mixed(): string { const a = 1; const b = 2.5; return Math.max(a, b).toFixed(1) + ',' + Math.min(b, a).toFixed(1) }
export function c_minmax_whole(): string { const a = 4; const b = 7; return String(Math.max(a, b)) + ',' + String(Math.min(a, 2)) }
export function c_equal_mixed(): string { const a = 1; const b = 1.0; const c = 1.5; return String(a === b) + ',' + String(a !== c) + ',' + String(c === a) }
export function c_compare_mixed(): string { const a = 1; const b = 1.5; return String(a < b) + ',' + String(a >= b) + ',' + String(b > a) + ',' + String(b <= a) }
export function c_frac_step(): string { let n = 0; let last = 0; for (let x = 0; x < 1; x += 0.25) { n += 1; last = x } return String(n) + ',' + last.toFixed(2) }
export function c_frac_step_inclusive_down(): string { let n = 0; for (let x = 1; x >= 0; x -= 0.5) { n += 1 } return String(n) }
export function c_frac_step_accumulates(): string { let hit = 0; for (let x = 0; x < 1; x += 0.1) { if (x === 0.7 || x === 0.3) { hit += 1 } } return String(hit) }
export function c_frac_step_continue(): string { let n = 0; for (let x = 0; x < 2; x += 0.5) { if (x < 1) { continue } n += 1 } return String(n) }
export function c_reduce_to_fraction(): string { const xs = [1, 2, 3, 4]; return xs.reduce((a, x) => a + x / 2, 0).toFixed(1) + ',' + String(xs.reduce((a, x) => a + x, 0)) }
`

describe('a number that is whole in one place and a fraction in another', () => {
  it('the corpus is what it claims', () => {
    const web = runWeb(CORPUS)
    const at = (n: string) => web[caseNames(CORPUS).indexOf(n)]

    expect(at('c_local_gets_fraction')).toBe('1.25')
    expect(at('c_equal_mixed')).toBe('true,true,false')
    expect(at('c_frac_step')).toBe('4,0.75')
    // The web ADDS the step: 0.1 three times is 0.30000000000000004 (not 0.3), seven times is 0.7 (and 7 * 0.1 is not).
    expect(at('c_frac_step_accumulates')).toBe('1')
    expect(at('c_reduce_to_fraction')).toBe('5.0,10')
  })

  it('each shape is typed by the fraction, and a whole-number one is left alone', () => {
    const swift = emitCorpus(CORPUS, 'swift')
    const kotlin = emitCorpus(CORPUS, 'kotlin')

    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
    expect(swift.code).toContain('var a = 0.0')
    expect(kotlin.code).toContain('var a = 0.0')
    expect(swift.code).toContain('var n = 0\n')
    expect(kotlin.code).toContain('var n = 0L')
    expect(swift.code).toContain('max(Double(a), b)')
    expect(swift.code).toContain('max(a, b)')
    expect(kotlin.code).toContain('(a).toDouble() == b')
    expect(swift.code).toContain('sequence(first: Double(0), next: { $0 + 0.25 }).prefix(while: { $0 < Double(1) })')
    expect(kotlin.code).toContain('generateSequence((0L).toDouble()) { it + 0.25 }.takeWhile { it < (1L).toDouble() }')
    expect(kotlin.code).toContain('xs.fold(0.0,')
    expect(kotlin.code).toContain('xs.fold(0L,')
    expect(swift.code).toContain('var n = Double(xs.count)')
    expect(swift.code).toContain('a = pyreonRem(a, 2.5)')
  })

  it.runIf(canRunSwift())('Swift: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runSwift(CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlin())('Kotlin: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runKotlin(CORPUS))).toEqual([])
  }, 600_000)
})
