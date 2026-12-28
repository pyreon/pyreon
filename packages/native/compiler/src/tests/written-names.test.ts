// A message has the names of the file, not those the compiler reads them as.

import { describe, expect, it } from 'vitest'
import { WrittenNames } from '../written-names'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const
const PRIMITIVES = '@pyreon/primitives'

/** What the author hears about `source`: the warnings, or the error that stops the compile. */
function messages(source: string, target: (typeof TARGETS)[number]): string[] {
  try {
    return transform(source, { target, filename: 'app.tsx' }).warnings
  } catch (error) {
    return [(error as Error).message]
  }
}

function names(...entries: [name: string, written: string, module?: string][]): WrittenNames {
  const all = new WrittenNames()
  for (const [name, written, module] of entries) all.add(name, written, module === undefined ? { kind: 'local' } : { kind: 'package', module, name })

  return all
}

describe('WrittenNames', () => {
  const all = names(['Stack', 'Box', PRIMITIVES], ['signal', 'cell', '@pyreon/reactivity'], ['useOnline', 'useNet', '@pyreon/hooks'], ['useQuery_', 'useQuery'], ['toast', 'notify', '@pyreon/toast'])

  it.each([
    ['a computed `toast[…]` call', 'a computed `notify[…]` call'],
    ['`toast.bogus(…)` is not in toast(…), and a toast. is a word', '`notify.bogus(…)` is not in notify(…), and a toast. is a word'],
    ['<Stack gap={…}> in a <Stack>…</Stack>, not in a <StackItem>', '<Box gap={…}> in a <Box>…</Box>, not in a <StackItem>'],
    ['`Stack(…)` is what the Swift code calls', '`Stack(…)` is what the Swift code calls'],
    ['a signal holds it: `signal` or signal(1) or signal<number>(1)', 'a signal holds it: `cell` or cell(1) or cell<number>(1)'],
    ['useOnline has no field, useOnlineStatus neither', 'useNet has no field, useOnlineStatus neither'],
    ["Write `import { useOnline } from '@pyreon/hooks'`", "Write `import { useOnline } from '@pyreon/hooks'`"],
    ["useOnline() (from @pyreon/hooks) has no lowering: cannot find 'useOnline' in scope", "useOnline() (from @pyreon/hooks) has no lowering: cannot find 'useOnline' in scope"],
    ['useQuery_() is a function of the app', 'useQuery() is a function of the app'],
  ])('%s', (message, expected) => {
    expect(all.inMessage(message)).toBe(expected)
  })

  it('says which is which where the file has two names for one', () => {
    const two = names(['Text', 'Label', PRIMITIVES], ['Text', 'T', '@pyreon/elements'])
    expect(two.inMessage('<Text color={…}> is dropped.')).toBe('<Text color={…}> is dropped. In this file `Label` is `Text` of @pyreon/primitives, `T` is `Text` of @pyreon/elements.')
    expect(two.inMessage('<Button> is dropped.')).toBe('<Button> is dropped.')
  })

  it('leaves a name that the file has too', () => {
    const own = names(['Stack', 'Box', PRIMITIVES])
    own.leave(new Set(['Stack', 'Text']))
    expect(own.inMessage('<Stack> has no `gap`.')).toBe('<Stack> has no `gap`.')
    expect(own.of('Stack')).toEqual(['Stack', 'Box'])
  })
})

const HEAD = `import { Stack as Box, Text as Label, Button as Knob, Image as Pic, Field as Entry, Canvas as Board, CanvasRect as Tile, Icon as Sign, WebView as Frame, Link as Go, Toggle as Flip, Select as Pick, Modal as Sheet, Tabs as Bar, Scroll as Roll } from '@pyreon/primitives'
import { Container as Grid, Row as Line, Col as Cell } from '@pyreon/coolgrid'
import { Element as El, List as Rows } from '@pyreon/elements'
import * as R from '@pyreon/reactivity'
import { signal as cell, computed as derive } from '@pyreon/reactivity'
import { Show as When, onMount as ready } from '@pyreon/core'
import { useOnline as useNet, useMediaQuery as useWide } from '@pyreon/hooks'
import { defineStore as shop } from '@pyreon/store'
import { useQuery as useAsk } from '@pyreon/query'
`

