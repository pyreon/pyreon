import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'

/**
 * Array and string methods that used to be refused by name now lower, and give the web's value (#5291).
 *
 * Each was emitted VERBATIM under its web name with a warning that told the author to rewrite: `toReversed`,
 * `toSorted`, `findLastIndex`, a `sort()` with no comparator, `padStart` / `padEnd` with a pad of several characters
 * or a pad held in a variable, and `concat` with more than one argument. Ordinary TypeScript; none needs a rewrite.
 *
 * The comparator-less sort is the one with a trap: JS compares the elements AS TEXT by UTF-16 code unit, so
 * `[10, 9, 1, 100]` sorts to `1,10,100,9` and `'B'` sorts before `'a'`. A native `sorted()` answers differently.
 */
const CORPUS = `
export function c_to_reversed(): string { const xs = [1, 2, 3]; const r = xs.toReversed(); return r.join(',') + '|' + xs.join(',') + '|' + String(r.length) }
export function c_to_reversed_strings(): string { const xs = ['a', 'b', 'c']; return xs.toReversed().join('') + xs.join('') }
export function c_to_sorted(): string { const xs = [3, 1, 2]; const r = xs.toSorted((a, b) => a - b); return xs.join(',') + '|' + r.join(',') }
export function c_to_sorted_chained(): string { const xs = [3, 1, 2, 5]; return xs.toSorted((a, b) => b - a).slice(0, 2).join(',') }
export function c_to_sorted_default(): string { const xs = [10, 9, 1, 100]; return xs.toSorted().join(',') + '|' + xs.join(',') }
export function c_sort_default_numbers(): string { const xs = [10, 9, 1, 100, -5]; return [...xs].sort().join(',') }
export function c_sort_default_strings(): string { const xs = ['b', 'a', 'C', 'B', 'ab', '']; return [...xs].sort().join(',') }
export function c_sort_default_non_ascii(): string { const xs = ['é', 'z', 'e', 'Z', '😀', 'ｚ']; return [...xs].sort().join(',') }
export function c_find_last_index(): string { const xs = [1, 2, 3, 4]; return String(xs.findLastIndex((x) => x < 3)) + ',' + String(xs.findLastIndex((x) => x > 9)) }
export function c_find_last(): string { const xs = [1, 2, 3, 4]; const hit = xs.findLast((x) => x < 3); return String(hit ?? -1) + ',' + String(xs.findLast((x) => x > 9) ?? -1) }
export function c_pad_literal(): string { const s = '7'; return s.padStart(3, '0') + '|' + s.padEnd(3, 'ab') + '|' + s.padStart(1, '0') + '|' + s.padStart(6, 'abc') + '|' + s.padEnd(2) + '|' }
export function c_pad_variable(): string { const s = 'xy'; const pad = '-='; const none = ''; return s.padStart(7, pad) + '|' + s.padEnd(5, pad) + '|' + s.padEnd(9, none) + '|' + s.padStart(2, pad) }
export function c_concat_strings(): string { const s = 'a'; const t = 'd'; return s.concat('b', 'c') + '|' + s.concat('b', 'c', t) + '|' + s.concat(t) }
export function c_concat_arrays(): string { const a = [1]; const b = [2, 3]; const c = [4]; return a.concat(b, c).join(',') + '|' + String(a.length) }
`

describe('array and string methods that were refused by name', () => {
  it('the corpus is what it claims', () => {
    const web = runWeb(CORPUS)
    const at = (n: string) => web[caseNames(CORPUS).indexOf(n)]

    expect(at('c_to_reversed')).toBe('3,2,1|1,2,3|3')
    expect(at('c_to_sorted_default')).toBe('1,10,100,9|10,9,1,100')
    expect(at('c_sort_default_numbers')).toBe('-5,1,10,100,9')
    expect(at('c_sort_default_strings')).toBe(',B,C,a,ab,b')
    expect(at('c_find_last_index')).toBe('1,-1')
    expect(at('c_pad_literal')).toBe('007|7ab|7|abcab7|7 |')
    expect(at('c_pad_variable')).toBe('-=-=-xy|xy-=-|xy|xy')
  })

  it('nothing is refused', () => {
    expect(emitCorpus(CORPUS, 'swift').warnings).toEqual([])
    expect(emitCorpus(CORPUS, 'kotlin').warnings).toEqual([])
  })

  it.runIf(canRunSwift())('Swift: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runSwift(CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlin())('Kotlin: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runKotlin(CORPUS))).toEqual([])
  }, 600_000)
})
