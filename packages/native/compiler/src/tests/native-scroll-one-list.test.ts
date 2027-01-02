// #5919: on Android a `<Scroll>` with a header and a `<For>` ended the app. The `<For>` is a LazyColumn, the header kept
// the `<Scroll>` a `Column(Modifier.verticalScroll())`, and Compose throws when it measures the one inside the other.
// The compiler only warned, so the build ended well.
//
// Such a `<Scroll>` is now ONE LazyColumn, which scrolls its header, its rows and its footer together, as the web and
// iOS do: each `<For>` is `items(…)` and each other child `item(…) { … }`, in their order.
//
// A `<For>` where a LazyColumn cannot stand (deeper in a `<Scroll>`, in a `<For>` row) is no LazyColumn: its rows are laid
// out where it is, in a loop. A list that a component renders is written once for all its places, so it can not be known
// there what is around it: in such a place it stops the build.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin } from './first-party-plugins'

const ALL_AT_ONCE = expect.stringMatching(/^A <For> that is not directly in its <Scroll> builds all its rows at once on Android\./)

const HEADER = `import { signal } from '@pyreon/reactivity'
import { For } from '@pyreon/core'
import { Field, Inline, Scroll, Spacer, Stack, Text } from '@pyreon/primitives'
import type { VNodeChild } from '@pyreon/core'
type Row = { id: string }
type Group = { id: string; rows: Row[] }
const rows: Row[] = [{ id: 'a' }]
const groups: Group[] = [{ id: 'g', rows }]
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

/** The body of `S` in Kotlin, which has to compile where kotlinc is installed, with these warnings and no others. */
const kotlin = (view: string, extra = '', expected: readonly unknown[] = []): string => {
  const { code, warnings } = transform(source(view, extra), { target: 'kotlin', filename: 'S.tsx' })
  expect(warnings).toEqual(expected)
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

describe('#5919: a <For> where nothing limits its height lays its rows out where it is', () => {
  it('a loading condition in a <Scroll>, with a warning: all rows are built at once', () => {
    expect(kotlin(`<Scroll>{show() ? <Text>Loading</Text> : ${FOR}}</Scroll>`, '', [ALL_AT_ONCE])).toBe(`  Column(modifier = Modifier.verticalScroll(rememberScrollState())) {
    if (show) Text(text = "Loading") else for (r in rows) {
      key(r.id) {
        Text(text = "\${r.id}")
      }
    }
  }`)
  })

  it('a <For> in an <Inline> in a <Scroll> is a row of its rows, with the warning', () => {
    expect(kotlin(`<Scroll><Inline>${FOR}</Inline></Scroll>`, '', [ALL_AT_ONCE])).toBe(`  Column(modifier = Modifier.verticalScroll(rememberScrollState())) {
    Row {
      for (r in rows) {
        key(r.id) {
          Text(text = "\${r.id}")
        }
      }
    }
  }`)
  })

  it.each([
    ['alone', '', ''],
    ['in a <Scroll>, under a header', '<Scroll><Text>Header</Text>', '</Scroll>'],
  ])('groups with rows, %s: the groups are the lazy list, and no warning', (_label, open, close) => {
    const group = '<Stack><Text>{g.id}</Text><For each={g.rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For></Stack>'
    const code = kotlin(`${open}<For each={groups} by={(g) => g.id}>{(g) => ${group}}</For>${close}`)
    expect(code.match(/LazyColumn/g)).toHaveLength(1)
    expect(code).toContain(`{ g ->
      Column {
        Text(text = "\${g.id}")
        for (r in g.rows) {
          key(r.id) {
            Text(text = "\${r.id}")
          }
        }
      }
    }`)
  })

  it('a list of three levels: what is in a row of a laid out list is in the frame around that list', () => {
    const code = kotlin(`<Scroll><Stack><For each={groups} by={(g) => g.id}>{(g) => <For each={g.rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>}</For></Stack></Scroll>`, '', [ALL_AT_ONCE])
    expect(code).not.toContain('LazyColumn')
    expect(code).toMatch(/for \(g in groups\) \{\n\s+key\(g\.id\) \{\n\s+for \(r in g\.rows\) \{/)
  })

  it.each([
    ['in a <Stack> beside the list', `<Scroll><Stack>${FOR}</Stack>${FOR}</Scroll>`, ''],
    ['in a condition beside the list', `<Scroll>{show() && ${FOR}}${FOR}</Scroll>`, ''],
    ['in the children of a component that puts them beside its list', `<Page>${FOR}</Page>`, `function Page(props: { children?: VNodeChild }) { return <Scroll>{props.children}${FOR}</Scroll> }`],
  ])('%s, which stays lazy', (_label, view, extra) => {
    kotlin(view, extra, [ALL_AT_ONCE])
    const { code } = transform(source(view, extra), { target: 'kotlin', filename: 'S.tsx' })
    expect(code.match(/LazyColumn/g)).toHaveLength(1)
    expect(code.match(/for \(r in rows\)/g)).toHaveLength(1)
  })

  it('children that a component puts into a <Scroll> or a <Stack>: the warning says that the list does not scroll in the <Stack>', () => {
    const page = (other: string) => `function Page(props: { wide: boolean; children?: VNodeChild }) { return props.wide ? <Scroll>{props.children}</Scroll> : ${other} }`
    const warning = expect.stringMatching(/^A <For> that is not directly in its <Scroll> .* The <Scroll> is the one <Page> puts around its children\. .* the rows do not scroll by themselves: put a <Scroll> around them there too\.$/)

    kotlin(`<Page wide={false}>${FOR}</Page>`, page('<Stack>{props.children}</Stack>'), [warning])
    const { code } = transform(source(`<Page wide={false}>${FOR}</Page>`, page('<Stack><Scroll>{props.children}</Scroll></Stack>')), { target: 'kotlin', filename: 'S.tsx' })
    expect(code.match(/verticalScroll\(rememberScrollState\(\)\)/g)).toHaveLength(2)
  })

  it('a <For> with a fixed height around it is a lazy list of its own', () => {
    expect(kotlin(`<Scroll><Text>Header</Text><Stack style={{ height: 200 }}>${FOR}</Stack></Scroll>`)).toContain('LazyColumn')
  })

  // `{ height: 200 }` in one branch is written for both states, as its message says. So the list scrolls in these 200.
  it.each([
    ['a <Stack>', `<Stack style={show() ? { height: 200 } : { padding: 4 }}>${FOR}</Stack>`],
    ['a <Scroll>', `<Scroll style={show() ? { padding: 4 } : { height: 200 }}>${FOR}</Scroll>`],
  ])('the same with the height in only one branch of the style of %s', (_around, view) => {
    expect(kotlin(`<Scroll><Text>Header</Text><Stack>${view}</Stack></Scroll>`, '', [expect.stringContaining('exist in only one branch')])).toMatch(
      /Column\(modifier = Modifier\.height\(200\.dp\)[^\n]*\) \{\n\s+LazyColumn \{\n/,
    )
  })
})

describe('#5919: a list that a component renders stops the build where nothing limits its height', () => {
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

  it.each([
    ['beside the list', `<Scroll><Rows />${FOR}</Scroll>`, ROWS_OF, `<Rows>, a component that renders a <For>, ${ITEM}`, 'Write the <For> directly in the <Scroll>, beside its other children'],
    ['with a <Scroll> of its own, in a <Scroll>', '<Scroll><Rows /></Scroll>', ROWS_OF, '<Rows>, a component that renders a <For>, is rendered inside a <Scroll> that keeps', 'instead of around it'],
    ['in a <For> row', '<For each={groups} by={(g) => g.id}>{(g) => <Group group={g} />}</For>', 'function Group(props: { group: Group }) { return <Stack><For each={props.group.rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For></Stack> }', '<Group>, a component that renders a <For>, is rendered inside a <For> row', 'Write the <For> in the row itself'],
  ])('%s', (_label, view, extra, expected, advice) => {
    const message = refusal(view, extra)
    expect(message).toContain(expected)
    expect(message).toContain(advice)
  })

  // A comment with its answers has no row to write the `<For>` in: it is the row.
  const THREAD = `type Reply = { id: string; replies: Reply[] }\nconst replies: Reply[] = [{ id: 'a', replies: [{ id: 'b', replies: [] }] }]\n`
  const PLACES: [string, string][] = [
    ['alone', '<Comment id="a" replies={replies} />'],
    ['in a <Scroll>', '<Scroll><Comment id="a" replies={replies} /></Scroll>'],
    ['in a <For> row', '<For each={replies} by={(r) => r.id}>{(r) => <Comment id={r.id} replies={r.replies} />}</For>'],
    ['beside the list of a <Scroll>', `<Scroll><Comment id="a" replies={replies} />${FOR}</Scroll>`],
  ]

  it.each(PLACES)('a component that renders itself, %s: the error names <List>, which builds', (_label, view) => {
    const comment = (list: string): string =>
      `import { List } from '@pyreon/elements'\n${THREAD}function Comment(props: { id: string; replies: Reply[] }) { return <Stack><Text>{props.id}</Text>${list}</Stack> }`

    expect(refusal(view, comment('<For each={props.replies} by={(r) => r.id}>{(r) => <Comment id={r.id} replies={r.replies} />}</For>'))).toMatch(
      /<Comment>, a component that renders a <For>, is rendered inside .* Or render the rows with <List> from @pyreon\/elements: .* a component that renders itself/,
    )
    expect(kotlin(view, comment('<List data={props.replies} component={Comment} by="id" />'))).toContain('Comment(id = ')
  })

  it.each([
    ['a component with a list, in no <Scroll>', '<Stack><Rows /></Stack>', ROWS_OF],
    ['a component that lays its list out in a <Scroll> with a height', `<Scroll><Text>Header</Text><Stack style={{ height: 200 }}><Rows /></Stack></Scroll>`, ROWS_OF],
  ])('%s is fine', (_label, view, extra) => {
    expect(refusal(view, extra)).toBe('')
    kotlin(view, extra)
  })

  it('a component with a <Scroll> beside the list is a warning, as in a <For> row', () => {
    const { warnings } = transform(source(`<Scroll><Notes />${FOR}</Scroll>`, 'function Notes() { return <Scroll><Text>a</Text></Scroll> }'), { target: 'kotlin', filename: 'S.tsx' })
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain(`<Notes>, a component that renders a vertical <Scroll>, ${ITEM}`)
  })
})
