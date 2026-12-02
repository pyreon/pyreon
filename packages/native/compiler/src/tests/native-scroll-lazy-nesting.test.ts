// `<Scroll><For/></Scroll>` — the canonical list idiom — CRASHED on Android.
//
// `<For>` lowers to a Compose `LazyColumn`, which is itself a vertical
// scroller. Nesting one inside `Column(Modifier.verticalScroll())` — what
// `<Scroll>` emitted — is explicitly forbidden, and Compose does not reject it
// at COMPILE time. It throws at MEASURE time, taking the activity down:
//
//   IllegalStateException: Vertically scrollable component was measured with an
//   infinity maximum height constraints … nesting layouts like LazyColumn and
//   Column(Modifier.verticalScroll())
//
// SwiftUI has no equivalent rule — `ScrollView { LazyVStack { … } }` is the
// idiomatic pair — so the SAME shared source rendered fine on iOS and crashed
// on Android. Found by running the finance example on a real emulator; a
// measure-time constraint is invisible to compile-only validation, which is
// why this needed a device gate to surface.
//
// FIX: when a vertical `<Scroll>` wraps a single `<For>` and carries no layout
// of its own, the LazyColumn replaces the wrapper — it already scrolls, so the
// author's intent is preserved.

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'
import { isKotlincAvailable, validateKotlin } from '../validate'

const kotlin = (src: string) => transform(src, { target: 'kotlin' })
const swift = (src: string) => transform(src, { target: 'swift' })

const LIST = `import { signal } from '@pyreon/reactivity'
import { For } from '@pyreon/core'
import { Scroll, Stack, Text } from '@pyreon/primitives'
type Row = { id: number; label: string }
export function C() {
  const rows = signal<Row[]>([{ id: 1, label: 'a' }])
  return (
    <Stack>
      <Scroll>
        <For each={rows} by={(r) => r.id}>{(r) => <Text>{r.label}</Text>}</For>
      </Scroll>
    </Stack>
  )
}`

