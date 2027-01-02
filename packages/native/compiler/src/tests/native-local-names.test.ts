// A name belongs to the block that declares it. Two blocks of one function may use one name for values of different types, and an
// inner block may hide an outer name: each declaration has its own type, in both languages.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable, validateKotlin, validateSwiftWithStubs } from '../validate'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

/** Functions of the file that the cases call. The result of `total` has no annotation: it is read from its `return`. */
const HELPERS = `
interface Strip { pieces: string[]; on: boolean }
function draw(s: Strip, selected: boolean[]): number {
  let out = 0.5
  if (s.on) {
    for (let i = 0; i < s.pieces.length; i++) {
      if (i >= selected.length) out = out + 1
    }
    return out
  }
  let i = 0.0
  while (i < 64.0) { out = out + i / 64.0; i = i + 32.0 }
  return out
}
function total(i: number, xs: string[]) {
  let n = 0
  for (const x of xs) { const i = x + '!'; n += i.length }
  return i + n
}
`

/** The body of a function that returns text, and what the web returns. */
export const CASES: Readonly<Record<string, readonly [body: string, web: string]>> = {
  // Two blocks beside each other.
  blocksBesideEachOther: ["const xs = ['a', 'b', 'c']; let out = 0.5; for (const on of [true, false]) { if (on) { let i = 0; while (i < xs.length) { out += 1; i += 1 } } else { let i = 0.5; while (i < 2) { out += i; i += 0.5 } } } return String(out)", '6.5'],
  blocksTheOtherWay: ["const xs = ['a', 'b', 'c']; let out = 0.5; for (const on of [true, false]) { if (on) { let i = 0.5; while (i < 2) { out += i; i += 0.5 } } else { let i = 0; while (i < xs.length) { out += 1; i += 1 } } } return String(out)", '6.5'],
  loopsBesideEachOther: ["const xs = ['a', 'b', 'c']; let out = 0.5; for (let i = 0; i !== xs.length; i += 1) { if (xs[i] !== 'z') out += 1 } for (let i = 0.5; i < 2; i += 0.5) { out += i } return String(out)", '6.5'],
  functionNamesItLater: ["return String(draw({ pieces: ['a', 'b', 'c'], on: true }, [true, true])) + ' ' + String(draw({ pieces: [], on: false }, []))", '1.5 1'],
  // A function inside the function.
  counterInAFunction: ["const xs = ['a', 'b']; let i = 0.5; const count = (): number => { let i = 0; while (i < xs.length) { i += 1 } return i }; i += 0.25; return String(i + count())", '2.75'],
  counterInABlockOfAFunction: ["const xs = ['a', 'b']; let i = 0.5; const count = (on: boolean): number => { let n = 0; if (on) { let i = 0; while (i < xs.length) { i += 1; n += i } } return n }; i += 0.25; return String(i) + xs[count(true) - 2]", '0.75b'],
  parameterOfAFunction: ["const i = 0.5; return ['a', 'b'].map((i) => i + 'x').join() + String(i)", 'ax,bx0.5'],
  parameterOfACallback: ["const i = 0.5; const run = (f: (i: string) => string): string => f('a'); return run((i) => i + 'x') + String(i)", 'ax0.5'],
  parameterNamedAsItsList: ["const x = ['a', 'b']; return x.map((x) => x + '!').join() + String(x.length)", 'a!,b!2'],
  parameterReadBeforeIt: ["const x = 1; const xs = ['a', 'b', 'c', 'd']; return xs.slice(x + 1).map((x) => x + '!').join() + xs.slice(x + 1).map((x, i) => x + String(i)).join()", 'c!,d!c0,d1'],
  parameterReadBeforeABlock: ["const x = 1; const xs = ['a', 'bb', 'c']; return xs.slice(x - 1).filter((x) => { const n = x.length; return n > 1 }).join() + String(x)", 'bb1'],
  parametersOfReduce: ["const n = 'n'; const x = 0.5; return String(['a', 'bb'].reduce((n, x) => n + x.length, 0)) + n + String(x)", '3n0.5'],
  // An inner block hides the outer name.
  textHidesANumber: ["let i = 2; let s = ''; for (const x of ['a', 'b']) { const i = x + x; s += i + String(i.length) } i += 1; return s + String(i)", 'aa2bb23'],
  lengthOfAHiddenText: ["const i = 1; let out = 0; for (const x of ['\u{1F600}']) { let i = ''; i += x; out += i.length } return String(out + i)", '3'],
  caughtHidesANumber: ["const e = 0.5; let s = ''; try { if (e < 1) throw new Error('empty'); s = 'no' } catch (e) { s = (e as Error).message } return s + String(e)", 'empty0.5'],
  patternHidesANumber: ["const rows = [{ label: 'a', id: 1 }]; const label = 2; let s = ''; for (const { label } of rows) { s += label + String(label.length) } return s + String(label)", 'a12'],
  numberHidesText: ["const i = 'abc'; let s = 0.25; for (const x of [1, 2]) { const i = x * 2; s += i / 4 } return String(s) + i + String(i.length)", '1.75abc3'],
  listHidesANumber: ["const v = 0.5; let s = ''; for (const x of ['a', 'b']) { const v = [x, 'c']; s += v.join('') + String(v.length) } return s + String(v)", 'ac2bc20.5'],
  presentHidesAbsent: ["const all = ['a', 'bb']; const v = all.find((x) => x === 'z'); let s = ''; for (const x of all) { const v = x + '!'; s += String(v.length) } return s + (v ?? 'none')", '23none'],
  absentHidesPresent: ["const all = ['a', 'bb']; const v = 'here'; let s = ''; for (const x of ['a', 'z']) { const v = all.find((y) => y === x); if (v === undefined) { s += '-'; continue } s += v } return s + v", 'a-here'],
  itemHidesANumber: ["const x = 0.5; let s = ''; for (const x of ['a', 'bb']) { s += x + String(x.length) } return s + String(x + 1)", 'a1bb21.5'],
  counterHidesAFraction: ["const xs = ['a', 'b', 'c']; let i = 0.5; let s = ''; for (let i = 0; i < 3; i++) { s += xs[i] + String(i / 2) } i += 1; return s + String(i)", 'a0b0.5c11.5'],
  threeDeep: ["let n = 0.5; let s = ''; for (const a of [1]) { let n = 'x'; for (const b of [1, 2]) { let n = 0; n += b; s += String(n + a) } n += 'y'; s += n } n += 1; return s + String(n)", '23xy1.5'],
  // The outer name after the block.
  usedAfterTheLoop: ["let n = 0.25; let out = 0; for (const name of ['ab', 'abcd']) { let n = 0; while (n < name.length) { n += 1 } if (n > 2) out += 1 } n += 0.5; return String(out + n)", '1.75'],
  // A parameter of that name.
  parameterIsHidden: ["const join = (i: number, xs: string[]): string => { let s = ''; for (const x of xs) { let i = ''; i += x; s += i + String(i.length) } return s + String(i + 1) }; return join(2, ['a', 'bb'])", 'a1bb23'],
  resultAfterABlock: ["return String(total(0.5, ['a', 'bb']) + 1)", '6.5'],
  truthOfAHiddenList: ["const k = ['q', 'r']; const xs = ['a']; let s = ''; for (const on of [true, false]) { if (on) { const k = xs.length - 1; if (k) s += 'some'; else s += 'none' } else { const k = xs.length; s += k ? ' some' : ' none' } } return s + k.join('')", 'none someqr'],
  truthOfAHiddenParameter: ["const say = (k: string[], n: number): string => { if (n >= 0) { const k = n; if (k) return 'some'; return 'none' } return k.join() }; return say(['q'], 0) + say(['q'], 1) + say(['q'], -1)", 'nonesomeq'],
  quotientHidesText: ["const say = (k: string, n: number): string => { if (n > 0) { const k = n / 2; return String(k) } return k }; return say('a', 4) + say('a', 3) + say('a', 0)", '21.5a'],
}

