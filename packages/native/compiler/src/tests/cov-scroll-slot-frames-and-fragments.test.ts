// Coverage + regression, emit-kotlin.ts / emit-swift.ts:
//
// 1. A JSX FRAGMENT as a child (`<Stack><><A/><B/></></Stack>`) was not recognised as a view: both targets
//    stringified it (`Text(verbatim: "\(pyreonOptionalText(Group { … }, ""))")`, `Text(text = "${…Column { … }…}")`),
//    which compiles on neither, with a misleading "use <For>" warning. It is now transparent, as on the web: SwiftUI's
//    `Group`, and on Compose its children in the parent's place (a `Column` would stack them inside a row), also as a
//    BRANCH of a ternary child (`if (c) { A; B } else { C }`). Both targets compiled: a validator with its toolchain
//    missing skips, except under PYREON_REQUIRE_NATIVE_VALIDATE=1 (the CI job), where it fails.
// 2. The nested-scroller frames of a slot a component renders in TWO places (#4985, `mergeSlotFrames`): a scroller
//    frame in either place wins, whichever comes first; it is bounded only when both places bound it. A local view
//    function rendering the slot is followed (`walkScrollCall`). A list in such a slot lays its rows out where it is.
//    A list passed into a component this file cannot see (a package's) inside a <Scroll> stops the build (#5919).
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

