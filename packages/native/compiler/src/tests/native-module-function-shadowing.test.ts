// A call keeps its call natively only when the callee resolves to a module-level FUNCTION in that scope (a helper, a
// view helper, a closure const — this file's or an imported sibling's). The innermost binding of the name shadows it,
// exactly as in TypeScript (scope-resolve.ts): a signal or computed read (`label()` → the property `label`), a
// destructured prop, a const, a name an inlined hook destructures, or a local function (which is then the one called).
// A prop read as `props.label` binds nothing. The full table, with every scope kind and its exact emit, is in
// native-cross-file-compat.test.ts.
//
// Before, the module set was never narrowed per component: with `const label = (): string => 'x'` at module scope and
// `const label = signal('a')` in the component, Swift emitted `label()` (swiftc: "refers to instance method rather than
// let") with no warning, and Kotlin COMPILED `label()` as a call of the top-level lambda — the wrong value, never
// updating. The same held for a `function` helper shadowed by a computed.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-fn-shadowing-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0

function compile(files: Record<string, string>, entry: string): Record<'swift' | 'kotlin', { entry: string; all: string[] }> {
  const dir = join(root, `p${seq++}`)
  mkdirSync(dir, { recursive: true })
  for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t)
  const compiledModules = Object.keys(files).filter((n) => n.endsWith('.tsx')).map((n) => join(dir, n))
  const out = {} as Record<'swift' | 'kotlin', { entry: string; all: string[] }>
  for (const target of ['swift', 'kotlin'] as const) {
    const all = Object.keys(files).filter((n) => n.endsWith('.tsx')).map((n) => transform(files[n]!, { target, filename: join(dir, n), compiledModules }))
    for (const r of all) expect(r.warnings, target).toEqual([])
    out[target] = { entry: all[Object.keys(files).filter((n) => n.endsWith('.tsx')).indexOf(entry)]!.code, all: all.map((r) => r.code) }
  }
  const s = validateSwiftFilesWithStubs(out.swift.all)
  expect(s.ok, s.error).toBe(true)
  const k = validateKotlinFiles(out.kotlin.all)
  expect(k.ok, k.error).toBe(true)

  return out
}

const MODULE = `const label = (): string => 'x'
function stamp(): string {
  return 'm'
}
`

describe('a module function shadowed by a binding of the component', () => {
  it('a signal and a computed shadow a closure const and a function helper: read as state on both targets', () => {
    const out = compile(
      {
        'App.tsx': `import { computed, signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
${MODULE}
export function App() {
  const label = signal('a')
  const stamp = computed(() => label() + '!')
  return <Stack><Text>{label()}</Text><Text>{stamp()}</Text></Stack>
}
`,
      },
      'App.tsx',
    )
    for (const target of ['swift', 'kotlin'] as const) {
      expect(out[target].entry, target).not.toMatch(/Text\([^\n]*(label|stamp)\(\)/)
      expect(out[target].entry, target).toMatch(/Text\(.*\blabel\b/)
    }
  })

  it('a name an inlined hook destructures shadows a module function', () => {
    const out = compile(
      {
        'App.tsx': `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
${MODULE}
function useLabel() {
  const label = signal('h')
  return { label }
}
export function App() {
  const { label } = useLabel()
  return <Stack><Text>{label() + stamp()}</Text></Stack>
}
`,
      },
      'App.tsx',
    )
    for (const target of ['swift', 'kotlin'] as const) {
      // `label()` stands only where the function itself is declared.
      expect(out[target].entry.replace(/^(?:func|fun) label\(\)/m, ''), target).not.toContain('label()')
      expect(out[target].entry, target).toContain('stamp()')
    }
  })

  it('a local function of the same name is the one called', () => {
    const out = compile(
      {
        'App.tsx': `import { Stack, Text } from '@pyreon/primitives'
${MODULE}
export function App() {
  function label(): string {
    return 'local'
  }
  return <Stack><Text>{label() + stamp()}</Text></Stack>
}
`,
      },
      'App.tsx',
    )
    for (const target of ['swift', 'kotlin'] as const) expect(out[target].entry, target).toContain('label() + stamp()')
  })

  it("an imported sibling's closure const shadowed by a local signal (cross-file)", () => {
    const out = compile(
      {
        'Util.tsx': `export const label = (): string => 'x'\n`,
        'App.tsx': `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
import { label } from './Util'
export function Other() {
  return <Text>{label()}</Text>
}
export function App() {
  const label = signal('a')
  return <Stack><Text>{label()}</Text></Stack>
}
`,
      },
      'App.tsx',
    )
    for (const target of ['swift', 'kotlin'] as const) {
      // `Other` calls the imported closure; `App` reads its own signal.
      expect(out[target].entry.match(/label\(\)/g), target).toHaveLength(1)
    }
  })
})
