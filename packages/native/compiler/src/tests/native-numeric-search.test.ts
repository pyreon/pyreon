// `indexOf` / `lastIndexOf` / `includes` on an array of numbers compare by VALUE, as on the web, where there is one
// `number` type (`numeric-search.ts`). A Kotlin list the emit spells `listOf(1L, 2.5)` holds both kinds, and a typed
// Swift array holds one, so a search keyed on the inferred element type found nothing when the list still held `1L`.
// Every cell runs as JavaScript, through swiftc and on the JVM, and must give the web's result with no warning.
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlin } from './first-party-plugins'
import { isKotlincAvailable, isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'

const SRC = [
  // Mixed literals, annotated or not, and an integer needle variable.
  "export function c_ns_mixed(): string { const xs = [1, 2.5]; return String(xs.indexOf(1)) + String(xs.includes(1)) + String(xs.lastIndexOf(2.5)) }",
  "export function c_ns_annotated(): string { const xs: number[] = [1, 2.5]; const n = 1; return String(xs.indexOf(n)) + String(xs.includes(n)) + String(xs.lastIndexOf(1)) }",
  "export function c_ns_generic(): string { const xs: Array<number> = [2, 0.5]; return String(xs.indexOf(2)) }",
  // Lists made by concat, spread, map, filter and slice.
  "export function c_ns_concat(): string { const xs = [1, 2.5].concat([3]); return String(xs.indexOf(3)) + String(xs.includes(3)) }",
  "export function c_ns_spread(): string { const xs = [...[1, 2.5], 4]; return String(xs.indexOf(4)) }",
  "export function c_ns_map(): string { const xs = [1, 2.5].map((x) => x * 2); return String(xs.indexOf(2)) + String(xs.indexOf(5)) }",
  "export function c_ns_filter(): string { const xs = [1, 2.5, 3].filter((x) => x > 1); return String(xs.indexOf(3)) }",
  // An integer list searched for a fraction, and a fractional list for an integer.
  "export function c_ns_int_frac(): string { const xs = [1, 2, 3]; return String(xs.indexOf(1.5)) + String(xs.includes(2.0)) + String(xs.indexOf(2.5 - 0.5)) }",
  "export function c_ns_frac_int(): string { const xs = [0.5, 2]; const k = 2; return String(xs.indexOf(k)) }",
  // NaN: `includes` finds it, `indexOf` / `lastIndexOf` never do.
  "export function c_ns_nan(): string { const xs = [1, NaN, 2.5]; return String(xs.includes(NaN)) + String(xs.indexOf(NaN)) + String(xs.lastIndexOf(NaN)) }",
  // -0 and 0 are one value for every search.
  "export function c_ns_zero(): string { const xs = [-0, 1.5]; return String(xs.indexOf(0)) + String(xs.includes(0)) }",
  // A start position, negative counting from the end.
  "export function c_ns_from(): string { const xs = [1, 2.5, 1, 2.5]; return String(xs.indexOf(1, 1)) + String(xs.indexOf(2.5, -1)) + String(xs.includes(1, 3)) + String(xs.lastIndexOf(1, 1)) + String(xs.lastIndexOf(2.5, -2)) }",
  // A parameter.
  "function nsIdx(xs: number[], n: number): string { return String(xs.indexOf(n)) + String(xs.includes(n)) }\nexport function c_ns_param(): string { return nsIdx([1, 2.5], 1) + nsIdx([1.5, 3], 3) }",
  // Integer lists keep the plain search: still the web's value.
  "export function c_ns_int(): string { const ys = [1, 2, 3]; return String(ys.indexOf(2)) + String(ys.includes(4)) + String(ys.lastIndexOf(3)) }",
].join('\n')

describe('numeric array search compares by value (#5253 review)', () => {
  it('builds with no warning, through the helper wherever the kinds can mix', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const { code, warnings } = emitCorpus(SRC, target)
      expect(warnings, target).toEqual([])
      expect(code, target).toContain('pyreonNumIndexOf(')
      expect(code, target).toContain('pyreonNumIncludes(')
      expect(code, target).toContain('pyreonNumLastIndexOf(')
    }
    // An integer Swift array searched for an integer keeps the native search.
    expect(emitCorpus(SRC, 'swift').code).toContain('ys.firstIndex(of: 2)')
  })

  it.runIf(canRunSwift())('Swift gives the web result', () => {
    expect(mismatches(caseNames(SRC), runWeb(SRC), runSwift(SRC))).toEqual([])
  }, 300_000)

  it.runIf(canRunKotlinLite())('Kotlin gives the web result on the JVM', () => {
    expect(mismatches(caseNames(SRC), runWeb(SRC), runKotlinLite(SRC))).toEqual([])
  }, 300_000)
})

describe('numeric search on a signal or prop list', () => {
  const VIEW = `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
function Row(props: { xs: number[] }) { return <Text>{String(props.xs.indexOf(1.5))}</Text> }
export function App() {
  const xs = signal<number[]>([1, 2.5])
  const ys = signal([1, 2.5])
  return <Stack><Text>{String(xs().indexOf(1))}</Text><Text>{String(ys().includes(1))}</Text><Row xs={[1, 2]} /></Stack>
}`
  it('searches through the helper (Kotlin: the list may hold both kinds; an Int prop list for a fraction), with no warning', () => {
    const k = transform(VIEW, { target: 'kotlin' })
    expect(k.warnings).toEqual([])
    expect(k.code).toContain('pyreonNumIndexOf(xs, 1L)')
    expect(k.code).toContain('pyreonNumIncludes(ys, 1L)')
    // An integer prop list searched for a fraction.
    expect(k.code).toContain('pyreonNumIndexOf(xs, 1.5)')
    expect(transform(VIEW, { target: 'swift' }).code).toContain('pyreonNumIndexOf(xs, 1.5)')
  })
  it.runIf(isSwiftUIAvailable())('type-checks against the real SDK', () => {
    const r = validateSwiftTypecheck(transform(VIEW, { target: 'swift' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc compiles it', () => {
    const r = validateKotlin(transform(VIEW, { target: 'kotlin' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
})
