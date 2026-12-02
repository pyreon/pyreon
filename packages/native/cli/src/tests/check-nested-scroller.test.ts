// #4970 through `pyreon-native check`: the issue's screens — a `<For>` directly under `<Scroll>`, and the same `<For>`
// inside a render-prop callback — emit a LazyColumn inside Column(Modifier.verticalScroll()) and crash at measure time
// on Android. Both are reported when the render-prop component is in the SAME file. When it comes from ANOTHER file its
// frames around the callback are unknown here (it might bound it), and unknown is not unbounded: that screen is judged
// exactly as before #4970, not at all, until cross-file resolution (#4994) gives the check the component's IR.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { check } from '../check'

const root = mkdtempSync(join(tmpdir(), 'pyreon-native-nested-scroller-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

it('reports the nested LazyColumn on Android (same-file render prop included, imported one as before), nothing on iOS', () => {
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
  const crash = result.findings.filter((f) => f.message.includes('measured with an infinity maximum height'))
  expect(crash.map((f) => `${f.target} ${f.file.split('/').pop()}`).sort()).toEqual(['kotlin Direct.tsx', 'kotlin SameFile.tsx'])
})

// Content passed into a component from ANOTHER file is judged exactly as on main in every position: inside a kept
// <Scroll>, main's direct walk of its JSX children (so main's warnings stay, its `Clamp` false positive included);
// in a <For> row, a conditional or a horizontal <Scroll> (positions this PR added), silent as on main. Main's verdicts
// (crash warnings per screen) were taken from main's own compiler on these same files.
const FOR = '<For each={rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>'

const CROSS_FILE: readonly (readonly [screen: string, body: string, mainWarnings: number])[] = [
  ['TextCardFor', `<Scroll><Text>h</Text><Card>${FOR}</Card></Scroll>`, 1],
  ['TextCardStackFor', `<Scroll><Text>h</Text><Card><Stack>${FOR}</Stack></Card></Scroll>`, 1],
  ['CardTextFor', `<Scroll><Card><Text>c</Text>${FOR}</Card></Scroll>`, 1],
  ['TextOverlayFor', `<Scroll><Text>h</Text><Overlay>${FOR}</Overlay></Scroll>`, 1],
  ['TextOverlayStackFor', `<Scroll><Text>h</Text><Overlay><Stack>${FOR}</Stack></Overlay></Scroll>`, 1],
  ['OverlayTextFor', `<Scroll><Overlay><Text>c</Text>${FOR}</Overlay></Scroll>`, 1],
  ['CardUnwrappedScroll', `<Scroll><Text>h</Text><Card><Scroll>${FOR}</Scroll></Card></Scroll>`, 1],
  ['ClampInScroll', `<Scroll><Text>h</Text><Clamp>${FOR}</Clamp></Scroll>`, 1],
  ['ClampInForRow', `<For each={rows} by={(g) => g.id}>{(g) => <Stack><Text>{g.id}</Text><Clamp>${FOR}</Clamp></Stack>}</For>`, 0],
  ['CardInConditional', `<Scroll><Text>h</Text>{rows.length > 0 && <Card>${FOR}</Card>}</Scroll>`, 0],
  ['CardInHorizontal', '<Scroll axis="horizontal"><Text>h</Text><Card><Scroll axis="horizontal"><Text>i</Text></Scroll></Card></Scroll>', 0],
  [
    'IssueRowsData',
    `<Scroll><Stack><RowsData>{(list: { id: string }[] | undefined) => list === undefined ? <Text>none</Text> : ${FOR.replace('each={rows}', 'each={list}')}}</RowsData></Stack></Scroll>`,
    0,
  ],
]

it('judges content passed into a component from another file exactly as main did', () => {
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
export function RowsData(props: { children: (list: { id: string }[] | undefined) => VNodeChild }) { return <Stack>{props.children([{ id: 'a' }])}</Stack> }
`,
  )
  for (const [screen, body] of CROSS_FILE) {
    const overlay = body.includes('<Overlay') ? "import { Overlay } from '@pyreon/elements'\n" : ''
    writeFileSync(
      join(src, `${screen}.tsx`),
      `${head}${overlay}import { Card, Clamp, RowsData } from './Lib'
const rows = [{ id: 'a' }]
export function ${screen}() { return ${body} }
`,
    )
  }
  const result = check({ source: src, targets: ['kotlin'] })
  const count = (screen: string): number =>
    result.findings.filter((f) => f.file.endsWith(`/${screen}.tsx`) && f.message.includes('measured with an infinity maximum height')).length
  expect(CROSS_FILE.map(([screen]) => [screen, count(screen)])).toEqual(CROSS_FILE.map(([screen, , main]) => [screen, main]))
})
