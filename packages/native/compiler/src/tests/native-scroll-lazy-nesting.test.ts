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
// author's intent is preserved. Other children beside the `<For>` become items
// of that LazyColumn (#5919, `native-scroll-one-list.test.ts`), and a `<For>`
// deeper in the content stops the build.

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

  // A `<For>` one container down nests its LazyColumn under the
  // `verticalScroll` and throws the identical measure-time exception — depth
  // is not something Compose consults. native-tasks' stats page (#3294) put a
  // `<For>` inside a `<Stack>` inside a `<Scroll>` and crashed the Android
  // emulator with no compile-time diagnostic. It was a warning until #5919,
  // and a build that ends well with a screen that crashes is no help.
  describe('a nested lazy list stops the build, however deep', () => {
    const CRASH = 'measured with an infinity maximum height'

    it('a <For> inside a <Stack> inside the <Scroll> — the #3294 shape — is REFUSED', () => {
      const NESTED = LIST.replace(
        '<Scroll>\n        <For',
        '<Scroll><Stack><Text>Header</Text>\n        <For',
      ).replace('</For>\n      </Scroll>', '</For></Stack>\n      </Scroll>')
      expect(NESTED).toContain('<Scroll><Stack>') // the replace actually fired
      expect(() => kotlin(NESTED)).toThrow('A <For> (a LazyColumn) is rendered inside a <Scroll> that keeps its Column(Modifier.verticalScroll())')
      expect(() => kotlin(NESTED)).toThrow(CRASH)
      expect(swift(NESTED).warnings).toEqual([])
    })

    it('two containers deep is refused too — depth is not a boundary', () => {
      const DEEP = LIST.replace(
        '<Scroll>\n        <For',
        '<Scroll><Stack><Stack>\n        <For',
      ).replace('</For>\n      </Scroll>', '</For></Stack></Stack>\n      </Scroll>')
      expect(DEEP).toContain('<Stack><Stack>')
      expect(() => kotlin(DEEP)).toThrow(CRASH)
    })

    it('a nested lazy-only <Scroll> is TRANSPARENT — it unwraps, so its LazyColumn lands under the OUTER scroller', () => {
      // <Scroll><Stack><Scroll><For/></Scroll></Stack></Scroll>. My first cut
      // called the inner Scroll a boundary and asserted NO warning here. That
      // was the bug: the inner pair is a bare LazyColumn with no wrapper, so it
      // sits directly under the outer verticalScroll and crashes.
      const INNER_LAZY = LIST.replace(
        '<Scroll>\n        <For',
        '<Scroll><Stack><Scroll>\n        <For',
      ).replace('</For>\n      </Scroll>', '</For></Scroll></Stack>\n      </Scroll>')
      expect(INNER_LAZY).toContain('<Stack><Scroll>')
      expect(() => kotlin(INNER_LAZY)).toThrow(CRASH)
    })

    it('a nested <Scroll> with a header and a list is that list, under the OUTER scroller', () => {
      const INNER_MIXED = LIST.replace(
        '<Scroll>\n        <For',
        '<Scroll><Stack><Scroll><Text>H</Text>\n        <For',
      ).replace('</For>\n      </Scroll>', '</For></Scroll></Stack>\n      </Scroll>')
      expect(INNER_MIXED).toContain('<Scroll><Text>H</Text>')
      expect(() => kotlin(INNER_MIXED)).toThrow(CRASH)
    })

    it('CONTROL: a nested <Stack> with NO <For> anywhere stays silent', () => {
      // A refusal of any nesting at all would be worse than the gap it
      // closes — every padded page has a Stack under its Scroll.
      const PLAIN = LIST.replace(
        '<For each={rows} by={(r) => r.id}>{(r) => <Text>{r.label}</Text>}</For>',
        '<Stack><Text>one</Text><Text>two</Text></Stack>',
      )
      expect(PLAIN).not.toContain('<For')
      expect(kotlin(PLAIN).warnings).toEqual([])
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
