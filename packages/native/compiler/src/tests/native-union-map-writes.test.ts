// A value written into a map of union values by index, and a literal key on a map keyed by a union, are written
// against the enum (#5022), as an object literal, `new Map` and `.set` already were. Before, `r['a'] = 'list-view'`
// wrote the String into a `PyreonMap<String, V>` / `MutableMap<String, V>`, `counts['b-x']` read the String key of an
// enum-keyed map, `new Map<string, V>(ks.map(…))` left Swift no type for its case literal, and a JSX text `{m ?? 'x'}`
// over an optional enum spelled the fallback as a case on Kotlin. None of these compiled.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'
import { transform, validateKotlin } from './first-party-plugins'

const APP = `import { Text, Stack } from '@pyreon/primitives'
type V = 'plain' | 'list-view'
type Mode = 'a' | 'b-x'
interface B { counts: Record<Mode, number> }
export function fill(ks: string[]): Record<string, V> {
  const r: Record<string, V> = {}
  r['a'] = 'list-view'
  for (const k of ks) r[k] = 'plain'
  const xs: V[] = ['plain']
  xs[0] = 'list-view'
  return r
}
// The return is the size, not the Map: a \`Map\` annotation is #5169's (its own PR).
export function byKey(ks: string[]): number {
  const m = new Map<string, V>(ks.map((k) => [k, 'list-view']))
  return m.size
}
export function App(props: { b: B }) {
  const two = props.b.counts['b-x'] === 2
  return <Stack>
    <Text>{fill(['q'])['a'] ?? 'none'}</Text>
    <Text>{two ? 'yes' : 'no'}</Text>
    <Text>{String(byKey(['z']))}</Text>
  </Stack>
}`

describe('values and keys of a union-typed map (#5022)', () => {
  it('Swift: the write, the key and the pairs are the enum; the text fallback is the raw value', () => {
    const r = transform(APP, { target: 'swift' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('r["a"] = .listView')
    expect(r.code).toContain('r[k] = .plain')
    expect(r.code).toContain('var xs = ["plain"]')
    expect(r.code).toContain('xs[0] = "list-view"')
    expect(r.code).toContain('PyreonMap<String, V>(ks.map { k in (k, .listView) })')
    expect(r.code).toContain('b.counts[.bX] == 2')
    expect(r.code).toContain('?.rawValue ?? "none"')
  })
  it('Kotlin: the same', () => {
    const r = transform(APP, { target: 'kotlin' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('r["a"] = V.listView')
    expect(r.code).toContain('r[k] = V.plain')
    expect(r.code).toContain('b.counts[Mode.bX] == 2L')
    expect(r.code).toContain('?.rawValue ?: "none"')
    expect(r.code).not.toContain('V.none')
  })
  it.runIf(isSwiftUIAvailable())('type-checks against the real SDK', () => {
    const r = validateSwiftTypecheck(transform(APP, { target: 'swift' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc compiles it', () => {
    const r = validateKotlin(transform(APP, { target: 'kotlin' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
})
