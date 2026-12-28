// #5253 review round 5: WHICH nil a value holds travels with its type (a ternary, `??`, a local, a return, a parameter,
// an array element). A read whose web answer depends on it is a named error on both targets where the type admits both
// nils, and gives the web's answer where it admits one. Also here: the web's text of an array and of the numbers in it.
import { describe, expect, it } from 'vitest'
import { isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlin } from './first-party-plugins'

const HELPERS = `let calls = 0
const on = true
function he(n: number) { calls = calls + n; if (n > 5) { return null } return undefined }
function hn(n: number) { calls = calls + n; return null }
function hu(n: number) { calls = calls + n; return undefined }
function sn(n: number): string | null { return n > 5 ? 's' : null }
function su(n: number): string | undefined { return n > 5 ? 's' : undefined }
`

const TEXT = /is read as text .* depends on WHICH nil/
const STRICT = /`===` compares .* not strictly equal/
const NUMBER = /into a number, which no native number type does/

const REFUSED: readonly (readonly [name: string, body: string, message: RegExp])[] = [
  ['a ternary beside a string', '{ return `${on ? he(9) : "x"}` }', TEXT],
  ['a fallback of ??', '{ return `${sn(1) ?? he(9)}` }', TEXT],
  ['a local', '{ const v = on ? he(9) : "s"; return `${v}` }', TEXT],
  ['a reassigned local typed with both', '{ let v: string | null | undefined = "a"; v = hn(1); return `${v}` }', TEXT],
  ['a field', '{ const o = { a: on ? he(9) : "x" }; return `${o.a}` }', TEXT],
  ['typeof', '{ return typeof (on ? he(9) : "x") }', /is read as `typeof`/],
  ['=== of two either-kind helpers', '{ return String(he(1) === he(9)) }', STRICT],
  ['=== of a null and an undefined helper', '{ return String(hn(1) === hu(9)) }', STRICT],
  ['=== of T | null and T | undefined', '{ return String(sn(1) === su(1)) }', STRICT],
  ['=== undefined of T | null', '{ return String(sn(1) === undefined) }', STRICT],
  ['find() === null', '{ const xs: (string | null)[] = ["a", null]; return String(xs.find((x) => x === "z") === null) }', STRICT],
  ['includes(undefined)', '{ return String([he(1)].includes(undefined)) }', /searches elements that may be/],
  ['indexOf(null)', '{ return String([hu(1), "a"].indexOf(null)) }', /searches elements that may be/],
  ['JSON.stringify of undefined', '{ return String(JSON.stringify(hu(1))) }', /may be given `undefined`/],
  ['Number()', '{ return String(Number(hn(1))) }', /`Number\(hn\(…\)\)` reads a value/],
  ['unary +', '{ return String(+hu(1)) }', NUMBER],
  ['-true', '{ return String(-true) }', NUMBER],
  ['-null', '{ return String(-null) }', NUMBER],
  ['-undefined', '{ return String(-undefined) }', NUMBER],
  ['-[]', '{ return String(-[]) }', NUMBER],
]

describe('a read that asks which nil is refused wherever both can arrive (#5310)', () => {
  it.each(REFUSED)('%s', (_name, body, message) => {
    for (const target of ['swift', 'kotlin'] as const) expect(() => emitCorpus(`${HELPERS}export function c_r(): string ${body}\n`, target), target).toThrow(message)
  })
  it.each([
    ['a declared return', 'function g(): string | null | undefined { return hn(1) }\nexport function c_r(): string { return `${g()}` }', TEXT],
    ['a return beside a string', 'function g(n: number) { if (n > 5) { return he(n) } return "s" }\nexport function c_r(): string { return `${g(9)}` }', TEXT],
    ['a parameter', 'function g(v: string | null | undefined): string { return `${v}` }\nexport function c_r(): string { return g(hn(1)) }', TEXT],
    ['an unknown parameter', 'function g(v: unknown): string { return String(v) }\nexport function c_r(): string { return g(hn(1)) }', /passed into the parameter 1 of `g`, which is typed `unknown`/],
  ])('%s', (_name, body, message) => {
    for (const target of ['swift', 'kotlin'] as const) expect(() => emitCorpus(`${HELPERS}${body}\n`, target), target).toThrow(message)
  })
})

