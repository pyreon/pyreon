import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'

/**
 * `++x` / `--x` read as a VALUE give the stepped value on both targets (#5287).
 *
 * The parser kept only the operator, so the prefix form was emitted exactly like the postfix one: `const b = ++i` read
 * the value BEFORE the step. It compiled on both targets with no warning. Every case below with a prefix read printed a
 * different number before the fix; the postfix and statement cases are here so the two forms stay distinct.
 *
 * `c_pre_in_condition` / `c_post_in_condition` also lock the Swift form inside a statement condition: the value form is
 * a closure call, and unparenthesized (`while { … }() < 4 {`) Swift read its brace as the loop body and did not build.
 */
const CORPUS = `
type Box = { n: number }
function frac(): number { return 0.5 }
export function c_post_then_pre(): string { let i = 1; const a = i++; const b = ++i; return String(a) + ',' + String(b) + ',' + String(i) }
export function c_pre_decrement(): string { let i = 5; const a = --i; const b = i--; return String(a) + ',' + String(b) + ',' + String(i) }
export function c_pre_in_arithmetic(): string { let i = 1; const s = ++i * 10 + i; return String(s) + ',' + String(i) }
export function c_pre_as_index(): string { const xs = ['a', 'b', 'c']; let i = 0; return xs[++i]! + xs[i++]! + String(i) }
export function c_pre_in_condition(): string { let i = 0; let n = 0; while (++i < 4) { n += i } return String(n) + ',' + String(i) }
export function c_post_in_condition(): string { let i = 0; let n = 0; while (i++ < 4) { n += i } return String(n) + ',' + String(i) }
export function c_pre_fractional(): string { let x = frac(); const a = ++x; const b = x++; const c = --x; return String(a) + ',' + String(b) + ',' + String(c) + ',' + String(x) }
export function c_pre_on_field(): string { const o: Box = { n: 1 }; const a = ++o.n; const b = o.n++; return String(a) + ',' + String(b) + ',' + String(o.n) }
export function c_pre_as_argument(): string { let i = 1; const xs: number[] = []; xs.push(++i); xs.push(i++); xs.push(--i); return xs.join(',') + '|' + String(i) }
export function c_statement_forms(): string { let i = 1; ++i; i++; --i; return String(i) }
`

describe('prefix increment and decrement give the stepped value', () => {
  it('the corpus is what it claims', () => {
    const web = runWeb(CORPUS)
    const at = (n: string) => web[caseNames(CORPUS).indexOf(n)]

    expect(at('c_post_then_pre')).toBe('1,3,3')
    expect(at('c_pre_decrement')).toBe('4,4,3')
    expect(at('c_pre_in_condition')).toBe('6,4')
    expect(at('c_post_in_condition')).toBe('10,5')
    expect(at('c_pre_fractional')).toBe('1.5,1.5,1.5,1.5')
  })

  it('the prefix form is emitted as its own shape, and nothing warns', () => {
    const swift = emitCorpus(CORPUS, 'swift')
    const kotlin = emitCorpus(CORPUS, 'kotlin')

    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
    // Step, then read (prefix) — next to: read, then step (postfix).
    expect(swift.code).toContain('({ i = pyreonAdd(i, 1); return i }())')
    expect(swift.code).toContain('({ let __v = i; i = pyreonAdd(i, 1); return __v }())')
    expect(kotlin.code).toContain('pyreonAdd(i, 1L).also { i = it }')
    expect(kotlin.code).toContain('i.also { i = pyreonAdd(i, 1L) }')
  })

  it.runIf(canRunSwift())('Swift: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runSwift(CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlin())('Kotlin: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runKotlin(CORPUS))).toEqual([])
  }, 600_000)
})
