import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { CANONICAL_PRIMITIVES } from '../canonical-primitives'
import { transform } from './first-party-plugins'

/**
 * `<Text>` where the app declares its own `Text` is that component. It is never the built-in element of the same name
 * (#5303).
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
  it.each(NAMES)('%s is called, and has the built-in Text in it', (name) => {
    const out = result(own(name), target)

    expect(out).toMatch(new RegExp(`\\b${name}_?\\(label(?: =|:) "a"\\)`))
    expect(out).toMatch(/\bText\((?:text = |verbatim: )?(?:"\$\{|"\\\(|props\.|self\.)?label/)
  })

  it('calls a component of another file, next to the built-in one', () => {
    const files = {
      'heading.tsx': `import { Text } from '@pyreon/primitives'\nexport function Heading(props: { label: string }) { return <Text>{props.label}</Text> }`,
      'app.tsx': `import { Heading as Title } from '@pyreon/primitives'\nimport { Heading } from './heading'\nexport function App() { return <Title><Heading label="a" /></Title> }`,
    }
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
    const compiledModules = Object.keys(files).map((name) => join(dir, name))

    const [heading, app] = ['heading.tsx', 'app.tsx'].map((name) => transform(files[name as keyof typeof files], { target, filename: join(dir, name), compiledModules }).code)

    expect(heading).toMatch(/(?:struct|fun) Heading_\b/)
    expect(app).toMatch(/\bHeading_\(label(?: =|:) "a"\)/)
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

it('a component named Text is called on both platforms', () => {
  expect(result(own('Text'), 'swift')).toContain('Text_(label: "a")')
  expect(result(own('Text'), 'kotlin')).toContain('Text_(label = "a")')
})

const FACTORIES = {
  attrs: (name: string, component: string) => `const ${name} = attrs({ name: '${name}', component: ${component} }).attrs({ gap: 8 })`,
  rocketstyle: (name: string, component: string) => `const ${name} = rocketstyle()({ name: '${name}', component: ${component} }).theme({ padding: 8 })`,
}

describe.each(TARGETS)('%s: a component made by a factory, with the name of the element it is built on', (target) => {
  const app = (factory: 'attrs' | 'rocketstyle', name: string, component: string, body: string) =>
    `import { ${factory} } from '@pyreon/${factory}'\nimport { Element } from '@pyreon/elements'\nimport { Button, Text } from '@pyreon/primitives'\n${FACTORIES[factory](name, component)}\nexport function App() { return ${body} }`
  /** The component leaves no name in the output, so its name changes nothing there. */
  const expectSameAsPanel = (factory: 'attrs' | 'rocketstyle', component: string, body: (name: string) => string) => {
    const { code, warnings } = transform(app(factory, 'Panel', component, body('Panel')), { target })

    expect(transform(app(factory, 'Stack', component, body('Stack')), { target })).toEqual({ code, warnings })
    expect(code).toContain('Text(')

    return code
  }

  it.each(['attrs', 'rocketstyle'] as const)('%s: is the element it is built on', (factory) => {
    expectSameAsPanel(factory, 'Element', (name) => `<${name}><Text>a</Text></${name}>`)
  })

  it.each(['attrs', 'rocketstyle'] as const)('%s: is the component inside itself too', (factory) => {
    const code = expectSameAsPanel(factory, 'Element', (name) => `<${name}><${name}><Text>a</Text></${name}></${name}>`)

    // Both have what the factory gives them.
    expect(code.match(factory === 'attrs' ? /spacing: 40|spacedBy\(40/g : /padding\(8/g)).toHaveLength(2)
  })

  it.each(['attrs', 'rocketstyle'] as const)('%s: leaves an element that a package builds on the built-in one alone', (factory) => {
    expectSameAsPanel(factory, 'Button', (name) => `<Element><${name}><Text>a</Text></${name}></Element>`)
  })

  it.each([
    ['<Col>', `import { Col } from '@pyreon/coolgrid'`, '<Col size={3}><Text>a</Text></Col>'],
    ['a preset of kinetic()', `import { kinetic, fade } from '@pyreon/kinetic'\nconst Fade = kinetic('div').preset(fade)`, '<Fade show={() => true}><Text>a</Text></Fade>'],
    ['the node of a flow', `import { createFlow, Flow, type NodeComponentProps } from '@pyreon/flow'\nfunction Node(props: NodeComponentProps<{ label: string }>) { return <div><div>{props.data().label}</div><p>b</p></div> }\nexport function Diagram() { const flow = createFlow({ nodes: [{ id: 'a', type: 'card', position: { x: 0, y: 0 }, data: { label: 'A' } }], edges: [] }); return <Flow instance={flow} nodeTypes={{ card: Node }} /> }`, '<Text>a</Text>'],
  ])('leaves the Stack that a package builds for %s alone', (_, before, body) => {
    const beside = (name: string) => transform(`${before}\n${app('attrs', name, 'Element', body)}`, { target })

    expect(beside('Stack')).toEqual(beside('Panel'))
  })

  it('is itself inside an element of a package, and as the component of a <List>', () => {
    for (const body of [
      (name: string) => `<Col size={3}><${name}><Text>a</Text></${name}></Col>`,
      (name: string) => `<><List data={['a']} component={${name}} valueName="label" /><Text>a</Text></>`,
    ]) {
      const { code } = transform(`import { Col } from '@pyreon/coolgrid'\nimport { List } from '@pyreon/elements'\n${app('attrs', 'Panel', 'Element', body('Panel'))}`, { target })

      expect(transform(`import { Col } from '@pyreon/coolgrid'\nimport { List } from '@pyreon/elements'\n${app('attrs', 'Stack', 'Element', body('Stack'))}`, { target }).code).toBe(code)
      expect(code).toMatch(/spacing: 40|spacedBy\(40/)
    }
  })

  it('is built on another one of the app, whatever that is called', () => {
    for (const name of ['Inline', 'Panel']) {
      const { code, warnings } = transform(`${FACTORIES.attrs(name, 'Element').replace('gap: 8', 'gap: 4, padding: 2')}\n${app('attrs', 'Stack', name, '<Stack><Text>a</Text></Stack>')}`, { target })

      expect(warnings).toEqual([])
      expect(code).toMatch(/spacing: 40|spacedBy\(40/)
      expect(code).toMatch(/\.padding\(/)
    }
  })

  it.each([
    ['of another file', `import { Button } from './ui'`, 'ui.tsx'],
    ['of the same file', 'function Button(props: { label?: string }) { return <Text>{props.label}</Text> }', undefined],
  ])('never takes the built-in <Button> for a component %s with that name', (_, button, file) => {
    if (file !== undefined) writeFileSync(join(dir, file), `import { Text } from '@pyreon/primitives'\nexport function Button(props: { label?: string }) { return <Text>{props.label}</Text> }`)
    for (const [factory, made, message] of [
      ['attrs', FACTORIES.attrs('Tile', 'Button'), `attrs(Button) on 'Tile'`],
      ['rocketstyle', FACTORIES.rocketstyle('Tile', 'Button'), `rocketstyle(...)({ component: Button }) on 'Tile'`],
      ['styled', 'const Tile = styled(Button)`padding: 8px;`', `styled(Button) on 'Tile'`],
    ] as const) {
      const source = `import { Text } from '@pyreon/primitives'\nimport { ${factory} } from '@pyreon/${factory === 'styled' ? 'styler' : factory}'\n${button}\n${made}\nexport function App() { return <Tile><Text>a</Text></Tile> }`
      writeFileSync(join(dir, 'tile.tsx'), source)
      const { code, warnings } = transform(source, {
        target,
        filename: join(dir, 'tile.tsx'),
        compiledModules: [join(dir, 'tile.tsx'), ...(file === undefined ? [] : [join(dir, file)])],
      })

      expect(code).not.toMatch(/\bButton(?:\(onClick| \{|\(action)/)
      // The name is the one in the file, whatever the component is called in native code.
      expect(warnings.join('\n')).toContain(message)
      expect(warnings.join('\n')).not.toContain('Button_')
    }
  })

  it('is named with its place when it is built on itself', () => {
    const itself = app('attrs', 'Stack', 'Stack', '<Stack><Text>a</Text></Stack>')
    const pair = `${app('attrs', 'Stack', 'Inline', '<Stack><Text>a</Text></Stack>')}\n${FACTORIES.attrs('Inline', 'Stack')}`

    for (const source of [itself, pair]) expect(() => transform(source, { target, filename: 'app.tsx' })).toThrow(/app\.tsx:5:32: .*`<Stack>` is built on itself/s)
  })
})
