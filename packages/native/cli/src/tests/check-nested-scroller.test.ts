// #4970 and #5919 through `pyreon-native check`: the issue's screens — a `<For>` in a `<Stack>` in a `<Scroll>`, and the
// same `<For>` inside a render-prop callback — would be a LazyColumn inside Column(Modifier.verticalScroll()), which
// crashes at measure time on Android. Their rows are laid out where the `<For>` is, and a warning says so, whether the
// render-prop component is in the SAME file or comes from ANOTHER compiled file: the module index gives the check the
// imported component's IR, so its real frames around the callback decide.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { check } from '../check'

const root = mkdtempSync(join(tmpdir(), 'pyreon-native-nested-scroller-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

it('reports the list that is not lazy on Android (same-file and imported render prop included), nothing on iOS', () => {
  const src = join(root, 'src')
  mkdirSync(src, { recursive: true })
  writeFileSync(
    join(src, 'Data.tsx'),
    `import type { VNodeChild } from '@pyreon/core'
export function RowsData(props: { children: (list: { id: string }[] | undefined) => VNodeChild }) {
  return props.children([{ id: 'a' }])
}
`,
  )
  writeFileSync(
    join(src, 'Direct.tsx'),
    `import { For } from '@pyreon/core'
import { Scroll, Stack, Text } from '@pyreon/primitives'
const rows = [{ id: 'a' }, { id: 'b' }]
export function Direct() {
  return (
    <Scroll>
      <Stack>
        <For each={rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>
      </Stack>
    </Scroll>
  )
}
`,
  )
  writeFileSync(
    join(src, 'SameFile.tsx'),
    `import { For } from '@pyreon/core'
import { Scroll, Stack, Text } from '@pyreon/primitives'
import type { VNodeChild } from '@pyreon/core'
function RowsData(props: { children: (list: { id: string }[] | undefined) => VNodeChild }) {
  return props.children([{ id: 'a' }])
}
export function SameFile() {
  return (
    <Scroll>
      <Stack>
        <RowsData>
          {(list: { id: string }[] | undefined) =>
            list === undefined ? <Text>none</Text> : <For each={list} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>
          }
        </RowsData>
      </Stack>
    </Scroll>
  )
}
`,
  )
  writeFileSync(
    join(src, 'Screen.tsx'),
    `import { For } from '@pyreon/core'
import { Scroll, Stack, Text } from '@pyreon/primitives'
import { RowsData } from './Data'
export function ViaRenderProp() {
  return (
    <Scroll>
      <Stack>
        <RowsData>
          {(list: { id: string }[] | undefined) =>
            list === undefined ? <Text>none</Text> : <For each={list} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>
          }
        </RowsData>
      </Stack>
    </Scroll>
  )
}
`,
  )
  const result = check({ source: src, targets: ['swift', 'kotlin'] })
  const eager = result.findings.filter((f) => f.message.includes('builds all its rows at once'))
  expect(eager.map((f) => `${f.kind} ${f.target} ${f.file.split('/').pop()}`).sort()).toEqual([
    'warning kotlin Direct.tsx',
    'warning kotlin SameFile.tsx',
    'warning kotlin Screen.tsx',
  ])
  expect(result.findings.filter((f) => f.message.includes('infinity maximum'))).toEqual([])
})

// Content passed into a component from ANOTHER compiled file is judged by that component's real frames (the module
// index gives the check its IR), exactly like a same-file component. `before` is how many crash warnings the check had
// for the screen before #4970, `now` what it says: that all rows are built at once (`rows`), that the screen would crash
// (`crash`), an error, or nothing. A package component (`Overlay` from @pyreon/elements) is unseen here, and a list given
// to it in a <Scroll> is refused.
const FOR = '<For each={rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>'

const CROSS_FILE: readonly (readonly [screen: string, body: string, before: number, now: 'rows' | 'crash' | 'error' | ''])[] = [
  ['TextCardFor', `<Scroll><Text>h</Text><Card>${FOR}</Card></Scroll>`, 1, 'rows'],
  ['TextCardStackFor', `<Scroll><Text>h</Text><Card><Stack>${FOR}</Stack></Card></Scroll>`, 1, 'rows'],
  ['CardTextFor', `<Scroll><Card><Text>c</Text>${FOR}</Card></Scroll>`, 1, 'rows'],
  ['TextOverlayFor', `<Scroll><Text>h</Text><Overlay>${FOR}</Overlay></Scroll>`, 1, 'error'],
  ['TextOverlayStackFor', `<Scroll><Text>h</Text><Overlay><Stack>${FOR}</Stack></Overlay></Scroll>`, 1, 'error'],
  ['OverlayTextFor', `<Scroll><Overlay><Text>c</Text>${FOR}</Overlay></Scroll>`, 1, 'error'],
  ['CardUnwrappedScroll', `<Scroll><Text>h</Text><Card><Scroll>${FOR}</Scroll></Card></Scroll>`, 1, 'rows'],
  // `Clamp` caps its children at maxHeight 200: the LazyColumn gets a finite maximum, so that warning was a false
  // positive. Silent now, as the same-file `Clamp` already was.
  ['ClampInScroll', `<Scroll><Text>h</Text><Clamp>${FOR}</Clamp></Scroll>`, 1, ''],
  ['ClampInForRow', `<For each={rows} by={(g) => g.id}>{(g) => <Stack><Text>{g.id}</Text><Clamp>${FOR}</Clamp></Stack>}</For>`, 0, ''],
  // `Card` adds no bound, so the list sits in the kept <Scroll>'s unbounded Column: missed before because the walk did
  // not enter a conditional.
  ['CardInConditional', `<Scroll><Text>h</Text>{rows.length > 0 && <Card>${FOR}</Card>}</Scroll>`, 0, 'rows'],
  // A horizontal <Scroll> inside a horizontal <Scroll> through `Card` (no bound) is a plain Row, as long as its content.
  ['CardInHorizontal', '<Scroll axis="horizontal"><Text>h</Text><Card><Scroll axis="horizontal"><Text>i</Text></Scroll></Card></Scroll>', 0, ''],
  // `Log` renders a <Scroll> and does not know what is around it: an infinite maximum height.
  ['LogInScroll', '<Scroll><Text>h</Text><Log /></Scroll>', 0, 'crash'],
  // The issue's own screen (#4970) with `RowsData` imported: it renders its render prop in a plain <Stack>, so the
  // <For> the callback returns is inside the kept <Scroll>. Missed before (render-prop callback).
  [
    'IssueRowsData',
    `<Scroll><Stack><RowsData>{(list: { id: string }[] | undefined) => list === undefined ? <Text>none</Text> : ${FOR.replace('each={rows}', 'each={list}')}}</RowsData></Stack></Scroll>`,
    0,
    'rows',
  ],
]

it('judges content passed into a component from another compiled file by its real frames', () => {
  const src = join(root, 'cross')
  mkdirSync(src, { recursive: true })
  const head = `import { For } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { Scroll, Stack, Text } from '@pyreon/primitives'
`
  writeFileSync(
    join(src, 'Lib.tsx'),
    `${head}export function Card(props: { children?: VNodeChild }) { return <Stack>{props.children}</Stack> }
export function Clamp(props: { children?: VNodeChild }) { return <Stack style={{ maxHeight: 200 }}>{props.children}</Stack> }
export function Log() { return <Scroll><Text>log</Text></Scroll> }
export function RowsData(props: { children: (list: { id: string }[] | undefined) => VNodeChild }) { return <Stack>{props.children([{ id: 'a' }])}</Stack> }
`,
  )
  for (const [screen, body] of CROSS_FILE) {
    const overlay = body.includes('<Overlay') ? "import { Overlay } from '@pyreon/elements'\n" : ''
    writeFileSync(
      join(src, `${screen}.tsx`),
      `${head}${overlay}import { Card, Clamp, Log, RowsData } from './Lib'
const rows = [{ id: 'a' }]
export function ${screen}() { return ${body} }
`,
    )
  }
  const result = check({ source: src, targets: ['kotlin'] })
  const said = (screen: string): string =>
    result.findings
      .filter((f) => f.file.endsWith(`/${screen}.tsx`))
      .map((f) => (f.kind === 'error' ? 'error' : f.message.includes('builds all its rows at once') ? 'rows' : f.message.includes('infinity maximum') ? 'crash' : f.message))
      .join(', ')
  expect(CROSS_FILE.map(([screen]) => [screen, said(screen)])).toEqual(CROSS_FILE.map(([screen, , , now]) => [screen, now]))
})
