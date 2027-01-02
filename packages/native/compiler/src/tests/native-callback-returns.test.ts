// An early `return []` in a callback of `flatMap` is a list of nothing and does not say what the items are, and `[n / 2, 1]`
// is a list of fractions. Each case gives the web's value on both platforms.
import { describe, expect, it } from 'vitest'
import { transform } from '../index'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'

const TYPES = `interface Row { id: number; k?: number; tags: string[]; name?: string }
interface Tag { id: number; name: string }
interface Bag { rows?: number[] }
const NAMES = [{ id: 1, name: 'a' }, { id: 2, name: 'b' }]
type Mood = 'calm' | 'loud'
interface Felt { id: number; mood: Mood }
const MOODS: Mood[] = ['calm', 'loud']
const ROWS: Row[] = [{ id: 1, tags: ['a'] }, { id: 2, k: 5, tags: ['b', 'c'], name: 'x' }, { id: 3, tags: [] }]
`

/** The body of a function that returns text, and what the web returns. */
const CASES: Readonly<Record<string, readonly [body: string, web: string]>> = {
  // flatMap
  emptyFirst: ['return [1, 2, 3].flatMap((n) => { if (n === 1) return []; return [n, n * 2] }).join()', '2,4,3,6'],
  emptyInTheMiddle: ['return [1, 2, 3].flatMap((n) => { if (n === 1) { return [n] } if (n === 2) { return [] } return [n, n * 2] }).join()', '1,3,6'],
  emptyLast: ['return [1, 2, 3].flatMap((n) => { if (n > 1) return [n, n * 2]; return [] }).join()', '2,4,3,6'],
  emptyInAChoice: ['return [1, 2, 3].flatMap((n) => (n === 1 ? [] : [n, n * 2])).join()', '2,4,3,6'],
  emptyInAReturnedChoice: ['return [1, 2, 3].flatMap((n) => { const twice = n * 2; return n === 1 ? [] : [n, twice] }).join()', '2,4,3,6'],
  emptyInASwitch: ["return [1, 2, 3].flatMap((n) => { switch (n) { case 1: return []; case 2: return ['two'] } return ['more', String(n)] }).join()", 'two,more,3'],
  emptyInTwoLevels: ['return [1, 2, 3].flatMap((n) => { if (n === 1) return []; return [n, 5].flatMap((m) => { if (m === 5) return []; return [m, n] }) }).join()', '2,2,3,3'],
  emptyAndObjects: ["return ROWS.flatMap((r) => { if (r.id === 1) return []; return [{ id: r.id, name: 'x' }] }).map((o) => o.name + String(o.id)).join()", 'x2,x3'],
  emptyAndNamedObjects: ["const tagged: Tag[] = ROWS.flatMap((r) => { if (r.id === 1) return []; return [{ id: r.id, name: 'x' }] }); return tagged.map((o) => o.name + String(o.id)).join()", 'x2,x3'],
  emptyAndRows: ['return ROWS.flatMap((r) => { if (r.id === 1) return []; return [r, r] }).map((o) => o.id).join()', '2,2,3,3'],
  emptyAndAList: ['return ROWS.flatMap((r) => { if (r.id === 3) return []; return r.tags }).join()', 'a,b,c'],
  emptyAndALocalList: ['return ROWS.flatMap((r) => { if (r.id === 3) return []; const own = r.tags.map((t) => t + t); return own }).join()', 'aa,bb,cc'],
  emptyAndFractions: ['return [1, 2, 3].flatMap((n) => { if (n === 1) return []; return [n / 2] }).join()', '1,1.5'],
  emptyAndNothingKnown: ["return NAMES.flatMap((e) => { if (e.id === 1) return []; return [e.name, e.name] }).join()", 'b,b'],
  emptyAndNothingKnownOfAnOptionalList: ["const maybe: Bag = { rows: [1, 2] }; const all: Row[] = ROWS; return String((maybe.rows?.flatMap((n) => { if (n === 1) return []; return [all[n]!.k, n] }) ?? []).length)", '2'],
  emptyOfAnOptionalList: ["const maybe: Bag = { rows: [1, 2] }; return String(maybe.rows?.flatMap((n) => { if (n === 1) return []; return [n, n] }).length ?? 0)", '2'],
  emptyAndNarrowed: ["return ROWS.flatMap((r) => { if (r.k === undefined) return []; return [r.k] }).join()", '5'],
  emptyAndNarrowedNumbers: ["return ROWS.flatMap((r) => { if (r.k === undefined) return []; return [r.k] }).map((k) => k + 1).join()", '6'],
  emptyAndANarrowedName: ["return ROWS.flatMap((r) => { const k = r.k; if (k === undefined) return []; return [k, k * 2] }).map((k) => k + 1).join()", '6,11'],
  emptyAfterNarrowedNumbers: ["return ROWS.flatMap((r) => { if (r.k !== undefined) return [r.k]; return [] }).map((k) => k + 1).join()", '6'],
  emptyAndMaybe: ["return ROWS.flatMap((r) => { if (r.id === 1) return []; return [r.k] }).join()", '5,'],
  emptyInATry: ["return ['', 'a', 'b'].flatMap((s) => { try { if (s === '') return []; return [s] } catch { return ['x'] } }).join()", 'a,b'],
  counted: ['const ys = [1, 2, 3].flatMap((n) => { if (n === 1) return []; return [n, n] }); return String(ys.length) + String(ys[0]! + 1)', '43'],
  withAWrittenResult: ['return [1, 2, 3].flatMap((n): number[] => { if (n === 1) return []; return [n] }).join()', '2,3'],
  emptyBeforeAnElse: ['return ROWS.flatMap((r) => { if (r.k === undefined) { return [] } else { return [r.k] } }).map((k) => k + 1).join()', '6'],
  emptyInNestedTests: ['return ROWS.flatMap((r) => { if (r.id > 1) { if (r.k === undefined) return []; return [r.k] } else if (r.k) { return [r.k] } return [] }).map((k) => k + 1).join()', '6'],
  emptyAfterALoop: ["return ROWS.flatMap((r) => { for (const t of r.tags) { if (t === 'b') return [t] } return [] }).join()", 'b'],
  testedInALoop: ["return ROWS.flatMap((r) => { for (const t of r.tags) { if (r.k !== undefined) return [r.k]; if (t === 'zz') return [1] } return [] }).map((k) => k + 1).join()", '6'],
  testedInAWhile: ['return ROWS.flatMap((r) => { let i = 0; while (i < 2) { i++; if (r.k !== undefined) return [r.k] } return [] }).map((k) => k + 1).join()', '6'],
  testedInADo: ['return ROWS.flatMap((r) => { let i = 0; do { i++; if (r.k !== undefined) return [r.k] } while (i < 2); return [] }).map((k) => k + 1).join()', '6'],
  testedInACountedLoop: ['return ROWS.flatMap((r) => { for (let i = 1; i < 3; i++) { if (r.k !== undefined) return [r.k * i] } return [] }).map((k) => k + 1).join()', '6'],
  testedInTwoLoops: ['return [1].flatMap((n) => { for (const q of ROWS) { for (const t of q.tags) { if (q.k !== undefined) return [q.k] } } return [] }).map((k) => k + 1).join()', '6'],
  testedInASwitch: ['return ROWS.flatMap((r) => { switch (r.id) { case 1: if (r.k === undefined) return []; return [r.k]; default: return [0] } }).map((k) => k + 1).join()', '1,1'],
  testedInATry: ['return ROWS.flatMap((r) => { try { if (r.k === undefined) return []; return [r.k] } catch { return [] } }).map((k) => k + 1).join()', '6'],
  aTextTestedInALoop: ['return ROWS.flatMap((r) => { for (const t of r.tags) { if (r.name !== undefined) return [r.name + t] } return [] }).map((s) => s.length).join()', '2'],
  countedNarrowed: ['const ks = ROWS.flatMap((r) => { if (r.k === undefined) return []; return [r.k] }); return String(ks[0]! + 1)', '6'],
  emptyAndAWrittenUnionOfTexts: ["return [1, 2, 3].flatMap((n): Mood[] => { if (n === 1) return []; if (n === 2) return ['calm']; return ['loud'] }).join()", 'calm,loud'],
  emptyAndValuesOfAUnionOfTexts: ["return MOODS.flatMap((m) => { if (m === 'calm') return []; return [m, m] }).join()", 'loud,loud'],
  emptyAndObjectsWithAUnionOfTexts: ["return [1, 2].flatMap((n): Felt[] => { if (n === 1) return []; return [{ id: n, mood: 'calm' }] }).map((f) => f.mood + String(f.id)).join()", 'calm2'],
  // a whole number in a list of fractions
  aFractionAndAWhole: ['const xs: number[] = [1, 2].flatMap((n) => [n / 2, 1]); return xs.join()', '0.5,1,1,1'],
  aFractionAndAWholeCounted: ['return [1, 2].flatMap((n) => [1, n / 2]).map((x) => x + 1).join()', '2,1.5,2,2'],
  aFractionAndAWholeInABlock: ['return [1, 2].flatMap((n) => { const half = n / 2; return [half, -1] }).join()', '0.5,-1,1,-1'],
  aFractionAndAWholeInAChoice: ['return [1, 2].flatMap((n) => (n === 1 ? [n / 2, 1] : [])).join()', '0.5,1'],
  aFractionAndAWholeInLists: ["return [1, 2].flatMap((n) => [[n / 2, 1]]).map((pair) => pair.join('-')).join()", '0.5-1,1-1'],
  aFractionAndAWholeWithAWrittenResult: ['return [1, 2].flatMap((n): number[] => [n / 2, 1]).join()', '0.5,1,1,1'],
  // the others stay as they are
  mapToNullBesideAnUndefined: ["return ROWS.map((r) => { if (r.name === undefined) { return null } else { return r.name } }).map((n) => (n === null ? '-' : n)).join()", '-,x,-'],
  mapToObjects: ["return ROWS.map((r) => { if (r.id === 1) return { a: 1 }; return { a: r.id * 2 } }).map((o) => o.a).join()", '1,4,6'],
  mapToTexts: ["return [1, 2, 3].map((n) => { if (n === 1) return 'one'; return String(n) }).join()", 'one,2,3'],
  filterLeavesEarly: ['return [1, 2, 9].filter((n) => { if (n === 1) return false; return n < 9 }).join()', '2'],
  findLeavesEarly: ['return String([1, 2, 9].find((n) => { if (n === 1) return false; return n < 9 }) ?? 0)', '2'],
  someLeavesEarly: ['return String([1, 2, 9].some((n) => { if (n === 1) return false; return n > 9 }))', 'false'],
  everyLeavesEarly: ['return String([1, 2, 9].every((n) => { if (n === 1) return true; return n > 1 }))', 'true'],
}

