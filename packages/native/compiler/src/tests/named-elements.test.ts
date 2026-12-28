/** An element, and a function of the framework, is what its name stands for: how a file imports or names it changes nothing. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createContext, runInContext } from 'node:vm'
import { afterAll, describe, expect, it } from 'vitest'
import { PACKAGE_REEXPORTS } from '../package-reexports'
import type { TargetLanguage } from '../types'
import { transform } from './first-party-plugins'

const TARGETS: readonly TargetLanguage[] = ['swift', 'kotlin']

const root = mkdtempSync(join(tmpdir(), 'pyreon-named-elements-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** Compile the first of `files` for `target` beside the others, all of them compiled. */
function compileApp(files: Readonly<Record<string, string>>, target: TargetLanguage): { readonly code?: string | undefined; readonly warnings: readonly string[] } {
  const dir = mkdtempSync(join(root, 'app-'))
  const paths = Object.entries(files).map(([name, text]) => {
    const path = join(dir, name)
    writeFileSync(path, text)

    return path
  })

  return transform(Object.values(files)[0]!, { target, filename: paths[0]!, compiledModules: paths })
}

/** Run `compile`, and fail when it does not come to an end: a test's own limit does not stop a loop. */
const withinSeconds = <T>(compile: () => T): T => runInContext('compile()', createContext({ compile }), { timeout: 10_000 }) as T

const app = (body: string) => `export function App() { return ${body} }`

