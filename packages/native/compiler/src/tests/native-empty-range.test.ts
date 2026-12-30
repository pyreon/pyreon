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

  it('no case warns', () => {
    expect(emitCorpus(CORPUS, 'swift').warnings).toEqual([])
    expect(emitCorpus(CORPUS, 'kotlin').warnings).toEqual([])
  })

  const web = Object.fromEntries(caseNames(CORPUS).map((n, i) => [n, runWeb(CORPUS)[i]]))
  const named = (out: string[]): Record<string, string | undefined> => Object.fromEntries(caseNames(CORPUS).map((n, i) => [n, out[i]]))
  it.runIf(canRunSwift())('Swift runs as many turns as the web', () => expect(named(runSwift(CORPUS))).toEqual(web), 180_000)
  it.runIf(canRunKotlin())('Kotlin runs as many turns as the web', () => expect(named(runKotlin(CORPUS))).toEqual(web), 240_000)
})
