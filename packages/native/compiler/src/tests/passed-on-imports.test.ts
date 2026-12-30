import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

/**
 * A page that imports an element from a file of the app which only passes it on compiles like the page that imports it
 * from the package: the same code and the same warnings, however the file writes it.
 */

const root = mkdtempSync(join(tmpdir(), 'pyreon-passed-on-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const TARGETS = ['swift', 'kotlin'] as const
let seq = 0

/** `files` written to a folder of their own, and `app.tsx` compiled. */
function compile(files: Record<string, string>, target: 'swift' | 'kotlin'): { code: string; warnings: string[] } {
  const dir = join(root, `p${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const compiledModules = Object.keys(files).filter((name) => name.endsWith('.tsx')).map((name) => join(dir, name))
  const { code, warnings } = transform(files['app.tsx']!, { target, filename: join(dir, 'app.tsx'), compiledModules })

  return { code: code!, warnings }
}

const page = (imports: string, heading = 'Heading'): string => `${imports}
import { signal } from '@pyreon/reactivity'
export function App() {
  const on = signal(true)
  return <Stack><${heading}>title</${heading}><Show when={() => on()}><Text>text</Text></Show><Button onPress={() => { on.set(false) }}>hide</Button></Stack>
}`

const DIRECT = page("import { Button, Heading, Stack, Text } from '@pyreon/primitives'\nimport { Show } from '@pyreon/core'")
const FROM_UI = page("import { Button, Heading, Show, Stack, Text } from './ui'")
const CORE = "export { Show } from '@pyreon/core'"

const FORMS: Record<string, Record<string, string>> = {
  'by name': { 'ui.ts': `export { Button, Heading, Stack, Text } from '@pyreon/primitives'\n${CORE}`, 'app.tsx': FROM_UI },
  'export * of one package': { 'ui.ts': `export * from '@pyreon/primitives'\n${CORE}`, 'app.tsx': FROM_UI },
  'export * of two packages': { 'ui.ts': "export * from '@pyreon/primitives'\nexport * from '@pyreon/core'", 'app.tsx': FROM_UI },
  'through two files': { 'base.ts': "export * from '@pyreon/primitives'", 'ui/index.ts': `export * from '../base'\n${CORE}`, 'app.tsx': FROM_UI },
  'imported, then exported': { 'ui.ts': `import { Button, Heading, Stack, Text } from '@pyreon/primitives'\nexport { Button, Heading, Stack, Text }\n${CORE}`, 'app.tsx': FROM_UI },
  'from a .tsx file': { 'ui.tsx': `export { Button, Heading, Stack, Text } from '@pyreon/primitives'\n${CORE}`, 'app.tsx': FROM_UI },
  'under another name': {
    'ui.ts': `export { Button, Heading as Title, Stack, Text } from '@pyreon/primitives'\n${CORE}`,
    'app.tsx': page("import { Button, Show, Stack, Text, Title } from './ui'", 'Title'),
  },
  'renamed by the page': { 'ui.ts': `export * from '@pyreon/primitives'\n${CORE}`, 'app.tsx': page("import { Button, Heading as Title, Show, Stack, Text } from './ui'", 'Title') },
  'as the default export': {
    'ui.ts': `import { Heading } from '@pyreon/primitives'\nexport default Heading\nexport { Button, Stack, Text } from '@pyreon/primitives'\n${CORE}`,
    'app.tsx': page("import Title, { Button, Show, Stack, Text } from './ui'", 'Title'),
  },
}

describe.each(TARGETS)('%s: an element that a file of the app passes on', (target) => {
  it.each(Object.keys(FORMS))('%s: compiles like the import from the package', (form) => {
    const direct = compile({ 'app.tsx': DIRECT }, target)

    expect(direct.warnings).toEqual([])
    expect(compile(FORMS[form]!, target)).toEqual(direct)
  })

  it('a name that the file declares itself stays the component of the app, beside passed-on ones', () => {
    const { code, warnings } = compile({
      'ui.tsx': "import { Text } from '@pyreon/primitives'\nexport { Stack, Text } from '@pyreon/primitives'\nexport function Card(props: { label: string }) { return <Text>{props.label}</Text> }",
      'app.tsx': `import { Card, Stack, Text } from './ui'\nexport function App() { return <Stack><Card label="a" /><Text>b</Text></Stack> }`,
    }, target)

    expect(warnings).toEqual([])
    expect(code).toContain(target === 'swift' ? 'Card(label: "a")' : 'Card(label = "a")')
  })

  it('an own component with the name of a built-in element is not taken for the passed-on one', () => {
    const { code, warnings } = compile({
      'ui.tsx': "import { Text } from '@pyreon/primitives'\nexport * from '@pyreon/primitives'\nexport function Heading(props: { label: string }) { return <Text>{props.label}</Text> }",
      'app.tsx': `import { Heading } from './ui'\nexport function App() { return <Heading label="a" /> }`,
    }, target)

    expect(warnings).toEqual([])
    expect(code).toContain(target === 'swift' ? 'Heading_(label: "a")' : 'Heading_(label = "a")')
  })

  it("a name of someone else's package stops the build and names the package", () => {
    const app = `import { Fancy } from './ui'\nexport function App() { return <Fancy /> }`

    expect(() => compile({ 'ui.ts': "export * from 'some-ui'", 'app.tsx': app }, target)).toThrow("which passes it on from the package 'some-ui' (`export *`)")
    expect(() => compile({ 'ui.ts': "export { Fancy } from 'some-ui'", 'app.tsx': app }, target)).toThrow("which re-exports `Fancy` from the package 'some-ui'")
  })
})

describe.each(TARGETS)('%s: what stands behind the import stays a statement of its own', (target) => {
  const body = `export function App() { onMount(() => { console.log('up') }); return <Text>a</Text> }`
  const BEHIND: Record<string, (from: string) => string> = {
    'on the same line': (from) => `import { onMount } from '${from}'; import { Text } from '@pyreon/primitives'\n${body}`,
    'a line that starts with ;[': (from) => `import { Text } from '@pyreon/primitives'\nimport { onMount } from '${from}'\n;[1, 2].forEach((x) => { console.log(x) })\n${body}`,
    'a line that starts with ;(': (from) => `import { Text } from '@pyreon/primitives'\nimport { onMount } from '${from}'\n;(() => { console.log(1) })()\n${body}`,
  }

  it.each(Object.keys(BEHIND))('%s', (form) => {
    const files = { 'lib.ts': "export { onMount } from '@pyreon/core'", 'app.tsx': BEHIND[form]!('./lib') }

    expect(compile(files, target)).toEqual(compile({ 'app.tsx': BEHIND[form]!('@pyreon/core') }, target))
  })
})

it('an error names the line of the file as written', () => {
  const files = {
    'ui.ts': "export { Text } from '@pyreon/primitives'",
    'app.tsx': `import {
  Text,
} from './ui'
import { createRouter } from '@pyreon/router'
const router = createRouter({ routes: [] })
export function App() { return <Text>{router.currentRoute().path}</Text> }`,
  }

  for (const target of TARGETS) expect(() => compile(files, target)).toThrow('app.tsx:5:16: this `createRouter(…)`')
})

it('the Swift and the Kotlin of a passed-on page build', () => {
  const swift = validateSwiftWithStubs(compile(FORMS['export * of two packages']!, 'swift').code)
  const kotlin = validateKotlin(compile(FORMS['export * of two packages']!, 'kotlin').code)

  expect([swift.error ?? '', kotlin.error ?? '']).toEqual(['', ''])
})
