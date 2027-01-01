// #5919: on Android a `<Scroll>` with a header and a `<For>` ended the app. The `<For>` is a LazyColumn, the header kept
// the `<Scroll>` a `Column(Modifier.verticalScroll())`, and Compose throws when it measures the one inside the other.
// The compiler only warned, so the build ended well.
//
// Such a `<Scroll>` is now ONE LazyColumn, which scrolls its header, its rows and its footer together, as the web and
// iOS do: each `<For>` is `items(…)` and each other child `item(…) { … }`, in their order.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin } from './first-party-plugins'

const HEADER = `import { signal } from '@pyreon/reactivity'
import { For } from '@pyreon/core'
import { Field, Scroll, Spacer, Stack, Text } from '@pyreon/primitives'
import type { VNodeChild } from '@pyreon/core'
type Row = { id: string }
const rows: Row[] = [{ id: 'a' }]
const names: string[] = ['x']
`

const FOR = '<For each={rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>'
const NAMES = '<For each={names} by={(n) => n}>{(n) => <Text>{n}</Text>}</For>'

const source = (view: string, extra = ''): string => `${HEADER}${extra}
export function S() {
  const show = signal(true)
  return (
    ${view}
  )
}
`

/** The body of `S` in Kotlin, which has to compile where kotlinc is installed, and no warning. */
const kotlin = (view: string, extra = ''): string => {
  const { code, warnings } = transform(source(view, extra), { target: 'kotlin', filename: 'S.tsx' })
  expect(warnings).toEqual([])
  const r = validateKotlin(code)
  expect(r.ok, r.error).toBe(true)

  return code.slice(code.indexOf('\n', code.indexOf('var show')) + 1, code.lastIndexOf('}')).trimEnd()
}

/** The rows of `FOR`: alone in its <Scroll>, or as the part of it at `place`. */
const rowsAt = (place?: number): string => `items(rows, key = { ${place === undefined ? 'it.id' : `"${place}:\${it.id}"`} }) { r ->
      Text(text = "\${r.id}")
    }`

