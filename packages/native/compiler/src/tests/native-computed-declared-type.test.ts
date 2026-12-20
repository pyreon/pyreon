// A computed's type is never silently `Any` (#5212).
//
// `computed<Item[]>(() => q.data()?.items ?? [])` emitted `private var items: Any` on Swift and `check` reported
// nothing; Xcode then failed wherever the value was used as an array. Three faces of one gap, each locked here on both
// targets through the real compiler:
//
//   1. the declared type (`computed<T>(…)`, or the arrow's return annotation) was dropped by the parser, so a body the
//      compiler cannot type (`[]`, an untyped read) fell to `Any`; it now fills the type where inference is incomplete;
//   2. `useQuery<T>`'s declared `T` never reached a read of `q.data()`, so every computed over a query was untyped;
//   3. a computed whose Swift type still contains `Any` is now NAMED, instead of passing `check`.

import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'

const swift = (s: string) => transform(s, { target: 'swift' })
const kotlin = (s: string) => transform(s, { target: 'kotlin' })
const untyped = (w: readonly string[]) => w.filter((x) => x.includes('has a type the compiler could not infer'))

const HEAD = `import { For } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import { createHttp } from '@pyreon/http'
import { useQuery } from '@pyreon/query'
import { Stack, Text } from '@pyreon/primitives'

type Item = { id: string; name: string }
type Items = { items: Item[] }

const api = createHttp({ baseUrl: 'https://api.example.com' })
const list = api.endpoint<'GET /items', (raw: unknown) => Items>('GET /items')
`

/** The issue's repro: a declared computed over a query, read as a count and iterated. */
const ISSUE = `${HEAD}
export function Computed() {
  const q = useQuery<Items>(() => list.query())
  const items = computed<Item[]>(() => q.data()?.items ?? [])
  const none = computed(() => items().length === 0)
  return (
    <Stack>
      <Text>{none() ? 'none' : 'some'}</Text>
      <For each={() => items()} by={(i) => i.id}>
        {(i) => <Text>{i.name}</Text>}
      </For>
    </Stack>
  )
}
`

const component = (decls: string, read = 'String(items().length)'): string => `${HEAD}
export function C() {
  ${decls}
  return <Stack><Text>{${read}}</Text></Stack>
}
`

describe('the issue repro lowers typed, with no warning', () => {
  it('Swift: [Item], read as .count and iterated', () => {
    const r = swift(ISSUE)
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('private var items: [Item] { (q.data?.items ?? []) }')
    expect(r.code).toContain('private var none: Bool { items.count == 0 }')
  })

  it('Kotlin: no warning, the computed keeps its body', () => {
    const r = kotlin(ISSUE)
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('derivedStateOf { (q.data.value?.items ?: listOf()) }')
  })

  it.runIf(isSwiftcAvailable())('Swift typechecks against the stubs', () => {
    const v = validateSwiftWithStubs(swift(ISSUE).code)
    expect(v.ok, v.error).toBe(true)
  })

  it.runIf(isKotlincAvailable())('Kotlin typechecks against the stubs', () => {
    const v = validateKotlin(kotlin(ISSUE).code)
    expect(v.ok, v.error).toBe(true)
  })
})

describe('the declared type fills what inference cannot (#5212 face 1)', () => {
  const GENERIC = component('const items = computed<Item[]>(() => [])')
  const ARROW = component('const items = computed((): Item[] => [])')
  const BLOCK = component('const items = computed<Item[]>(() => { const xs = []; return xs })')

  it('Swift: computed<T> and the arrow annotation both type the property', () => {
    for (const src of [GENERIC, ARROW]) {
      const r = swift(src)
      expect(r.code).toContain('private var items: [Item] { [] }')
      expect(untyped(r.warnings)).toEqual([])
    }
    expect(swift(BLOCK).code).toContain('private var items: [Item] {')
  })

  it('Kotlin: derivedStateOf is given the declared type (a bare listOf() has nothing to infer from)', () => {
    for (const src of [GENERIC, ARROW]) expect(kotlin(src).code).toContain('derivedStateOf<List<Item>> { listOf() }')
    expect(kotlin(BLOCK).code).toContain('derivedStateOf<List<Item>> {')
  })

  it('a complete inference is kept: the declaration does not retype an integer the body computes', () => {
    const src = component('const n = signal(2)\n  const twice = computed<number>(() => n() * 2)', 'String(twice())')
    expect(swift(src).code).toContain('private var twice: Int {')
    expect(kotlin(src).code).toContain('derivedStateOf { pyreonMul(n, 2L) }')
  })

  it('a module-scope computed takes its declared type too', () => {
    const src = `${HEAD}
const all = computed<Item[]>(() => [])
export function C() { return <Stack><Text>{String(all().length)}</Text></Stack> }
`
    const s = swift(src)
    expect(s.code).toMatch(/var all: \[Item\] \{ \[\] \}/)
    expect(untyped(s.warnings)).toEqual([])
    expect(kotlin(src).code).toMatch(/val all: List<Item> get\(\) = listOf\(\)/)
  })

  it.runIf(isSwiftcAvailable())('Swift typechecks', () => {
    const v = validateSwiftWithStubs(swift(GENERIC).code)
    expect(v.ok, v.error).toBe(true)
  })

  it.runIf(isKotlincAvailable())('Kotlin typechecks', () => {
    const v = validateKotlin(kotlin(GENERIC).code)
    expect(v.ok, v.error).toBe(true)
  })
})

describe('a read of useQuery<T> data is typed T | undefined (#5212 face 2)', () => {
  const NO_GENERIC = component(
    "const q = useQuery<Items>(() => list.query())\n  const items = computed(() => q.data()?.items ?? [])\n  const first = computed(() => (q.data()?.items[0]?.name ?? '').length)",
    'String(items().length + first())',
  )

  it('Swift: a computed over q.data() infers the item array', () => {
    const r = swift(NO_GENERIC)
    expect(r.code).toContain('private var items: [Item] { (q.data?.items ?? []) }')
    expect(untyped(r.warnings)).toEqual([])
  })

  it('Kotlin: a string read through q.data() takes the String.length lowering', () => {
    expect(kotlin(NO_GENERIC).code).toContain('.length.toLong()')
  })
})

describe('a computed Swift cannot type is named (#5212 face 3)', () => {
  const EMPTY = component('const items = computed(() => [])')

  it('Swift: warns, naming the computed and the fix', () => {
    const r = swift(EMPTY)
    expect(r.code).toContain('private var items: Any { [] }')
    const w = untyped(r.warnings)
    expect(w).toHaveLength(1)
    expect(w[0]).toContain('The computed `items`')
    expect(w[0]).toContain('typed `Any`')
    expect(w[0]).toContain('computed<T>(() => …)')
  })

  it('Kotlin: no warning (derivedStateOf infers its own type)', () => {
    expect(untyped(kotlin(EMPTY).warnings)).toEqual([])
  })
})
