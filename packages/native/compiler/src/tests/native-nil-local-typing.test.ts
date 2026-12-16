// #5077 — two silent emit defects, both found probing #5036.
//
// 1. An un-annotated `let u = undefined` / `let u = null` emitted Swift `var u = nil` ("'nil' requires a contextual
//    type") and Kotlin `var u = null` (typed `Nothing?`, so the later `u = 'x'` is a type mismatch). Nothing warned.
//    The binding now takes its type from the function's OPTIONAL return annotation when the function returns it
//    (`return u`), else from the first value written to it later that the inference can type; the nil the source
//    wrote (`undefined` or `null`) stays that nil. A binding neither types is warned by name.
// 2. Kotlin's TS-compat prelude (`private val <T> List<T>.length`) was emitted only for a file with a component or a
//    struct, so `xs.length` in a file of top-level functions did not compile. It is emitted whenever the file's code
//    reads `.length`.
//
// The nil cases run as JavaScript and through PMTC on both targets with the real toolchains.
import { describe, expect, it } from 'vitest'
import { untypedNilLocalWarning } from '../nil-kind'
import { isKotlincAvailable, validateKotlin } from '../validate'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

const CORPUS = `
function fromAssignment(n: number) { let u = undefined; if (n > 1) u = 'x'; return u ?? 'none' }
function fromReturn(n: number): number | null { let u = null; if (n > 1) u = n * 2; return u }
function fromBool(n: number) { let u = null; if (n > 2) { u = true } return u === null ? 'no' : 'yes' }
function inLoop(xs: number[]) { let last = undefined; for (const x of xs) { if (x > 1) last = x * 10 } return last ?? -1 }
function nestedLet(n: number) { let u = undefined; if (n > 0) { let v = undefined; v = n + 1; u = v } return u ?? 0 }
export function c_from_assignment(): string { return fromAssignment(1) + ',' + fromAssignment(2) }
export function c_from_return(): string { return String(fromReturn(1) ?? -1) + ',' + String(fromReturn(3) ?? -1) }
export function c_from_bool(): string { return fromBool(1) + ',' + fromBool(3) }
export function c_in_loop(): string { return String(inLoop([])) + ',' + String(inLoop([1, 2, 3])) }
export function c_nested_let(): string { return String(nestedLet(0)) + ',' + String(nestedLet(4)) }
`

const decl = (code: string, name: string): string[] =>
  code
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => new RegExp(`^(var|val|let) ${name}\\b`).test(l))

describe('an un-annotated nil-initialised local is typed (#5077)', () => {
  it('the corpus is what it claims', () => {
    expect(runWeb(CORPUS)).toEqual(['none,x', '-1,6', 'no,yes', '-1,30', '0,5'])
  })

  it('each declaration carries its optional type, and nothing warns', () => {
    const swift = emitCorpus(CORPUS, 'swift')
    const kotlin = emitCorpus(CORPUS, 'kotlin')
    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
    expect(decl(swift.code, 'u')).toEqual(['var u: String? = nil', 'var u: Int? = nil', 'var u: Bool? = nil', 'var u: Int? = nil'])
    expect(decl(kotlin.code, 'u')).toEqual(['var u: String? = null', 'var u: Long? = null', 'var u: Boolean? = null', 'var u: Long? = null'])
    expect(decl(swift.code, 'last')).toEqual(['var last: Int? = nil'])
    expect(decl(kotlin.code, 'v')).toEqual(['var v: Long? = null'])
  })

  it.runIf(canRunSwift())('Swift: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runSwift(CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlinLite())('Kotlin: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runKotlinLite(CORPUS))).toEqual([])
  }, 600_000)

  it('a binding nothing types is named, on Swift always and on Kotlin when it is written', () => {
    const src = `export function f(n: number) { let u = undefined; return u === undefined ? 'a' : 'b' }
export function g(m: Map<string, number>) { let w = null; m.forEach((v) => { w = v }); return w === null ? 0 : 1 }`
    const swift = transform(src, { target: 'swift' }).warnings
    expect(swift).toContain(untypedNilLocalWarning('u'))
    const kotlin = transform(src, { target: 'kotlin' }).warnings
    expect(kotlin).not.toContain(untypedNilLocalWarning('u'))
  })
})

describe('Kotlin: the TS-compat prelude in a file of top-level functions (#5077)', () => {
  const SRC = `export function count(xs: number[]) { return xs.length + 1 }`

  it('is emitted when the code reads `.length`, and only then', () => {
    expect(transform(SRC, { target: 'kotlin' }).code).toContain('private val <T> List<T>.length: Long')
    expect(transform(`export function one() { return 1 }`, { target: 'kotlin' }).code).not.toContain('TS-compat')
  })

  it.runIf(isKotlincAvailable())('compiles', () => {
    const r = validateKotlin(transform(SRC, { target: 'kotlin' }).code ?? '')
    expect(r.error ?? '', r.skipReason).toBe('')
    expect(r.ok).toBe(true)
  }, 600_000)
})
