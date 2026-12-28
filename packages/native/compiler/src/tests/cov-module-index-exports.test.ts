// Coverage: module-index.ts — the export shapes and refusals of cross-file resolution that the native-cross-file-*
// suites do not write. Each project is compiled the way the CLI compiles it (one module index per target, every file
// with its real path), from memory, and the assertion is the warning that names the import or the emitted name it
// resolves to:
//
//   - re-export chains that end nowhere: a re-export from a sibling that does not exist, from a package, of a namespace
//     import, and an `export default` asked for a named export;
//   - a home `.tsx` the build does not compile (outside its input set), against a `.ts` one;
//   - a namespace import used only in TYPES (declares nothing natively, so it is not named);
//   - two components of one sibling typed by the SAME struct: it travels once;
//   - the module's own value exports (`exportedValueNames`): `export default <identifier>`, `export default function`,
//     `export { a }`, and a re-export `export { b } from`, which declares nothing here.
import { describe, expect, it } from 'vitest'
import { compareBuildPaths, createModuleIndex, exportedValueNames } from '../module-index'
import { parseSync } from 'oxc-parser'
import { transformOrRefusal } from './first-party-plugins'

type Target = 'swift' | 'kotlin'

/** Compile `files` (absolute paths) with one in-memory module index per target; `compiled` defaults to every `.tsx`. */
function build(files: Record<string, string>, compiled?: string[]) {
  const readModule = (p: string): string | undefined => files[p]
  const inputs = compiled ?? Object.keys(files).filter((p) => p.endsWith('.tsx'))
  const out: Record<string, Record<Target, { code: string; warnings: string[] }>> = {}
  for (const target of ['swift', 'kotlin'] as const) {
    const moduleIndex = createModuleIndex({ readModule, compiledModules: inputs })
    for (const p of inputs) {
      const r = transformOrRefusal(files[p]!, { target, filename: p, moduleIndex })
      out[p] ??= {} as Record<Target, { code: string; warnings: string[] }>
      out[p]![target] = { code: r.code, warnings: r.warnings }
    }
  }

  return out
}

const PANEL = `import { Text } from '@pyreon/primitives'
export function Panel(props: { label: string }) {
  return <Text>{props.label}</Text>
}
`

const USES = (spec: string, name = 'Panel') => `import { Stack } from '@pyreon/primitives'
import { ${name} } from '${spec}'
export function App() {
  return <Stack><${name} label="x" /></Stack>
}
`

describe('an import whose re-export chain ends where native code cannot follow it', () => {
  it.each([
    ['a sibling that does not exist', "export { Panel } from './gone'", "re-exports `Panel` from './gone', which was not found"],
    ['a package', "export { Panel } from '@acme/ui'", "re-exports `Panel` from the package '@acme/ui'"],
    ['a namespace import', "import * as UI from './Panel'\nexport { UI as Panel }", 're-exports the namespace import `UI`'],
    ['a default export, asked for by name', "export default function Card() { return null }", 'exports nothing named `Panel`'],
  ])('%s', (_label, barrel, reason) => {
    const built = build({ '/app/src/Panel.tsx': PANEL, '/app/src/barrel.tsx': barrel, '/app/src/App.tsx': USES('./barrel') })
    for (const target of ['swift', 'kotlin'] as const) {
      const w = built['/app/src/App.tsx']![target].warnings
      expect(w, target).toContain(
        `\`Panel\` is imported from './barrel', which ${reason}, so nothing declares it natively and every use of it here fails to build.`,
      )
    }
  })

  it('a barrel can have any number of `export *`: the last one is followed like the first', () => {
    const parts = Array.from({ length: 12 }, (_, i) => `part${i}`)
    const files = Object.fromEntries(parts.map((name) => [`/app/src/${name}.ts`, `export const ${name} = 1`]))
    const built = build({ ...files, '/app/src/Panel.tsx': PANEL, '/app/src/barrel.ts': [...parts, 'Panel'].map((name) => `export * from './${name}'`).join('\n'), '/app/src/App.tsx': USES('./barrel') })
    for (const target of ['swift', 'kotlin'] as const) expect(built['/app/src/App.tsx']![target].warnings, target).toEqual([])
  })

  it('a home .tsx outside the build input set is named as not compiled by THIS build (a .ts home says only .tsx is emitted)', () => {
    const built = build({ '/lib/Panel.tsx': PANEL, '/app/src/App.tsx': USES('../../lib/Panel') }, ['/app/src/App.tsx'])
    // `<Panel>` is read and nothing declares it natively: the file is refused (no code), with this reason.
    expect(built['/app/src/App.tsx']!.swift.code).toBe('')
    expect(built['/app/src/App.tsx']!.swift.warnings.join('\n')).toContain(
      "`Panel` is imported from '../../lib/Panel', which this build does not compile (it is outside the build's source directory), so no native file declares the component `Panel`",
    )
    const helper = build(
      {
        '/app/src/fmt.ts': 'export function shout(s: string): string { return s.toUpperCase() }',
        '/app/src/App.tsx': `import { Text } from '@pyreon/primitives'\nimport { shout } from './fmt'\nexport function App() { return <Text>{shout('x')}</Text> }\n`,
      },
    )
    expect(helper['/app/src/App.tsx']!.kotlin.warnings.join('\n')).toContain('which the native build does not compile (only `.tsx` sources are emitted)')
  })
})

