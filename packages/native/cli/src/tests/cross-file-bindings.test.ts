// `build` and `check` compile an app's files one at a time but into ONE Swift module / Kotlin package, so they share
// one module index (what each import binds in its sibling) and name a top-level value two files declare when either
// declaration is module-visible — an exported binding (#4968), a helper, a component — before the native build fails
// on the redeclaration.
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { build } from '../build'
import { check } from '../check'
import { duplicateBindingWarnings } from '../duplicate-bindings'
import { duplicateTypeWarnings } from '../duplicate-types'

const root = mkdtempSync(join(tmpdir(), 'pyreon-native-cross-file-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0

function project(files: Record<string, string>): string {
  const src = join(root, `p${seq++}`, 'src')
  mkdirSync(src, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(src, name), text)

  return src
}

const GATEWAY = `export const GATEWAY = 'https://example.test'\n`

const SCREEN = `import { Stack, Text } from '@pyreon/primitives'
import { GATEWAY } from './gateway'
export function Screen() {
  return <Stack><Text>{'Status from ' + GATEWAY}</Text></Stack>
}
`

describe('cross-file bindings in build and check', () => {
  it('builds an exported const module-visible on both targets and reads it from the importer (#4968)', () => {
    const src = project({ 'gateway.tsx': GATEWAY, 'Screen.tsx': SCREEN })
    for (const [target, ext, decl] of [
      ['swift', '.swift', /^let GATEWAY = "https:\/\/example\.test"$/m],
      ['kotlin', '.kt', /^internal val GATEWAY = "https:\/\/example\.test"$/m],
    ] as const) {
      const out = join(root, `out-${seq++}`)
      const result = build({ source: src, out, target })
      expect(result.warnings).toEqual([])
      expect(readFileSync(join(out, `gateway${ext}`), 'utf8')).toMatch(decl)
      expect(readFileSync(join(out, `Screen${ext}`), 'utf8')).toContain('"Status from " + GATEWAY')
    }
  })

  it('names a module-visible name another file also declares, on build and check', () => {
    const src = project({
      'gateway.tsx': GATEWAY,
      'Screen.tsx': SCREEN,
      // A file-private GATEWAY of its own: fine in TypeScript, a redeclaration in one Swift module / Kotlin package.
      'Other.tsx': `import { Text } from '@pyreon/primitives'
const GATEWAY = 'local'
export function Other() {
  return <Text>{GATEWAY}</Text>
}
`,
    })
    const built = build({ source: src, out: join(root, `out-${seq++}`), target: 'swift' })
    expect(built.warnings.filter((w) => w.warning.startsWith('`GATEWAY` is declared at the top level of 2 files'))).toHaveLength(1)
    const checked = check({ source: src, targets: ['swift', 'kotlin'] })
    const named = checked.findings.filter((f) => f.message.startsWith('`GATEWAY` is declared at the top level of 2 files'))
    expect(named.map((f) => f.target).sort()).toEqual(['kotlin', 'swift'])
  })

  // Review of #4984: every export used to become module-visible, so two files exporting a common name (`TITLE`,
  // `styles`, `config`) that compiled before failed with `invalid redeclaration` / `Conflicting declarations` and no
  // warning. Only an export another COMPILED file imports is module-visible now (`ModuleIndex.importedNames`).
  it('two files exporting a name nobody imports keep it file-private: no warning, and it builds as before', () => {
    const tsx = (name: string, value: string): string =>
      `import { Text } from '@pyreon/primitives'\nexport const TITLE = '${value}'\nexport function ${name}() {\n  return <Text>{TITLE}</Text>\n}\n`
    const src = project({ 'A.tsx': tsx('A', 'a'), 'B.tsx': tsx('B', 'b') })
    for (const [target, ext, decl] of [
      ['swift', '.swift', /^private let TITLE/m],
      ['kotlin', '.kt', /^private val TITLE/m],
    ] as const) {
      const out = join(root, `out-${seq++}`)
      const result = build({ source: src, out, target })
      expect(result.warnings).toEqual([])
      for (const f of ['A', 'B']) expect(readFileSync(join(out, `${f}${ext}`), 'utf8')).toMatch(decl)
    }
    expect(check({ source: src, targets: ['swift', 'kotlin'] }).findings).toEqual([])
  })

  it('two files exporting one name that are BOTH imported clash natively, and build and check name it', () => {
    const src = project({
      'a.tsx': `export const TITLE = 'a'\n`,
      'b.tsx': `export const TITLE = 'b'\n`,
      'UseA.tsx': `import { Text } from '@pyreon/primitives'\nimport { TITLE } from './a'\nexport function UseA() {\n  return <Text>{TITLE}</Text>\n}\n`,
      'UseB.tsx': `import { Text } from '@pyreon/primitives'\nimport { TITLE } from './b'\nexport function UseB() {\n  return <Text>{TITLE}</Text>\n}\n`,
    })
    for (const target of ['swift', 'kotlin'] as const) {
      const built = build({ source: src, out: join(root, `out-${seq++}`), target })
      const named = built.warnings.filter((w) => w.warning.startsWith('`TITLE` is declared at the top level of 2 files'))
      expect(named, target).toHaveLength(1)
      expect(named[0]!.warning).toContain('Rename one of them')
    }
    const checked = check({ source: src, targets: ['swift', 'kotlin'] })
    expect(checked.findings.filter((f) => f.message.startsWith('`TITLE` is declared')).map((f) => f.target).sort()).toEqual(['kotlin', 'swift'])
  })

  it('reads visibility from the emitted declarations: two file-private names never clash, a visible one always does', () => {
    const swift = duplicateBindingWarnings('swift', [
      { file: 'a', code: 'private let X = 1\nfunc helper() -> Int { 1 }\nstruct Card: View {\n}' },
      { file: 'b', code: 'private let X = 2\nprivate func helper() -> Int { 2 }\nstruct Card: View {\n}' },
    ])
    expect(swift.map((w) => w.warning.slice(0, 10)).sort()).toEqual(['`Card` is ', '`helper` i'])
    const kotlin = duplicateBindingWarnings('kotlin', [
      { file: 'a', code: 'private val <T> List<T>.length: Long get() = size.toLong()\ninternal val X = 1L\n@Composable\nfun Card() {\n}' },
      { file: 'b', code: 'private val <T> List<T>.length: Long get() = size.toLong()\nprivate val X = 2L\n@Composable\nfun Other() {\n}' },
    ])
    expect(kotlin.map((w) => w.warning.slice(0, 5))).toEqual(['`X` i'])
  })

  it('a duplicate type names which file declares its own and which imports a different type of that name', () => {
    const sources: Record<string, string> = {
      'A.tsx': 'export interface Item { a: string }\n',
      'B.tsx': "import type { Item } from './models'\n",
      'C.tsx': 'type Row = { c: string }\n',
      'D.tsx': 'interface Row { d: string }\n',
    }
    const read = (f: string): string | undefined => sources[f]
    const [mixed] = duplicateTypeWarnings('swift', [
      { file: 'A.tsx', code: 'struct Item {\n}' },
      { file: 'B.tsx', code: 'struct Item {\n}' },
    ], read)
    expect(mixed!.warning).toContain('A.tsx declares a type `Item` of its own, and B.tsx imports a DIFFERENT type `Item` from another module')
    expect(mixed!.warning).not.toContain('declare it once in one')
    const [own] = duplicateTypeWarnings('kotlin', [
      { file: 'C.tsx', code: 'data class Row(val c: String)' },
      { file: 'D.tsx', code: 'data class Row(val d: String)' },
    ], read)
    expect(own!.warning).toContain('Each of these files declares its own type of that name')
  })

  // Review of #4994: `check` used the files it REPORTS on as the build's input set, so `--source=App.tsx` or a
  // subdirectory saw its siblings as files the build does not compile (false "fails to build" warnings, imported
  // components' `on*` typing lost). The index knows the app's source tree; `--source` narrows only what is reported.
  it('check of one file or a subdirectory knows the whole app tree: no false warnings', () => {
    const app = join(root, `p${seq++}`)
    mkdirSync(join(app, 'src', 'components'), { recursive: true })
    writeFileSync(join(app, 'package.json'), '{ "name": "app", "private": true }')
    writeFileSync(
      join(app, 'src', 'components', 'Panel.tsx'),
      `import { Button } from '@pyreon/primitives'\nexport function Panel(props: { label: string; onDone: () => void }) {\n  return <Button onPress={() => props.onDone()}>{props.label}</Button>\n}\n`,
    )
    writeFileSync(
      join(app, 'src', 'App.tsx'),
      `import { signal } from '@pyreon/reactivity'\nimport { Stack, Text } from '@pyreon/primitives'\nimport { Panel } from './components/Panel'\nexport function App() {\n  const n = signal('a')\n  return <Stack><Text>{n()}</Text><Panel label="x" onDone={() => n.set('b')} /></Stack>\n}\n`,
    )
    const whole = check({ source: join(app, 'src'), targets: ['swift', 'kotlin'] })
    for (const source of [join(app, 'src', 'App.tsx'), join(app, 'src', 'components')]) {
      const narrowed = check({ source, targets: ['swift', 'kotlin'] })
      expect(narrowed.findings, source).toEqual(whole.findings.filter((f) => narrowed.findings.some((g) => g.file === f.file) || f.file.startsWith(source)))
      expect(narrowed.findings.filter((f) => f.message.includes('does not compile')), source).toEqual([])
    }
  })

  // Review round 3 of #4994: an app WITHOUT `src/` (`app/screens` beside `app/components`) took the file's own folder
  // as the tree, so the sibling folder's components counted as files the build does not compile.
  it('check of one file in an app without src/ knows the top-level source folder (and --app-source)', () => {
    const app = join(root, `p${seq++}`)
    mkdirSync(join(app, 'app', 'screens'), { recursive: true })
    mkdirSync(join(app, 'app', 'components'), { recursive: true })
    mkdirSync(join(app, 'tooling'), { recursive: true })
    writeFileSync(join(app, 'package.json'), '{ "name": "app", "private": true }')
    writeFileSync(
      join(app, 'app', 'components', 'Panel.tsx'),
      `import { Button } from '@pyreon/primitives'\nexport function Panel(props: { label: string; onDone: () => void }) {\n  return <Button onPress={() => props.onDone()}>{props.label}</Button>\n}\n`,
    )
    const home = join(app, 'app', 'screens', 'Home.tsx')
    writeFileSync(
      home,
      `import { signal } from '@pyreon/reactivity'\nimport { Stack, Text } from '@pyreon/primitives'\nimport { Panel } from '../components/Panel'\nexport function Home() {\n  const n = signal('a')\n  return <Stack><Text>{n()}</Text><Panel label="x" onDone={() => n.set('b')} /></Stack>\n}\n`,
    )
    const whole = check({ source: join(app, 'app'), targets: ['swift', 'kotlin'] })
    const narrowed = check({ source: home, targets: ['swift', 'kotlin'] })
    expect(narrowed.findings.filter((f) => f.message.includes('does not compile'))).toEqual([])
    expect(narrowed.findings).toEqual(whole.findings.filter((f) => f.file === home))
    // `--app-source` names the tree explicitly; one that does not contain the file is ignored.
    const explicit = check({ source: home, appSource: join(app, 'app'), targets: ['swift', 'kotlin'] })
    expect(explicit.findings).toEqual(narrowed.findings)
    const unrelated = check({ source: home, appSource: join(app, 'tooling'), targets: ['swift', 'kotlin'] })
    expect(unrelated.findings).toEqual(narrowed.findings)
  })
})
