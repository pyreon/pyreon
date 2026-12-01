// NOTHING THAT COMPILED ON MAIN MAY STOP COMPILING: multi-file projects that built before the cross-file module index
// (module-index.ts) and still must, each compiled the way `pyreon-native build` compiles it (one transform per file,
// with its real path and the build's input set) and then EVERY file of it compiled together as ONE Swift module and
// ONE Kotlin package. The table uses only `transform` and its `compiledModules` option, so it runs unchanged against
// the compiler before the index (where `compiledModules` is ignored): every row compiled there, and must here.
//
// The rows are the shapes the index could break if it over-reached:
//   - an export becomes module-visible only when a compiled sibling IMPORTS it (#4968 review): two files exporting or
//     privately declaring one common name (`TITLE`, `styles`, `limit`) that nobody imports stay file-private;
//   - a type from a module the build does not compile is declared once per TYPE (#4949 review), by a file that copies
//     it in: two files importing DIFFERENT types of one shared `types.ts` each keep declaring their own;
//   - a sibling reached through a `tsconfig` path alias, a `.tsx` type home outside the input set, and a lone
//     transform with no input set behave as before.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-cross-file-compat-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0

type Target = 'swift' | 'kotlin'

/** Write `files` and compile `compiled` (default: every `.tsx` file) with that input set; returns code + warnings. */
function build(files: Record<string, string>, compiled?: readonly string[]): Record<Target, { file: string; code: string; warnings: string[] }[]> {
  const dir = join(root, `p${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const names = compiled ?? Object.keys(files).filter((n) => n.endsWith('.tsx'))
  const compiledModules = names.map((n) => join(dir, n))
  const out = { swift: [], kotlin: [] } as Record<Target, { file: string; code: string; warnings: string[] }[]>
  for (const target of ['swift', 'kotlin'] as const) {
    for (const name of names) {
      const r = transform(files[name]!, { target, filename: join(dir, name), compiledModules })
      out[target].push({ file: name, code: r.code, warnings: r.warnings })
    }
  }

  return out
}

function expectCompiles(built: Record<Target, { code: string }[]>): void {
  const swift = validateSwiftFilesWithStubs(built.swift.map((o) => o.code))
  expect(swift.ok, swift.error).toBe(true)
  const kotlin = validateKotlinFiles(built.kotlin.map((o) => o.code))
  expect(kotlin.ok, kotlin.error).toBe(true)
}

const view = (name: string, read: string): string => `import { Text } from '@pyreon/primitives'

export function ${name}() {
  return <Text>{${read}}</Text>
}
`

const MODELS = `export interface Tag {
  label: string
}

export interface Item {
  title: string
  count: number
}

export const LIMIT = 3
`

/** Every row compiled on main and must compile now, on both targets, as one module. */
const COMPAT: Record<string, { files: Record<string, string>; compiled?: string[] }> = {
  'two files export the same const, nobody imports it': {
    files: {
      'A.tsx': `export const TITLE = 'a'\n${view('A', 'TITLE')}`,
      'B.tsx': `export const TITLE = 'b'\n${view('B', 'TITLE')}`,
    },
  },
  'one file exports a const, another has a private const of that name': {
    files: {
      'A.tsx': `export const TITLE = 'a'\n${view('A', 'TITLE')}`,
      'B.tsx': `const TITLE = 'b'\n${view('B', 'TITLE')}`,
    },
  },
  '`const limit; export { limit }` next to another file\'s `let limit`': {
    files: {
      'A.tsx': `const limit = 3\nexport { limit }\n${view('A', 'String(limit)')}`,
      'B.tsx': `let limit = 5\nlimit = limit + 1\n${view('B', 'String(limit)')}`,
    },
  },
  'common export names (`styles`, `config`) in several files': {
    files: {
      'A.tsx': `export const styles = { gap: 4 }\nexport const config = 'a'\n${view('A', 'config + String(styles.gap)')}`,
      'B.tsx': `export const styles = { gap: 8 }\nexport const config = 'b'\n${view('B', 'config + String(styles.gap)')}`,
    },
  },
  'a shared `types.ts`: each file imports a DIFFERENT type of it': {
    files: {
      'shared/models.ts': MODELS,
      'src/A.tsx': `import type { Tag } from '../shared/models'\nconst t: Tag = { label: 'x' }\n${view('A', 't.label')}`,
      'src/Z.tsx': `import type { Item } from '../shared/models'\nconst i: Item = { title: 'y', count: 2 }\n${view('Z', 'i.title')}`,
    },
    compiled: ['src/A.tsx', 'src/Z.tsx'],
  },
  'a shared `types.ts`: one file imports only a value (an inlined hook) of it, another a type': {
    files: {
      'shared/models.ts': `${MODELS}\nexport function useCount() {\n  const n = signal(0)\n  return n\n}\n`.replace('export interface Tag', "import { signal } from '@pyreon/reactivity'\n\nexport interface Tag"),
      'src/A.tsx': `import { useCount } from '../shared/models'\nimport { Text } from '@pyreon/primitives'\n\nexport function A() {\n  const n = useCount()\n  return <Text>{String(n())}</Text>\n}\n`,
      'src/Z.tsx': `import type { Item } from '../shared/models'\nconst i: Item = { title: 'y', count: 2 }\n${view('Z', 'i.title')}`,
    },
    compiled: ['src/A.tsx', 'src/Z.tsx'],
  },
  'a sibling helper through a tsconfig path alias': {
    files: {
      'tsconfig.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"] } } }',
      'src/Util.tsx': `export function fmt(n: number): string {\n  return 'n' + String(n)\n}\n`,
      'src/App.tsx': `import { fmt } from '@/Util'\n${view('App', 'fmt(1)')}`,
    },
  },
  'a `.tsx` type home outside the input set': {
    files: {
      'shared/Models.tsx': `export interface Item {\n  title: string\n}\n`,
      'src/App.tsx': `import type { Item } from '../shared/Models'\nconst i: Item = { title: 'y' }\n${view('App', 'i.title')}`,
    },
    compiled: ['src/App.tsx'],
  },
}

describe('cross-file compatibility: what compiled on main still compiles (both targets, one module)', () => {
  for (const [label, { files, compiled }] of Object.entries(COMPAT)) {
    it(label, () => expectCompiles(build(files, compiled)))
  }

  it('a lone transform (no input set) of a file with exports compiles alone and keeps them file-private', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(`export const TITLE = 'a'\n${view('A', 'TITLE')}`, { target })
      expect(r.code).toMatch(target === 'swift' ? /private let TITLE/ : /private val TITLE/)
    }
  })
})
