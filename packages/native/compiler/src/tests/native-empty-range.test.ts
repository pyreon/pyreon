import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, runKotlin, runSwift, runWeb } from './differential-harness'

/** A count loop whose upper bound lies below its start runs no turn, on every target. */
const CORPUS = `
type Size = { length: number }
function turnsFromOne(xs: string[]): number { let c = 0; for (let i = 1; i < xs.length; i++) c = c + i; return c }
function turnsBelow(n: number): number { let c = 0; for (let i = 0; i < n; i++) c = c + 1; return c }
function turnsUpTo(n: number): number { let c = 0; for (let i = 1; i <= n; i++) c = c + 1; return c }
function turnsBetween(from: number, to: number): string { let out = ''; for (let i = from; i < to; i++) out = out + i + ';'; return out }
function turnsOf(size: Size): number { let c = 0; for (let i = 0; i < size.length; i++) c = c + 1; return c }
function pairs(xs: string[]): string { let out = ''; for (let i = 0; i < xs.length; i++) { for (let j = i + 1; j < xs.length; j++) out = out + xs[i]! + xs[j]! + ';' } return out }
function rows(n: number): string { return Array.from({ length: n }, (_, i) => 'r' + i).join(',') }
let taken = 0
function take(): number { taken = taken + 1; return taken }
export function c_from_one_empty(): string { return String(turnsFromOne([])) }
export function c_from_one_three(): string { return String(turnsFromOne(['a', 'b', 'c'])) }
export function c_below_minus(): string { return String(turnsBelow(-1)) + turnsBelow(0) + turnsBelow(3) }
export function c_up_to_zero(): string { return String(turnsUpTo(0)) + turnsUpTo(-4) + turnsUpTo(3) }
export function c_between(): string { return turnsBetween(3, 1) + '|' + turnsBetween(2, 2) + '|' + turnsBetween(-1, 2) }
export function c_length_field(): string { return String(turnsOf({ length: -2 })) + turnsOf({ length: 2 }) }
export function c_pairs(): string { return pairs([]) + '|' + pairs(['a']) + '|' + pairs(['a', 'b', 'c']) }
export function c_rows(): string { return rows(-1) + '|' + rows(0) + '|' + rows(2) }
export function c_literals(): string { let c = 0; for (let i = 3; i < 1; i++) c = c + 1; for (let i = 5; i <= 4; i++) c = c + 1; for (let i = -1; i <= 1; i++) c = c + 1; return String(c) }
export function c_start_once(): string { let c = 0; for (let i = take(); i < 3; i++) c = c + 1; return c + ':' + taken }
`

/** A bound of a loop, or a length, that is a fraction, below zero, or not a number. */
const BROKEN = `
type Track = { length: number }
type Box = { size: number }
function half(n: number): string { let out = ''; for (let i = 1; i <= n / 2; i++) out += String(i); return out + ';' }
function belowHalf(n: number): string { let out = ''; for (let i = 0; i < n / 2; i++) out += String(i); return out + ';' }
function root(n: number): string { let out = ''; for (let i = 1; i <= Math.sqrt(n); i++) out += String(i); return out + ';' }
function downHalf(n: number): string { let out = ''; for (let i = n; i >= n / 2; i--) out += String(i); return out + ';' }
function downAbove(n: number): string { let out = ''; for (let i = n; i > n / 2; i--) out += String(i); return out + ';' }
function twos(n: number): string { let out = ''; for (let i = 0; i <= n / 2; i += 2) out += String(i); return out + ';' }
function twosDown(n: number): string { let out = ''; for (let i = n; i > n / 4; i -= 2) out += String(i); return out + ';' }
function pages(total: number, size: number): string { let c = 0; for (let p = 0; p < total / size; p++) c += 1; return c + ';' }
function pagesTo(total: number, size: number): string { let c = 0; for (let p = 0; p <= total / size; p++) c += 1; return c + ';' }
function fromPage(total: number, size: number): string { let c = 0; for (let p = Math.floor(total / size); p < 3; p++) c += 1; return c + ';' }
function downTo(total: number, size: number): string { let c = 0; for (let p = 3; p > total / size; p--) c += 1; for (let p = 3; p >= total / size; p--) c += 1; return c + ';' }
function numbers(total: number, size: number): string { return Array.from({ length: Math.ceil(total / size) }, (_, i) => i + 1).join('-') + ';' }
function halves(n: number): string { return Array.from({ length: n / 2 }, (_, i) => 'h' + i).join('-') + ';' }
function stars(rating: number): string { return '*'.repeat(Math.round(rating)) + '.'.repeat(5 - Math.round(rating)) + ';' }
function pad(s: string, n: number): string { return s.padStart(n, '0') + ';' + s.padEnd(n) + ';' }
function padTrack(track: Track): string { return 'ab'.padEnd(track.length, '-') + ';' }
function padBox(box: Box): string { return 'ab'.padStart(box.size, '.') + ';' + Array.from({ length: box.size }, (_, i) => 'b' + i).join('') + ';' }
function padHalf(s: string, n: number): string { return s.padStart(n / 2, '0') + ';' + s.padEnd(n / 2) + ';' }
export function c_up_to_half(): string { return half(5) + half(4) + half(1) + half(0) + half(-3) }
export function c_below_half(): string { return belowHalf(5) + belowHalf(4) + belowHalf(0) + belowHalf(-3) }
export function c_up_to_a_root(): string { return root(9) + root(8) + root(0) }
export function c_up_to_the_root_of_minus_one(): string { return root(-1) }
export function c_down_to_half(): string { return downHalf(5) + downHalf(1) + downAbove(5) + downAbove(4) }
export function c_steps(): string { return twos(9) + twos(-1) + twosDown(5) + twosDown(4) }
export function c_pages(): string { return pages(5, 2) + pages(4, 2) + pagesTo(5, 2) + pagesTo(4, 2) }
export function c_no_pages_of_none(): string { return pages(0, 0) + pagesTo(0, 0) + fromPage(0, 0) + downTo(0, 0) + downTo(3, 2) }
export function c_page_numbers(): string { return numbers(5, 2) + numbers(0, 2) + numbers(0, 0) + numbers(-5, 2) }
export function c_half_a_list(): string { return halves(5) + halves(1) + halves(0) + halves(-4) }
export function c_stars(): string { return stars(3.4) + stars(0) + stars(5) }
export function c_pad(): string { return pad('ab', 4) + pad('ab', 1) + pad('ab', 0) + pad('ab', 'ab'.length - 5) + padHalf('ab', 7) + padHalf('ab', -7) }
export function c_fields(): string { return padTrack({ length: 4 }) + padTrack({ length: -1 }) + padBox({ size: 3 }) + padBox({ size: -2 }) }
`

