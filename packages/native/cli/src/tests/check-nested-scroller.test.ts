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
