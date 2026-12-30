// Statements that Swift and Kotlin spell another way (`statement-forms.ts`): each case gives the web's value on both, or the
// build stops with the line and what to write instead. No statement is left out.
import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const

/** The body of a function that returns text, and what the web returns. */
const CASES: Readonly<Record<string, readonly [body: string, web: string]>> = {
  // for (;;)
  forCount: ["let s = ''; for (let i = 0; i < 3; i++) { s += String(i) } return s", '012'],
  forNoStart: ['let i = 0; let s = 0; for (; ++i < 5; ) { s += i } return String(s)', '10'],
  forStepIsAName: ['const step = 0.25; let k = 0; for (let x = 0; x < 1; x += step) { k += 1 } return String(k)', '4'],
  forStepIsAFraction: ['let k = 0; for (let x = 0.5; x < 3; x += 0.5) { k += 1 } return String(k)', '5'],
  forTwoCounters: ["let s = ''; for (let i = 0, j = 5; i < j; i++, j--) { s += String(i) + String(j) } return s", '051423'],
  forDoubles: ['let s = 0; for (let i = 1; i < 100; i *= 2) { s += i } return String(s)', '127'],
  forNotEqual: ["let s = ''; for (let i = 0; i !== 6; i += 2) { s += String(i) } return s", '024'],
  forContinue: ["let s = ''; for (let i = 0; i !== 6; i += 2) { if (i === 2) continue; s += String(i) } return s", '04'],
  forContinueInABlock: ["let s = ''; for (let i = 0; i !== 4; i += 1) { if (i === 2) { s += '-'; continue } s += String(i) } return s", '01-3'],
  forContinueInASwitch: ["let s = ''; for (let i = 0; i !== 4; i += 1) { switch (i) { case 1: continue; default: s += 'd' } s += String(i) } return s", 'd0d2d3'],
  forChangesItsCounter: ["let s = ''; for (let i = 0; i < 6; i++) { if (i === 2) i = 4; s += String(i) } return s", '0145'],
  forEver: ['let i = 0; for (;;) { i += 1; if (i > 3) break } return String(i)', '4'],
  forLimitMoves: ['const xs = [1, 2]; let s = 0; for (let i = 0; i < xs.length; i++) { if (xs.length < 5) xs.push(i); s += xs[i] } return String(s)', '6'],
  forLimitMovesInAFunction: ['const xs = [1]; const grow = (): void => { if (xs.length < 4) xs.push(xs.length) }; let n = 0; for (let i = 0; i < xs.length; i++) { grow(); n += 1 } return String(n)', '4'],
  forLimitIsRemoved: ["const xs = ['a', 'b', 'c', 'd']; let s = ''; for (let i = 0; i < xs.length; i++) { s += xs[i]; xs.pop() } return s + String(xs.length)", 'ab2'],
  forLimitIsWritten: ['let n = 3; let turns = 0; for (let i = 0; i < n; i++) { if (i === 0) n = 5; turns += 1 } return String(turns)', '5'],
  forLimitStays: ['const xs = [1, 2, 3]; const out: number[] = []; for (let i = 0; i < xs.length; i++) { out.push(xs[i] * 2) } return out.join()', '2,4,6'],
  forListIsWritten: ['const xs = [1, 2, 3]; for (let i = 0; i < xs.length; i++) { xs[i] = xs[i] * 2 } return xs.join()', '2,4,6'],
  forLimitIsSwapped: ['let n = 6; let m = 2; let turns = 0; for (let i = 0; i < n; i++) { [n, m] = [m, n]; turns += 1 } return String(turns)', '3'],
  forLimitIsInAPattern: ['let n = 6; const p = { n: 2 }; let turns = 0; for (let i = 0; i < n; i++) { ({ n } = p); turns += 1 } return String(turns)', '2'],
  forLimitIsTheItemOfALoop: ['let n = 6; let turns = 0; for (let i = 0; i < n; i++) { for (n of [2, 1]) { turns += 1 } } return String(turns)', '2'],
  forLimitIsACall: ['const xs = [1, 2, 3, 4, 5, 6]; const left = (): number => { xs.pop(); return xs.length }; let turns = 0; for (let i = 0; i < left(); i++) { turns += 1 } return String(turns)', '3'],
  forLimitReadsAnEntry: ['const xs = [3, 1, 1]; let turns = 0; for (let i = 0; i < xs[0]; i++) { xs[i] = 0; turns += 1 } return String(turns)', '1'],
  forLimitReadsAllEntries: ['const xs = [1, 2, 6]; let turns = 0; for (let i = 0; i < Math.max(...xs); i++) { if (i < 3) xs[i] = 0; turns += 1 } return String(turns)', '3'],
  forLimitWithACachedName: ['const xs = [1, 2, 3, 4, 5, 6]; let gone = 0; let turns = 0; for (let i = 0, n = xs.length; i < n - gone; i++) { gone += 1; turns += 1 } return String(turns)', '3'],
  forLimitIsCached: ['const xs = [1, 2]; for (let i = 0, n = xs.length; i < n; i++) { xs.push(i) } return xs.join()', '1,2,0,1'],
  forLimitDownwards: ['const xs = [1, 2, 3]; let s = 0; for (let i = xs.length - 1; i >= 0; i--) { s = s * 10 + xs[i] } return String(s)', '321'],
  forCounterIsSwapped: ['let j = 4; let turns = 0; for (let i = 0; i < 6; i++) { [i, j] = [j, i]; turns += 1 } return String(turns)', '3'],
  forCounterIsTheItemOfALoop: ['let turns = 0; for (let i = 0; i < 6; i++) { for (i of [4, 5]) { turns += 1 } } return String(turns)', '2'],
  forCounterDeclaredAgain: ['let s = 0; for (let i = 0; i !== 3; i += 1) { const i = 5; s += i } return String(s)', '15'],
  forCounterOfTwoLoops: ["let s = ''; outer: for (let i = 0; i !== 3; i += 1) { for (let i = 0; i !== 3; i += 1) { if (i === 1) continue outer; s += String(i) } } return s", '000'],
  forContinueInATry: ['let s = 0; for (let i = 0; i !== 4; i += 1) { try { if (i === 1) continue; s += i } finally { s += 10 } } return String(s)', '45'],
  forVarAfterTheLoop: ['let s = 0; for (var i = 0; i < 3; i++) { s += i } return String(s * 10 + i)', '33'],
  forVarTwice: ['let s = 0; for (var i = 0; i < 3; i++) { s += i } for (var i = 5; i < 7; i++) { s += i } return String(s)', '14'],
  forTwice: ["let s = ''; for (let i = 0; i !== 2; i += 1) { s += String(i) } for (let i = 5; i !== 7; i += 1) { s += String(i) } return s", '0156'],
  forSameNameOutside: ["let i = 7; let s = ''; for (let i = 0; i !== 2; i += 1) { s += String(i) } i += 1; return s + String(i)", '018'],
  forKeepsEachTurn: ['const fs: (() => number)[] = []; for (let i = 0; i !== 3; i += 1) { fs.push(() => i) } let s = 0; for (const f of fs) { s = s * 10 + f() } return String(s)', '12'],
  forLabel: ['let s = 0; outer: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { if (j === 1) continue outer; s += 1 } } return String(s)', '3'],
  forLabelNoRange: ['let s = 0; outer: for (let i = 0; i !== 3; i += 1) { for (let j = 0; j !== 3; j += 1) { if (j === 1) continue outer; if (i === 2) break outer; s += 1 } } return String(s)', '2'],
  doLabel: ['let i = 0; outer: do { i += 1; for (const x of [1, 2]) { if (x === 2 && i > 2) break outer } } while (i < 9); return String(i)', '3'],
  forNested: ["let s = ''; for (let i = 0; i !== 2; i += 1) { for (let j = i; j !== 2; j += 1) { s += String(i) + String(j) } } return s", '000111'],
  // while
  whilePrefix: ['let i = 3; let s = 0; while (--i) { s += i } return String(s)', '3'],
  whileNumber: ['let n = 3; let s = 0; while (n) { s += n; n -= 1 } return String(s)', '6'],
  whileAssigns: ['const xs = [3, 2, 1]; let x = 0; let s = 0; let i = 0; while ((x = xs[i] ?? 0) > 1) { s += x; i += 1 } return String(s)', '5'],
  // switch
  switchRunsOn: ["let s = ''; for (const n of [1, 2, 3, 4]) { switch (n) { case 1: s += 'a'; case 2: s += 'b'; break; default: s += 'd'; case 3: s += 'c' } } return s", 'abbcdc'],
  switchRunsOnInBlocks: ['let s = 0; for (const n of [1, 2]) { switch (n) { case 1: { const by = 1; s += by } case 2: { const by = 10; s += by; break } default: s = 0 } } return String(s)', '21'],
  switchLastIsEmpty: ["let s = ''; for (const n of [1, 2, 3]) { switch (n) { case 1: s += 'a'; break; default: s += 'd'; break; case 2: } } return s", 'ad'],
  // for…of, for…in
  ofPattern: ['const xs = [{ a: 1, b: 2 }, { a: 3, b: 4 }]; let s = 0; for (const { a, b } of xs) { s = s * 10 + a + b } return String(s)', '37'],
  ofNestedPattern: ["const xs = [{ at: { x: 1 }, tag: 'p' }]; let s = ''; for (const { at: { x }, tag } of xs) { s += tag + String(x) } return s", 'p1'],
  ofPairs: ['const xs = [[1, 2], [3, 4]]; let s = 0; for (const [a, b] of xs) { s = s * 10 + a * b } return String(s)', '32'],
  ofEntries: ["const xs = ['a', 'b']; let s = ''; for (const [i, x] of xs.entries()) { s += String(i + 1) + x } return s", '1a2b'],
  ofEntriesNested: ["const xs = [{ n: 'a' }, { n: 'b' }]; let s = ''; for (const [i, { n }] of xs.entries()) { s += String(i) + n } return s", '0a1b'],
  ofMap: ["const m = new Map<string, number>([['x', 1], ['y', 2]]); let s = ''; for (const [k, v] of m) { s += k + String(v + 1) } return s", 'x2y3'],
  ofMapEntries: ["const m = new Map<string, number>([['x', 1], ['y', 2]]); let s = ''; for (const [k, v] of m.entries()) { s += k + String(v) } return s", 'x1y2'],
  ofMapValuesOnly: ["const m = new Map<string, number>([['x', 1], ['y', 2]]); let s = 0; for (const [, v] of m) { s += v } return String(s)", '3'],
  ofMapPair: ["const m = new Map<string, number>([['x', 1]]); let s = ''; for (const pair of m) { s += pair[0] + String(pair[1]) } return s", 'x1'],
  ofEntriesWritesItsOwn: ['const xs = [1, 2, 3]; for (const [i, x] of xs.entries()) { xs[i] = x * 2 } return xs.join()', '2,4,6'],
  ofRecordEntriesIsAList: ["const r: Record<string, number> = { a: 1 }; for (const [k, v] of Object.entries(r)) { r[k + '!'] = v } return Object.keys(r).join()", 'a,a!'],
  ofKeysDeletesItsOwn: ["const m = new Map<string, number>([['x', 1], ['y', 2]]); for (const k of m.keys()) { if (k === 'x') m.delete(k) } return String(m.size)", '1'],
  ofSignalLikeCall: ['const make = (): { n: number }[] => [{ n: 1 }, { n: 2 }]; let s = 0; for (const { n } of make()) { s += n } return String(s)', '3'],
  ofRecord: ["const r: Record<string, number> = { b: 1, a: 2 }; let s = ''; for (const [k, v] of Object.entries(r)) { s += k + String(v) } return s", 'b1a2'],
  ofObject: ["const p = { x: 1, y: 2 }; let s = ''; for (const [k, v] of Object.entries(p)) { s += k + String(v) } return s", 'x1y2'],
  ofVariableOutside: ['let last = 0; for (last of [1, 2, 3]) { if (last === 2) break } return String(last)', '2'],
  ofLabel: ["let s = ''; outer: for (const [i, x] of ['a', 'b', 'c'].entries()) { for (const y of ['a', 'b']) { if (i === 1) continue outer; s += x + y } } return s", 'aaabcacb'],
  inRecord: ["const r: Record<string, number> = { b: 1, a: 2 }; let s = ''; for (const k in r) { s += k + String(r[k]) } return s", 'b1a2'],
  inObject: ["const p = { x: 1, y: 2 }; let s = ''; for (const k in p) { s += k } return s", 'xy'],
  // functions and blocks
  innerTypes: ['type Count = number; interface Box { n: Count } const box: Box = { n: 4 }; return String(box.n)', '4'],
  innerFunction: ['function twice(x: number): number { return x * 2 } return String(twice(4))', '8'],
  innerFunctionFirst: ['const r = twice(4); function twice(x: number): number { return x * 2 } return String(r)', '8'],
  innerFunctionsInOrder: ['const r = four(1); function four(x: number): number { return two(two(x)) } function two(x: number): number { return x * 2 } return String(r)', '4'],
  innerFunctionWrites: ['let n = 0; function add(by: number): void { n += by } add(2); add(3); return String(n)', '5'],
  innerBlock: ['let s = 0; { const a = 1; s += a } { const a = 2; s = s * 10 + a } return String(s)', '12'],
  innerBlockSameName: ['const a = 5; let s = 0; { const a = 1; s += a } return String(s * 10 + a)', '15'],
  // assignment
  assignValue: ['let i = 1; const b = (i += 2); return String(b) + String(i)', '33'],
  assignChain: ['let a = 0; let b = 0; a = b = 7; return String(a) + String(b)', '77'],
  assignField: ['const p = { n: 1 }; const v = (p.n = 4); return String(v) + String(p.n)', '44'],
  assignPower: ['let a = 2; a **= 3; return String(a)', '8'],
  assignNullish: ['let a: number | null = null; a ??= 3; return String(a)', '3'],
  forFromOneOfNothing: ['const xs: number[] = []; let k = 0; for (let i = 1; i < xs.length; i++) { k += 1 } return String(k)', '0'],
  forOneLessThanNothing: ['const xs: number[] = []; let k = 0; for (let i = 0; i < xs.length - 1; i++) { k += 1 } return String(k)', '0'],
  forToHalf: ["const xs = [1, 2, 3]; let s = ''; for (let i = 0; i <= xs.length / 2; i++) { s += String(i) } for (let i = 0; i < xs.length / 2; i++) { s += String(i) } return s", '0101'],
  forToNoNumber: ['const none = 0; let k = 0; for (let i = 0; i < none / none; i++) { k += 1 } return String(k)', '0'],
  assignOr: ['let on = false; on ||= true; return String(on)', 'true'],
  assignAnd: ['let on = true; on &&= false; return String(on)', 'false'],
  assignBits: ['let a = 6; a &= 3; let b = 1; b |= 4; let c = 5; c ^= 1; let d = 1; d <<= 3; let e = -8; e >>= 1; return [a, b, c, d, e].join()', '2,5,4,8,-4'],
  assignSwap: ['let a = 1; let b = 2; [a, b] = [b, a]; return String(a) + String(b)', '21'],
  assignFibonacci: ['let a = 0; let b = 1; for (let i = 0; i < 9; i++) { [a, b] = [b, a + b] } return String(a)', '34'],
  assignTwoTypes: ["let a = 1; let t = 'x'; [a, t] = [a + 1, t + 'y']; return String(a) + t", '2xy'],
  assignPattern: ['let x = 0; let y = 0; const p = { x: 3, y: 4 }; ({ x, y } = p); return String(x * 10 + y)', '34'],
  // patterns
  patternNested: ['const o = { a: { b: 1 }, c: [2, 3] }; const { a: { b }, c: [d, e] } = o; return String(b) + String(d) + String(e)', '123'],
  innerTypesOfOneName: ["const a = (): number => { interface Cup { ml: number; full?: boolean } const first = (cup: Cup): number => cup.ml; return first({ ml: 3 }) }; const b = (): string => { interface Cup { of: string } const cups: Cup[] = [{ of: 'tea' }]; const last = (list: Cup[]): string => list.at(-1)?.of ?? ''; return last(cups) }; return String(a()) + b()", '3tea'],
  innerTypeIsAnother: ["type Unit = 'g' | 'kg'; interface Weight { n: number; unit: Unit } const told = (w: Weight): string => String(w.n) + w.unit; return told({ n: 2, unit: 'kg' })", '2kg'],
  patternDefault: ["interface Box { a?: number; b?: number; c: string } const o: Box = { b: 5, c: 'x' }; const { a = 3, b = 4, c: text } = o; return String(a) + String(b) + text", '35x'],
  patternDefaultOfADefault: ['interface Box { a?: number; b?: number; c: number } const o: Box = { c: 1 }; const { a = 3, b = a + 1 } = o; return String(a) + String(b)', '34'],
  patternDefaultInside: ['interface Size { w?: number; d: number } interface Box { size: Size } const o: Box = { size: { d: 1 } }; const { size: { w = 7 } } = o; return String(w)', '7'],
  patternDefaultOfAList: ['const xs = [1]; const [a = 5, b = 6] = xs; return String(a) + String(b)', '16'],
  patternDefaultRunsOnce: ['interface Box { a?: number; b?: number } let runs = 0; const next = (): number => { runs += 1; return runs }; const o: Box = { a: 9 }; const { a = next(), b = next() } = o; return String(a) + String(b) + String(b) + String(runs)', '9111'],
  patternInAParameter: ['interface Size { h?: number; d: number } interface Box { w?: number; size: Size } const area = ({ w = 2, size: { h = 3 } }: Box): number => w * h; return String(area({ size: { d: 1 } })) + String(area({ w: 5, size: { h: 1, d: 1 } }))', '65'],
  patternInACallback: ["interface Place { x: number } interface Item { id: number; tag?: string; at: Place } const rows: Item[] = [{ id: 1, at: { x: 4 } }, { id: 2, tag: 'b', at: { x: 5 } }]; return rows.map(({ id, tag = '-', at: { x } }) => String(id) + tag + String(x)).join()", '1-4,2b5'],
  patternOfADeclaredType: ['const { l = 3 }: { l?: number } = {}; return String(l)', '3'],
  patternOfANamedType: ["interface Look { size?: number; name: string } const { size = 2, name }: Look = { name: 'a' }; return name + String(size)", 'a2'],
  defaultListOfACall: ["interface Item { id: number; tags?: string[] } const rows: Item[] = [{ id: 1 }, { id: 2, tags: ['a'] }, { id: 3 }]; return rows.map(({ id, tags = [] }) => { const all = [...tags, 'z']; return String(id) + all.join('') }).join()", '1z,2az,3z'],
  defaultWorkedOutOnce: ['interface Item { id?: number; n: number } const rows: Item[] = [{ n: 1 }, { n: 2, id: 9 }, { n: 3 }]; let runs = 0; const next = (): number => { runs += 1; return runs }; const ids = rows.map(({ id = next(), n }) => id * 10 + id + n); return ids.join() + String(runs)', '12,101,252'],
  defaultThatIsWritten: ['interface Item { n?: number; id: number } const rows: Item[] = [{ id: 1 }, { id: 2, n: 5 }]; return rows.map(({ n = 1, id }) => { n += id; return n }).join()', '2,7'],
  defaultOfADefault: ['interface Item { a?: number; id: number; all?: number[] } const rows: Item[] = [{ id: 1 }, { id: 2, a: 5 }]; return rows.map(({ a = 1, all = [a, a] }) => all.join()).join()', '1,1,5,5'],
  patternRestOfList: ['const [first, ...others] = [1, 2, 3]; return String(first) + others.join()', '12,3'],
  // Object.is
  isText: ["const a = 'x'; return String(Object.is(a, 'x')) + String(Object.is(a, 'y'))", 'truefalse'],
  isNaN: ['const a = 0; return String(Object.is(a / a, NaN)) + String(Object.is(0.5, Number.NaN))', 'truefalse'],
  isNumber: ['const a = 2; return String(Object.is(a, 2)) + String(Object.is(a, -2))', 'truefalse'],
}

