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
interface Box { items: number[]; row?: Row }
const box = (n: number): Box => n > 0 ? { items: [1, 2, 3, 4, 5], row: { id: 'héllo', at: { x: 1, y: 2 }, tags: ['p', 'q', 'r'] } } : { items: [] }
const textOrNone = (n: number): string | undefined => n > 0 ? 'hey' : undefined
export function c_splice_reads_once(): string { const q = [1, 2, 7]; const b: Box = { items: [1, 2, 3, 4, 5] }; const r = b.items.splice(q.shift()!, q.shift()!); return r.join() + '|' + b.items.join() + '|' + q.join() }
export function c_splice_reads_once_and_adds(): string { const q = [1, 1, 8, 9]; const b: Box = { items: [1, 2, 3] }; const r = b.items.splice(q.shift()!, q.shift()!, q.shift()!); return r.join() + '|' + b.items.join() + '|' + q.join() }
export function c_splice_no_count(): string { const none = maybe(0); const two = maybe(2); const xs = [1, 2, 3, 4]; const a = xs.splice(1, none); const b = xs.splice(1, two); return a.join() + '|' + b.join() + '|' + xs.join() + '|' + xs.toSpliced(0, none, 9).join() + '|' + xs.toSpliced(0, undefined).join() }
export function c_ends_that_are_absent(): string { const none = maybe(0); const two = maybe(2); const a = [1, 2, 3]; a.fill(7, 1, none); const b = [1, 2, 3]; b.fill(7, 0, two); const c = [1, 2, 3, 4]; c.copyWithin(0, 2, none); return a.join() + '|' + b.join() + '|' + c.join() + '|' + 'hello'.substr(1, none) + '|' + 'hello'.substr(1, two) }
export function c_chain_text(): string { const b = box(1); return (b.row?.id.at(1) ?? '-') + (b.row?.id.at(-1) ?? '-') + (b.row?.id.at(9) ?? '-') + (b.row?.id.substr(1, 3) ?? '-') + String(b.row?.id.codePointAt(0)) + (b.row?.id.normalize('NFD').length ?? 0) }
export function c_chain_text_absent(): string { const b = box(0); return (b.row?.id.at(0) ?? '-') + (b.row?.id.substr(1, 2) ?? '-') + String(b.row?.id.codePointAt(0)) + (b.row?.id.normalize() ?? '-') }
export function c_chain_list(): string { const b = box(1); return (b.row?.tags.with(-1, 'z').join('-') ?? '-') + '|' + (b.row?.tags.toSpliced(0, 1).join('-') ?? '-') + '|' + (b.row?.tags.toReversed().join('-') ?? '-') + '|' + (b.row?.tags.at(-1) ?? '-') + '|' + (b.row?.tags.at(5) ?? '-') }
export function c_chain_list_absent(): string { const b = box(0); return (b.row?.tags.with(0, 'z').join('-') ?? '-') + (b.row?.tags.toSpliced(0, 1).join('-') ?? '-') + (b.row?.tags.toReversed().join('-') ?? '-') + (b.row?.tags.at(0) ?? '-') }
export function c_sort_absent(): string { let s = ''; for (const n of [1, 0]) { s += (listOrNone(n)?.toSorted().join() ?? '-') + (box(n).row?.tags.toSorted().join() ?? '-') } return s }
export function c_absent_in_a_test(): string { let s = ''; for (const n of [1, 0]) { if (textOrNone(n)?.at(0) === 'h') s += 'h'; else s += 'n' } return s }
export function c_folds_of_an_absent_list(): string { let s = ''; for (const n of [1, 0]) { const xs = listOrNone(n); s += String(xs?.reduceRight((a, x) => a - x)) + ',' + String(xs?.reduceRight((a, x) => a + x, 1)) + ',' + String(xs?.findLast((x, i) => i < 1)) + ';' } return s }
export function c_position_in_an_optional_list(): string { const xs = listOrNone(1); return String(xs?.findLastIndex((x) => x > 1)) + String(xs?.findIndex((x) => x > 4)) }
function textDefaults(u: string | undefined): string { return ['a'.padEnd(3, undefined) + '|', 'a'.padStart(3, u), String('e\\u0301'.normalize(u).length), String('e\\u0301'.normalize(undefined).length)].join(',') }
export function c_text_defaults(): string { return textDefaults(undefined) }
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
    expect(at('c_splice_reads_once')).toBe('2,3|1,4,5|7')
    expect(at('c_splice_reads_once_and_adds')).toBe('2|1,8,3|9')
    expect(at('c_splice_no_count')).toBe('|2,3|1,4|9,1,4|1,4')
    expect(at('c_ends_that_are_absent')).toBe('1,7,7|7,7,3|3,4,3,4|ello|el')
    expect(at('c_chain_text')).toBe('éo-éll1046')
    expect(at('c_chain_text_absent')).toBe('--undefined-')
    expect(at('c_chain_list')).toBe('p-q-z|q-r|r-q-p|r|-')
    expect(at('c_text_defaults')).toBe('a  |,  a,1,1')
    expect(at('c_absent_in_a_test')).toBe('hn')
    expect(at('c_folds_of_an_absent_list')).toBe('1,10,4;undefined,undefined,undefined;')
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

  it.each(['swift', 'kotlin'] as const)('a method that the type of the app declares is not named on %s', (target) => {
    const { code, warnings } = emitCorpus(
      `interface Tools { with: (n: number) => string; normalize: (s: string) => string }
export function f(tools: Tools): string { return tools.with(2) + tools.normalize('a') }`,
      target,
    )
    expect(code).toMatch(/tools\.with\(2L?\) \+ tools\.normalize\("a"\)/)
    expect(warnings).toEqual([])
  })

  it.each(['swift', 'kotlin'] as const)('a fold that asks for the index is named on %s', (target) => {
    for (const fold of ['reduce', 'reduceRight']) {
      const { warnings } = emitCorpus(`export function f(xs: number[]): number { return xs.${fold}((sum, x, i) => sum + x * i, 0) }`, target)
      expect(warnings.join('\n')).toContain(`\`.${fold}(…)\` with a callback that takes the index (\`i\`) has no form on iOS or Android`)
    }
    expect(emitCorpus('export function f(xs: number[]): number { return xs.reduce((sum, x) => sum + x, 0) }', target).warnings).toEqual([])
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