/** Each body makes the compiler say something about what it names. */
const BODIES = [
  `const rest = { gap: 2 }; return <Box {...rest}><Label>a</Label></Box>`,
  `const rest = { gap: 2 }; return <Grid {...rest}><Label>a</Label></Grid>`,
  `const n = cell('x'); return <Box color={n()} padding={n()}><Label color={n()}>a</Label></Box>`,
  `return <Box><Label style={{ color: useNet() ? 'a' : 'b' }}>a</Label></Box>`,
  `return <Pic />`,
  `return <Sign />`,
  `return <Entry />`,
  `return <Board><Tile /></Board>`,
  `return <Board><Tile x={1} y={1} width={2} height={2} fill="nocolor" /></Board>`,
  `return <Frame />`,
  `return <Go>a</Go>`,
  `return <Flip />`,
  `return <Pick />`,
  `return <Sheet><Label>a</Label></Sheet>`,
  `return <Bar />`,
  `return <Grid><Line><Cell size={{ xs: 1 }}><Label>a</Label></Cell></Line></Grid>`,
  `return <Rows data={[1]} />`,
  `return <When when={() => true} fallback={3}>{3}</When>`,
  `const n = cell(1); R.untrack(1); return <Label>{n()}</Label>`,
  `const d = derive(1); return <Label>{d()}</Label>`,
  `R.effect(1); return <Label>a</Label>`,
  `ready(1); return <Label>a</Label>`,
  `const wide = useWide(); return <Label>{wide() ? 'a' : 'b'}</Label>`,
  `const { data, foo } = useAsk(1); return <Label>{foo}</Label>`,
  `const s = shop(1); return <Label>a</Label>`,
  `if (useNet()) { const x = cell(1) } return <Label>a</Label>`,
]

describe.each(TARGETS)('a message is about the element in the file (%s)', (target) => {
  const REST = 'const rest = { gap: 2 }'

  it.each([
    ['one that a plugin makes a Stack', `import { Container as Grid } from '@pyreon/coolgrid'`, `<Grid {...rest}>a</Grid>`, 'Grid'],
    ['one of another package with the same name', `import { Text as T, Element } from '@pyreon/elements'`, `<Element><T {...rest}>a</T></Element>`, 'T'],
    ['each of two names for one export', `import { Stack, Stack as Box, Text } from '@pyreon/primitives'`, `<Stack><Box {...rest}><Text>a</Text></Box></Stack>`, 'Box'],
    ['one made with `styled`', `import { styled } from '@pyreon/styler'\nimport { Stack } from '@pyreon/primitives'\nconst Card = styled(Stack)\`padding: 8px;\``, `<Card {...rest}><Stack /></Card>`, 'Card'],
    ['one read off the package', `import * as P from '@pyreon/primitives'`, `<P.Stack {...rest}><P.Text>a</P.Text></P.Stack>`, 'P.Stack'],
  ])('%s', (_which, head, view, name) => {
    const heard = messages(`${head}\nexport function App() { ${REST}; return ${view} }`, target)
    expect(heard).toEqual([expect.stringContaining(`<${name} {...}> spread is not lowered`)])
    expect(heard[0]).toContain(`e.g. <${name} gap="md" padding={4}>.`)
    expect(heard[0]).not.toContain('In this file')
  })
})

const ELEMENTS = /<\/?(Stack|Text|Button|Image|Field|Canvas|CanvasRect|Icon|WebView|Link|Toggle|Select|Modal|Tabs|Scroll|Container|Row|Col|Element|List|Show)\b/
const FUNCTIONS = /(?<!R\.)\b(signal|computed|effect|untrack|defineStore)[(<`]|\b(onMount|useOnline|useMediaQuery|useQuery)\b/

describe.each(TARGETS)('every message of an app that names all by itself (%s)', (target) => {
  it.each(BODIES)('%s', (body) => {
    const heard = messages(`${HEAD}export function App() { ${body} }`, target)
    expect(heard.length).toBeGreaterThan(0)
    for (const message of heard) {
      expect(message).not.toMatch(ELEMENTS)
      expect(message).not.toMatch(FUNCTIONS)
    }
  })
})
