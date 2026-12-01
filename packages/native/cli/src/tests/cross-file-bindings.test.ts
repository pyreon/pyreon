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
})
