// Coverage: the pairs form of `new Map(src.map((x) => [k, v]))` on both emitters, in the shapes the map suites do not
// write: an ANNOTATED map (`new Map<string, number>(…)`, typed from the annotation rather than inferred), a SET source,
// and a callback parameter named like a local of the handler (the local's type is restored after the pairs, so a
// later read of it keeps its own type). Compiled on both targets.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const SRC = `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
export function App() {
  const names = signal<string[]>(['a', 'bb'])
  const out = signal('')
  const go = () => {
    const x = 1.5
    const lengths = new Map<string, number>(names().map((x) => [x, x.length]))
    const tags = new Set<string>(names())
    const seen = new Map(tags.map((t) => [t, true]))
    out.set(String(lengths.size) + String(seen.size) + String(x * 2))
  }
  return <Stack><Text>{out()}</Text><Button onPress={go}>go</Button></Stack>
}`

describe('map pairs: annotated, from a set, and a shadowing parameter', () => {
  it('Swift', () => {
    const { code, warnings } = transform(SRC, { target: 'swift' })
    expect(warnings).toEqual([])
    // The `Map<string, number>` annotation names the dictionary's types.
    expect(code).toContain('PyreonMap<String, Int>(names.map { x in (x, x.utf16.count) })')
    expect(code).toContain('PyreonMap(tags.map { t in (t, true) })')
    // `x` is the Double local again after the pairs.
    expect(code).toContain('pyreonNumberString(x * Double(2))')
    const r = validateSwiftWithStubs(code)
    expect(r.ok, r.error).toBe(true)
  })

  it('Kotlin', () => {
    const { code, warnings } = transform(SRC, { target: 'kotlin' })
    expect(warnings).toEqual([])
    expect(code).toContain('names.associate { x -> x to x.length.toLong() }.toMutableMap()')
    const r = validateKotlin(code)
    expect(r.ok, r.error).toBe(true)
  })
})
