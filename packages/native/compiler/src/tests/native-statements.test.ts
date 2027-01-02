// Statements that Swift and Kotlin spell another way (`statement-forms.ts`): each case gives the web's value on both, or the
// build stops with the line and what to write instead. No statement is left out.
import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const

const TYPES = `interface Box { m?: number; k?: number; label: string }
interface Size { h?: number; d: number }
interface Tile { w?: number; size: Size }
interface Place { x: number }
interface Item { id: number; tag?: string; at: Place }
interface Mark { at: number | undefined; to?: number | undefined; n: number }
function halves(sizes: Size[]): number { let sum = 0; for (const { d } of sizes) { sum += d / 2 } return sum }
`

/** The body of a function that returns text, and what the web returns. */
const CASES: Readonly<Record<string, readonly [body: string, web: string]>> = {
  // for (;;)
  forCount: ["let s = ''; for (let i = 0; i < 3; i++) { s += String(i) } return s", '012'],
  forNoStart: ['let i = 0; let s = 0; for (; ++i < 5; ) { s += i } return String(s)', '10'],
  forStepIsAName: ['const step = 0.25; let k = 0; for (let x = 0; x < 1; x += step) { k += 1 } return String(k)', '4'],
  aSumOfFractionsInAFunctionOfTheFile: ['const sizes: Size[] = [{ d: 3 }, { d: 2 }]; return String(halves(sizes) + 1)', '3.5'],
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
  ofEntriesNested: ["const xs: { n: string }[] = [{ n: 'a' }, { n: 'b' }]; let s = ''; for (const [i, { n }] of xs.entries()) { s += String(i) + n } return s", '0a1b'],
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
  inRecordWithTheFieldsOfAType: ["const r: Record<string, number> = { h: 1, d: 2 }; let s = ''; for (const k in r) { s += k + String(r[k]) } for (const [k, v] of Object.entries(r)) { s += k + String(v) } return s", 'h1d2h1d2'],
  inObject: ["const p = { x: 1, y: 2 }; let s = ''; for (const k in p) { s += k } return s", 'xy'],
  // for…of, for…in: a function in the body, and what a turn may do
  ofFunctionFillsAnotherList: ['const xs = [1, 2]; const out: number[] = []; const add = (n: number): void => { out.push(n * 2) }; for (const [i, x] of xs.entries()) { add(x + i) } for (const x of xs) { add(x) } return out.join()', '2,6,2,4'],
  ofFunctionWritesItsOwnEntry: ['const xs = [1, 2, 3]; const double = (i: number): void => { xs[i] = xs[i] * 2 }; for (const [i] of xs.entries()) { double(i) } return xs.join()', '2,4,6'],
  ofFunctionDeletesItsOwnEntry: ["const m = new Map<string, number>([['x', 1], ['y', 2]]); const drop = (k: string): void => { m.delete(k) }; let s = ''; for (const k of m.keys()) { drop(k); s += k } return s + String(m.size)", 'xy0'],
  ofMapDeletesItsOwnEntryInAFunction: ["const m = new Map<string, number>([['x', 1], ['y', 2]]); const drop = (k: string): void => { m.delete(k) }; let s = ''; for (const [k, v] of m) { drop(k); s += k + String(v) } return s + String(m.size)", 'x1y20'],
  ofFunctionsAreKept: ["const m = new Map<string, number>([['x', 1], ['y', 2]]); const clear = (): void => { m.clear() }; const later: (() => void)[] = []; let s = ''; for (const k of m.keys()) { later.push(clear); s += k } for (const f of later) { f() } return s + String(m.size)", 'xy0'],
  ofAnotherFieldIsWritten: ['const o = { xs: [1, 2], total: 0 }; for (const [i, x] of o.xs.entries()) { o.total += x + i } return String(o.total)', '4'],
  ofListIsReplaced: ['let xs = [1, 2]; let s = 0; for (const [i, x] of xs.entries()) { xs = [5]; s += x + i } return String(s) + xs.join()', '45'],
  ofACopy: ['const xs = [1, 2, 3]; const cut = (): void => { xs.pop() }; let s = 0; for (const [i, x] of [...xs].entries()) { cut(); s += x + i } return String(s) + String(xs.length)', '90'],
  ofLeavesAfterItChanges: ['const xs = [1, 2, 3]; const cut = (): void => { xs.pop() }; let s = 0; for (const x of xs) { s += x; if (x === 2) { cut(); break } } return String(s) + xs.join()', '31,2'],
  ofReturnsAfterItChanges: ["const m = new Map<string, number>([['x', 1], ['y', 2]]); const drop = (): void => { m.delete('y') }; const first = (): string => { for (const [k, v] of m) { if (v === 1) { drop(); return k } } return '' }; return first() + String(m.size)", 'x1'],
  ofOneOfTwoFunctions: ['const xs = [1, 2, 3]; const out: number[] = []; const cut = (): void => { xs.pop() }; const once = (n: number): void => { out.push(n) }; const twice = (n: number): void => { out.push(n * 2) }; const f = xs.length > 1 ? twice : once; for (const [i, x] of xs.entries()) { f(x + i) } cut(); return out.join() + String(xs.length)', '2,6,102'],
  ofCallsBesideAFunctionThatChanges: ["const xs = [1, 2]; const names = ['a', 'b']; const cut = (): void => { xs.pop() }; let s = ''; for (const [i, x] of xs.entries()) { const upper = names[i].toUpperCase(); s += upper + String(Math.max(x, names.indexOf('b'))) } cut(); return s + String(xs.length)", 'A1B21'],
  inRecordThatGrows: ["const r: Record<string, number> = { a: 1, b: 2 }; for (const k in r) { r[k + '!'] = 1 } return Object.keys(r).join()", 'a,b,a!,b!'],
  inRecordThatAFunctionChanges: ["const r: Record<string, number> = { a: 1, b: 2 }; const add = (): void => { r['b'] = 9; r['z'] = 5 }; let s = ''; for (const k in r) { add(); s += k + String(r[k]) } return s", 'a1b9'],
  inFieldThatIsUndefined: ["const o: Mark = { at: undefined, n: 1 }; let s = ''; for (const key in o) { s += key } return s + Object.keys(o).join()", 'atnat,n'],
  inFieldsThatAreThere: ["const o: Box = { k: 5, label: 'x' }; let s = ''; for (const key in o) { s += key } return s + Object.keys(o).join()", 'klabelk,label'],
  // whole numbers
  divideByAssignment: ['let a = 7; a /= 2; return String(a)', '3.5'],
  divideInALoop: ["let x = 10; let k = 0; while (x > 1) { x /= 2; k += 1 } return String(x) + ' ' + String(k)", '0.625 4'],
  divideInAFunction: ['let a = 7; const cut = (): void => { a /= 2 }; cut(); return String(a)', '3.5'],
  divideAndRound: ['let a = 7; a /= 2; a = Math.floor(a); return String(a)', '3'],
  divideExactly: ['let a = 8; a /= 2; return String(a)', '4'],
  addAFractionInACallback: ['let sum = 0; [1, 2].forEach((x) => { sum += x / 2 }); return String(sum)', '1.5'],
  wholeNumberIntoAFraction: ['const xs = [1, 2, 3]; let a = 0.5; a += xs.length; const b = a; a = xs.length; const c = a; a = 7.9; a |= 0; a -= xs[1]; return [b, c, a].join()', '3.5,3,5'],
  restOfAFraction: ['let a = 7.5; a %= 2; return String(a)', '1.5'],
  forStartsAtHalf: ["const sizes: Size[] = [{ d: 1 }]; const from = halves(sizes); let s = ''; for (let x = from; x < 3; x++) { s += String(x) + ' ' } return s", '0.5 1.5 2.5 '],
  forStartsAtAQuotient: ["const xs = [1, 2, 3]; let s = ''; for (let x = xs.length / 2; x < 4; x++) { s += String(x) + ' ' } return s", '1.5 2.5 3.5 '],
  forStartsAtAQuotientDownwards: ["const from = 5 / 2; let s = ''; for (let x = from; x > 0; x--) { s += String(x) + ' ' } return s", '2.5 1.5 0.5 '],
  forStartsAtTheMiddle: ['const xs = [1, 2, 3, 4, 5]; const middle = Math.floor(xs.length / 2); let s = 0; for (let i = middle; i < xs.length; i++) { s = s * 10 + xs[i] } return String(s)', '345'],
  // switch
  switchBreaksInAnIf: ["let s = ''; for (const n of [1, 2, 3]) { switch (n) { case 1: if (s === '') break; s += 'x'; break; default: s += String(n) } s += '.' } return s", '.2.3.'],
  switchBreaksInAnElse: ["let s = ''; for (const n of [1, 2, 3, 4]) { switch (n % 2) { case 1: if (n > 2) { s += 'a' } else if (n > 0) { s += 'b'; break } else { break } s += 'c'; break; default: s += String(n) } s += '.' } return s", 'b.2.ac.4.'],
  switchBreaksAndRunsOn: ["let s = ''; for (const n of [1, 2, 3]) { switch (n) { case 1: if (s === 'z') break; s += 'a'; case 2: if (n === 2) break; s += 'b'; default: s += 'd' } s += '.' } return s", 'abd..d.'],
  switchBreaksNextToAName: ["const by = 5; let s = 0; for (const n of [1, 2]) { switch (n) { case 1: if (s > 0) { break } else { const by = 1; s += by } s += by; break; default: s += 10 } } return String(s)", '16'],
  switchBlockAndMore: ['const by = 5; let s = 0; switch (by) { case 5: { const by = 1; s += by } s += by; break; default: s = 100 } return String(s)', '6'],
  switchTwoBlocks: ['const n = 1; let s = 0; switch (n) { case 1: { const a = 1; s += a } { const a = 2; s = s * 10 + a } break; default: s = 9 } return String(s)', '12'],
  // functions and blocks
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
  assignOrToAField: ["const o: Box = { k: 0, label: '' }; o.k ||= 7; o.label ||= 'x'; return String(o.k) + o.label", '7x'],
  assignAndToANumber: ["let n = 3; n &&= 0; let m = 0; m &&= 9; let t = 'a'; t &&= 'b'; let u = ''; u &&= 'b'; return String(n) + String(m) + t + u", '00b'],
  assignInForEach: ['let last = 0; let sum = 0; [1, 2, 3].forEach((n) => (last = n)); [1, 2].forEach((n) => (sum += n)); return String(last) + String(sum)', '33'],
  assignBits: ['let a = 6; a &= 3; let b = 1; b |= 4; let c = 5; c ^= 1; let d = 1; d <<= 3; let e = -8; e >>= 1; return [a, b, c, d, e].join()', '2,5,4,8,-4'],
  assignSwap: ['let a = 1; let b = 2; [a, b] = [b, a]; return String(a) + String(b)', '21'],
  assignFibonacci: ['let a = 0; let b = 1; for (let i = 0; i < 9; i++) { [a, b] = [b, a + b] } return String(a)', '34'],
  assignTwoTypes: ["let a = 1; let t = 'x'; [a, t] = [a + 1, t + 'y']; return String(a) + t", '2xy'],
  assignPattern: ['let x = 0; let y = 0; const p = { x: 3, y: 4 }; ({ x, y } = p); return String(x * 10 + y)', '34'],
  assignPatternReadsItsOwn: ['let a = 5; let b = 0; const xs: number[] = []; [a = 1, b = a] = xs; return String(a) + String(b)', '11'],
  // patterns
  patternNested: ['const o = { a: { b: 1 }, c: [2, 3] }; const { a: { b }, c: [d, e] } = o; return String(b) + String(d) + String(e)', '123'],
  patternDefault: ["const o: Box = { k: 5, label: 'x' }; const { m = 3, k = 4, label: text } = o; return String(m) + String(k) + text", '35x'],
  patternDefaultOfADefault: ["const o: Box = { label: 'x' }; const { m = 3, k = m + 1 } = o; return String(m) + String(k)", '34'],
  patternDefaultInside: ['const o: Tile = { size: { d: 1 } }; const { size: { h = 7 } } = o; return String(h)', '7'],
  patternDefaultOfAList: ['const xs = [1]; const [a = 5, b = 6] = xs; return String(a) + String(b)', '16'],
  patternDefaultRunsOnce: ["let runs = 0; const next = (): number => { runs += 1; return runs }; const o: Box = { m: 9, label: 'x' }; const { m = next(), k = next() } = o; return String(m) + String(k) + String(k) + String(runs)", '9111'],
  patternInAParameter: ['const area = ({ w = 2, size: { h = 3 } }: Tile): number => w * h; const small: Tile = { size: { d: 1 } }; const wide: Tile = { w: 5, size: { h: 1, d: 1 } }; return String(area(small)) + String(area(wide))', '65'],
  patternInACallback: ["const rows: Item[] = [{ id: 1, at: { x: 4 } }, { id: 2, tag: 'b', at: { x: 5 } }]; return rows.map(({ id, tag = '-', at: { x } }) => String(id) + tag + String(x)).join()", '1-4,2b5'],
  patternRestOfList: ['const [first, ...others] = [1, 2, 3]; return String(first) + others.join()', '12,3'],
  // Object.is
  isText: ["const a = 'x'; return String(Object.is(a, 'x')) + String(Object.is(a, 'y'))", 'truefalse'],
  isNaN: ['const a = 0; return String(Object.is(a / a, NaN)) + String(Object.is(0.5, Number.NaN))', 'truefalse'],
  isNumber: ['const a = 2; return String(Object.is(a, 2)) + String(Object.is(a, -2))', 'truefalse'],
}

