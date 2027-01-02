// Branch matrices for the Swift TYPE layer and the two places a TypeIR's
// shape decides an emit rather than only an annotation:
//
//   * `swiftUnionType` — Swift has no structural union, so the only unions
//     that survive are `T | null | undefined` (Optional<T>). The FUNCTION
//     branch is the one that bites: a bare `() -> Void?` is a function
//     RETURNING an optional, not an optional function, so it must be
//     parenthesized. Everything else degrades to `Any` / `Any?`.
//   * `isAppStorageNativeType` — `@AppStorage` accepts only
//     String/Int/Double/Bool and RawRepresentable; anything else must route
//     through `@PyreonAppStorage`'s Codable/JSON bridge or swiftc rejects the
//     property wrapper outright.
//   * `emitSwiftDynamicValue` — a `safeParse` argument is a RUNTIME map, so
//     an object literal must become `[String: Any]` rather than the
//     synthesized struct every other literal position gets.

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const swift = (src: string) => transform(src, { target: 'swift' }).code

describe('swiftUnionType — Optional<T> is the only union Swift can express', () => {
  it('a FUNCTION branch is parenthesized before the `?`; a plain branch is not', () => {
    const out = swift(`import { Stack, Text } from '@pyreon/primitives'
export function App(props: { onTap?: () => void; label?: string }) {
  return (<Stack><Text>{props.label ?? ''}</Text></Stack>)
}`)
    // `() -> Void?` would be a function RETURNING Void? — a different type.
    expect(out).toContain('var onTap: (() -> Void)? = nil')
    expect(out).toContain('var label: String? = nil')
  })

  it('an OPTIONAL anonymous-object branch still synthesizes a NAMED struct', () => {
    const out = swift(`import { Stack, Text } from '@pyreon/primitives'
export function App(props: { conf?: { a: number } }) {
  return (<Stack><Text>{String(props.conf?.a ?? 0)}</Text></Stack>)
}`)
    expect(out).toContain('struct AppConf: Codable')
    expect(out).toContain('var conf: AppConf? = nil')
  })

  it('a MIXED union degrades to `Any`; an all-nullish union to `Never?`', () => {
    const out = swift(`import { Stack, Text } from '@pyreon/primitives'
export function App(props: { nn?: null; mix: string | number }) {
  return (<Stack><Text>{String(props.mix)}</Text></Stack>)
}`)
    // two non-nullish branches → structurally inexpressible
    expect(out).toContain('let mix: Any')
    expect(out).not.toContain('mix: String?')
    // ZERO non-nullish branches → an optional that can only be nil (#5253)
    expect(out).toContain('var nn: Never? = nil')
  })
})