describe.each(TARGETS)('%s: an element is the one its name stands for', (target) => {
  const emitted = (source: string) => {
    const { code, warnings } = transform(source, { target })
    expect(warnings).toEqual([])

    return code
  }

  const STACK = `import { Stack, Text } from '@pyreon/primitives'\n${app('<Stack direction="row"><Text>a</Text></Stack>')}`
  const GRID = `import { Container, Row } from '@pyreon/coolgrid'\nimport { Text } from '@pyreon/primitives'\n${app('<Container><Row><Text>a</Text></Row></Container>')}`
  const ELEMENT = `import { Element, Text } from '@pyreon/elements'\n${app('<Element direction="rows"><Text>a</Text></Element>')}`

  it.each([
    ['primitives: a renamed import', STACK, `import { Stack as Box, Text as T } from '@pyreon/primitives'\n${app('<Box direction="row"><T>a</T></Box>')}`],
    ['primitives: a namespace', STACK, `import * as P from '@pyreon/primitives'\n${app('<P.Stack direction="row"><P.Text>a</P.Text></P.Stack>')}`],
    ['primitives: a constant', STACK, `import { Stack, Text } from '@pyreon/primitives'\nconst Tile = Stack\n${app('<Tile direction="row"><Text>a</Text></Tile>')}`],
    ['primitives: a constant of a namespace', STACK, `import * as P from '@pyreon/primitives'\nconst Tile = P.Stack\n${app('<Tile direction="row"><P.Text>a</P.Text></Tile>')}`],
    ['coolgrid: a renamed import', GRID, `import { Container as Grid, Row as Line } from '@pyreon/coolgrid'\nimport { Text } from '@pyreon/primitives'\n${app('<Grid><Line><Text>a</Text></Line></Grid>')}`],
    ['coolgrid: through @pyreon/meta', GRID, `import { Container, Row } from '@pyreon/meta'\nimport { Text } from '@pyreon/primitives'\n${app('<Container><Row><Text>a</Text></Row></Container>')}`],
    ['elements: a renamed import', ELEMENT, `import { Element as El, Text as T } from '@pyreon/elements'\n${app('<El direction="rows"><T>a</T></El>')}`],
    ['elements: a namespace', ELEMENT, `import * as E from '@pyreon/elements'\n${app('<E.Element direction="rows"><E.Text>a</E.Text></E.Element>')}`],
  ])('%s', (_how, plain, source) => {
    expect(emitted(source)).toBe(emitted(plain))
  })

  it('a constant for a component of the app is that component', () => {
    const parts = (tile: string, rest = '') => `import { Stack, Text } from '@pyreon/primitives'
function Card(props: { title: string }) { return <Text>{props.title}</Text> }
${rest}${app(`<Stack><${tile} title="a" /></Stack>`)}`
    expect(emitted(parts('Tile', 'const Tile = Card\n'))).toBe(emitted(parts('Card')))
  })

  it.each([
    ['a constant', `import { Stack } from '@pyreon/primitives'\nimport { signal } from '@pyreon/reactivity'\nexport const Row = Stack\nexport const cell = signal`],
    ['a constant of a namespace', `import * as P from '@pyreon/primitives'\nimport * as R from '@pyreon/reactivity'\nexport const Row = P.Stack\nexport const cell = R.signal`],
    ['a renamed export', `export { Stack as Row } from '@pyreon/primitives'\nexport { signal as cell } from '@pyreon/reactivity'`],
  ])('another file passes them on as %s', (_how, parts) => {
    const page = (lines: string, row: string, cell: string) => `${lines}\nimport { Text } from '@pyreon/primitives'\nexport function App() { const n = ${cell}(1); return <${row} direction="row"><Text>{n()}</Text></${row}> }`
    const plain = emitted(page(`import { Stack } from '@pyreon/primitives'\nimport { signal } from '@pyreon/reactivity'`, 'Stack', 'signal'))
    const { code, warnings } = compileApp({ 'app.tsx': page(`import { Row, cell } from './parts'`, 'Row', 'cell'), 'parts.tsx': parts }, target)

    expect(warnings).toEqual([])
    expect(code).toBe(plain)
  })

  it('a component of another file under a constant stops the build, with the name to import', () => {
    const files = {
      'app.tsx': `import { Tile } from './parts'\n${app('<Tile title="a" />')}`,
      'parts.tsx': `import { Text } from '@pyreon/primitives'\nexport function Card(props: { title: string }) { return <Text>{props.title}</Text> }\nexport const Tile = Card`,
    }
    expect(() => compileApp(files, target)).toThrow(/`Tile` is imported from '.\/parts' under another name than the component `Card`/)
  })

  it.each([
    ['<Card title="a" />', 'Card'],
    ['<Stack><Kit.Card /></Stack>', 'Kit.Card'],
  ])('%s, which nothing declares, stops the build with its line and what to write', (body, name) => {
    const stops = () => transform(`\n${app(body)}`, { target, filename: 'src/App.tsx' })
    expect(stops).toThrow(/src\/App\.tsx:2:\d+: /)
    expect(stops).toThrow(`\`<${name}>\` is neither imported nor declared in this file, and no built-in element has that name. Import it, or \`declare\` it`)
    expect(stops).toThrow('does not read `jsxAutoImport.mappings`')
  })

  it.each([
    ["import { MapPin } from './native-views'\n", '<MapPin />'],
    ['declare const MapPin: () => VNodeChild\n', '<MapPin />'],
    ['declare function MapPin(): VNodeChild\n', '<MapPin />'],
    ['', '<VStack><Text>a</Text></VStack>'],
    ['', '<Element><Heading>a</Heading></Element>'],
    ['', `<Stack><${target === 'swift' ? 'NativeAndroid' : 'NativeIOS'}><MapPin /></${target === 'swift' ? 'NativeAndroid' : 'NativeIOS'}></Stack>`],
  ])('%s%s builds', (head, body) => {
    expect(() => transform(head + app(body), { target })).not.toThrow()
  })

  it('a function of another file under a constant is called as it is', () => {
    const files = {
      'app.tsx': `import { Text } from '@pyreon/primitives'\nimport { add } from './parts'\n${app('<Text>{add(1, 2)}</Text>')}`,
      'parts.tsx': `export function sum(a: number, b: number): number { return a + b }\nexport const add = sum`,
    }
    expect(compileApp(files, target).code).toContain('add(1')
    expect(compileApp({ 'parts.tsx': files['parts.tsx'] }, target).code).toMatch(/\badd = (?:::)?sum\b/)
  })

  it.each([
    ['attrs', '40', (component: string) => `import { attrs } from '@pyreon/attrs'\nconst Stack = attrs({ name: 'Stack', component: ${component} }).attrs({ gap: 8 })`],
    ['rocketstyle', '8', (component: string) => `import { rocketstyle } from '@pyreon/rocketstyle'\nconst Stack = rocketstyle()({ name: 'Stack', component: ${component} }).theme({ padding: 8 })`],
    ['styled', '8', (component: string) => `import { styled } from '@pyreon/styler'\nconst Stack = styled(${component})\`padding: 8px;\``],
  ])('%s: a component can have the name of the element it is built on', (_factory, value, declared) => {
    const page = (lines: string, base: string) => `${lines}\nimport { Text } from '@pyreon/primitives'\n${declared(base)}\n${app('<Stack><Text>a</Text></Stack>')}`
    const panel = emitted(page(`import { Stack as Base } from '@pyreon/primitives'`, 'Base').replaceAll(/\bStack(?= =|>)/g, 'Panel'))

    expect(panel).toMatch(new RegExp(`(?:spacing: |spacedBy\\(|padding\\()${value}\\b`))
    expect(emitted(page(`import { Stack as Base } from '@pyreon/primitives'`, 'Base'))).toBe(panel)
    expect(emitted(page(`import * as P from '@pyreon/primitives'`, 'P.Stack'))).toBe(panel)
  })

  it.each([
    ['two constants', { 'app.tsx': `const A = B\nconst B = A\n${app('<A />')}` }],
    ['a constant of itself', { 'app.tsx': `const A = A\n${app('<A />')}` }],
    ['two typed constants', { 'app.tsx': `const A = B<string>\nconst B = A<string>\n${app('<A />')}` }],
    ['a typed constant of itself', { 'app.tsx': `const A = A<string>\n${app('<A />')}` }],
    ['a way into a circle', { 'app.tsx': `const A = B\nconst B = C\nconst C = B\n${app('<A />')}` }],
    ['a member that leads back', { 'app.tsx': `import * as other from './other'\nexport const A = other.A\n${app('<A />')}`, 'other.tsx': `import * as app from './app'\nexport const A = app.A` }],
    ['a member of the file itself', { 'app.tsx': `import * as me from './app'\nexport const A = me.A\n${app('<A />')}` }],
    ['files that pass a name to each other', { 'app.tsx': `import { A } from './a'\n${app('<A />')}`, 'a.tsx': `export { A } from './b'`, 'b.tsx': `export { A } from './a'` }],
    ['files that pass everything to each other', { 'app.tsx': `import { A } from './a'\n${app('<A />')}`, 'a.tsx': `export * from './b'`, 'b.tsx': `export * from './a'` }],
    ['constants of two files', { 'app.tsx': `import { A } from './a'\n${app('<A />')}`, 'a.tsx': `import { A as B } from './b'\nexport const A = B`, 'b.tsx': `import { A as B } from './a'\nexport const A = B` }],
  ])('a circle of names comes to an end: %s', (_what, files) => {
    const outcome = withinSeconds(() => {
      try {
        return compileApp(files, target).code
      } catch (error) {
        return (error as Error).message
      }
    })
    expect(outcome).not.toContain('Maximum call stack')
    // Nothing declares a component here: the output keeps the name, or the build names it.
    expect(outcome).toMatch(/\bA\(\)|`A`/)
  })

  it.each([
    ['under its own name', `import { Text } from '@acme/kit'`, 'Text'],
    ['under another name', `import { Text as Label } from '@acme/kit'`, 'Label'],
  ])('another package that calls an element as a built-in one does stops the build, %s', (_how, line, tag) => {
    const source = `${line}\nimport { Stack } from '@pyreon/primitives'\n${app(`<Stack><${tag}>a</${tag}></Stack>`)}`
    expect(() => transform(source, { target })).toThrow(`\`<${tag}>\``)
    expect(() => transform(source, { target })).toThrow('@acme/kit')
  })

  it('a link and the place of the pages are the ones of the router, and of no other package', () => {
    const link = (from: string) => `import { Link } from '${from}'\nimport { Stack } from '@pyreon/primitives'\n${app('<Stack><Link to="/a">a</Link></Stack>')}`
    const { code, warnings } = transform(link('@pyreon/router'), { target })
    expect(warnings).toEqual([])
    expect(code).toContain('PyreonLink(')
    expect(code).toBe(transform(link('@pyreon/primitives'), { target }).code)
    expect(() => transform(link('@acme/kit'), { target })).toThrow('`<Link>` is `Link` of @acme/kit')
    expect(() => transform(`import { RouterView } from '@acme/kit'\n${app('<RouterView />')}`, { target })).toThrow('`<RouterView>` is `RouterView` of @acme/kit')
  })
})