const CORPUS = Object.entries(CASES).map(([name, [body]]) => `export function c_${name}(): string { ${body} }`).join('\n')

describe('every statement gives the web result', () => {
  const names = caseNames(CORPUS)
  const web = runWeb(CORPUS)

  it('the web gives these values', () => {
    expect(Object.fromEntries(names.map((name, i) => [name.slice(2), web[i]]))).toEqual(Object.fromEntries(Object.entries(CASES).map(([name, [, value]]) => [name, value])))
  })
  it.each(TARGETS)('nothing is said about any of them (%s)', (target) => expect(emitCorpus(CORPUS, target).warnings).toEqual([]))
  it.runIf(canRunSwift())('Swift', { timeout: 180_000 }, () => expect(mismatches(names, web, runSwift(CORPUS))).toEqual([]))
  it.runIf(canRunKotlin())('Kotlin', { timeout: 180_000 }, () => expect(mismatches(names, web, runKotlin(CORPUS))).toEqual([]))
})

const inFunction = (body: string): string => `import { Text } from '@pyreon/primitives'\nfunction f(xs: number[], m: Map<string, number>): number {\n  ${body}\n  return 0\n}\nexport function App() { return <Text>{f([1], new Map())}</Text> }`

describe('what no platform can say stops the build, with the line and what to write', () => {
  const STOPS: readonly [name: string, body: string, says: RegExp][] = [
    ['a label on a block', 'done: { if (xs.length > 1) break done }', /input\.tsx:3:\d+: .*a label \(`done`\).*Put the statements into a function/],
    ['a map that grows while it is walked', "for (const [k] of m) { m.set(k + '!', 1) }", /changes `m` while it walks over it.*make them after the loop/],
    ['a list that grows while its entries are walked', 'for (const [i] of xs.entries()) { if (i < 3) xs.push(i) }', /changes `xs` while it walks over it/],
    ['a list whose next entry is written while it is walked', 'for (const [i, x] of xs.entries()) { xs[i + 1] = x }', /changes `xs` while it walks over it/],
    ['a list that shrinks while its entries are walked by one name', 'for (const pair of xs.entries()) { if (pair[0] > 1) xs.pop() }', /changes `xs` while it walks over it/],
    ['a record that grows while for…in walks it', "const r: Record<string, number> = { a: 1 }; for (const k in r) { r[k + '!'] = 1 }", /changes entries of `r`/],
    ['delete', 'const r: Record<string, number> = { a: 1 }; delete r.a', /`delete` has no form there.*`Map`.*`map\.delete\(key\)`/],
    ['for await', 'const g = async (): Promise<void> => { for await (const x of xs) { xs.at(x) } }; g()', /Wait for the whole list first/],
    ['for…in of a list', 'let s = 0; for (const i in xs) { s += 1 }', /for \(const \[i, x\] of list\.entries\(\)\)/],
    ['a function in a loop that keeps a counter the body changes', 'const fs: (() => number)[] = []; for (let i = 0; i < 9; i++) { fs.push(() => i); i += 1 }', /keeps `i`.*const now = i/],
    ['a var of a loop that something around the loop reads', 'let s = 0; if (xs.length > 0) { for (var i = 0; i < 3; i++) { s += 1 } } s += i', /`var i` of this `for`.*`let i = 0`/],
    ['a function that calls itself, in a function', 'function down(n: number): number { return n > 0 ? down(n - 1) : 0 } down(3)', /`down` calls itself.*top level of the file/],
    ['a function that is called before what it reads', 'const r = next(); let n = 1; function next(): number { return n + r }', /called before .* is declared/],
    ['a generator', 'function* numbers() { yield 1 } numbers()', /`numbers` is a generator.*Return a list/],
    ['a class', 'class Box { n = 1 } new Box()', /the class `Box`.*top level of the file/],
    ['an enum', 'enum Size { S, L } xs.push(Size.L)', /the enum `Size`.*top level of the file/],
    ['a default in a pattern, of a field that can be null', 'const p: { a?: number | null } = { a: null }; const { a = 1 } = p; xs.at(a ?? 0)', /not used for `null` on the web, and `a` can be `null`.*const a = o\.a \?\? 1/],
    ['a default in a pattern, of an entry that can be null', 'const list: (number | null)[] = [null]; const [a = 1] = list; xs.at(a ?? 0)', /an entry of the list can be `null`/],
    ['a default in a pattern, of a field whose type has a name for it', 'type Maybe = number | null; const p: { a?: Maybe } = {}; const { a = 1 } = p; xs.at(a ?? 0)', /`a` can be `null`/],
    ['a default in a pattern, of a field whose type is not known', 'const p = xs as unknown as Elsewhere; const { a = 1 } = p; xs.at(a)', /the type of `a` is not known.*Give the value a type/],
    ['a default of a pattern in a pattern', 'const p: { a?: { b: number } } = {}; const { a: { b } = { b: 1 } } = p; xs.at(b)', /a default of a nested pattern/],
    ['a default of an object in a parameter, in a function', 'const g = ({ ok = 1 }: { ok?: number } = {}): number => ok; xs.push(g())', /a parameter with a default \(`ok`\).*give the argument in each call/],
    ['a default of a parameter, in a function', 'const g = (n = 1): number => n; xs.push(g())', /a parameter with a default \(`n`\)/],
    ['a list of the arguments, in a function', 'const g = (...all: number[]): number => all.length; xs.push(g(1, 2))', /`\.\.\.all` as a parameter.*Take a list/],
    ['the rest of an object', 'const p = { a: 1, b: 2 }; const { a, ...others } = p; xs.at(a)', /an object `\.\.\.rest`/],
    ['an operator that reads a call twice', 'const boxes = [{ n: 1 }]; const box = (): { n: number } => boxes[0]!; box().n **= 2', /reading it runs code.*into a `const` first/],
    ['Object.is of two numbers', 'const a = xs.length; const b = 0 - a; if (Object.is(a, b)) return 1', /tells `0` from `-0`.*Write `a === b`/],
    ['Object.is with 0', 'const a = xs.length; if (Object.is(a, 0)) return 1', /tells `0` from `-0`/],
  ]

  it.each(STOPS)('%s', (_name, body, says) => {
    for (const target of TARGETS) expect(() => transform(inFunction(body), { target }), target).toThrow(says)
  })

  it('a function that nothing on this platform calls is left out with the same words, and the build goes on', () => {
    const source = "import { Text } from '@pyreon/primitives'\nfunction unused(): number { done: { break done } return 0 }\nexport function App() { return <Text>x</Text> }"
    for (const target of TARGETS) expect(transform(source, { target }).warnings.join('\n'), target).toMatch(/a label \(`done`\)/)
  })
})

