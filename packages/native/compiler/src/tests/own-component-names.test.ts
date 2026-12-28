import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { CANONICAL_PRIMITIVES } from '../canonical-primitives'
import { transform } from './first-party-plugins'

/**
 * `<Text>` where the app declares its own `Text` is that component, or the build stops and names it. It is never the
 * built-in element of the same name (#5303).
 */

const CONTROL_TAGS = [
  'For', 'Show', 'Switch', 'Match', 'Portal', 'Suspense', 'ErrorBoundary', 'KeepAlive', 'Transition', 'TransitionGroup', 'Web', 'WebView',
  'NativeIOS', 'NativeAndroid', 'RouterView', 'RouterLink', 'RouterProvider', 'ColorModeProvider', 'Dynamic', 'TextField', 'CanvasRect', 'Tab',
]

const NAMES = [...CANONICAL_PRIMITIVES, ...CONTROL_TAGS]
const TARGETS = ['swift', 'kotlin'] as const

const dir = mkdtempSync(join(tmpdir(), 'pyreon-own-names-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const own = (name: string): string => `import { Text as T } from '@pyreon/primitives'
function ${name}(props: { label: string }) { return <T>{props.label}</T> }
export function App() { return <${name} label="a" /> }`

function result(source: string, target: 'swift' | 'kotlin'): string {
  try {
    return transform(source, { target }).code!
  } catch (e) {
    return (e as Error).message
  }
}

describe.each(TARGETS)('%s: a component of the app with the name of a built-in element', (target) => {
  it.each(NAMES)('%s is called, or the build names it', (name) => {
    const out = result(own(name), target)
    const called = new RegExp(`\\b${name}_?\\(label(?: =|:) "a"\\)`).test(out)

    expect(called || out.includes(`\`<${name}>\` is a component of this app with the name of a built-in element`), out).toBe(true)
  })

  it('stops for a component of another file', () => {
    const files = {
      'heading.tsx': `import { Text } from '@pyreon/primitives'\nexport function Heading(props: { label: string }) { return <Text>{props.label}</Text> }`,
      'app.tsx': `import { Heading } from './heading'\nexport function App() { return <Heading label="a" /> }`,
    }
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
    const compiledModules = Object.keys(files).map((name) => join(dir, name))

    expect(() => transform(files['app.tsx'], { target, filename: join(dir, 'app.tsx'), compiledModules })).toThrow('`<Heading>` is a component of this app')
  })

  it('builds a built-in element that a file of the app passes on, beside an own component of another name', () => {
    const files = {
      'ui.tsx': `import { Text } from '@pyreon/primitives'\nexport { Heading, Text } from '@pyreon/primitives'\nexport function Card(props: { label: string }) { return <Text>{props.label}</Text> }`,
      'page.tsx': `import { Card, Heading, Text } from './ui'\nexport function Page() { return <Heading><Card label="a" /><Text>b</Text></Heading> }`,
    }
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
    const compiledModules = Object.keys(files).map((name) => join(dir, name))

    expect(transform(files['page.tsx'], { target, filename: join(dir, 'page.tsx'), compiledModules }).code).toContain('Card(label')
  })

  it('builds the elements of the core package', () => {
    const source = `import { For, Show, Suspense } from '@pyreon/core'\nimport { signal } from '@pyreon/reactivity'\nimport { Stack, Text } from '@pyreon/primitives'
export function App() { const on = signal(true); return <Stack><Show when={() => on()}><Text>one</Text></Show><For each={['a']} by={(x) => x}>{(x) => <Text>{x}</Text>}</For><Suspense fallback={<Text>two</Text>}><Text>three</Text></Suspense></Stack> }`

    expect(result(source, target)).toContain('three')
  })

  it('builds the built-in element, and a component that no element uses', () => {
    const source = `import { Heading, Text } from '@pyreon/primitives'\nexport function Tabs() { return <Text>page</Text> }\nexport function App() { return <Heading>a</Heading> }`

    expect(result(source, target)).toContain('page')
  })
})

it('the message names both platforms where both have the built-in element', () => {
  for (const target of TARGETS) expect(result(own('Heading'), target)).toContain('a native build for iOS or Android would show the built-in one in its place')
})

it('a component named Text is called on iOS and stops the build for Android', () => {
  expect(result(own('Text'), 'swift')).toContain('Text_(label: "a")')
  expect(result(own('Text'), 'kotlin')).toBe('[Pyreon] input.tsx: Native compiler backend "kotlin" failed in emit: [Pyreon] `<Text>` is a component of this app with the name of a built-in element, and a native build for Android would show the built-in one in its place. Give the component another name, for example `AppText`.')
})