describe.each(TARGETS)('%s: a function is the one its name stands for', (target) => {
  const emitted = (source: string) => transform(`${source.includes('@pyreon/primitives') ? '' : UI}${source}`, { target })
  const UI = `import { Button, Text } from '@pyreon/primitives'\n`
  const COUNTER = `import { batch, computed, signal, untrack } from '@pyreon/reactivity'
import { onMount } from '@pyreon/core'
export function App() {
  const count = signal(1)
  const doubled = computed(() => count() * 2)
  onMount(() => { count.set(untrack(() => count()) + 1) })
  return <Button onPress={() => batch(() => count.set(2))}><Text>{doubled()}</Text></Button>
}`

  it.each([
    [
      'renamed imports',
      `import { batch as together, computed as derive, signal as cell, untrack as quiet } from '@pyreon/reactivity'
import { onMount as ready } from '@pyreon/core'
export function App() {
  const count = cell(1)
  const doubled = derive(() => count() * 2)
  ready(() => { count.set(quiet(() => count()) + 1) })
  return <Button onPress={() => together(() => count.set(2))}><Text>{doubled()}</Text></Button>
}`,
    ],
    [
      'namespaces',
      `import * as R from '@pyreon/reactivity'
import * as Core from '@pyreon/core'
export function App() {
  const count = R.signal(1)
  const doubled = R.computed(() => count() * 2)
  Core.onMount(() => { count.set(R.untrack(() => count()) + 1) })
  return <Button onPress={() => R.batch(() => count.set(2))}><Text>{doubled()}</Text></Button>
}`,
    ],
  ])('%s', (_how, source) => {
    const plain = emitted(COUNTER)
    expect(plain.warnings).toEqual([])
    expect(emitted(source)).toEqual(plain)
  })

  it.each([
    ['a parameter', `const twice = (signal: (n: number) => number, n: number): number => signal(signal(n))\nexport function App() { return <Text>{twice((n) => n + 1, 2)}</Text> }`, 'twice'],
    ['a function inside a component', `export function App() { const computed = (n: number): number => n * 2\n  const four = computed(2)\n  return <Text>{four}</Text> }`, 'computed_(2'],
    ['a function of the file', `function batch(n: number): number { return n * 2 }\nexport function App() { return <Text>{batch(2)}</Text> }`, 'batch_(2'],
  ])("%s with the name of the framework's is the app's", (_what, source, call) => {
    const { code, warnings } = emitted(source)
    expect(warnings).toEqual([])
    expect(code).toContain(call)
  })
})