describe('a default list that the function changes', () => {
  const source = 'interface Item { id: number; tags?: string[] }\nexport function f(rows: Item[]): string { return rows.map(({ id, tags = [] }) => { tags.push(\'z\'); return String(id) + tags.join() }).join() }'

  // An item that has a list of its own would get the 'z' on the web, and only there.
  it.each(TARGETS)('is a list of the call, and the write is named (%s)', (target) => {
    const { code, warnings } = transform(source, { target })
    expect(code).toMatch(target === 'swift' ? /var tags = .*\.tags \?\? \[\]\)\n\s*tags\.append\("z"\)/ : /var tags = .*\.tags \?: listOf\(\)\)\n\s*tags\.add\("z"\)/)
    expect(warnings.join('\n')).toMatch(/^input\.tsx: The write to `tags` is not proven to reach the only copy/)
  })
})

describe('a default in a pattern of a component', () => {
  const inComponent = (body: string, view = '{String(size)}'): string => `import { Button, Text } from '@pyreon/primitives'
import { onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
interface Row { size?: number; tags?: string[]; every?: number }
export function App() {
  const row: Row = { size: 2 }
  const seen = signal(0)
  ${body}
  return <Text>${view}</Text>
}`

  it.each(TARGETS)('is read with the name, and a list is a constant of its own (%s)', (target) => {
    const { code, warnings } = transform(inComponent("const { size = 1, tags = ['a'] } = row", "{String(size) + tags.join()}"), { target })
    expect(warnings).toEqual([])
    expect(code).toMatch(target === 'swift' ? /\.size \?\? 1/ : /\.size \?: 1L/)
    expect(code).toMatch(target === 'swift' ? /let tags = .*\.tags \?\? \["a"\]/ : /val tags = .*\.tags \?: listOf\("a"\)/)
  })
  it.each(TARGETS)('has the type that the pattern is given (%s)', (target) => {
    const { code, warnings } = transform(inComponent('const { every = 5 }: Row = { size: 2 }', '{String(every)}'), { target })
    expect(warnings).toEqual([])
    expect(code).toMatch(target === 'swift' ? /\.every \?\? 5/ : /\.every \?: 5L/)
  })
  it.each(TARGETS)('is there when what onMount returns reads it (%s)', (target) => {
    const { code, warnings } = transform(inComponent('onMount(() => { const { every = 5 } = row; seen.set(every); return () => { seen.set(every + 1) } })', '{String(seen())}'), { target })
    expect(warnings).toEqual([])
    expect(code.match(/every = /g)).toHaveLength(1)
    expect(code).toMatch(target === 'swift' ? /\.every \?\? 5/ : /\.every \?: 5L/)
  })
  it.each(TARGETS)('is named when the name is changed (%s)', (target) =>
    expect(transform(inComponent('let { size = 1 } = row; const up = (): void => { size = size + 1 }; onMount(() => { up() })'), { target }).warnings.join('\n')).toMatch(/`size` comes from a pattern and is changed.*`let size = o\.size`/))
  it.each(TARGETS)('is named at the top level of a file (%s)', (target) =>
    expect(transform(`import { Text } from '@pyreon/primitives'\nconst CONF = { a: 2, b: 3 }\nconst { a = 1, b } = CONF\nexport function App() { return <Text>{String(a + b)}</Text> }`, { target }).warnings.join('\n')).toMatch(/^\[3:\d+\] A pattern at the top level.*`a`, `b` would be missing.*`const a = o\.a`/))
})

