// Coverage + regression, emit-kotlin.ts / emit-swift.ts:
//
// 1. A JSX FRAGMENT as a child (`<Stack><><A/><B/></></Stack>`) was not recognised as a view: both targets
//    stringified it (`Text(verbatim: "\(pyreonOptionalText(Group { … }, ""))")`, `Text(text = "${…Column { … }…}")`),
//    which compiles on neither, with a misleading "use <For>" warning. It is now transparent, as on the web: SwiftUI's
//    `Group`, and on Compose its children in the parent's place (a `Column` would stack them inside a row).
// 2. The nested-scroller frames of a slot a component renders in TWO places (#4985, `mergeSlotFrames`): a scroller
//    frame in either place wins, whichever comes first; it is bounded only when both places bound it. A local view
//    function rendering the slot is followed (`walkScrollCall`), and a list passed into a component this file cannot
//    see (a package's) inside a kept <Scroll> is named once per <Scroll>.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin } from './first-party-plugins'
import { isKotlincAvailable } from '../validate'

describe('a fragment child is views, not text', () => {
  const SRC = `import { Stack, Text } from '@pyreon/primitives'
export function App() {
  return (
    <Stack>
      <Text>Header</Text>
      <>
        <Text>a</Text>
        <Text>b</Text>
      </>
      <Stack direction="horizontal">
        <Text>c</Text>
        <><Text>d</Text><Text>e</Text></>
      </Stack>
    </Stack>
  )
}`

  it('Swift: a Group in the view builder, no stringification and no warning', () => {
    const { code, warnings } = transform(SRC, { target: 'swift' })
    expect(code).not.toContain('pyreonOptionalText')
    expect(code).toMatch(/Text\("Header"\)\n\s+Group \{\n\s+Text\("a"\)\n\s+Text\("b"\)\n\s+\}/)
    expect(warnings).toEqual([])
  })

  it('Kotlin: the children in the parent`s place (also inside a row), and it compiles', () => {
    const { code, warnings } = transform(SRC, { target: 'kotlin' })
    expect(code).not.toContain('pyreonOptionalText')
    expect(code).toMatch(/Text\(text = "Header"\)\n(\s+)Text\(text = "a"\)\n\1Text\(text = "b"\)/)
    expect(code).toMatch(/Text\(text = "c"\)\n(\s+)Text\(text = "d"\)\n\1Text\(text = "e"\)/)
    expect(warnings).toEqual([])
    if (isKotlincAvailable()) {
      const r = validateKotlin(code)
      expect(r.ok, r.error).toBe(true)
    }
  })
})

const HEADER = `import { For } from '@pyreon/core'
import { Scroll, Stack, Text } from '@pyreon/primitives'
import type { VNodeChild } from '@pyreon/core'
type Row = { id: string }
const rows: Row[] = [{ id: 'a' }]
`

const FOR = `<For each={rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>`

const nested = (src: string): string[] =>
  transform(HEADER + src, { target: 'kotlin', filename: 'S.tsx' }).warnings.filter((w) => /infinity maximum height/.test(w))

describe('a slot rendered in two places: the frames merge', () => {
  it.each([
    ['in a <Scroll>, then plain', '<Stack><Scroll><Text>h</Text>{props.children}</Scroll><Stack>{props.children}</Stack></Stack>', 1],
    ['plain, then in a <Scroll>', '<Stack><Stack>{props.children}</Stack><Scroll><Text>h</Text>{props.children}</Scroll></Stack>', 1],
    ['bounded in both places', '<Scroll><Text>h</Text><Stack style={{ height: 100 }}>{props.children}</Stack><Stack style={{ maxHeight: 50 }}>{props.children}</Stack></Scroll>', 0],
    ['bounded in only one place', '<Scroll><Text>h</Text><Stack style={{ height: 100 }}>{props.children}</Stack><Stack>{props.children}</Stack></Scroll>', 1],
  ])('%s', (_label, view, count) => {
    const w = nested(`function Twice(props: { children: VNodeChild }) { return ${view} }
export function S() { return <Twice>${FOR}</Twice> }`)
    expect(w).toHaveLength(count)
    if (count === 1) expect(w[0]).toContain('the one <Twice> puts around its child')
  })

  it('a local view function that renders the slot in a <Scroll> is followed, called twice or not', () => {
    const w = nested(`function Wrap(props: { children: VNodeChild }) {
  function body() { return <Scroll><Text>h</Text>{props.children}</Scroll> }
  return <Stack>{body()}{body()}</Stack>
}
export function S() { return <Wrap>${FOR}</Wrap> }`)
    expect(w).toHaveLength(1)
    expect(w[0]).toContain('the one <Wrap> puts around its child')
  })
})

describe('a list passed into a component this file cannot see, inside a kept <Scroll>', () => {
  it('is named once per <Scroll>, through a fragment and an inner <Scroll> that unwraps to its list', () => {
    const w = nested(`import { Card, Panel } from '@acme/ui'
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
    expect(w).toHaveLength(1)
    expect(w[0]).toMatch(/^A <For> \(a LazyColumn\) passed into <Card> is rendered inside a <Scroll>/)
  })

  it('an inner <Scroll> that unwraps, inside an unseen component, is named against it', () => {
    const w = nested(`import { Panel } from '@acme/ui'
export function S() {
  return (
    <Scroll>
      <Text>Header</Text>
      <Panel><Scroll>${FOR}</Scroll></Panel>
    </Scroll>
  )
}`)
    expect(w).toHaveLength(1)
    expect(w[0]).toContain('passed into <Panel>')
  })
})
