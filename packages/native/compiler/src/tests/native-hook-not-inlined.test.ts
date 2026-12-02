// A zero-parameter `use*` function that does not return JSX is a HOOK: it has no native declaration of its own and is
// inlined into each component that calls it as `const x = useX()` (`inline-hooks.ts`, cross-file through the module
// index). Main read such a hook nobody inlined as a View (`struct useListBooks: View` around a verbatim `useQuery(`),
// which failed to build; treating it as a hook made the declaration vanish with no warning at all. A hook that is not
// inlined anywhere in the build is now NAMED on both targets — and only then: a hook a component of this file inlines,
// or one another compiled file imports, is not.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const

const named = (ws: readonly string[], hook: string): string[] => ws.filter((w) => w.startsWith(`${hook}() is a hook that is not inlined`))

const HOOK = `import { signal } from '@pyreon/reactivity'

export function useCount() {
  const c = signal(0)
  return c
}
`

describe('a hook declaration no component inlines', () => {
  it('is named on both targets, and emits no View for it', () => {
    for (const target of TARGETS) {
      const out = transform(HOOK, { target })
      expect(named(out.warnings, 'useCount'), target).toHaveLength(1)
      expect(named(out.warnings, 'useCount')[0], target).toContain('not lowered')
      expect(out.code, target).not.toMatch(/struct useCount|fun useCount/)
    }
  })

  it('is named when a component calls it only where it cannot be inlined', () => {
    const src = `${HOOK}
import { Button, Text } from '@pyreon/primitives'

export function App() {
  return <Button onPress={() => useCount().set(1)}><Text>go</Text></Button>
}
`
    for (const target of TARGETS) expect(named(transform(src, { target }).warnings, 'useCount'), target).toHaveLength(1)
  })

  it('is not named when a component of the same file inlines it', () => {
    const src = `${HOOK}
import { Text } from '@pyreon/primitives'

export function App() {
  const c = useCount()
  return <Text>{String(c())}</Text>
}
`
    for (const target of TARGETS) {
      const out = transform(src, { target })
      expect(named(out.warnings, 'useCount'), target).toEqual([])
      expect(out.warnings, target).toEqual([])
    }
  })

  it('a hook returning JSX is a view helper, not a hook, and is not named', () => {
    const src = `import { Text } from '@pyreon/primitives'

export function useBadge() {
  return <Text>hi</Text>
}
`
    for (const target of TARGETS) expect(named(transform(src, { target }).warnings, 'useBadge'), target).toEqual([])
  })
})

describe('across files of one build', () => {
  const root = mkdtempSync(join(tmpdir(), 'pyreon-hook-not-inlined-'))
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  const APP = `import { Stack, Text } from '@pyreon/primitives'
import { useCount } from './counter'

export function App() {
  const c = useCount()
  return <Stack><Text>{String(c())}</Text></Stack>
}
`

  function build(files: Record<string, string>, sub: string) {
    const dir = join(root, sub)
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true })
      writeFileSync(join(dir, name), text)
    }
    const compiledModules = Object.keys(files).map((n) => join(dir, n))

    return (target: 'swift' | 'kotlin', name: string) =>
      transform(files[name]!, { target, filename: join(dir, name), compiledModules })
  }

  it('the declaring file is not named when another compiled file imports and inlines the hook, and the module compiles', () => {
    const out = build({ 'counter.tsx': HOOK, 'App.tsx': APP }, 'imported')
    for (const target of TARGETS) {
      expect(named(out(target, 'counter.tsx').warnings, 'useCount'), target).toEqual([])
      expect(out(target, 'App.tsx').warnings, target).toEqual([])
    }
    const swift = validateSwiftFilesWithStubs(['counter.tsx', 'App.tsx'].map((n) => out('swift', n).code))
    expect(swift.ok ? [] : [swift.error]).toEqual([])
    const kotlin = validateKotlinFiles(['counter.tsx', 'App.tsx'].map((n) => out('kotlin', n).code))
    expect(kotlin.ok ? [] : [kotlin.error]).toEqual([])
  })

  it('the declaring file is named when no compiled file of the build imports the hook', () => {
    const out = build({ 'counter.tsx': HOOK, 'App.tsx': APP.replace("import { useCount } from './counter'\n", '').replace('useCount()', '() => 0') }, 'unused')
    for (const target of TARGETS) expect(named(out(target, 'counter.tsx').warnings, 'useCount'), target).toHaveLength(1)
  })
})
