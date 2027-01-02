// An entry of a Record or a Map whose key or value has an operator of its own, on Android.
//
// Kotlin writes an entry with `to`, an infix function, which binds tighter than `?:`, a comparison, `&&` and `||`.
// `{ a: n > 1 }` was written `"a" to n > 1L`, which is `("a" to n) > 1L`: kotlinc refused it ("cannot infer type for type
// parameter 'K'"). A key that is a choice had the same fault: in `if (c) "a" else "b" to 1L` the `to` belongs to the last
// branch. Swift writes an entry as a tuple or with `:`, and has neither. `kotlinMapPair` puts parentheses where they are
// needed, and every other entry stays as it was.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const CORPUS = `
type Mode = 'on' | 'off'
interface Row { id: string; n: number; ok: boolean; note?: string }
function two(): number { return 2 }
function yes(): boolean { return true }
function maybe(n: number): number | undefined { return n > 1 ? n : undefined }
const ROWS: Row[] = [{ id: 'a', n: 1, ok: true }, { id: 'b', n: 2, ok: false, note: 'x' }]
function flags(r: Record<string, boolean>): string { return String(r['a']) + ',' + String(r['b']) }
function numbers(r: Record<string, number>): string { return String(r['a']) + ',' + String(r['b']) }

export function c_compared(): string { const r: Record<string, boolean> = { a: two() > 1, b: two() <= 1 }; return flags(r) }
export function c_equal(): string { const r: Record<string, boolean> = { a: two() === 2, b: two() !== 2 }; return flags(r) }
export function c_both(): string { const r: Record<string, boolean> = { a: yes() && two() > 5, b: yes() || two() > 5 }; return flags(r) }
export function c_absent(): string { const x = maybe(1); const r: Record<string, boolean> = { a: x === undefined, b: x !== undefined }; return flags(r) }
export function c_typeof(): string { const x = maybe(1); const r: Record<string, boolean> = { a: typeof x === 'number' }; return flags(r) }
export function c_fallback(): string { const r: Record<string, number> = { a: maybe(1) ?? 7, b: maybe(3) ?? 7 }; return numbers(r) }
export function c_fallback_compared(): string { const r: Record<string, boolean> = { a: (maybe(1) ?? 7) > 5 }; return flags(r) }
export function c_choice(): string { const r: Record<string, boolean> = { a: two() > 1 ? two() > 5 : two() > 0, b: yes() }; return flags(r) }
export function c_argument(): string { return flags({ a: two() > 1, b: false }) }
export function c_in_a_record(): string { const r: Record<string, Record<string, boolean>> = { o: { a: two() > 1 } }; return flags(r['o'] ?? {}) }
export function c_union_key(): string { const r: Record<Mode, boolean> = { on: two() > 1, off: two() > 5 }; return String(r['on']) + String(r['off']) }
export function c_spread(): string { const r: Record<string, boolean> = { b: true }; const q: Record<string, boolean> = { ...r, a: two() > 1 }; return flags(q) }
export function c_map_values(): string { const m = new Map([['z', true], ['a', two() > 1], ['b', two() === 1]]); return String(m.get('a')) + String(m.get('b')) }
export function c_map_key_choice(): string { const m = new Map([['z', 9], [two() > 1 ? 'a' : 'b', 1]]); return String(m.get('a')) + String(m.get('b')) }
export function c_map_key_fallback(): string { const m = new Map([[1, 'z'], [maybe(1) ?? 7, 'x']]); return String(m.get(7)) }
export function c_map_key_compared(): string { const m = new Map([[false, 'z'], [two() > 1, 'x']]); return String(m.get(true)) }
export function c_list_values(): string { const m = new Map(ROWS.map((r) => [r.id, r.ok && r.n > 0])); return String(m.get('a')) + String(m.get('b')) }
export function c_list_fallback(): string { const m = new Map(ROWS.map((r) => [r.id, r.note ?? 'none'])); return String(m.get('a')) + String(m.get('b')) }
export function c_list_key_choice(): string { const m = new Map(ROWS.map((r) => [r.ok ? r.id : 'other', r.n > 1])); return String(m.get('a')) + String(m.get('other')) }
export function c_list_key_compared(): string { const m = new Map(ROWS.map((r) => [r.n > 1, r.id])); return String(m.get(true)) + String(m.get(false)) }
`

/** The values of `t()` and the data of a drag are maps that a plugin writes. */
const PLUGINS = `
import { signal } from '@pyreon/reactivity'
import { createI18n } from '@pyreon/i18n'
import { useDraggable } from '@pyreon/dnd'
import { Stack, Text } from '@pyreon/primitives'
export function App() {
  const n = signal(1)
  const i18n = createI18n({ locale: 'en', messages: { en: { k: '{{many}} {{one}}' } } })
  const d = useDraggable({ data: () => ({ id: 'a', late: n() > 1, step: n() > 1 ? 1 : 2 }) })
  return <Stack ref={d.ref}><Text>{i18n.t('k', { many: n() > 1, one: n() === 1, size: n() > 1 ? 'l' : 's' })}</Text></Stack>
}
`

describe('an entry of a map with an operator of its own', () => {
  const names = caseNames(CORPUS)
  const web = runWeb(CORPUS)

  it('the corpus is what it claims', () => {
    expect(web).toEqual([
      'true,false', 'true,false', 'false,true', 'true,false', 'false,undefined', '7,3', 'true,undefined', 'false,true', 'true,false', 'true,undefined',
      'truefalse', 'true,true', 'truefalse', '1undefined', 'x', 'x', 'truefalse', 'nonex', 'falsetrue', 'ba',
    ])
  })

  it('Kotlin: parentheses where `to` binds tighter, and nowhere else', () => {
    const { code } = emitCorpus(CORPUS, 'kotlin')
    expect(code).toContain('mutableMapOf("a" to (two() > 1L), "b" to (two() <= 1L))')
    expect(code).toContain('mutableMapOf("z" to 9L, (if (two() > 1L) "a" else "b") to 1L)')
    expect(code).toContain('ROWS.associate { r -> (if (r.ok) r.id else "other") to (r.n > 1L) }.toMutableMap()')
    // `??` has its own pair already, and a choice runs to the end of the entry.
    expect(code).toContain('mutableMapOf("a" to (maybe(1L) ?: 7L), "b" to (maybe(3L) ?: 7L))')
    expect(code).toContain('mutableMapOf("a" to if (two() > 1L) two() > 5L else two() > 0L, "b" to yes())')
  })

  it.runIf(canRunSwift())('Swift returns the web answers', () => {
    expect(mismatches(names, web, runSwift(CORPUS))).toEqual([])
  }, 180_000)

  it.runIf(canRunKotlinLite() || process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1')('Kotlin returns the web answers', () => {
    expect(mismatches(names, web, runKotlinLite(CORPUS))).toEqual([])
  }, 300_000)
})

describe('a map that a plugin writes', () => {
  const kotlin = transform(PLUGINS, { target: 'kotlin' })
  const swift = transform(PLUGINS, { target: 'swift' })

  it('the values of `t()` and the data of a drag', () => {
    expect([...kotlin.warnings, ...swift.warnings]).toEqual([])
    expect(kotlin.code).toContain('mapOf("many" to (n > 1L), "one" to (n == 1L), "size" to if (n > 1L) "l" else "s")')
    expect(kotlin.code).toContain('mapOf("id" to "a", "late" to (n > 1L), "step" to if (n > 1L) 1L else 2L)')
  })

  it.runIf(isKotlincAvailable())('kotlinc takes them', () => {
    const r = validateKotlin(kotlin.code)
    expect(r.ok, r.error).toBe(true)
  }, 180_000)

  it.runIf(isSwiftcAvailable())('swiftc takes them', () => {
    const r = validateSwiftWithStubs(swift.code)
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
})
