// Coverage + regression, inline-hooks.ts `annotateImportedRenderProps` (#4949): an untyped render callback handed to
// a component from a compiled sibling is typed from that component's declaration. Shapes the cross-file suites do not
// write: props declared by an INTERFACE, by a type ALIAS, and inline on an arrow-function component; and a callback
// whose types cannot be copied in (this file declares one of them differently), named instead.
//
// Regression: an OPTIONAL callback prop written as a union (`cell?: ((item: Item, i: number) => VNodeChild) |
// undefined`, the doc comment's own "optional or `| undefined` too" case) was never typed: the parser keeps the
// parentheses around a function type in a union as a node, and the lookup did not see through them. Its callback stayed
// untyped natively, the very gap #4949 closed for the other shapes.
import { describe, expect, it } from 'vitest'
import { inlineCustomHooks } from '../inline-hooks'

const LIST = `import { Stack } from '@pyreon/primitives'
import type { VNodeChild } from '@pyreon/core'
export type Tag = { label: string }
export type Item = { name: string; tag: Tag }
export interface ListProps { items: Item[]; row: (item: Item) => VNodeChild }
export type GridProps = { items: Item[]; cell?: ((item: Item, i: number) => VNodeChild) | undefined }
export function List(props: ListProps) { return <Stack>{props.items.map((x) => props.row(x))}</Stack> }
export function Grid(props: GridProps) { return <Stack /> }
export const Card = (props: { item: Item; render: (i: Item) => VNodeChild }) => <Stack>{props.render(props.item)}</Stack>
`

function run(caller: string) {
  const files: Record<string, string> = { '/app/src/List.tsx': LIST, '/app/src/App.tsx': caller }
  return inlineCustomHooks(caller, '/app/src/App.tsx', { readModule: (p) => files[p], compiledModules: Object.keys(files) })
}

describe('a render callback for a sibling`s component is typed from its declaration', () => {
  const out = run(`import { List, Grid, Card } from './List'
import { Text } from '@pyreon/primitives'
export function App() {
  const items = [{ name: 'a', tag: { label: 't' } }]
  return <>
    <List items={items} row={(it) => <Text>{it.name}</Text>} />
    <Grid items={items} cell={(it, i) => <Text>{it.name}</Text>} />
    <Card item={items[0]!} render={(i) => <Text>{i.name}</Text>} />
  </>
}
`)

  it('an interface, a type alias and an inline props type', () => {
    expect(out!.warnings).toEqual([])
    expect(out!.code).toContain('row={(it: Item) => <Text>{it.name}</Text>}')
    expect(out!.code).toContain('render={(i: Item) => <Text>{i.name}</Text>}')
    // The types the parameter names are copied in, with what they name.
    expect(out!.code).toContain('type Item = { name: string; tag: Tag }')
    expect(out!.code).toContain('type Tag = { label: string }')
  })

  it('an optional callback prop written as a parenthesised union (regression)', () => {
    expect(out!.code).toContain('cell={(it: Item, i: number) => <Text>{it.name}</Text>}')
  })
})

describe('a callback whose types cannot be copied in', () => {
  it('is named, and left untyped', () => {
    const out = run(`import { List } from './List'
import { Text } from '@pyreon/primitives'
type Tag = { label: number }
export function App() {
  return <List items={[]} row={(it) => <Text>{it.name}</Text>} />
}
`)
    expect(out!.warnings).toContain(
      'The parameter `it` of a render callback passed to <List> cannot be typed from its declaration for native: `Tag` is already declared differently in this file. Annotate it.',
    )
    expect(out!.code).toContain('row={(it) => <Text>{it.name}</Text>}')
  })
})