const CORPUS = TYPES + Object.entries(CASES).map(([name, [body]]) => `export function c_${name}(): string { ${body} }`).join('\n')

describe('a callback that returns at several places gives the web result', () => {
  const names = caseNames(CORPUS)
  const web = runWeb(CORPUS)

  it('the web gives these values', () => {
    expect(Object.fromEntries(names.map((name, i) => [name.slice(2), web[i]]))).toEqual(Object.fromEntries(Object.entries(CASES).map(([name, [, value]]) => [name, value])))
  })
  it.each(['swift', 'kotlin'] as const)('nothing is said about any of them (%s)', (target) => expect(emitCorpus(CORPUS, target).warnings).toEqual([]))
  it.runIf(canRunSwift())('Swift', { timeout: 180_000 }, () => expect(mismatches(names, web, runSwift(CORPUS))).toEqual([]))
  it.runIf(canRunKotlin())('Kotlin', { timeout: 180_000 }, () => expect(mismatches(names, web, runKotlin(CORPUS))).toEqual([]))
})

describe('a `flatMap` whose callback returns a nil stops the build', () => {
  // On the web the nil is an item of the result. Swift would leave it out.
  it.each([['undefined', 'undefined'], ['null', 'null'], ['', 'undefined']])('return %s', (value, name) => {
    const source = `export const count = (): number => [1, 2, 3].flatMap((n) => { if (n === 1) return ${value}; return [n, n] }).length`
    for (const target of ['swift', 'kotlin'] as const) expect(() => transform(source, { target })).toThrow(`a callback of \`flatMap\` returns \`${name}\``)
  })
})
