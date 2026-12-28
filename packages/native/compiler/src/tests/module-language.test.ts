// A `.ts` file can hold `<T>(x: T) => x` and `<T>x`, which start an element in a `.tsx` one. What an app takes from such a
// file is the same as from one without them.

import { describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { detectNativePatterns } from '../native-audit'
import { parseModule } from '../module-language'
import { renameSwiftReservedNames } from '../swift-reserved-rename'
import { transform } from './first-party-plugins'

const GENERIC = 'export const same = <T>(x: T) => x\nexport const text = <string>same("x")\n'

it('a file is parsed as what its name says', () => {
  const errors = (path: string, source: string): number => parseModule(path, source).errors.length
  for (const path of ['a.ts', 'a.mts', 'a.cts']) expect(errors(path, GENERIC), path).toBe(0)
  for (const path of ['a.tsx', 'a.js', 'a.jsx', 'a']) expect(errors(path, 'export const a = <b>x</b>\n'), path).toBe(0)
  expect(errors('a.tsx', GENERIC)).toBeGreaterThan(0)
})

/** What an app takes from its `/app/lib.ts`, and how it uses that. */
const ROWS: Record<string, readonly [lib: string, app: string]> = {
  'a type': [
    'export interface Item { id: number; label: string }\n',
    "import type { Item } from './lib'\nexport function App() { const all = signal<Item[]>([]); return <Stack>{all().map((one) => <Text>{one.label}</Text>)}</Stack> }",
  ],
  'a signal': [
    "import { signal } from '@pyreon/reactivity'\nexport const count = signal(0)\n",
    "import { count } from './lib'\nexport function App() { const n = signal(1); return <Text>{count() + n()}</Text> }",
  ],
  'a name that Swift keeps for itself': [
    'export interface State { id: number; label: string }\n',
    "import type { State } from './lib'\nexport function App() { const all = signal<State[]>([]); return <Stack>{all().map((one) => <Text>{one.label}</Text>)}</Stack> }",
  ],
}

describe('what an app imports from a `.ts` file does not depend on a generic function beside it', () => {
  for (const [label, [lib, app]] of Object.entries(ROWS)) {
    it.each(['swift', 'kotlin'] as const)(`${label} (%s)`, (target) => {
      const source = `import { Stack, Text } from '@pyreon/primitives'\nimport { signal } from '@pyreon/reactivity'\n${app}`
      const compile = (text: string): readonly [string, readonly string[]] => {
        const files: Record<string, string> = { '/app/App.tsx': source, '/app/lib.ts': text }
        const { code, warnings } = transform(source, { target, filename: '/app/App.tsx', moduleIndex: createModuleIndex({ readModule: (path) => files[path], compiledModules: ['/app/App.tsx'] }) })

        return [code, warnings]
      }
      expect(compile(lib + GENERIC)).toEqual(compile(lib))
    })
  }

  it('the audit reads the file', () => {
    const imports = "import { Text } from '@pyreon/primitives'\nimport { useNow } from '@pyreon/ambient'\n"
    const codes = (source: string): string[] => detectNativePatterns(source, '/app/lib.ts').map((one) => one.code)
    expect(codes(imports + GENERIC)).toEqual(['native-web-only-import'])
    expect(codes(imports + GENERIC)).toEqual(codes(imports))
  })

  it('the module index finds the export', () => {
    const view = { key: 'as written', rewrite: (source: string) => source, written: (name: string) => name, spelled: (name: string) => name }
    const found = createModuleIndex({ readModule: (path) => (path === '/app/lib.ts' ? `${GENERIC}export const load = () => 1` : undefined) }).resolveExport('/app/lib.ts', 'load', view)
    expect(found).toMatchObject({ path: '/app/lib.ts', name: 'load' })
  })

  it('the rename of what Swift keeps for itself reads the file', () => {
    expect(renameSwiftReservedNames(`${GENERIC}export const DEBUG = true`, '/app/lib.ts')?.renamed).toEqual(['DEBUG'])
  })
})
