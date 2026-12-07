// Coverage: emit-kotlin.ts / emit-swift.ts `<Tabs>` arms the tab suites do not write: a `<Tab>` whose label is an
// EXPRESSION and that has no icon or test id (router tabs and plain tabs), plain tabs selected through `value` +
// `onChange`, an empty `<Tabs>` (named: it renders nothing natively), and a `<Tabs router>` naming something other than the tab-bar router (named, and
// rendered as nothing rather than mis-bound).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const ROUTER_TABS = readFileSync(join(import.meta.dirname, '../fixtures/router-tabs.tsx'), 'utf8')

const swap = (from: string, to: string, src = ROUTER_TABS): string => {
  const out = src.replace(from, to)
  expect(out).not.toBe(src)
  return out
}

describe('router tabs', () => {
  it('a tab with an expression label and no icon / test id', () => {
    const src = swap('<Tab value="me" label="Me" icon="person" data-testid="tab-me">', '<Tab value="me" label={"M" + "e"}>')
    const swift = transform(src, { target: 'swift' })
    const kotlin = transform(src, { target: 'kotlin' })
    expect(swift.code).toContain('PyreonTabItem(value: "me", label: "M" + "e"),')
    expect(kotlin.code).toContain('PyreonTabItem(value = "me", label = "M" + "e"),')
    expect(kotlin.code).toContain('PyreonTabItem(value = "feed", label = "Feed", icon = Icons.Filled.Home, testTag = "tab-feed"),')
    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
  })

  it('`<Tabs router>` naming another binding is named and renders nothing', () => {
    const src = swap('const router = createRouter', 'const other = router\n  const router = createRouter', swap('<Tabs router={router}', '<Tabs router={other}'))
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(src, { target })
      expect(r.warnings.join('\n'), target).toContain('<Tabs router={…}>: the router must be the `createRouter({ routes, tabs })` router of the enclosing <RouterProvider>')
    }
    expect(transform(src, { target: 'kotlin' }).code).toContain('// <Tabs router> without a tab-bar router renders nothing on Android')
  })
})

describe('plain tabs', () => {
  const SRC = `import { signal } from '@pyreon/reactivity'
import { Stack, Text, Tabs, Tab } from '@pyreon/primitives'
export function App() {
  const tab = signal('a')
  const label = signal('B')
  return (
    <Stack>
      <Tabs value={tab()} onChange={(v) => tab.set(v)}>
        <Tab value="a" label="A"><Text>a</Text></Tab>
        <Tab value="b" label={label()}><Text>b</Text></Tab>
      </Tabs>
      <Tabs value={tab}></Tabs>
    </Stack>
  )
}`

  it('value + onChange, an expression label, and an empty <Tabs>', () => {
    const swift = transform(SRC, { target: 'swift' })
    const kotlin = transform(SRC, { target: 'kotlin' })
    expect(swift.code).toContain('PyreonTabItem(value: "b", label: label),')
    expect(kotlin.code).toContain('onSelect = { v -> tab = v },')
    expect(kotlin.code).toContain('PyreonTabItem(value = "b", label = label),')
    // An empty <Tabs> renders nothing on either target (Android a comment, iOS an `EmptyView`): the tab bar is built
    // at compile time from literal <Tab> children. It is NAMED, once per <Tabs>, never silent.
    expect(kotlin.code).toContain('// <Tabs> with no <Tab> entries renders nothing on Android')
    expect(swift.code).toContain('EmptyView()')
    const EMPTY = '<Tabs>: no usable <Tab> entries, so it renders NOTHING on iOS/Android. Write each <Tab value="…" label="…"> directly inside it.'
    for (const r of [swift, kotlin]) expect(r.warnings).toEqual([EMPTY])
  })
})
