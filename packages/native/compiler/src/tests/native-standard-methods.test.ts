import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'

// Standard methods and callback patterns that were refused, did not build, or answered differently (#5291).
const CORPUS = `
interface Row { id: string; at: { x: number; y: number }; tags: string[] }
type Level = 'high' | 'low'
function maybe(n: number): number | undefined { return n > 0 ? n : undefined }
function listOrNone(n: number): number[] | undefined { return n > 0 ? [4, 5] : undefined }
const rows: Row[] = [{ id: 'a', at: { x: 1, y: 2 }, tags: ['p', 'q'] }, { id: 'b', at: { x: 3, y: 4 }, tags: [] }]

export function c_concat_text(): string { const s = 'a'; const n = 3; const d = 2.5; const w = 4 / 2; const b = true; return s.concat(n) + '|' + s.concat(d, 'x') + '|' + s.concat(b) + '|' + s.concat(w) + '|' + s.concat(String(n), 'z') }
export function c_concat_list(): string { const s = 'a'; const xs = [1, 2]; const names = ['p', 'q']; return s.concat(xs) + '|' + s.concat(names, '!') }
export function c_concat_none(): string { return 'a'.concat(maybe(0)) + '|' + 'a'.concat(maybe(2)) }

export function c_sort_booleans(): string { const xs = [true, false, true]; return [...xs].sort().join(',') + '|' + xs.toSorted().join(',') }
export function c_sort_undefined_last(): string { const xs: (string | undefined)[] = ['b', undefined, 'z', 'a']; return [...xs].sort().map((x) => x ?? '-').join(',') + '|' + xs.toSorted().map((x) => x ?? '-').join(',') }
export function c_sort_undefined_numbers(): string { const xs: (number | undefined)[] = [10, undefined, 9]; return xs.toSorted().map((x) => String(x)).join(',') }
export function c_sort_null_word(): string { const xs: (string | null)[] = ['b', null, 'z', 'a']; return [...xs].sort().map((x) => x ?? '-').join(',') }
export function c_sort_null_numbers(): string { const xs: (number | null)[] = [10, null, 9]; return xs.toSorted().map((x) => x === null ? '-' : String(x)).join(',') }
export function c_sort_rows(): string { return rows.toSorted().map((x) => x.id).join(',') }
export function c_sort_lists(): string { const xs = [[2, 1], [10], [1, 5]]; return xs.toSorted().map((x) => x.join('-')).join(',') }
export function c_sort_union(): string { const xs: Level[] = ['low', 'high', 'low']; return xs.toSorted().join(',') }

export function c_precision(): string { const a = 123.456; return a.toPrecision(4) + ',' + a.toPrecision(2) + ',' + a.toPrecision(6) + ',' + a.toPrecision(9) }
export function c_precision_small(): string { const a = 0.000001234; const b = 0.0000001234; return a.toPrecision(2) + ',' + b.toPrecision(2) + ',' + (0.00015).toPrecision(1) }
export function c_precision_whole(): string { const n = 5; const big = 1234567; return n.toPrecision(3) + ',' + big.toPrecision(3) + ',' + big.toPrecision(7) + ',' + (0).toPrecision(2) + ',' + (1000).toPrecision(1) }
export function c_precision_signs(): string { const a = -1.5; const z = 0.5 - 0.5; return a.toPrecision(1) + ',' + a.toPrecision(3) + ',' + (z / z).toPrecision(3) + ',' + (1 / z).toPrecision(2) }
export function c_precision_none(): string { const a = 0.1; return a.toPrecision() + ',' + (a + 0.2).toPrecision() }
export function c_precision_rounds(): string { const a = 2.5; const b = 9.99; return a.toPrecision(1) + ',' + b.toPrecision(2) + ',' + (1.45).toPrecision(2) + ',' + (99.99).toPrecision(3) }

export function c_fold_right_text(): string { const xs = [1, 2, 3]; return xs.reduceRight((a, x) => a + x, '') + '|' + xs.reduceRight((a, x) => \`\${a}\${x}\`, 'r') }
export function c_fold_right_numbers(): string { const xs = [1, 2, 3]; const halves = [0.5, 1.25]; return String(xs.reduceRight((a, x) => a - x, 10)) + ',' + String(halves.reduceRight((a, x) => a - x, 0.5)) + ',' + String(xs.reduceRight((a, x) => a + x * 1.5, 0.5)) }
export function c_fold_right_first(): string { const names = ['a', 'bc']; return names.reduceRight((a, x) => a + x) + ',' + String(names.reduceRight((a, x) => a + x.length, 0)) }

function upTo(n: number): number { if (n > 2) throw new Error('more than two'); return n }
export function c_throws_in_fold(): string { const xs = [1, 2, 3]; try { return String(xs.reduceRight((a, x) => a + upTo(x), 0)) } catch { return 'caught' } }
export function c_throws_in_find(): string { const xs = [1, 2, 3]; try { return String(xs.findLast((x) => upTo(x) === 1)) } catch { return 'caught' } }
export function c_throws_in_find_index(): string { const xs = [1, 2, 3]; try { return String(xs.findLastIndex((x) => upTo(x) === 1)) } catch { return 'caught' } }

export function c_map_each(): string { const m = new Map<number, string>([[2, 'b'], [1, 'a']]); let out = ''; m.forEach((v, k) => { out += String(k) + v }); return out }
export function c_map_each_value(): string { const m = new Map<string, number>([['b', 2], ['a', 1]]); let sum = 0; m.forEach((v) => { sum += v }); return String(sum) }
export function c_map_each_short(): string { const m = new Map<string, number>([['b', 2], ['a', 1]]); const out: string[] = []; m.forEach((v, k) => out.push(k + String(v))); return out.join(',') }
export function c_map_each_returns(): string { const m = new Map<string, number>([['b', 2], ['a', 1]]); let out = ''; m.forEach((v, k) => { if (v > 1) return; out += k }); return out }
export function c_map_each_half(): string { const m = new Map<string, number>([['b', 2], ['a', 1]]); let sum = 0.5; m.forEach((v) => { sum += v * 1.5 }); return String(sum) }
export function c_map_each_no_names(): string { const m = new Map<string, number>([['b', 2], ['a', 1]]); let n = 0; m.forEach(() => { n += 1 }); return String(n) }
export function c_set_each(): string { const m = new Set<number>([2, 1]); let out = ''; m.forEach((v) => { out += String(v) }); return out }
export function c_set_each_twice(): string { const m = new Set<string>(['b', 'a']); let out = ''; m.forEach((v, k) => { out += v + k }); return out }

export function c_optional_index(): string { const xs = listOrNone(1); return String(xs?.[1]) + ',' + String(xs?.[9]) + ',' + String(xs?.length) }
export function c_optional_index_absent(): string { const xs = listOrNone(0); return String(xs?.[1]) + ',' + String(xs?.length) + ',' + String(xs?.[1] ?? 7) }

export function c_pattern_pair(): string { const xs = [['a', 'x'], ['b', 'y']]; return xs.map(([k, v]) => k + v).join(',') + '|' + xs.filter(([, v]) => v > 'x').map(([k]) => k).join(',') }
export function c_pattern_pair_sorted(): string { const xs = [[2, 5], [1, 7]]; return xs.toSorted(([a], [b]) => a - b).map(([, n]) => String(n)).join(',') }
export function c_pattern_pair_folds(): string { const xs = [[2, 5], [1, 7]]; return String(xs.reduce((sum, [a, b]) => sum + a * b, 0)) + ',' + xs.reduceRight((out, [a, b]) => out + String(a) + String(b), '') }
export function c_pattern_rest(): string { const xs = [[1, 2, 3], [4]]; return xs.map(([first, ...others]) => String(first) + ':' + others.join('+')).join(',') }
export function c_pattern_nested(): string { return rows.map(({ id, at: { x, y } }) => id + String(x * y)).join(',') }
export function c_pattern_list_in_object(): string { return rows.map(({ id, tags: [first] }) => id + (first ?? '-')).join(',') }
export function c_pattern_each(): string { let out = ''; rows.forEach(({ at: { x }, id }, i) => { out += id + String(x) + String(i) }); return out }
export function c_pattern_reduce(): string { return String(rows.reduce((sum, { at: { x } }) => sum + x, 0)) }
`

