// A computed's type is never silently `Any` (#5212).
//
// `computed<Item[]>(() => q.data()?.items ?? [])` emitted `private var items: Any` on Swift and `check` reported
// nothing; Xcode then failed wherever the value was used as an array. Three faces of one gap, each locked here on both
// targets through the real compiler:
//
//   1. the declared type (`computed<T>(…)`, or the arrow's return annotation) was dropped by the parser, so a body the
//      compiler cannot type (`[]`) fell to `Any`; it now fills the type where inference has nothing, and only where the
//      value takes its type from context (a literal, a nil): a plugin's read such as `flow.nodes()` has a native type
//      of its own, which the declaration must not contradict;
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

// The review of #5212's fix: a declaration overrode a value the compiler could not type but that HAS a native type, and
// the build failed with no warning. `flow.nodes()` is natively a `[PyreonFlowNode<…>]`, never an `[N]` or a
// `[FlowNode]` (a web-only name), so the declaration is not used there; and `.length` is a number whatever its receiver.
describe('a declaration never retypes a value that has a native type of its own', () => {
  const FLOW = `import { computed } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
import { createFlow } from '@pyreon/flow'
import type { FlowNode } from '@pyreon/flow'

type N = { id: string }
`
  const flowComponent = (decl: string, read: string): string => `${FLOW}
export function P() {
  const flow = createFlow({ nodes: [{ id: 'a', position: { x: 0, y: 0 }, data: { label: 'A' } }], edges: [] })
  ${decl}
  return <Stack><Text>{${read}}</Text></Stack>
}
`
  const LOCAL_TYPE = flowComponent('const xs = computed<N[]>(() => flow.nodes())', 'xs()')
  const WEB_TYPE = flowComponent('const xs = computed<FlowNode[]>(() => flow.nodes())', 'xs()')
  const LENGTH = flowComponent('const c = computed(() => flow.nodes().length)', 'String(c() + 1)')
  const KOTLIN_COUNT = flowComponent('const xs = computed<N[]>(() => flow.nodes())', 'String(xs().length)')

  for (const [label, src, type] of [['computed<N[]>', LOCAL_TYPE, 'N'], ['computed<FlowNode[]>', WEB_TYPE, 'FlowNode']] as const) {
    it(`${label}: the declaration is not emitted on either target, and the warning does not send the author to declare it`, () => {
      const s = swift(src)
      expect(s.code).not.toContain(`[${type}]`)
      const w = untyped(s.warnings)
      expect(w).toHaveLength(1)
      expect(w[0]).toContain('Its declared type is not used')
      expect(w[0]).not.toContain('computed<T>(() => …)')
      expect(kotlin(src).code).not.toContain(`derivedStateOf<List<${type}>>`)
    })

    it.runIf(isSwiftcAvailable())(`${label}: Swift typechecks`, () => {
      const v = validateSwiftWithStubs(swift(src).code)
      expect(v.ok, v.error).toBe(true)
    })

    it.runIf(isKotlincAvailable())(`${label}: Kotlin typechecks`, () => {
      const v = validateKotlin(kotlin(src).code)
      expect(v.ok, v.error).toBe(true)
    })
  }

  it.runIf(isKotlincAvailable())('Kotlin: computed<N[]> over flow.nodes() read as a count typechecks', () => {
    const v = validateKotlin(kotlin(KOTLIN_COUNT).code)
    expect(v.ok, v.error).toBe(true)
  })

  it('.length of a value the compiler cannot type is a number: no warning, an Int on Swift', () => {
    const s = swift(LENGTH)
    expect(s.code).toMatch(/var c: Int \{/)
    expect(untyped(s.warnings)).toEqual([])
  })

  it.runIf(isSwiftcAvailable())('.length of a plugin read: Swift typechecks as arithmetic', () => {
    const v = validateSwiftWithStubs(swift(LENGTH).code)
    expect(v.ok, v.error).toBe(true)
  })

  it.runIf(isKotlincAvailable())('.length of a plugin read: Kotlin typechecks as arithmetic', () => {
    const v = validateKotlin(kotlin(LENGTH).code)
    expect(v.ok, v.error).toBe(true)
  })

  it('an undeclared computed over a plugin read is told a declaration would not help', () => {
    const w = untyped(swift(flowComponent('const xs = computed(() => flow.nodes())', 'xs()')).warnings)
    expect(w).toHaveLength(1)
    expect(w[0]).toContain('A declared type would not change that')
    expect(w[0]).not.toContain('computed<T>(() => …)')
  })
})