describe('#5919: a <Scroll> with a <For> among its children is one LazyColumn', () => {
  it('a header, the list, a footer: in their order, and no scrolling Column', () => {
    expect(kotlin(`<Scroll><Text>Header</Text>${FOR}<Text>Footer</Text></Scroll>`)).toBe(`  LazyColumn {
    item(key = 1) {
      Text(text = "Header")
    }
    ${rowsAt(2)}
    item(key = 3) {
      Text(text = "Footer")
    }
  }`)
  })

  it('a lone <For> is written as before: no item, its own key', () => {
    const alone = `  LazyColumn {
    ${rowsAt()}
  }`
    expect(kotlin(`<Scroll>${FOR}</Scroll>`)).toBe(alone)
    expect(kotlin(`<Scroll>{/* rows */}${FOR}</Scroll>`)).toBe(alone)
  })

  it('two lists: their keys can not meet, as Compose throws at a key it has twice in one LazyColumn', () => {
    const code = kotlin(`<Scroll>${FOR}<Text>More</Text>{(${FOR})}${NAMES}</Scroll>`)
    expect(code.match(/LazyColumn/g)).toHaveLength(1)
    expect(code.match(/items\(.*->/g)).toEqual([
      'items(rows, key = { "1:${it.id}" }) { r ->',
      'items(rows, key = { "3:${it.id}" }) { r ->',
      'items(names, key = { "4:${it}" }) { n ->',
    ])
  })

  it('what stands below a list has a key of its own: by default that is its index, and a new row would start it again', () => {
    const code = kotlin(`<Scroll><Text>Header</Text>${FOR}{show() && <Text>None</Text>}<Draft /></Scroll>`, `function Draft() {
  const text = signal('')
  return <Field value={text()} onChangeText={(v) => text.set(v)} />
}`)
    expect(code.match(/items?\(.*?(?= \{$| \{ r ->$)/gm)).toEqual(['item(key = 1)', 'items(rows, key = { "2:${it.id}" })', 'item(key = 3)', 'item(key = 4)'])
  })

  it('a fragment is its children, as on the web', () => {
    expect(kotlin(`<Scroll><><Text>Header</Text><>${FOR}</></></Scroll>`)).toBe(kotlin(`<Scroll><Text>Header</Text>${FOR}</Scroll>`))
  })

  it('a condition beside the list is in an item', () => {
    expect(kotlin(`<Scroll>{show() && <Text>Header</Text>}${FOR}</Scroll>`)).toContain(`    item(key = 1) {
      if (show) {
        Text(text = "Header")
      }
    }
    items(`)
  })

  it('the layout of the <Scroll> stays on a Column that does not scroll', () => {
    expect(kotlin(`<Scroll data-testid="list" style={{ padding: 8 }}><Text>Header</Text>${FOR}</Scroll>`)).toBe(`  Column(modifier = Modifier.padding(8.dp).testTag("list")) {
    LazyColumn {
      item(key = 1) {
        Text(text = "Header")
      }
      items(rows, key = { "2:\${it.id}" }) { r ->
        Text(text = "\${r.id}")
      }
    }
  }`)
  })

  it('a <Spacer> beside the list has a Column for its weight', () => {
    expect(kotlin(`<Scroll><Spacer />${FOR}</Scroll>`)).toContain(`    item(key = 1) { Column {
      Spacer(modifier = Modifier.weight(1f))
    } }`)
  })

  it('a carousel beside the list keeps its own axis', () => {
    expect(kotlin(`<Scroll><Scroll axis="horizontal"><Text>a</Text><Text>b</Text></Scroll>${FOR}</Scroll>`)).toContain('Row(modifier = Modifier.horizontalScroll(')
  })

  it('a horizontal <Scroll>, and an eager <For>, are no LazyColumn of their children', () => {
    expect(kotlin(`<Stack><Scroll axis="horizontal"><Text>a</Text>${FOR}</Scroll></Stack>`)).toContain('horizontalScroll')
    expect(kotlin(`<Scroll><Text>a</Text>${FOR.replace('<For', '<For pyreonEager')}</Scroll>`)).toContain('verticalScroll')
  })

  it('what the message advises for a condition around the list works on both targets', () => {
    const view = `<Scroll><Text>Header</Text>${FOR.replace('each={rows}', 'each={show() ? rows : []}')}</Scroll>`
    expect(kotlin(view)).toContain('items(if (show) rows else listOf(), key = { "2:${it.id}" }) { r ->')
    const swift = transform(source(view), { target: 'swift', filename: 'S.tsx' })
    expect(swift.warnings).toEqual([])
    expect(swift.code).toContain('ForEach(show ? rows : [], id: \\.id) { r in')
  })
})

describe('#5919: a list that is not a child of the <Scroll> itself stops the build', () => {
  const refusal = (view: string, extra?: string): string => {
    expect(transform(source(view, extra), { target: 'swift', filename: 'S.tsx' }).warnings).toEqual([])
    try {
      transform(source(view, extra), { target: 'kotlin', filename: 'S.tsx' })
    } catch (cause) {
      return (cause as Error).message
    }

    return ''
  }
  const ITEM = 'is rendered inside what stands beside the <For> of a <Scroll> (a LazyColumn item)'
  const ROWS_OF = `function Rows() { return <Scroll><Text>Header</Text>${FOR}</Scroll> }`
  const PAGE = `function Page(props: { children?: VNodeChild }) { return <Scroll>{props.children}${FOR}</Scroll> }`

  it.each([
    ['in a <Stack> beside the list', `<Scroll><Stack>${FOR}</Stack>${FOR}</Scroll>`, '', `A <For> (a LazyColumn) ${ITEM}`],
    ['in a condition beside the list', `<Scroll>{show() && ${FOR}}${FOR}</Scroll>`, '', `A <For> (a LazyColumn) ${ITEM}`],
    ['in a component beside the list', `<Scroll><Rows />${FOR}</Scroll>`, ROWS_OF, `<Rows>, a component that renders a <For>, ${ITEM}`],
    ['in a component that has its own <Scroll>', '<Scroll><Rows /></Scroll>', ROWS_OF, '<Rows>, a component that renders a <For>, is rendered inside a <Scroll> that keeps'],
    ['in the children of a component that puts them beside its list', `<Page>${FOR}</Page>`, PAGE, `A <For> (a LazyColumn) ${ITEM}, the one <Page> puts around its children`],
  ])('%s', (_label, view, extra, expected) => {
    const message = refusal(view, extra)
    expect(message).toContain(expected)
    expect(message).toContain('Write the <For> directly in the <Scroll>, beside its other children')
  })

  it.each([
    ['a list with a height beside the list', `<Scroll><Stack style={{ height: 200 }}>${FOR}</Stack>${FOR}</Scroll>`, ''],
    ['a component with a list, in no <Scroll>', '<Stack><Rows /></Stack>', ROWS_OF],
    ['plain children for a component that puts them beside its list', '<Page><Text>Header</Text></Page>', PAGE],
  ])('%s is fine', (_label, view, extra) => {
    expect(refusal(view, extra)).toBe('')
    kotlin(view, extra)
  })

  it('a <Scroll> beside the list is a warning, as in a <For> row', () => {
    const { warnings } = transform(source(`<Scroll><Scroll><Text>a</Text></Scroll>${FOR}</Scroll>`), { target: 'kotlin', filename: 'S.tsx' })
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain(`A vertical <Scroll> ${ITEM}`)
  })
})
