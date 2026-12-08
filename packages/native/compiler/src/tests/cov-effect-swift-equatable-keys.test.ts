// Coverage: emit-swift.ts `swiftEquatable` — which effect reads can be an `.onChange(of:)` key on iOS. A Map, a
// Set, an optional, a string-literal union (an enum), and a RECURSIVE struct (made Equatable once, the cycle cut by
// `seen`) are keys; a struct holding a closure is not, and is named by a warning instead of silently never re-running.
import { describe, expect, it } from 'vitest'
import { transform, validateSwiftWithStubs } from './first-party-plugins'

const SRC = `import { signal, effect } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
type Mode = 'a' | 'b'
type Tree = { name: string; kids: Tree[] }
type Holder = { name: string; run: () => void }
export function App() {
  const counts = signal(new Map<string, number>())
  const tags = signal(new Set<string>())
  const maybe = signal<number | undefined>(undefined)
  const mode = signal<Mode>('a')
  const tree = signal<Tree>({ name: 'r', kids: [] })
  const holder = signal<Holder>({ name: 'h', run: () => {} })
  const out = signal('')
  effect(() => {
    out.set(String(counts().size) + String(tags().size) + String(maybe() ?? 0) + mode() + tree().name + holder().name)
  })
  return <Stack><Text>{out()}</Text></Stack>
}`

describe('effect() keys on iOS', () => {
  const { code, warnings } = transform(SRC, { target: 'swift' })

  it('Equatable reads are keys, and the recursive struct gets its conformance once', () => {
    for (const name of ['counts', 'tags', 'maybe', 'mode', 'tree']) expect(code, name).toContain(`.onChange(of: ${name}) { __pyEffect0() }`)
    expect(code.match(/extension Tree: Equatable \{\}/g)).toHaveLength(1)
  })

  it('a struct with a closure field is not a key, and is named', () => {
    expect(code).not.toContain('.onChange(of: holder)')
    expect(warnings).toEqual([
      'Component App: effect() reads `holder`, whose value Swift cannot compare, so on iOS the effect does NOT re-run when it changes (`.onChange(of:)` needs an Equatable value). Read a comparable field of it instead (an id, a count, a string).',
    ])
  })

  it('compiles', () => {
    const r = validateSwiftWithStubs(code)
    expect(r.ok, r.error).toBe(true)
  })
})
