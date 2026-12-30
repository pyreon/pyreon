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
  assignOr: ['let on = false; on ||= true; return String(on)', 'true'],
  assignAnd: ['let on = true; on &&= false; return String(on)', 'false'],
  assignBits: ['let a = 6; a &= 3; let b = 1; b |= 4; let c = 5; c ^= 1; let d = 1; d <<= 3; let e = -8; e >>= 1; return [a, b, c, d, e].join()', '2,5,4,8,-4'],
  assignSwap: ['let a = 1; let b = 2; [a, b] = [b, a]; return String(a) + String(b)', '21'],
  assignFibonacci: ['let a = 0; let b = 1; for (let i = 0; i < 9; i++) { [a, b] = [b, a + b] } return String(a)', '34'],
  assignTwoTypes: ["let a = 1; let t = 'x'; [a, t] = [a + 1, t + 'y']; return String(a) + t", '2xy'],
  assignPattern: ['let x = 0; let y = 0; const p = { x: 3, y: 4 }; ({ x, y } = p); return String(x * 10 + y)', '34'],
  // patterns
  patternNested: ['const o = { a: { b: 1 }, c: [2, 3] }; const { a: { b }, c: [d, e] } = o; return String(b) + String(d) + String(e)', '123'],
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
    ['a second declaration of a counter in the body', 'for (let i = 0; i !== 3; i += 1) { const i = 5; xs.at(i) }', /declares `i` again.*another name/],
    ['continue in a try with a finally', 'for (let i = 0; i !== 3; i += 1) { try { if (i === 1) continue } finally { xs.at(i) } }', /`continue` in a `try` with a `finally`/],
    ['a function that calls itself, in a function', 'function down(n: number): number { return n > 0 ? down(n - 1) : 0 } down(3)', /`down` calls itself.*top level of the file/],
    ['a function that is called before what it reads', 'const r = next(); let n = 1; function next(): number { return n + r }', /called before .* is declared/],
    ['a generator', 'function* numbers() { yield 1 } numbers()', /`numbers` is a generator.*Return a list/],
    ['a class', 'class Box { n = 1 } new Box()', /the class `Box`.*top level of the file/],
    ['a default in a pattern', 'const p: { a?: number } = {}; const { a = 1 } = p; xs.at(a)', /a default .*const a = o\.a \?\? 1/],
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

describe('a loop that only counts stays a range', () => {
  const emitted = (body: string, target: 'swift' | 'kotlin'): string => transform(inFunction(body), { target }).code

  it.each([
    ['a method that changes another list', 'const out: number[] = []; for (let i = 0; i < xs.length; i++) { out.push(xs[i]!) }'],
    ['a call that changes nothing', 'for (let i = 0; i < xs.length; i++) { Math.max(i, 1) }'],
    ['a name that nothing assigns to', 'const n = xs.length; for (let i = 0; i < n; i++) { xs.push(i) }'],
    ['an item that is written', 'for (let i = 0; i < xs.length; i++) { xs[i] = 1 }'],
    ['a loop in a loop', 'let s = 0; for (let i = 0; i < xs.length; i++) { for (let j = 0; j < xs.length; j++) { s += i * j } }'],
    ['a list of its own that is returned', 'const own = [1, 2]; const out: number[] = []; const all = (): number[] => { for (let i = 0; i < own.length; i++) { out.push(own[i]!) } return out }; all()'],
    ['a count for each key', 'const seen: Record<string, number> = {}; for (let i = 0; i < xs.length; i++) { seen[String(xs[i])] = 1 }'],
    ['a field of another object', 'const total = { n: 0 }; for (let i = 0; i < xs.length; i++) { total.n += xs[i]! }'],
    ['a field of an item', 'const rows = [{ on: false }]; for (let i = 0; i < rows.length; i++) { const row = rows[i]!; row.on = true }'],
    ['a copy that changes', 'const copy = [...xs]; for (let i = 0; i < xs.length; i++) { copy.pop() }'],
    ['a function that gets an item', 'const twice = (x: number): number => x * 2; let s = 0; for (let i = 0; i < xs.length; i++) { s += twice(xs[i]!) }'],
    ['a function that gets the list and reads it', 'const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0); let s = 0; for (let i = 0; i < xs.length; i++) { s += sum(xs) }'],
    ['an item of a list with two names', 'const same = xs; for (let i = 0; i < xs.length; i++) { same[i] = 1 }'],
  ])('%s', (_name, body) => {
    // `_` where the body does not read the counter.
    expect(emitted(body, 'swift')).toMatch(/for (?:i|_) in 0\.\.</)
    expect(emitted(body, 'swift')).not.toContain('while ')
    expect(emitted(body, 'kotlin')).toMatch(/for \(i in 0L until /)
  })

  it.each([
    ['a method that changes the list', 'for (let i = 0; i < xs.length; i++) { if (i > 3) xs.pop() }'],
    ['a function that changes it', 'const drop = (): void => { xs.pop() }; for (let i = 0; i < xs.length; i++) { drop() }'],
    ['a limit that is assigned to', 'let n = 3; for (let i = 0; i < n; i++) { n -= 1 }'],
    ['a second name of the list', 'const same = xs; for (let i = 0; i < xs.length; i++) { same.pop() }'],
    ['a list that is a field of an object', 'const o = { items: [1, 2] }; const own = o.items; for (let i = 0; i < own.length; i++) { o.items.pop() }'],
    ['a field that has a name', 'const o = { items: [1, 2] }; const own = o.items; for (let i = 0; i < o.items.length; i++) { own.pop() }'],
    ['a second name of the object', 'const o = { items: [1, 2] }; const p = o; for (let i = 0; i < o.items.length; i++) { p.items = [] }'],
    ['a function that gets the list and changes it', 'const add = (list: number[], x: number): void => { if (list.length < 9) list.push(x) }; for (let i = 0; i < xs.length; i++) { add(xs, i) }'],
    ['a function that hands it to another one', 'const cut = (l: number[]): void => { l.pop() }; const pass = (l: number[]): void => { cut(l) }; for (let i = 0; i < xs.length; i++) { pass(xs) }'],
    ['a function that gets an object with the list', 'const cut = (o: { list: number[] }): void => { o.list.pop() }; for (let i = 0; i < xs.length; i++) { cut({ list: xs }) }'],
    ['two parameters that can be the same list', 'const both = (a: number[], b: number[]): void => { for (let i = 0; i < a.length; i++) { b.pop() } }; both(xs, xs)'],
    ['a list in a list', 'const all = [xs]; for (let i = 0; i < xs.length; i++) { all[0]!.pop() }'],
    ['a list that a method gives back', 'const own = [2, 1]; const same = own.sort(); for (let i = 0; i < own.length; i++) { same.pop() }'],
    ['a list that a function keeps', 'const own = [2, 1]; const kept: number[][] = []; kept.push(own); for (let i = 0; i < own.length; i++) { kept[0]!.pop() }'],
    ['a function that the list is walked with', 'const cut = (): void => { xs.pop() }; const ys = [1]; for (let i = 0; i < xs.length; i++) { ys.forEach(cut) }'],
    ['a function of the file that gives the limit', 'let n = 3; const last = (): number => n; for (let i = 0; i < last(); i++) { n -= 1 }'],
  ])('and is a while with %s', (_name, body) => {
    expect(emitted(body, 'swift')).toContain('while i < ')
    expect(emitted(body, 'kotlin')).toContain('while (i < ')
  })
})
