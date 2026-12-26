/**
 * The imports the plugin adds for a module's JSX: the canonical primitives a
 * module uses without importing them. (`sanitizer-injection.test.ts` holds the
 * import that comes with `innerHTML`.)
 *
 * A missing import is a build that ends in "Text is not defined" in the
 * browser, a false one a name declared twice or a package that is not there.
 * So what these specs hold is that quotes, slashes and comments in the text
 * around a tag decide neither.
 */
import { parseSync } from 'oxc-parser'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import pyreonPlugin from '../index'

const parses = vi.hoisted(() => ({ count: 0 }))

vi.mock('../oxc-parse', async (original) => {
  const real = await original<typeof import('../oxc-parse')>()
  return {
    ...real,
    parseOxc: (...args: Parameters<typeof real.parseOxc>) => {
      parses.count++
      return real.parseOxc(...args)
    },
  }
})

beforeEach(() => {
  parses.count = 0
})

type Transform = (
  this: { warn: () => void; resolve: () => Promise<null> },
  code: string,
  id: string,
) => Promise<{ code: string } | undefined>

/** The production output of `code`. */
async function build(code: string): Promise<string> {
  const plugin = pyreonPlugin()
  const config = plugin.config as (user: object, env: object) => unknown
  config({ root: '/app' }, { command: 'build' })
  const out = await (plugin.transform as unknown as Transform).call(
    { warn() {}, resolve: async () => null },
    code,
    '/app/src/a.tsx',
  )

  return out?.code ?? code
}

/** Every import the output has from the packages the plugin adds imports of: `source: names`. */
function importsOf(out: string): string[] {
  const parsed = parseSync('out.tsx', out, { sourceType: 'module' })
  expect(parsed.errors).toEqual([])
  const found: string[] = []
  for (const s of parsed.program.body) {
    if (s.type !== 'ImportDeclaration' || !/^@pyreon\/(?:primitives|core)$/.test(s.source.value)) {
      continue
    }
    // The compiler's own helpers start with an underscore.
    const names = s.specifiers
      .map((sp) => out.slice(sp.start, sp.end))
      .filter((n) => !n.startsWith('_'))
    if (names.length > 0) found.push(`${s.source.value}: ${names.join(' ')}`)
  }

  return found
}

describe('a primitive that nothing declares is imported', () => {
  const PRIMITIVES = '@pyreon/primitives'

  it.each<[string, string, string[]]>([
    [
      'behind a URL in JSX text',
      'export const A = () => <div>See https://pyreon.dev <Text>docs</Text></div>',
      [`${PRIMITIVES}: Text`],
    ],
    [
      'behind an apostrophe in JSX text',
      "export const A = () => <div>It's <Text>here</Text></div>",
      [`${PRIMITIVES}: Text`],
    ],
    [
      'behind an opening comment in JSX text',
      'export const A = () => <div>src/*.ts <Text>files</Text></div>',
      [`${PRIMITIVES}: Text`],
    ],
    [
      'behind a quote in a regular expression',
      'export const q = /[\'"`]/\nexport const A = () => <Text>x</Text>',
      [`${PRIMITIVES}: Text`],
    ],
    [
      'inside an interpolation of a template literal',
      'export const A = () => <X v={`${render(<Text>x</Text>)}`} />',
      [`${PRIMITIVES}: Text`],
    ],
    [
      'with a comment before its name',
      'export const A = () => </* the title */ Text>x</Text>',
      [`${PRIMITIVES}: Text`],
    ],
    [
      'with type arguments',
      "import { rows } from './rows'\nexport const A = () => <For<Row> each={rows} by={(r) => r.id}>{(r) => <p>{r.id}</p>}</For>",
      ['@pyreon/core: For'],
    ],
    [
      'while an import of it is commented out',
      "// import { Text } from './text'\nexport const A = () => <Text>x</Text>",
      [`${PRIMITIVES}: Text`],
    ],
    [
      'while an import of it stands in a template literal',
      "export const s = `import { Text } from './text'`\nexport const A = () => <Text>x</Text>",
      [`${PRIMITIVES}: Text`],
    ],
    [
      'while a declaration of it stands in a comment',
      '/*\nconst Text = 1\n*/\nexport const A = () => <Text>x</Text>',
      [`${PRIMITIVES}: Text`],
    ],
    [
      'while another function declares one for itself',
      'function B() {\n  const Text = pick()\n  return <Text>b</Text>\n}\nexport const A = () => <Text>{B()}</Text>',
      [`${PRIMITIVES}: Text`],
    ],
    [
      'while a destructured key of that name gets another name',
      'const { Text: Mine } = form\nexport const A = () => <Text>{Mine}</Text>',
      [`${PRIMITIVES}: Text`],
    ],
    [
      'while only a type of that name is imported',
      "import type { Text } from './text'\nexport const A = () => <Text>x</Text>",
      [`${PRIMITIVES}: Text`],
    ],
    [
      'while a list of imports has only its type',
      "import { type Text, other } from './text'\nexport const A = () => <Text>{other}</Text>",
      [`${PRIMITIVES}: Text`],
    ],
    [
      'with a space before its name',
      'export const A = () => < Text>x</Text>',
      [`${PRIMITIVES}: Text`],
    ],
    [
      'with a comment behind its name',
      'export const A = () => <Text/* big */>x</Text>',
      [`${PRIMITIVES}: Text`],
    ],
    [
      'in every place a value can stand',
      `export const A = (p) => (
  <main>
    {p.a ? <Text>a</Text> : <Stack />}
    {p.b && <Inline />}
    {p.rows.map((r) => <Button key={r}>{r}</Button>)}
    <X icon={<Toggle value={p.on} />} {...{ footer: <Press>x</Press> }} />
  </main>
)`,
      [`${PRIMITIVES}: Button Inline Press Stack Text Toggle`],
    ],
    [
      'next to one that is declared',
      "import { Text } from './text'\nexport const A = () => <Stack><Text>x</Text></Stack>",
      [`${PRIMITIVES}: Stack`],
    ],
  ])('%s', async (_, code, expected) => {
    expect(importsOf(await build(code))).toEqual(expected)
  })
})