describe('useStorage — @AppStorage vs the @PyreonAppStorage bridge', () => {
  const STORE = `import { Stack, Text } from '@pyreon/primitives'
import { useStorage } from '@pyreon/storage'
type Todo = { id: number; title: string }
type Side = 'left' | 'right'
export function App() {
  const a = useStorage<string>('k1', 'x')
  const b = useStorage<number>('k2', 1)
  const c = useStorage<boolean>('k3', false)
  const d = useStorage<Side>('k4', 'left')
  const e = useStorage<string | null>('k5', null)
  const g = useStorage<Side | null>('k8', null)
  const f = useStorage<Todo[]>('k6', [])
  const h = useStorage<Todo | null>('k9', null)
  const i = useStorage<string | number>('k10', 'z')
  return (<Stack><Text>{() => \`\${a()}\${b()}\${c()}\${d()}\${e()}\${g()}\${f().length}\${h()}\${i()}\`}</Text></Stack>)
}`

  it('the SCALARS and a string-union ENUM take the direct @AppStorage slot', () => {
    const out = swift(STORE)
    expect(out).toContain('@AppStorage("k1") private var a: String')
    expect(out).toContain('@AppStorage("k2") private var b: Int')
    expect(out).toContain('@AppStorage("k3") private var c: Bool')
    // a string-literal union lowers to `enum Side: String` — RawRepresentable,
    // so @AppStorage accepts it directly
    expect(out).toContain('enum Side: String')
    expect(out).toContain('@AppStorage("k4") private var d: Side')
  })

  it('`T | null` is native iff T is — the optional arm recurses', () => {
    const out = swift(STORE)
    // SwiftUI's `@AppStorage` takes no default for an optional, so these have the library's wrapper for them
    expect(out).toContain('@PyreonNullableStorage("k5") private var e: String? = nil')
    expect(out).toContain('@PyreonNullableStorage("k8") private var g: Side? = nil')
    // an optional STRUCT is not native, so the bridge takes it
    expect(out).toContain('@PyreonAppStorage("k9") private var h: Todo?')
  })

  it('an ARRAY, a user STRUCT and a MIXED union all route through the bridge', () => {
    const out = swift(STORE)
    expect(out).toContain('@PyreonAppStorage("k6") private var f: [Todo]')
    expect(out).toContain('@PyreonAppStorage("k10") private var i:')
    // and none of those may reach the raw wrapper — swiftc rejects it
    expect(out).not.toContain('@AppStorage("k6")')
    expect(out).not.toContain('@AppStorage("k9")')
    expect(out).not.toContain('@AppStorage("k10")')
  })

  it('a string TS `enum` is the same native String enum as the union', () => {
    // It used to emit nothing (and warn); it now desugars to the string-literal union above (ts-enum-desugar.ts).
    const r = transform(
      `import { Stack, Text } from '@pyreon/primitives'
enum Side { Left = 'left' }
export function App() {
  return (<Stack><Text>{Side.Left}</Text></Stack>)
}`,
      { target: 'swift' },
    )
    expect(r.code).toContain('enum Side: String')
    expect(r.warnings.some((w) => w.includes('enum Side'))).toBe(false)
  })
})

describe('emitSwiftDynamicValue — a safeParse argument is a runtime map, not a struct', () => {
  const V = `import { Text } from '@pyreon/primitives'
import { computed, signal } from '@pyreon/reactivity'
import { s } from '@pyreon/validate'
`

  it('object and array literals recurse; the EMPTY forms get their typed empties', () => {
    const out = swift(
      V + `export function App() {
  const a = computed(() => s.object({ n: s.number() }).safeParse({ n: 1, nested: { p: 'q' }, arr: [1, { z: 2 }], empty: {}, ea: [] }).ok)
  return (<Text>{String(a())}</Text>)
}`,
    )
    expect(out).toContain(
      '["n": 1, "nested": ["p": "q"] as [String: Any], "arr": [1, ["z": 2] as [String: Any]], "empty": [String: Any](), "ea": [Any]()] as [String: Any]',
    )
    // never the synthesized-struct form every other literal position gets
    expect(out).not.toContain('.parse(__Obj')
  })

  it('an object literal WITH A SPREAD, and a non-literal argument, fall to the ordinary expr emit', () => {
    const out = swift(
      V + `export function App() {
  const base = signal<{ n: number }>({ n: 2 })
  const b = computed(() => s.object({ n: s.number() }).safeParse({ ...base(), n: 3 }).ok)
  const c = computed(() => s.object({ n: s.number() }).safeParse(base()).ok)
  return (<Text>{\`\${b()}\${c()}\`}</Text>)
}`,
    )
    // a spread cannot be flattened into a dictionary literal here — the
    // non-literal argument goes through `pyreonSchemaInput`, converting it
    // through its own Codable encoding (see native-validate-typed-safeparse);
    // a spread is merged by `pyreonSchemaSpread` (see native-schema-null-presence).
    // The spread keeps its source: its parts merged in source order, `base` as a typed value by its own type's
    // nil rules (none: `{ n: number }` holds no nil), then the written field run, so the override `n: 3` wins as
    // on the web. Not a struct copy of `base` (whose declared types would decide an override's nil), and not the
    // one-field tuple `(n: 3)` it once dropped to.
    expect(out).toContain('.parse(pyreonSchemaSpread([pyreonSchemaValue(base), ["n": 3] as [String: Any]]))')
    expect(out).not.toContain('{ var c = base')
    // an identifier is a typed value too, so it goes through the same helper.
    expect(out).toContain('.parse(pyreonSchemaInput(base))')
  })
})
