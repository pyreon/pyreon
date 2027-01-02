// #5044 — a camelCase function with no JSX in any return is a HELPER, whatever its parameter count.
//
// The helper gate required parameters or a non-view return annotation, so a zero-parameter helper was read as a
// COMPONENT: `function computeTotal() { return 1 + 2 }` emitted `struct computeTotal: View { 1 + 2 }` (swiftc rejects
// it, after a long type-check in a larger file) and a Kotlin `@Composable fun computeTotal() { 1L + 2L }` that
// returns `Unit`, so every caller silently got the wrong value. No warning on either target. The same held for a
// non-exported one, an `async` one, and a helper whose every return sits in an `if` / `switch`. A zero-parameter
// ARROW const is unchanged: it stays a module closure, which compiles and is called as one (`seven()`).
//
// A helper's return is now inferred to a fixed point over the file's helpers, so a helper that returns a call to
// another un-annotated helper (`sum() { return computeTotal() + 1 }`, the usual shape once zero-parameter helpers
// are helpers) types instead of being dropped.
//
// Every case runs as JavaScript and through PMTC on both targets with the real toolchains, and the results must agree.
import { describe, expect, it } from 'vitest'
import { parsePyreon } from '../parse'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

const CORPUS = `
export function computeTotal() { return 1 + 2 }
function label() { return 'x' }
const seven = () => 7
function pick() { if (computeTotal() > 2) { return 'big' } return 'small' }
function branchy() { if (label() === 'y') { return 1 } else { return 2 } }
function viaSwitch() { switch (computeTotal()) { case 3: return 'three'; default: return 'other' } }
function sum() { return computeTotal() + label().length + branchy() }
function twice() { return sum() * 2 }
export function c_zero_param(): string { return String(computeTotal()) }
export function c_non_exported(): string { return label() + pick() }
export function c_arrow_const(): string { return String(seven() + 1) }
export function c_nested_returns(): string { return String(branchy()) + viaSwitch() }
export function c_helper_of_helpers(): string { return String(sum()) + ',' + String(twice()) }
`

describe('a zero-parameter helper is a helper (#5044)', () => {
  it('every zero-parameter camelCase function is a helper, none a component', () => {
    const parsed = parsePyreon(CORPUS)
    expect(parsed.components.map((c) => c.name)).toEqual([])
    expect(parsed.helperFns.map((h) => h.name).sort()).toEqual(
      ['branchy', 'computeTotal', 'label', 'pick', 'sum', 'twice', 'viaSwitch', ...caseNames(CORPUS)].sort(),
    )
  })

  it('emits plain functions with return types, no view, and nothing warns', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const { code, warnings } = emitCorpus(CORPUS, target)
      expect(warnings, target).toEqual([])
      expect(code, target).not.toMatch(/struct (computeTotal|label|pick|sum): View|@Composable\s+fun (computeTotal|label|pick|sum)\(/)
    }
    const swift = emitCorpus(CORPUS, 'swift').code
    expect(swift).toContain('func computeTotal() -> Int')
    expect(swift).toContain('func twice() -> Int')
    const kotlin = emitCorpus(CORPUS, 'kotlin').code
    expect(kotlin).toContain('fun computeTotal(): Long')
    expect(kotlin).toContain('fun twice(): Long')
  })

  it('the corpus is what it claims', () => {
    expect(runWeb(CORPUS)).toEqual(['3', 'xbig', '8', '2three', '6,12'])
  })

  it.runIf(canRunSwift())('Swift: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runSwift(CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlinLite())('Kotlin: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runKotlinLite(CORPUS))).toEqual([])
  }, 600_000)

  it('an async zero-parameter function is named like an async helper with parameters, never emitted as a view', () => {
    const src = `export async function later() { return 4 }\nexport async function later2(n: number) { return n }`
    for (const target of ['swift', 'kotlin'] as const) {
      const { code, warnings } = transform(src, { target })
      expect(code, target).not.toMatch(/struct later: View|@Composable\s+fun later\(/)
      expect(code, target).toMatch(target === 'swift' ? /func later\(\) -> PyreonPromise<Int>/ : /fun later\(\): PyreonPromise<Long>/)
      expect(warnings, target).toEqual([])
    }
  })

  it('a PascalCase zero-parameter function and a JSX-returning camelCase one stay views', () => {
    const src = `import { Text } from '@pyreon/primitives'
export function Panel() { return <Text>{'p'}</Text> }
export function row() { return <Text>{'r'}</Text> }`
    expect(parsePyreon(src).components.map((c) => c.name)).toEqual(['Panel', 'row'])
    expect(parsePyreon(src).helperFns).toEqual([])
  })
})