describe('<Scroll> wrapping a lazy list (Kotlin)', () => {
  it('does NOT nest a LazyColumn inside a verticalScroll Column', () => {
    const out = kotlin(LIST).code
    expect(out).toContain('LazyColumn {')
    // The regression: a scrolling wrapper around the lazy list.
    expect(out).not.toContain('verticalScroll(rememberScrollState())')
  })

  it('emits ZERO warnings — the unwrap is silent, not a diagnostic', () => {
    expect(kotlin(LIST).warnings ?? []).toEqual([])
  })

  it('KEEPS the declared layout — but NOT the scroll modifier — when the <Scroll> carries its own layout', () => {
    // The protected invariant is unchanged: unwrapping must not drop the
    // author's padding/testTag. But the ORIGINAL assertion (keep
    // `verticalScroll` alongside the layout) encoded the crash itself —
    // Column(Modifier.verticalScroll()) { LazyColumn } throws the same
    // measure-time IllegalStateException regardless of a testTag, which was
    // reproduced on a real emulator with exactly this shape (the 10k-row
    // BigListPage carried data-testid="biglist-scroll" and took the activity
    // down). The corrected emit keeps the wrapper Column WITH the declared
    // layout and WITHOUT the scroll modifier: the LazyColumn already
    // scrolls, and `verticalScroll` was never something the author declared.
    const WITH_LAYOUT = LIST.replace('<Scroll>', '<Scroll data-testid="list-scroll">')
    const out = kotlin(WITH_LAYOUT).code
    expect(out).toContain('Column(modifier = Modifier.testTag("list-scroll"))')
    expect(out).toContain('LazyColumn {')
    expect(out).not.toContain('verticalScroll')
  })

  it('KEEPS the wrapper for a MIXED child list (a header plus the list)', () => {
    // With more than the lazy child, the outer scroller is doing real work.
    const MIXED = LIST.replace(
      '<Scroll>',
      '<Scroll><Text>Header</Text>',
    )
    expect(kotlin(MIXED).code).toContain('verticalScroll(rememberScrollState())')
  })

  // The warning for the MIXED shape checked only DIRECT children. A `<For>`
  // one container down nests the identical LazyColumn under the identical
  // `verticalScroll` and throws the identical measure-time exception — depth
  // is not something Compose consults. native-tasks' stats page (#3294) put a
  // `<For>` inside a `<Stack>` inside a `<Scroll>` and crashed the Android
  // emulator with no compile-time diagnostic; the author's own workaround
  // comment named this exact gap. The warning now recurses.
  describe('the nested-lazy warning walks the WHOLE subtree', () => {
    const WARN = 'measured with an infinity maximum height'
    const warnings = (src: string) => (kotlin(src).warnings ?? []).join('\n')

    it('a <For> inside a <Stack> inside the <Scroll> — the #3294 shape — WARNS', () => {
      const NESTED = LIST.replace(
        '<Scroll>\n        <For',
        '<Scroll><Stack><Text>Header</Text>\n        <For',
      ).replace('</For>\n      </Scroll>', '</For></Stack>\n      </Scroll>')
      expect(NESTED).toContain('<Scroll><Stack>') // the replace actually fired
      expect(warnings(NESTED)).toContain(WARN)
      expect(warnings(NESTED)).toContain('A <For> (a LazyColumn) is rendered inside a <Scroll> that keeps its Column(Modifier.verticalScroll())')
    })

    it('two containers deep still warns — depth is not a boundary', () => {
      const DEEP = LIST.replace(
        '<Scroll>\n        <For',
        '<Scroll><Stack><Stack>\n        <For',
      ).replace('</For>\n      </Scroll>', '</For></Stack></Stack>\n      </Scroll>')
      expect(DEEP).toContain('<Stack><Stack>')
      expect(warnings(DEEP)).toContain(WARN)
    })

    it('a nested lazy-only <Scroll> is TRANSPARENT — it unwraps, so its LazyColumn lands under the OUTER scroller', () => {
      // <Scroll><Stack><Scroll><For/></Scroll></Stack></Scroll>. My first cut
      // called the inner Scroll a boundary and asserted NO warning here. That
      // was the bug: the lazyOnly fast path emits the inner pair as a bare
      // LazyColumn with no wrapper, so it sits directly under the outer
      // verticalScroll and crashes exactly as a direct child would. Confirmed
      // against the emit, not the source.
      const INNER_LAZY = LIST.replace(
        '<Scroll>\n        <For',
        '<Scroll><Stack><Scroll>\n        <For',
      ).replace('</For>\n      </Scroll>', '</For></Scroll></Stack>\n      </Scroll>')
      expect(INNER_LAZY).toContain('<Stack><Scroll>')
      expect(kotlin(INNER_LAZY).code).not.toMatch(/verticalScroll[\s\S]*verticalScroll/) // inner emits NO wrapper
      expect(warnings(INNER_LAZY)).toContain(WARN)
    })

    it('a nested MIXED <Scroll> is a real boundary — it keeps its own modifier and reports its own hazard once', () => {
      // <Scroll><Stack><Scroll><Text/><For/></Scroll></Stack></Scroll>: the
      // inner Scroll keeps verticalScroll (mixed children), so the nested
      // LazyColumn is ITS hazard. The outer walk must not descend into it, or
      // one crash gets two warnings.
      const INNER_MIXED = LIST.replace(
        '<Scroll>\n        <For',
        '<Scroll><Stack><Scroll><Text>H</Text>\n        <For',
      ).replace('</For>\n      </Scroll>', '</For></Scroll></Stack>\n      </Scroll>')
      expect(INNER_MIXED).toContain('<Scroll><Text>H</Text>')
      const ws = (kotlin(INNER_MIXED).warnings ?? []).filter((w) => w.includes(WARN))
      // Two hazards, each named once: the inner Scroll's own LazyColumn, and the inner verticalScroll itself inside
      // the outer one — a same-axis scroller measured unbounded, the same crash (#4970; the counter example bounds its
      // nested <Scroll> with a fixed height for exactly this reason).
      expect(ws.map((w) => w.slice(0, 22)).sort()).toEqual(['A <For> (a LazyColumn)', 'A vertical <Scroll> is'])
    })

    it('CONTROL: a nested <Stack> with NO <For> anywhere stays silent', () => {
      // A warning that fires on any nesting at all would be worse than the
      // gap it closes — every padded page has a Stack under its Scroll.
      const PLAIN = LIST.replace(
        '<For each={rows} by={(r) => r.id}>{(r) => <Text>{r.label}</Text>}</For>',
        '<Stack><Text>one</Text><Text>two</Text></Stack>',
      )
      expect(PLAIN).not.toContain('<For')
      expect(warnings(PLAIN)).not.toContain(WARN)
    })

    it('the DIRECT-child MIXED shape still warns (the original contract holds)', () => {
      const MIXED = LIST.replace('<Scroll>', '<Scroll><Text>Header</Text>')
      expect(warnings(MIXED)).toContain(WARN)
    })

    it.skipIf(!isKotlincAvailable())('the nested shape still emits COMPILABLE Kotlin — the warning is advisory, not a bail', () => {
      // The author keeps their tree; the diagnostic just stops being silent.
      const NESTED = LIST.replace(
        '<Scroll>\n        <For',
        '<Scroll><Stack><Text>Header</Text>\n        <For',
      ).replace('</For>\n      </Scroll>', '</For></Stack>\n      </Scroll>')
      const res = validateKotlin(kotlin(NESTED).code)
      expect(res.ok, res.error ?? '').toBe(true)
    })
  })

  it('KEEPS the wrapper on a HORIZONTAL scroll (a different axis, no conflict)', () => {
    // LazyColumn scrolls vertically; a horizontalScroll Row around it is a
    // legitimate two-axis arrangement, not the forbidden nesting.
    const HORIZ = LIST.replace('<Scroll>', '<Scroll axis="horizontal">')
    expect(kotlin(HORIZ).code).toContain('horizontalScroll(rememberScrollState())')
  })

  it('SWIFT is unchanged — ScrollView + LazyVStack is the idiomatic pair there', () => {
    const out = swift(LIST).code
    expect(out).toContain('ScrollView')
    expect(out).toContain('LazyVStack')
  })

  it.skipIf(!isKotlincAvailable())('the emitted Kotlin compiles', () => {
    const res = validateKotlin(kotlin(LIST).code)
    expect(res.ok, res.error ?? '').toBe(true)
  })
})
