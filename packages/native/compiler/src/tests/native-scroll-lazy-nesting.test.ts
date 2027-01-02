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
// deeper in the content lays its rows out where it is.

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
  // emulator with no compile-time diagnostic. Since #5919 such a `<For>` is no
  // LazyColumn: its rows are laid out where it is, as on the web and iOS.
  describe('a nested list is no lazy list, however deep', () => {
    const ROWS = /for \(r in rows\) \{\n\s+key\(r\.id\) \{\n\s+Text\(text = .*r\.label/
    const deeper = (open: string, close: string): string => {
      const src = LIST.replace('<Scroll>\n        <For', `<Scroll>${open}\n        <For`).replace('</For>\n      </Scroll>', `</For>${close}\n      </Scroll>`)
      expect(src).toContain(`<Scroll>${open}`) // the replace actually fired

      return src
    }

    it.each([
      ['a <For> inside a <Stack> inside the <Scroll> — the #3294 shape', '<Stack><Text>Header</Text>', '</Stack>'],
      ['two containers deep', '<Stack><Stack>', '</Stack></Stack>'],
    ])('%s', (_label, open, close) => {
      const { code, warnings } = kotlin(deeper(open, close))
      expect(code).toMatch(ROWS)
      expect(code).not.toContain('LazyColumn')
      expect(warnings).toEqual([expect.stringContaining('builds all its rows at once on Android')])
      expect(swift(deeper(open, close)).warnings).toEqual([])
    })

    it.each([
      ['alone in it', '<Stack><Scroll>', '</Scroll></Stack>'],
      ['beside a header', '<Stack><Scroll><Text>H</Text>', '</Scroll></Stack>'],
      ['in a <Stack> in it', '<Stack><Scroll><Stack>', '</Stack></Scroll></Stack>'],
    ])('a <Scroll> in a <Scroll> has the warning of every other one too, with a <For> %s', (_label, open, close) => {
      // The screen still ends the app, and the list is not why: a warning about the <Scroll>, and one about the rows.
      const { code, warnings } = kotlin(deeper(open, close))
      expect(code).toMatch(ROWS)
      expect(code).not.toContain('LazyColumn')
      const plain = deeper(open, close).replace(/<For[^]*<\/For>/, '<Text>one</Text><Text>two</Text>')
      expect(plain).not.toContain('<For')
      expect(kotlin(plain).warnings).toEqual([expect.stringMatching(/^A vertical <Scroll> is rendered inside a <Scroll> that keeps .* throws an IllegalStateException/)])
      expect(warnings).toEqual([...kotlin(plain).warnings, expect.stringContaining('builds all its rows at once on Android')])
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