describe('a value that the component reads once', () => {
  // On the web `xs` is the list from when the component was set up. Swift reads the signal again in the handler.
  it.fails('stays the same in a loop of a handler that changes the signal', () => {
    const source = `import { Button } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
export function App() {
  const items = signal([1, 2, 3, 4])
  const xs = items()
  const go = (): void => { for (let i = 0; i < xs.length; i++) { items.update((l) => l.slice(1)) } }
  return <Button onPress={go}>go</Button>
}`
    expect(transform(source, { target: 'swift' }).code).not.toMatch(/< \(?items\)?\.count/)
  })
})

describe('a loop is a range only when no turn can change its limit', () => {
  const emitted = (body: string, target: 'swift' | 'kotlin'): string => transform(inFunction(body), { target }).code

  it.each([
    ['a number', 'for (let i = 0; i < 3; i++) { xs.push(i) }'],
    ['a name that nothing writes', 'const n = xs.length; for (let i = 0; i < n; i++) { xs.push(i) }'],
    ['a parameter that nothing writes', 'const fill = (n: number): void => { for (let i = 0; i < n; i++) { xs.push(i) } }; fill(3)'],
    ['a length that the head of the loop caches', 'for (let i = 0, n = xs.length; i < n; i++) { xs.push(i) }'],
    ['the length of any list, when the body only reads and counts', 'let s = 0; for (let i = 0; i < xs.length; i++) { s += Math.max(xs[i]!, 1) }'],
    ['a loop in a loop', 'let s = 0; for (let i = 0; i < xs.length; i++) { for (let j = 0; j < xs.length; j++) { s += i * j } }'],
    ['the length of a list that is made here', 'const own = [1, 2]; for (let i = 0; i < own.length; i++) { xs.push(own[i]!) }'],
    ['the same list, and an item that is written', 'const own = [1, 2]; for (let i = 0; i < own.length; i++) { own[i] = own.indexOf(i) }'],
    ['the same list, when it changes before the loop', 'const own = Array.from(xs); own.push(1); own.sort((a, b) => a - b); for (let i = 0; i < own.length; i++) { xs.push(own[i]!) }'],
    ['the same list, when a function reads it', 'const own = [1, 2]; const sum = (): number => own.reduce((a, b) => a + b, 0); for (let i = 0; i < own.length; i++) { xs.push(sum()) }'],
    ['less than a length, and an item that is written', 'const own = [1, 2, 3]; for (let i = 0; i < own.length - 1 - 1; i++) { own[i] = 0; xs.push(i) }'],
    ['one less than a length', 'const own = [1, 2]; for (let i = 0; i < own.length - 1; i++) { xs.push(own[i + 1]!) }'],
    ['the keys of an object', 'const keys = Object.keys({ a: 1, b: 2 }); for (let i = 0; i < keys.length; i++) { xs.push(keys[i]!.length) }'],
  ])('%s', (_name, body) => {
    // `_` where the body does not read the counter.
    expect(emitted(body, 'swift')).toMatch(/for (?:i|_) in 0\.\.</)
    expect(emitted(body, 'swift')).not.toContain('while ')
    expect(emitted(body, 'kotlin')).toMatch(/for \(i in 0L until /)
  })

  const OWN = 'const own = [1, 2, 3, 4]; '
  it.each([
    ['a method that changes the list', 'for (let i = 0; i < xs.length; i++) { if (i > 3) xs.pop() }'],
    ['a call, when something else can have the list', 'const drop = (): void => { xs.pop() }; for (let i = 0; i < xs.length; i++) { drop() }'],
    ['a limit that is assigned to', 'let n = 3; for (let i = 0; i < n; i++) { n -= 1 }'],
    ['a limit that a function assigns to', 'let n = 3; const less = (): void => { n -= 1 }; for (let i = 0; i < n; i++) { less() }'],
    ['a limit that a swap writes', 'let n = 6; let m = 2; for (let i = 0; i < n; i++) { [n, m] = [m, n] }'],
    ['a limit that a pattern writes', 'let n = 6; const p = { n: 2 }; for (let i = 0; i < n; i++) { ({ n } = p) }'],
    ['a limit that another loop writes', 'let n = 6; for (let i = 0; i < n; i++) { for (n of [2, 1]) { xs.push(n) } }'],
    ['a limit that is worked out', 'let gone = 0; for (let i = 0, n = xs.length; i < n - gone; i++) { gone += 1 }'],
    ['a limit that is a call', `${OWN}const left = (): number => { own.pop(); return own.length }; for (let i = 0; i < left(); i++) { xs.push(i) }`],
    ['a limit that reads the items', `${OWN}for (let i = 0; i < Math.max(...own); i++) { own[i] = 0 }`],
    ['a limit that is an item', `${OWN}for (let i = 0; i < own[0]!; i++) { own[i] = 0 }`],
    ['a limit that is a field', 'const o = { n: 6 }; for (let i = 0; i < o.n; i++) { o.n -= 1 }'],
    ['a list that a function of the body changes', `${OWN}const cut = (): void => { own.pop() }; for (let i = 0; i < own.length; i++) { cut() }`],
    ['a list that a made function changes', `${OWN}const make = () => (): void => { own.pop() }; const cut = make(); for (let i = 0; i < own.length; i++) { cut() }`],
    ['a list that a function returns', `${OWN}const get = (): number[] => own; for (let i = 0; i < own.length; i++) { get().pop() }`],
    ['a list with a second name', `${OWN}const same = own; for (let i = 0; i < own.length; i++) { same.pop() }`],
    ['a list that a method gives back', `${OWN}const same = own.sort(); for (let i = 0; i < own.length; i++) { same.pop() }`],
    ['a list in a list', `${OWN}const all = [own]; for (let i = 0; i < own.length; i++) { all[0]!.pop() }`],
    ['a list that a function gets', `${OWN}const cut = (list: number[]): void => { list.pop() }; for (let i = 0; i < own.length; i++) { cut(own) }`],
    ['a list whose own method hands it on', `${OWN}const cut = (_x: number, k: number, all: number[]): void => { if (k === 0) all.pop() }; for (let i = 0; i < own.length; i++) { own.forEach(cut) }`],
    ['an item that is written up to a limit past the end', `${OWN}for (let i = 0; i < 9 - own.length; i++) { own[i] = 1 }`],
    ['an item that is written up to more than the length', `${OWN}for (let i = 0; i < own.length + 1; i++) { own[i] = 1 }`],
    ['an item behind the end that is written', `${OWN}for (let i = 0; i < own.length; i++) { if (i < 2) own[i + 4] = 1; xs.push(i) }`],
  ])('and is a while with %s', (_name, body) => {
    // `Double(i)` where the limit can be a fraction.
    expect(emitted(body, 'swift')).toMatch(/while (?:i|Double\(i\)) < /)
    expect(emitted(body, 'kotlin')).toContain('while (i < ')
  })

  it.each([
    ['a swap', 'let j = 4; for (let i = 0; i < 6; i++) { [i, j] = [j, i] }'],
    ['another loop', 'for (let i = 0; i < 6; i++) { for (i of [4, 5]) { xs.push(i) } }'],
    ['an assignment', 'for (let i = 0; i < 6; i++) { if (i === 2) i = 4 }'],
  ])('a counter that %s writes is a variable', (_name, body) => {
    expect(emitted(body, 'swift')).toContain('while i < 6')
    expect(emitted(body, 'kotlin')).toContain('while (i < 6')
  })
})
