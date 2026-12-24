// A block-bodied accessor (#4950: lifted into a component computed, or named where it cannot be) whose result lands in
// an enum-typed position (#4972: every enum-typed position goes through one funnel per emitter, `swiftIntoEnum` /
// `kotlinIntoEnum`). The two features meet in the lifted computed's body and at a user component's enum-typed prop;
// both must hold at once, on both targets.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const HEAD = `import { Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
type Mode = 'grid' | 'list-view'
function tag(m: Mode): string { return m === 'grid' ? 'G' : 'L' }
function Badge(props: { mode: Mode }) { return <Text>{tag(props.mode)}</Text> }
`

const LIFTED = `${HEAD}
export function Screen(props: { s: string }) {
  const mode = signal<Mode>('grid')
  return (
    <Stack>
      <Show when={() => { const m = mode(); return m === 'list-view' }}>
        <Text>list</Text>
      </Show>
      <Text>{() => { const m = mode(); return tag(m === 'grid' ? 'list-view' : m) }}</Text>
      <Text>{() => { const s = props.s; return tag(s as Mode) }}</Text>
      <Badge mode={mode()} />
    </Stack>
  )
}
`

const BLOCK_ON_ENUM_PROP = `${HEAD}
export function Screen() {
  const mode = signal<Mode>('grid')
  return <Badge mode={() => { const m = mode(); return m }} />
}
`

describe('a block-bodied accessor whose result lands in an enum-typed position', () => {
  const swift = transform(LIFTED, { target: 'swift' })
  const kotlin = transform(LIFTED, { target: 'kotlin' })

  it('is lifted into a computed, and the enum values inside it go through the enum funnel', () => {
    expect(swift.code).toContain('__pyAccessor0')
    expect(swift.code).toContain('__pyAccessor2')
    expect(kotlin.code).toContain('__pyAccessor0')
    expect(kotlin.code).toContain('__pyAccessor2')
    for (const code of [swift.code, kotlin.code]) {
      expect(code).not.toContain('("")')
      expect(code).not.toContain('"\\("")"')
    }
    // The String read from a prop reaches `tag`'s enum parameter through the raw-value lookup.
    // `tag` is a SwiftUI View member, so a component calls the helper through its file-scope alias.
    expect(swift.code).toContain('return __pyreonFn_tag((Mode(rawValue: s) ?? Mode.grid))')
    expect(swift.code).toContain('return __pyreonFn_tag(m == .grid ? .listView : m)')
    expect(kotlin.code).toContain('Mode.entries.firstOrNull { it.rawValue == pyreonRaw } ?: Mode.grid')
    expect(kotlin.code).toContain('tag(if (m == Mode.grid) Mode.listView else m)')
    // The lifted block reads a prop, so on Android it is keyed on it (#4960's `computedRemember`).
    expect(kotlin.code).toContain('val __pyAccessor2 by remember(s) { derivedStateOf {')
    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
  })

  it('the emitted Swift type-checks', () => {
    const r = validateSwiftWithStubs(swift.code)
    expect(r.ok ? [] : [r.error]).toEqual([])
  })

  it('the emitted Kotlin compiles', async () => {
    const r = await validateKotlin(kotlin.code)
    expect(r.ok ? [] : [r.error]).toEqual([])
  })

  it('a block arrow on an enum-typed user prop is named by its shape, once, on both targets', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(BLOCK_ON_ENUM_PROP, { target })
      const shape = r.warnings.filter((w) => w.includes('<Badge mode>: a block-bodied arrow'))
      expect(shape).toHaveLength(1)
      expect(r.warnings.filter((w) => w.includes('multi-statement callback'))).toEqual([])
    }
  })
})