describe('a fragment child is views, not text', () => {
  const SRC = `import { signal } from '@pyreon/reactivity'
import { Inline, Stack, Text } from '@pyreon/primitives'
export function App() {
  const on = signal(true)
  return (
    <Stack>
      <Text>Header</Text>
      <>
        <Text>a</Text>
        <Text>b</Text>
      </>
      <Inline>
        <Text>c</Text>
        <><Text>d</Text><Text>e</Text></>
      </Inline>
      <Inline>
        {on() ? <><Text>f</Text><Text>g</Text></> : <Text>h</Text>}
      </Inline>
    </Stack>
  )
}`

  it('Swift: a Group in the view builder, no stringification and no warning, and it compiles', () => {
    const { code, warnings } = transform(SRC, { target: 'swift' })
    expect(code).not.toContain('pyreonOptionalText')
    expect(code).toMatch(/Text\("Header"\)\n\s+Group \{\n\s+Text\("a"\)\n\s+Text\("b"\)\n\s+\}/)
    expect(warnings).toEqual([])
    const r = validateSwiftWithStubs(code)
    expect(r.ok, r.error).toBe(true)
  })

  it('Kotlin: the children in the parent`s place (inside a row, and as a ternary branch), and it compiles', () => {
    const { code, warnings } = transform(SRC, { target: 'kotlin' })
    expect(code).not.toContain('pyreonOptionalText')
    expect(code).toMatch(/Text\(text = "Header"\)\n(\s+)Text\(text = "a"\)\n\1Text\(text = "b"\)/)
    expect(code).toMatch(/Text\(text = "c"\)\n(\s+)Text\(text = "d"\)\n\1Text\(text = "e"\)/)
    // A fragment BRANCH: its children in the row, not a `Column` that would stack them.
    expect(code).toMatch(/Row \{\n(\s+)if \(on\) \{\n\s+Text\(text = "f"\)\n\s+Text\(text = "g"\)\n\1\} else \{\n\s+Text\(text = "h"\)\n\1\}/)
    expect(code).not.toContain('Column {\n      Text(text = "f")')
    expect(warnings).toEqual([])
    const r = validateKotlin(code)
    expect(r.ok, r.error).toBe(true)
  })
})

const HEADER = `import { For } from '@pyreon/core'
import { Scroll, Stack, Text } from '@pyreon/primitives'
import type { VNodeChild } from '@pyreon/core'
type Row = { id: string }
const rows: Row[] = [{ id: 'a' }]
`

const FOR = `<For each={rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>`

const kotlin = (src: string): { code: string; warnings: string[] } => transform(HEADER + src, { target: 'kotlin', filename: 'S.tsx' })

/** Why the build stops, or nothing. */
const refusal = (src: string): string => {
  try {
    expect(kotlin(src).warnings).toEqual([])
    return ''
  } catch (cause) {
    expect((cause as Error).message).toContain('infinity maximum height')
    return (cause as Error).message
  }
}

/** `FOR` in `src` lays its rows out where it is and says so, or is a list of its own. */
const expectRows = (src: string, inPlace: boolean): void => {
  const { code, warnings } = kotlin(src)
  expect(warnings).toEqual(inPlace ? [expect.stringContaining('builds all its rows at once on Android')] : [])
  expect(code.includes('LazyColumn {')).toBe(!inPlace)
  expect(code.includes('for (r in rows) {')).toBe(inPlace)
}

describe('a slot rendered in two places: the frames merge', () => {
  it.each([
    ['in a <Scroll>, then plain', '<Stack><Scroll><Text>h</Text>{props.children}</Scroll><Stack>{props.children}</Stack></Stack>', true],
    ['plain, then in a <Scroll>', '<Stack><Stack>{props.children}</Stack><Scroll><Text>h</Text>{props.children}</Scroll></Stack>', true],
    ['bounded in both places', '<Scroll><Text>h</Text><Stack style={{ height: 100 }}>{props.children}</Stack><Stack style={{ maxHeight: 50 }}>{props.children}</Stack></Scroll>', false],
    ['bounded in only one place', '<Scroll><Text>h</Text><Stack style={{ height: 100 }}>{props.children}</Stack><Stack>{props.children}</Stack></Scroll>', true],
  ])('%s', (_label, view, unbounded) => {
    expectRows(`function Twice(props: { children: VNodeChild }) { return ${view} }
export function S() { return <Twice>${FOR}</Twice> }`, unbounded)
  })

  it('a local view function that renders the slot in a <Scroll> is followed, called twice or not', () => {
    expectRows(`function Wrap(props: { children: VNodeChild }) {
  function body() { return <Scroll><Text>h</Text>{props.children}</Scroll> }
  return <Stack>{body()}{body()}</Stack>
}
export function S() { return <Wrap>${FOR}</Wrap> }`, true)
  })
})

describe('a list passed into a component this file cannot see, inside a kept <Scroll>', () => {
  it('is named through a fragment', () => {
    const w = refusal(`import { Card, Panel } from '@acme/ui'
export function S() {
  return (
    <Scroll>
      <Text>Header</Text>
      <>
        <Card><Stack>${FOR}</Stack></Card>
      </>
      <Panel><Scroll>${FOR}</Scroll></Panel>
    </Scroll>
  )
}`)
    expect(w).toContain('A <For> (a LazyColumn) passed into <Card> is rendered inside a <Scroll>')
  })

  it('an inner <Scroll> that is its list, inside an unseen component, is named against it', () => {
    const w = refusal(`import { Panel } from '@acme/ui'
export function S() {
  return (
    <Scroll>
      <Text>Header</Text>
      <Panel><Scroll>${FOR}</Scroll></Panel>
    </Scroll>
  )
}`)
    expect(w).toContain('passed into <Panel>')
  })

  it.each([
    ['beside the list of the <Scroll>, as an item of it', `<Scroll><Panel>${FOR}</Panel>${FOR}</Scroll>`, 'passed into <Panel> is rendered inside what stands beside the <For> of a <Scroll>'],
    ['with a height around the list', `<Scroll><Text>h</Text><Panel><Stack style={{ height: 200 }}>${FOR}</Stack></Panel></Scroll>`, ''],
    ['with a height around the component', `<Scroll><Text>h</Text><Stack style={{ maxHeight: 200 }}><Panel>${FOR}</Panel></Stack></Scroll>`, ''],
    ['with an app component around it that caps its children', `<Scroll><Text>h</Text><Clamp><Panel>${FOR}</Panel></Clamp></Scroll>`, ''],
    ['in a <Scroll> with a height', `<Stack><Scroll style={{ height: 300 }}><Text>h</Text><Panel>${FOR}</Panel></Scroll></Stack>`, 'passed into <Panel> is rendered inside a <Scroll>'],
    ['outside a <Scroll>', `<Stack><Panel>${FOR}</Panel></Stack>`, ''],
  ])('%s', (_label, view, expected) => {
    const w = refusal(`import { Panel } from '@acme/ui'
function Clamp(props: { children?: VNodeChild }) { return <Stack style={{ maxHeight: 200 }}>{props.children}</Stack> }
export function S() { return ${view} }`)
    if (expected === '') expect(w).toBe('')
    else expect(w).toContain(expected)
  })
})
