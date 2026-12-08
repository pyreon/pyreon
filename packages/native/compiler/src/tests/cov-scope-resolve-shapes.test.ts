// Coverage: scope-resolve.ts — the IR shapes the lexical-scope walk descends into that no other spec reaches with a
// module callable in the file: a component function's DEFAULT parameter, a `new Map(xs.map((r) => [k, v]))`
// (`pairsFrom`, whose callback parameter is its own scope), a declared-then-assigned local, a counted loop with a
// step, and a `switch` inside a handler. In each a module helper `stamp()` must stay a CALL natively, while a local of
// the same name declared inside the handler shadows it and is read as the value it is.
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const SRC = `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
function stamp(): string { return 'x' }
type Row = { id: string }
export function App() {
  const rows = signal<Row[]>([{ id: 'a' }])
  const out = signal('')
  function fmt(prefix: string = stamp()): string { return prefix + stamp() }
  const go = () => {
    const byId = new Map(rows().map((r) => [r.id, stamp()]))
    let label: string
    label = stamp()
    let acc = ''
    for (let i = 0; i < 4; i += 2) { acc = acc + stamp() }
    switch (label) {
      case 'x':
        acc = acc + stamp()
        break
      default:
        acc = acc + 'none'
    }
    out.set(acc + fmt() + String(byId.size) + label)
  }
  const shadow = () => {
    const stamp = 'local'
    out.set(stamp)
  }
  return <Stack><Text>{out()}</Text><Button onPress={go}>go</Button><Button onPress={shadow}>s</Button></Stack>
}`

describe('a module helper stays a call in every scope the walk enters', () => {
  it('Swift', () => {
    const { code, warnings } = transform(SRC, { target: 'swift' })
    expect(warnings).toEqual([])
    expect(code).toContain('private func fmt(_ prefix: String = stamp()) -> String { prefix + stamp() }')
    expect(code).toContain('var byId = PyreonMap(rows.map { r in (r.id, stamp()) })')
    expect(code).toContain('label = stamp()')
    expect(code).toMatch(/for _ in stride\(from: 0, to: 4, by: 2\) \{\n\s+acc = acc \+ stamp\(\)/)
    expect(code).toMatch(/case "x":\n\s+acc = acc \+ stamp\(\)/)
    // The handler's own `stamp` is a String, read as one.
    expect(code).toMatch(/let stamp = "local"\n\s+out = stamp\n/)
  })

  it('Kotlin', () => {
    const { code, warnings } = transform(SRC, { target: 'kotlin' })
    expect(warnings).toEqual([])
    expect(code).toContain('fun fmt(prefix: String = stamp()): String = prefix + stamp()')
    expect(code).toContain('val byId = rows.associate { r -> r.id to stamp() }.toMutableMap()')
    expect(code).toContain('label = stamp()')
    expect(code).toMatch(/for \(i in 0L until 4L step 2L\) \{\n\s+acc = acc \+ stamp\(\)/)
    expect(code).toMatch(/val stamp = "local"\n\s+out = stamp\n/)
  })
})