const CORPUS = TYPES + Object.entries(CASES).map(([name, [body]]) => `export function c_${name}(): string { ${body} }`).join('\n')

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
    ['a list that a function makes longer while its entries are walked', 'const grow = (): void => { if (xs.length < 4) xs.push(7) }; for (const [i, x] of xs.entries()) { grow(); xs.at(i + x) }', /changes `xs` while it walks over it, in `grow`/],
    ['a list that a function makes longer', 'const grow = (): void => { if (xs.length < 4) xs.push(7) }; for (const x of xs) { grow(); xs.at(x) }', /changes `xs` while it walks over it, in `grow`/],
    ['a list that a function of a function changes', 'const cut = (): void => { xs.pop() }; const less = (): void => { cut() }; for (const x of xs) { less(); xs.at(x) }', /changes `xs` while it walks over it, in `less`/],
    ['a list that a function changes, which a method calls', 'const cut = (): void => { xs.pop() }; for (const x of xs) { [x].forEach(cut) }', /changes `xs` while it walks over it, in `cut`/],
    ['a list in an object, which a function changes', 'const o = { xs: [1, 2] }; const cut = (): void => { o.xs.pop() }; for (const [i] of o.xs.entries()) { if (i === 0) cut() }', /changes `o\.xs` while it walks over it, in `cut`/],
    ['a later entry that a function writes', 'const zero = (i: number): void => { xs[i + 1] = 0 }; for (const [i] of xs.entries()) { zero(i) }', /changes `xs` while it walks over it, in `zero`/],
    ['an entry of another turn, by the name of this one', 'for (let [i, x] of xs.entries()) { i += 1; xs[i] = x }', /changes `xs` while it walks over it/],
    ['an entry of another turn, by a second name like the first', 'for (const [i, x] of xs.entries()) { for (const i of [2]) { xs[i] = x } xs.at(i) }', /changes `xs` while it walks over it/],
    ['a map that a function makes smaller', "const own = new Map<string, number>([['a', 1], ['b', 2]]); const drop = (): void => { own.delete('b') }; for (const [k] of own) { drop(); xs.push(k.length) }", /changes `own` while it walks over it, in `drop`/],
    ['a map with a later value that a function writes', "const own = new Map<string, number>([['a', 1], ['b', 2]]); const set = (): void => { own.set('b', 9) }; for (const v of own.values()) { set(); xs.push(v) }", /changes `own` while it walks over it, in `set`/],
    ['a map whose entry is taken out and put in again', "const own = new Map<string, number>([['a', 1]]); for (const k of own.keys()) { own.delete(k); if (own.size < 4) own.set(k, 1) }", /changes `own` while it walks over it/],
    ['a set that a function makes larger', 'const own = new Set([1, 2]); const more = (): void => { if (own.size < 4) own.add(own.size + 1) }; for (const v of own) { more(); xs.push(v) }', /changes `own` while it walks over it, in `more`/],
    ['a list that one of two functions changes', 'const cut = (): void => { xs.pop() }; const stay = (): void => {}; const f = xs.length > 1 ? cut : stay; for (const [i] of xs.entries()) { f(); xs.at(i) }', /changes `xs` while it walks over it, in `f`/],
    ['a list that one of two functions changes, chosen in the call', 'const cut = (): void => { xs.pop() }; const stay = (): void => {}; for (const [i] of xs.entries()) { (i > 0 ? cut : stay)() }', /changes `xs` while it walks over it, in a function that it calls/],
    ['a map that a function from a list changes', "const own = new Map<string, number>([['a', 1], ['b', 2]]); const drop = (): void => { own.delete('b') }; const fs = [drop]; for (const [k] of own) { fs[0]!(); xs.push(k.length) }", /changes `own` while it walks over it, in `fs`/],
    ['a list that the functions of a list change', 'const cut = (): void => { xs.pop() }; const fs: (() => void)[] = []; fs.push(cut); for (const [i] of xs.entries()) { fs.forEach((f) => f()); xs.at(i) }', /changes `xs` while it walks over it, in `f`/],
    ['a set that a function changes, which a name gets later', 'const own = new Set([1, 2]); const drop = (): void => { own.delete(2) }; let f = (): void => {}; f = drop; for (const v of own) { f(); xs.push(v) }', /changes `own` while it walks over it, in `f`/],
    ['a list that a function changes, which another one makes', 'const make = (): (() => void) => () => { xs.pop() }; for (const [i] of xs.entries()) { make()(); xs.at(i) }', /changes `xs` while it walks over it, in `make`/],
    ['a list that a function changes, which the file cannot tell', 'const fs: (() => void)[] = []; const same = fs; same.push(() => { xs.pop() }); for (const [i] of xs.entries()) { fs[0]!(); xs.at(i) }', /changes `xs` while it walks over it, in `fs`/],
    ['a list that a function changes, which goes to one called `set`', 'const cut = (): void => { xs.pop() }; const set = (f: () => void): void => { f() }; for (const [i] of xs.entries()) { set(cut); xs.at(i) }', /changes `xs` while it walks over it, in `cut`/],
    ['a list that a function changes, which two functions give each other', 'let a = (n: number): (() => void) => () => {}; let b = a; a = (n) => (n > 0 ? b(n - 1) : () => {}); b = (n) => (n > 0 ? a(n - 1) : () => { xs.pop() }); for (const [i] of xs.entries()) { a(2)(); xs.at(i) }', /changes `xs` while it walks over it, in `a`/],
    ['a list that changes in a `try` that goes on in its `catch`', "const cut = (): void => { xs.pop() }; for (const [i, x] of xs.entries()) { try { cut(); if (i < 1) throw new Error('x'); return i } catch { xs.at(x) } }", /changes `xs` while it walks over it, in `cut`/],
    ['a list that changes before another turn', 'const cut = (): void => { xs.pop() }; for (const x of xs) { if (x > 1) { cut(); if (x > 2) continue; break } }', /changes `xs` while it walks over it, in `cut`/],
    ['the entries of an object with a field that can be absent', 'const o: { a?: number; b?: number } = { a: 1 }; for (const [k, v] of Object.entries(o)) { xs.push(k.length + v) }', /no field that can be absent/],
    ['a whole number in a field that is divided', 'const p = { n: 7 }; p.n /= 2; xs.push(p.n)', /`p\.n \/= …` would cut the fraction off.*`type Double = number`/],
    ['a whole number in a list that is divided', 'const ys = [7, 2]; ys[0]! /= 2; xs.push(ys.length)', /`ys\[…\] \/= …` would cut the fraction off/],
    ['a whole number in a field that is made smaller by a half', 'const p = { n: 7 }; p.n *= 0.5; xs.push(p.n)', /`p\.n \*= …` would cut the fraction off.*`type Double = number`/],
    ['a whole number in a field that gets a fraction', 'const p = { n: 7 }; p.n -= xs.length / 2; xs.push(p.n)', /`p\.n -= …` would cut the fraction off/],
    ['a whole number that is divided, and starts at a count', 'let n = xs.length; n /= 2; xs.push(1)', /`n \/= …` would cut the fraction off/],
    ['the entries of something without a known type', "const ys = [{ n: 'a' }]; for (const [i, { n }] of ys.entries()) { xs.push(i + n.length) }", /`ys\.entries\(\)` has to know what `ys` is.*`const ys: Row\[\] = …`/],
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
    ['a default of an object in a parameter, in a function', 'const g = ({ ok = 1 }: { ok?: number } = {}): number => ok; xs.push(g())', /a parameter with a default \(`ok`\).*give the argument in each call/],
    ['a default of a parameter, in a function', 'const g = (n = 1): number => n; xs.push(g())', /a parameter with a default \(`n`\)/],
    ['a list of the arguments, in a function', 'const g = (...all: number[]): number => all.length; xs.push(g(1, 2))', /`\.\.\.all` as a parameter.*Take a list/],
    ['a default of a pattern in a pattern', 'const p: { a?: { b: number } } = {}; const { a: { b } = { b: 1 } } = p; xs.at(b)', /a default of a nested pattern/],
    ['the rest of an object', 'const p = { a: 1, b: 2 }; const { a, ...others } = p; xs.at(a)', /an object `\.\.\.rest`/],
    ['an operator that reads a call twice', 'const boxes = [{ n: 1 }]; const box = (): { n: number } => boxes[0]!; box().n **= 2', /reading it runs code.*into a `const` first/],
    ['Object.is of two numbers', 'const a = xs.length; const b = 0 - a; if (Object.is(a, b)) return 1', /tells `0` from `-0`.*Write `a === b`/],
    ['Object.is with 0', 'const a = xs.length; if (Object.is(a, 0)) return 1', /tells `0` from `-0`/],
  ]

  it.each(STOPS)('%s', (_name, body, says) => {
    for (const target of TARGETS) expect(() => transform(inFunction(body), { target }), target).toThrow(says)
  })

  it('a start that a call makes a fraction', () => {
    const source = "import { Text } from '@pyreon/primitives'\nfunction count(from: number): number { let n = 0; for (let x = from; x < 3; x++) { n += 1 } return n }\nexport function App() { return <Text>{count(0.5)}</Text> }"
    for (const target of TARGETS) expect(() => transform(source, { target }), target).toThrow(/input\.tsx:2:\d+: .*starts at `from`, which can be a fraction.*Math\.floor\(from\)/)
  })

  describe('a map that a function changes, which is the default of a parameter', () => {
    const file = (rest: string, body: string): string => `import { Text } from '@pyreon/primitives'
const m = new Map<string, number>([['a', 1], ['b', 2], ['c', 3]])
function drop(): void { m.delete('b') }
interface Opt { end?: (text: string) => string }
${rest}
function all(): string { let s = ''; for (const [k] of m) { ${body} } return s }
export function App() { return <Text onPress={drop}>{all()}</Text> }`

    it.each([
      ['its name', 'function go(f: () => void = drop): void { f() }', 'go(); s += k'],
      ['an arrow that calls it', 'function go(f: () => void = () => drop()): void { f() }', 'go(); s += k'],
      ['of the second parameter', 'function go(s: string, f: () => void = drop): string { f(); return s }', 's += go(k)'],
    ])('%s', (_name, rest, body) => {
      for (const target of TARGETS) expect(() => transform(file(rest, body), { target }), target).toThrow(/changes `m` while it walks over it, in `go`/)
    })
    it('a default that changes nothing is fine', () => {
      const source = file("function end(text: string, o: Opt = {}): string { return o.end?.(text) ?? text }", 's += end(k)')
      for (const target of TARGETS) expect(transform(source, { target }).code, target).toContain('end(k)')
    })
  })

  it('a Set of a component that its functions change, and that a loop walks', () => {
    const source = `import { Button, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
export function App() {
  const n = signal(0)
  const seen = new Set<number>()
  const go = (): void => { seen.add(n()); for (const s of seen) { n.update((v) => v + s) } }
  return <Button onPress={go}><Text>{n()}</Text></Button>
}`
    for (const target of TARGETS) expect(() => transform(source, { target }), target).toThrow(/The write to `seen` changes a .*`Set`/)
  })

  it('a break in a try in a case, on Android', () => {
    const source = inFunction('for (const x of xs) { switch (x) { case 1: try { if (xs.length > 1) break; xs.at(0) } finally { xs.at(1) } xs.at(2); break; default: xs.at(3) } }')
    expect(() => transform(source, { target: 'kotlin' })).toThrow(/input\.tsx:3:\d+: a `break` in the middle of a `case`.*into an `else`/)
    expect(transform(source, { target: 'swift' }).warnings.join()).not.toContain('break')
  })

  it('a function that nothing on this platform calls is left out with the same words, and the build goes on', () => {
    const source = "import { Text } from '@pyreon/primitives'\nfunction unused(): number { done: { break done } return 0 }\nexport function App() { return <Text>x</Text> }"
    for (const target of TARGETS) expect(transform(source, { target }).warnings.join('\n'), target).toMatch(/a label \(`done`\)/)
  })
})

describe('a loop whose body has many calls', () => {
  // Each line gives `s` a value that depends on all the others. A search that goes every way takes minutes here.
  it.each([
    ['a text', "''", (i: number) => `s = s.replace('${i}', String(x));`],
    ['a list', '[1]', (i: number) => `s = s.filter((n) => n !== x + ${i});`],
  ] as const)('ten lines that set %s from itself take no time', (_name, start, line) => {
    const before = performance.now()
    const { warnings } = emitCorpus(`export function c_all(xs: number[]): number { let s = ${start}; for (const x of xs) { ${Array.from({ length: 10 }, (_, i) => line(i)).join(' ')} } return s.length }`, 'swift')
    expect(warnings).toEqual([])
    expect(performance.now() - before).toBeLessThan(5000)
  })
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