describe('namespace imports', () => {
  it('a namespace import used only in types names nothing (a type declares nothing natively)', () => {
    const built = build({
      '/app/src/types.tsx': 'export type Item = { id: string }\nexport function Row(props: { item: Item }) { return null }\n',
      '/app/src/App.tsx': `import { Text } from '@pyreon/primitives'
import * as T from './types'
export function App() {
  const first: T.Item = { id: 'a' }
  return <Text>{first.id}</Text>
}
`,
    })
    for (const target of ['swift', 'kotlin'] as const) {
      expect(built['/app/src/App.tsx']![target].warnings.filter((w) => w.includes('namespace import')), target).toEqual([])
    }
  })

  const UI = `import { Heading, Text } from '@pyreon/primitives'
export { signal as cell } from '@pyreon/reactivity'
export const Label = Text
export function Card() { return <Heading>card</Heading> }
`
  const through = (imports: string, body: string, files: Record<string, string> = {}) =>
    build({ '/app/src/ui.tsx': UI, ...files, '/app/src/App.tsx': `import { Stack } from '@pyreon/primitives'\n${imports}\nexport function App() { const n = ui.cell(1); return <Stack>${body}</Stack> }\n` })['/app/src/App.tsx']!
  const PASSED_ON = { '/app/src/all.ts': "export * as ui from './ui'" }

  it.each([
    ['import * as ui', "import * as ui from './ui'", {}],
    ['export * as ui', "import { ui } from './all'", PASSED_ON],
  ])('what a file passes on from a package is the package\'s, read through `%s`', (_what, imports, files) => {
    const { swift, kotlin } = through(imports, '<ui.Label>{n()}</ui.Label>', files)
    expect([...swift.warnings, ...kotlin.warnings]).toEqual([])
    expect(swift.code).toContain('@State private var n: Int = 1')
    expect(swift.code).toMatch(/\bText\(/)
    expect(kotlin.code).toMatch(/\bText\(/)
  })

  it('names only the members that the app declares', () => {
    const { swift } = through("import * as ui from './ui'", '<ui.Label>{n()}</ui.Label><ui.Card />')
    expect(swift.warnings).toEqual([expect.stringContaining("read here as `ui.Card`; an app's files compile into one Swift module")])
    expect(through("import { ui } from './all'", '<ui.Label>{n()}</ui.Label><ui.Card />', PASSED_ON).swift.warnings).toEqual([expect.stringContaining('re-exports the namespace import `ui`')])
  })

  it('a package itself, passed on whole', () => {
    const built = build({
      '/app/src/all.ts': "export * as ui from '@pyreon/primitives'",
      '/app/src/App.tsx': "import { ui } from './all'\nexport function App() { return <ui.Text>a</ui.Text> }\n",
    })
    for (const target of ['swift', 'kotlin'] as const) expect(built['/app/src/App.tsx']![target].warnings, target).toEqual([])
  })
})

describe('the types a sibling component names travel once', () => {
  it('two imported components sharing one struct and one enum declare neither here, and each is typed once', () => {
    const built = build({
      '/app/src/cards.tsx': `import { Text } from '@pyreon/primitives'
export type Tone = 'calm' | 'loud'
export type Card = { title: string; tone: Tone }
export function Big(props: { card: Card; tone: Tone }) { return <Text>{props.card.title}</Text> }
export function Small(props: { card: Card; tone: Tone }) { return <Text>{props.card.title}</Text> }
`,
      '/app/src/App.tsx': `import { Stack } from '@pyreon/primitives'
import { Big, Small } from './cards'
export function App() {
  return (
    <Stack>
      <Big card={{ title: 'a', tone: 'calm' }} tone="loud" />
      <Small card={{ title: 'b', tone: 'loud' }} tone="calm" />
    </Stack>
  )
}
`,
    })
    const app = built['/app/src/App.tsx']!
    expect(app.swift.warnings).toEqual([])
    expect(app.kotlin.warnings).toEqual([])
    // Declared by cards.tsx's output, never re-declared by the importer.
    expect(app.swift.code).not.toMatch(/struct Card\b/)
    expect(app.swift.code).not.toMatch(/enum Tone\b/)
    expect(app.kotlin.code).not.toMatch(/class Card\b/)
    // …but used, with the enum cases the union literals become.
    expect(app.swift.code).toContain('Big(card: Card(title: "a", tone: .calm), tone: .loud)')
    expect(app.kotlin.code).toContain('Small(card = Card(title = "b", tone = Tone.loud), tone = Tone.calm)')
  })
})

describe('exportedValueNames', () => {
  const names = (src: string) => [...exportedValueNames(parseSync('m.tsx', src, { sourceType: 'module', lang: 'tsx' }).program as never)].sort()

  it('reads every value-export statement shape, by the declared name', () => {
    expect(names('const a = 1\nexport default a')).toEqual(['a'])
    expect(names('export default function Card() { return null }')).toEqual(['Card'])
    expect(names('export default () => null')).toEqual([])
    expect(names('const a = 1, b = 2\nexport { a, b as bee }')).toEqual(['a', 'b'])
    expect(names("export { c } from './c'")).toEqual([])
    expect(names('export type T = number\nexport interface I { x: number }')).toEqual([])
    expect(names('export const [x] = [1]\nexport function f() {}')).toEqual(['f'])
  })
})

describe('compareBuildPaths', () => {
  it('orders case-insensitively first, then by exact path, and is 0 only for the same path', () => {
    expect(compareBuildPaths('/a/b.tsx', '/a/C.tsx')).toBe(-1)
    expect(compareBuildPaths('/a/C.tsx', '/a/b.tsx')).toBe(1)
    expect(compareBuildPaths('/a/B.tsx', '/a/b.tsx')).toBe(-1)
    expect(compareBuildPaths('/a/b.tsx', '/a/B.tsx')).toBe(1)
    expect(compareBuildPaths('/a/b.tsx', '/a/b.tsx')).toBe(0)
  })
})

describe('the module index itself', () => {
  it('a sibling whose parse throws is simply not known (and is not parsed twice)', () => {
    const index = createModuleIndex({ readModule: (p) => (p === '/x.tsx' ? 'export const a = 1' : undefined) })
    const view = { key: 'v', rewrite: (t: string) => t, written: (name: string) => name, spelled: (name: string) => name }
    let calls = 0
    const parse = () => {
      calls++
      throw new Error('boom')
    }
    expect(index.program('/x.tsx', view, parse)).toBeUndefined()
    expect(index.program('/x.tsx', view, parse)).toBeUndefined()
    expect(calls).toBe(1)
    expect(index.program('/missing.tsx', view, parse)).toBeUndefined()
    expect(calls).toBe(1)
  })
})