describe.each(TARGETS)('%s: a function of @pyreon/reactivity is that function from every package that passes it on', (target) => {
  /** One component for each of the four, with the import as `line` and the function called `name`. */
  const component = (line: string, exported: string, name: string) => {
    const own = ['signal', 'computed', 'effect', 'batch'].filter((other) => other !== exported)
    const call = (fn: string) => (fn === exported ? name : fn)

    return `${line}
import { ${own.join(', ')} } from '@pyreon/reactivity'
import { Button, Text } from '@pyreon/primitives'
export function App() {
  const count = ${call('signal')}(0)
  const doubled = ${call('computed')}(() => count() * 2)
  ${call('effect')}(() => { console.log(count()) })
  return <Button onPress={() => ${call('batch')}(() => { count.set(1); count.set(2) })}><Text>{doubled()}</Text></Button>
}`
  }

  const passedOn = Object.entries(PACKAGE_REEXPORTS).flatMap(([module, homes]) =>
    (homes['@pyreon/reactivity'] ?? '')
      .split(' ')
      .map((entry) => entry.split('=') as [string, string?])
      .filter(([name, declared]) => ['signal', 'computed', 'effect', 'batch'].includes(declared ?? name))
      .map(([name, declared]) => [name, module, declared ?? name] as const),
  )

  it.each(passedOn)('%s of %s', (name, module, declared) => {
    const plain = transform(component(`import { ${declared} } from '@pyreon/reactivity'`, declared, declared), { target })
    expect(plain.warnings).toEqual([])
    expect(transform(component(`import { ${name} } from '${module}'`, declared, name), { target })).toEqual(plain)
    expect(transform(component(`import { ${name} as own } from '${module}'`, declared, 'own'), { target })).toEqual(plain)
  })

  it('@pyreon/store passes all four on', () => {
    expect(passedOn.filter(([, module]) => module === '@pyreon/store').map(([name]) => name)).toEqual(['batch', 'computed', 'effect', 'signal'])
  })
})