const CORPUS = HELPERS + Object.entries(CASES).map(([name, [body]]) => `export function c_${name}(): string { ${body} }`).join('\n')

describe('each declaration of a name has its own type', () => {
  const names = caseNames(CORPUS)
  const web = runWeb(CORPUS)

  it('the web gives these values', () => {
    expect(Object.fromEntries(names.map((name, i) => [name.slice(2), web[i]]))).toEqual(Object.fromEntries(Object.entries(CASES).map(([name, [, value]]) => [name, value])))
  })
  it.each(['swift', 'kotlin'] as const)('nothing is said about any of them (%s)', (target) => expect(emitCorpus(CORPUS, target).warnings).toEqual([]))
  it.runIf(canRunSwift())('Swift', { timeout: 180_000 }, () => expect(mismatches(names, web, runSwift(CORPUS))).toEqual([]))
  it.runIf(canRunKotlin())('Kotlin', { timeout: 180_000 }, () => expect(mismatches(names, web, runKotlin(CORPUS))).toEqual([]))
})

// `let n = 0` is a whole number until a fraction is written to it. Only the `n` that takes one changes.
describe('a start of 0 takes fractions in its own block only', () => {
  const FIRST = 'if (on()) { let n = 0; for (const x of prices()) { n += x } return String(n) } else { let n = 0; for (const x of names()) { if (x !== \'c\') n += 1 } return names()[n] }'
  const SECOND = 'if (on()) { let n = 0; for (const x of names()) { if (x !== \'c\') n += 1 } return names()[n] } else { let n = 0; for (const x of prices()) { n += x } return String(n) }'
  const INNER = 'let n = 0; let s = \'\'; for (const x of prices()) { let n = 0; n += x; s += String(n) } n += 2; return s + names()[n]'
  const OUTER = 'let n = 0; let s = \'\'; for (const x of names()) { let n = 0; n += x.length; s += names()[n] } n += 0.5; return s + String(n)'
  const LATER = 'let s = \'\'; for (const x of names()) { let n = 0; n += x.length; s += names()[n] } let n = 0; n += 0.5; return s + String(n)'
  const ITEM = 'let n = 0; let s = \'\'; for (const n of prices()) { s += String(n) } n += 1; return s + names()[n]'
  const app = (body: string): string => `import { signal } from '@pyreon/reactivity'
import { Text } from '@pyreon/primitives'
export function App() {
  const on = signal(true)
  const names = signal<string[]>(['a', 'b', 'c'])
  const prices = signal([0.5, 1.25])
  const text = (): string => { ${body} }
  return <Text>{text()}</Text>
}`
  const starts = (body: string, target: 'swift' | 'kotlin'): string[] => [...transform(app(body), { target }).code.matchAll(/var n = (\S+)/g)].map((m) => m[1]!.replace('L', ''))

  it.each([
    ['the first of two blocks', FIRST, ['0.0', '0']],
    ['the second of two blocks', SECOND, ['0', '0.0']],
    ['the inner one', INNER, ['0', '0.0']],
    ['the outer one', OUTER, ['0.0', '0']],
    ['the one after the loop', LATER, ['0', '0.0']],
    ['none: the fractions are the items of a loop', ITEM, ['0']],
  ])('%s', { timeout: 120_000 }, (_name, body, expected) => {
    expect(starts(body, 'swift')).toEqual(expected)
    expect(starts(body, 'kotlin')).toEqual(expected)
    if (isSwiftcAvailable()) expect(validateSwiftWithStubs(transform(app(body), { target: 'swift' }).code)).toMatchObject({ ok: true })
    if (isKotlincAvailable()) expect(validateKotlin(transform(app(body), { target: 'kotlin' }).code)).toMatchObject({ ok: true })
  })
})
