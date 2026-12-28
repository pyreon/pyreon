// `<UserScope>` from `@pyreon/core` around an app shell shared with the web. A native build runs no `resetScope()`, so the
// element never leaves: it lowers to its children, in the same place. The calls themselves are named by the warning for
// exports without a lowering.
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const head = `import { Button, Inline, Stack, Text } from '@pyreon/primitives'\n`
const compile = (src: string, target: 'swift' | 'kotlin') => transform(head + src, { target })

const TARGETS = ['swift', 'kotlin'] as const

describe('<UserScope> on native', () => {
  it.each(TARGETS)('%s: is its children, also under another local name', (target) => {
    const { code, warnings } = compile(
      `import { UserScope as Shell } from '@pyreon/core'
export function App() { return <Inline><Shell><Text>a</Text><Text>b</Text></Shell></Inline> }`,
      target,
    )
    expect(code).not.toMatch(/Shell|UserScope/)
    expect(code).toMatch(target === 'swift' ? /Text\("a"\)\s+Text\("b"\)/ : /Text\(text = "a"\)\s+Text\(text = "b"\)/)
    expect(warnings).toEqual([])
  })

  it.each(TARGETS)('%s: a component of the app with this name stays that component', (target) => {
    const { code } = compile(
      `function UserScope() { return <Text>mine</Text> }
export function App() { return <Stack><UserScope /></Stack> }`,
      target,
    )
    expect(code).toMatch(/UserScope\(\)\s*\}/)
  })

  it.each(TARGETS)('%s: resetScope() is named as web only', (target) => {
    const { warnings } = compile(
      `import { resetScope } from '@pyreon/reactivity'
export function App() { return <Stack><Button onPress={() => resetScope('user')}>Out</Button></Stack> }`,
      target,
    )
    expect(warnings.some((w) => w.startsWith('resetScope() (from @pyreon/reactivity) has NO native lowering'))).toBe(true)
  })
})