const FILLED = `
function zeros(n: number): string { return Array(n).fill(0).join('') + ';' }
function halfOf(n: number): string { return Array(Math.floor(n / 2)).fill('x').join('') + ';' }
export function c_filled(): string { return zeros(3) + zeros(0) + halfOf(5) + halfOf(1) }
`

const loop = (head: string): string =>
  /for i in (.*) \{/.exec(
    transform(`export function f(xs: number[], n: number): number { let c = 0; for (${head}) c = c + i; return c }`, { target: 'swift' }).code ?? '',
  )?.[1] ?? '(no loop)'

describe('a count loop with its end below its start', () => {
  it('Swift keeps the plain range where the start cannot lie above the end', () => {
    expect(loop('let i = 0; i < xs.length; i++')).toBe('0..<xs.count')
    expect(loop('let i = 0; i < 4; i++')).toBe('0..<4')
    expect(loop('let i = 1; i <= 3; i++')).toBe('1...3')
  })

  it('Swift gets a range that may be empty everywhere else', () => {
    expect(loop('let i = 1; i < xs.length; i++')).toBe('1..<Swift.max(1, xs.count)')
    expect(loop('let i = 0; i < n; i++')).toBe('0..<Swift.max(0, n)')
    expect(loop('let i = 1; i <= n; i++')).toBe('stride(from: 1, through: n, by: 1)')
    expect(loop('let i = xs[0]!; i < n; i++')).toBe('stride(from: xs[0], to: n, by: 1)')
  })

  it('Swift joins the index as text, and reads a field called `length` as the field', () => {
    const { code } = emitCorpus(CORPUS, 'swift')
    expect(code).toContain('(0..<Swift.max(0, n)).map({ i in "r" + String(i) })')
    expect(code).toContain('for _ in 0..<Swift.max(0, size.length) {')
  })

  it('a bound that is a fraction is made whole when the app runs', () => {
    expect(loop('let i = 1; i <= n / 2; i++')).toBe('stride(from: 1, through: pyreonLastTurn(Double(Double(n) / Double(2)), inclusive: true), by: 1)')
    const kotlin = emitCorpus(BROKEN, 'kotlin').code
    expect(kotlin).toContain('for (i in 1L..pyreonLastTurn(')
    expect(kotlin).toContain('(0L until pyreonLength(')
    expect(kotlin).toContain('s.padEnd(pyreonLength(n))')
    // A length that is written down, and one that a list or a text has, needs no function.
    const plain = emitCorpus(`export function c_plain(): string { const s = 'ab'; return '-'.repeat(3) + '-'.repeat(s.length) + s.padStart(4, '0') + Array(2).fill('x').join('') }`, 'kotlin').code
    expect(plain).not.toContain('pyreonLength')
  })

  for (const [name, corpus] of Object.entries({ whole: CORPUS, broken: BROKEN, filled: FILLED })) {
    const web = Object.fromEntries(caseNames(corpus).map((n, i) => [n, runWeb(corpus)[i]]))
    const named = (out: string[]): Record<string, string | undefined> => Object.fromEntries(caseNames(corpus).map((n, i) => [n, out[i]]))
    it(`no case throws on the web: ${name}`, () => expect(Object.values(web).filter((out) => out?.startsWith('<THROW'))).toEqual([]))
    it.skipIf(corpus === FILLED)(`no case warns: ${name}`, () => {
      expect(emitCorpus(corpus, 'swift').warnings).toEqual([])
      expect(emitCorpus(corpus, 'kotlin').warnings).toEqual([])
    })
    it.runIf(canRunSwift())(`Swift runs as many turns as the web: ${name}`, () => expect(named(runSwift(corpus))).toEqual(web), 180_000)
    it.runIf(canRunKotlin())(`Kotlin runs as many turns as the web: ${name}`, () => expect(named(runKotlin(corpus))).toEqual(web), 240_000)
  }
})