/** A list pattern that has no list of one type to read: each is named. */
const PATTERNS_WITHOUT_A_LIST = [
  `[...m.entries()].map(([k, v]) => k + String(v))`,
  `[...m].filter(([, v]) => v > 1)`,
  `Array.from(m).map(([k]) => k)`,
  `Array.from(m, ([k, v]) => k + String(v))`,
  `[['a', 1], ['b', 2]].map(([k, v]) => String(k) + String(v))`,
  `names.map(([first]) => first)`,
  `[...names.entries()].map(([i, name]) => String(i) + name)`,
]

const web = runWeb(CORPUS)
const at = (name: string) => web[caseNames(CORPUS).indexOf(name)]

describe('standard methods and callback patterns', () => {
  it('the corpus is what it claims', () => {
    expect(at('c_concat_text')).toBe('a3|a2.5x|atrue|a2|a3z')
    expect(at('c_concat_none')).toBe('aundefined|a2')
    expect(at('c_sort_undefined_last')).toBe('a,b,z,-|a,b,z,-')
    expect(at('c_sort_null_word')).toBe('a,b,-,z')
    expect(at('c_sort_null_numbers')).toBe('10,9,-')
    expect(at('c_precision')).toBe('123.5,1.2e+2,123.456,123.456000')
    expect(at('c_precision_small')).toBe('0.0000012,1.2e-7,0.0001')
    expect(at('c_map_each')).toBe('2b1a')
    expect(at('c_optional_index_absent')).toBe('undefined,undefined,7')
    expect(at('c_pattern_rest')).toBe('1:2+3,4:')
  })

  it.each(['swift', 'kotlin'] as const)('nothing is refused on %s', (target) => {
    expect(emitCorpus(CORPUS, target).warnings).toEqual([])
  })

  describe.each(['swift', 'kotlin'] as const)('on something the compiler does not know, on %s', (target) => {
    it.each(['substr(1)', 'codePointAt(0)', 'normalize()', 'toLocaleLowerCase()', 'toLocaleUpperCase()', 'toPrecision(2)', 'toSpliced(0, 1)', 'with(0, 1)', 'toReversed()', 'toSorted()', 'findLastIndex((x) => x)', 'reduceRight((a, b) => a, 0)'])(
      '`%s` stays as it is written and is named',
      (call) => {
        const { code, warnings } = emitCorpus(`export function f(thing: Elsewhere): string { return String(thing.${call}) }`, target)
        const name = call.slice(0, call.indexOf('('))
        expect(code).toContain(`thing.${name}(`)
        expect(warnings.join('\n')).toContain(`\`.${name}(…)\` is a method of a`)
      },
    )
  })

  it.each(['swift', 'kotlin'] as const)('a function in a type of the app is called as it is written on %s', (target) => {
    const { code } = emitCorpus(
      `interface Tools { normalize: (s: string) => string; toPrecision: (n: number) => string; toSorted: () => string }
export function f(tools: Tools): string { return tools.normalize('a') + tools.toPrecision(2) + tools.toSorted() }`,
      target,
    )
    expect(code).toMatch(/tools\.normalize\("a"\).*tools\.toPrecision\(2L?\).*tools\.toSorted\(\)/)
  })

  describe.each(['swift', 'kotlin'] as const)('a list pattern without a list of one type on %s', (target) => {
    it.each(PATTERNS_WITHOUT_A_LIST)('%s is named', (expr) => {
      const { warnings } = emitCorpus(`export function f(m: Map<string, number>, names: string[]): number { return (${expr}).length }`, target)
      expect(warnings.join('\n')).toMatch(/takes a list pattern/)
    })
  })

  it.runIf(canRunSwift())('Swift: the web results', () => {
    expect(mismatches(caseNames(CORPUS), web, runSwift(CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlin())('Kotlin: the web results', () => {
    expect(mismatches(caseNames(CORPUS), web, runKotlin(CORPUS))).toEqual([])
  }, 600_000)
})