describe('a name that the module declares keeps its meaning', () => {
  it.each<[string, string]>([
    ['a parameter', 'export const A = (Text) => <Text>x</Text>'],
    ['a destructured parameter', 'export const A = ({ as: Text = P }) => <Text>x</Text>'],
    ['a rest element', 'export const A = ([, ...Text]) => <Text>x</Text>'],
    [
      'a var in a block, used outside of it',
      'export function A() {\n  if (big) { var Text = H1 }\n  return <Text>x</Text>\n}',
    ],
    [
      'a declaration below the use',
      'export const A = () => <Text>x</Text>\nfunction Text() { return null }',
    ],
    [
      'the second declarator of a statement',
      'const a = 1, Text = pick(a)\nexport const A = () => <Text>x</Text>',
    ],
    ['a class', 'class Text {}\nexport const A = () => <Text>x</Text>'],
    [
      'a class expression inside itself',
      'export const T = class Text { view = () => <Text>x</Text> }',
    ],
    [
      'a function expression inside itself',
      'export const T = function Text() { return <Text>x</Text> }',
    ],
    ['an enum', 'enum Text { a }\nexport const A = () => <Text>x</Text>'],
    [
      'the variable of a loop',
      'export function A() {\n  for (const Text of all) push(<Text>x</Text>)\n}',
    ],
    [
      'the variable of a counting loop',
      'export function A() {\n  for (let Text = first; Text; Text = Text.next) push(<Text>x</Text>)\n}',
    ],
    [
      'the variable of a loop over keys',
      'export function A() {\n  for (const Text in all) push(<Text>x</Text>)\n}',
    ],
    [
      'the variable of a catch',
      'export function A() {\n  try { go() } catch (Text) { return <Text>x</Text> }\n}',
    ],
    [
      'a declaration in a switch',
      'export function A(k) {\n  switch (k) { case 1: const Text = H1; return <Text>x</Text> }\n}',
    ],
    [
      'a var in a static block',
      'export class K { static { var Text = H1; push(<Text>x</Text>) } }',
    ],
    [
      'an import with a comment in its braces',
      "import { /* } */ Text } from './text'\nexport const A = () => <Text>x</Text>",
    ],
    ['a namespace import', "import * as Text from './text'\nexport const A = () => <Text>x</Text>"],
    ['an import by assignment', 'import Text = UI.Text\nexport const A = () => <Text>x</Text>'],
    ['a default import', "import Text from './text'\nexport const A = () => <Text>x</Text>"],
  ])('%s', async (_, code) => {
    expect(importsOf(await build(code))).toEqual([])
  })

  it('a member of an object is no primitive', async () => {
    expect(importsOf(await build('export const A = () => <Text.Title>x</Text.Title>'))).toEqual([])
  })

  it('a type argument is no tag', async () => {
    const code = "type Text = 'a' | 'b'\nexport const A = () => <X v={make<Text>('a')} />"
    expect(importsOf(await build(code))).toEqual([])
  })
})

describe('the import goes where the module imports from that package', () => {
  it('not into an import that stands in a string', async () => {
    const example = 'export const s = "import { Stack } from \'@pyreon/primitives\'"\n'
    const out = await build(`${example}export const A = () => <Text>{s}</Text>`)
    expect(out).toContain(example)
    expect(importsOf(out)).toEqual(['@pyreon/primitives: Text'])
  })

  it('next to an import of types, which cannot carry a value', async () => {
    const out = await build(
      "import type { TextProps } from '@pyreon/primitives'\nexport const A = (p: TextProps) => <Text {...p} />",
    )
    expect(importsOf(out)).toEqual(['@pyreon/primitives: Text', '@pyreon/primitives: TextProps'])
  })

  it('next to a namespace import, which has no list to extend', async () => {
    const out = await build(
      "import * as P from '@pyreon/primitives'\nexport const A = () => <Text><P.Stack /></Text>",
    )
    expect(importsOf(out)).toEqual(['@pyreon/primitives: Text', '@pyreon/primitives: * as P'])
  })

  it('into the list of the existing import, whose aliases stay', async () => {
    const out = await build(
      "import { Stack as Box, Inline } from '@pyreon/primitives'\nexport const A = () => <Box><Inline /><Text>x</Text></Box>",
    )
    expect(importsOf(out)).toEqual(['@pyreon/primitives: Inline Stack as Box Text'])
  })
})

describe('the parse', () => {
  it('is not needed for a module without primitives and innerHTML', async () => {
    await build('export const A = () => <div class="x">hi</div>')
    expect(parses.count).toBe(0)
  })

  it('is shared by all that read the module', async () => {
    await build(
      "import { signal } from '@pyreon/reactivity'\nexport const count = signal(0)\nexport const A = () => <Text><p innerHTML={html()} /></Text>",
    )
    expect(parses.count).toBe(1)
  })

  it('decides nothing for a module with a syntax error', async () => {
    const code = 'export const A = () => <Text>x</Text>\nconst = 1'
    expect(await build(code).catch(() => code)).not.toContain('@pyreon/primitives')
  })
})