// One kind of nil everywhere it can go, and every way an array or a fractional number becomes text.
const RUN = `${HELPERS}
function rn(n: number) { if (n > 5) { return hn(n) } return 's' }
export function c_ternary(): string { return \`\${on ? hn(9) : 'x'}\` }
export function c_nullish_null(): string { return \`\${sn(1) ?? hn(9)}|\${sn(9) ?? hn(9)}\` }
export function c_nullish_undefined(): string { return \`\${sn(1) ?? hu(9)}\` }
export function c_return(): string { return \`\${rn(9)}|\${rn(1)}\` }
export function c_same_kind(): string { return String(sn(1) === sn(2)) + String(sn(9) === 's') + String(sn(1) == undefined) }
export function c_search(): string { const xs = [hn(1), 'a']; return String(xs.indexOf(null)) + String(xs.includes(null)) }
export function c_join(): string { return [on ? he(9) : 'x', 'b'].join('-') }
export function c_local_null(): string { let v: string | null = 'a'; v = null; return v ?? 'd' }
export function c_local_branch(): string { let v: string | null = 'a'; if (sn(1) === null) { v = sn(9) } return v ?? 'd' }
export function c_local_undefined(): string { let v: string | undefined = 'a'; if (on) { v = undefined } return \`\${v}\` }
export function c_local_narrowed(): string { let v: string | null = 'abc'; if (!on) { v = null } return v === null ? 'n' : v.toUpperCase() }
export function c_array_text(): string { const xs = [3.5 * 2, 0.1 + 0.2]; return \`\${xs}\` + '|' + String(xs) + '|' + ('a' + xs) + '|' + xs.toString() }
export function c_array_kinds(): string { const ys = ['a', 'b']; const n = [1, 2]; return ys + '|' + String(n) + '|' + \`\${[true, false]}\` + '|' + String([hn(1), 'a']) }
export function c_array_operand(): string { const a = [1.5 * 2]; const b = [0.5]; return String(on ? a : b) + \`\${on ? b : a}\` }
export function c_array_nested(): string { const xs = [[[1.5 * 2, 2], [0.5]], [[4.5]]]; return xs.join(';') + '|' + String(xs) }
export function c_number_text(): string { const a = 3.5 * 2; const b = 0.1 + 0.2; const z = 0; return a.toString() + '|' + String(b) + '|' + \`\${1e21 * 1.5}\` + '|' + a + '|' + (z / z).toString() + '|' + [a, b].join() }
`

describe('one kind of nil, and the text of arrays, agree with the web', () => {
  it('has a row per case and no warnings', () => {
    expect(caseNames(RUN)).toHaveLength(16)
    for (const target of ['swift', 'kotlin'] as const) expect(emitCorpus(RUN, target).warnings, target).toEqual([])
  })
  it.runIf(canRunSwift())('Swift', () => expect(mismatches(caseNames(RUN), runWeb(RUN), runSwift(RUN))).toEqual([]), 300_000)
  it.runIf(canRunKotlinLite())('Kotlin', () => expect(mismatches(caseNames(RUN), runWeb(RUN), runKotlinLite(RUN))).toEqual([]), 300_000)
})

describe('an always-nil value given to a component prop', () => {
  const read = (prop: string): string => {
    if (prop.includes('unknown')) return 'String(props.t)'

    return prop.includes('number') ? 'props.t ?? 0' : "props.t ?? 'none'"
  }
  const app = (prop: string, value: string): string => `import { Stack, Text } from '@pyreon/primitives'
let calls = 0
function hn(n: number) { calls = calls + n; return null }
function O(props: { ${prop} }) { return <Text>{${read(prop)}}</Text> }
export function App() { return <Stack><O t={${value}} /></Stack> }`

  it.each(['t?: string', 't: string | null', 't?: number'])('`%s` takes it', (prop) => {
    const swift = transform(app(prop, 'hn(1)'), { target: 'swift' })
    expect(swift.warnings).toEqual([])
    expect(swift.code).toContain('O(t: pyreonAbsent(hn(1)))')
    const k = validateKotlin(transform(app(prop, 'hn(1)'), { target: 'kotlin' }).code)
    expect(k.ok || k.skipped === true, k.error).toBe(true)
    if (isSwiftUIAvailable()) {
      const r = validateSwiftTypecheck(swift.code)
      expect(r.ok, r.error).toBe(true)
    }
  }, 180_000)
  it('a prop typed `unknown` is refused', () => {
    for (const target of ['swift', 'kotlin'] as const) expect(() => transform(app('t: unknown', 'hn(1)'), { target })).toThrow(/the prop `t` of `O`, which is typed `unknown`/)
  })
})
