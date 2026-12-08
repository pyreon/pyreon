// Coverage: infer-type.ts — inference through BLOCK-bodied callbacks (`flatMap((r) => { return r.tags })`,
// `reduce((acc, n) => { return acc + n }, 0)`), a computed `new Map(rows.map((r) => [k, v]))` typed from the
// source's element, and a pairs source with no type, which is named (`mapFromPairsTypeProblem`) instead of guessed.
// The assertion is the declared type each computed gets (Swift spells it; a wrong one is `Any`).
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const SRC = `import { signal, computed } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
type Row = { id: string; tags: string[] }
function source(): any { return [] }
export function App() {
  const rows = signal<Row[]>([{ id: 'a', tags: ['x'] }])
  const nums = signal<number[]>([1, 2])
  const allTags = computed(() => rows().flatMap((r) => { return r.tags }))
  const total = computed(() => nums().reduce((acc, n) => { return acc + n }, 0))
  const byId = computed(() => new Map(rows().map((r) => [r.id, r.tags.length])))
  const out = signal('')
  const go = () => {
    const loose = new Map(source().map((x: any) => [x, 1]))
    out.set(String(allTags().length + total() + byId().size + loose.size))
  }
  return <Stack><Text>{out()}</Text><Button onPress={go}>go</Button></Stack>
}`

const UNTYPED = '`new Map(src.map((x) => [key, value]))` cannot lower to a native dictionary: the source is not a typed array, so the key and value types cannot be inferred'

describe('inference through block-bodied callbacks and map pairs', () => {
  it('Swift: each computed has its real type', () => {
    const { code, warnings } = transform(SRC, { target: 'swift' })
    expect(code).toContain('private var allTags: [String] { rows.flatMap({ r in r.tags }) }')
    expect(code).toContain('private var total: Int { nums.reduce(0, { acc, n in pyreonAdd(acc, n) }) }')
    expect(code).toContain('private var byId: PyreonMap<String, Int> { PyreonMap(rows.map { r in (r.id, r.tags.count) }) }')
    expect(warnings.join('\n')).toContain(UNTYPED)
  })

  it('Kotlin: the same, and the same warning', () => {
    const { code, warnings } = transform(SRC, { target: 'kotlin' })
    expect(code).toContain('val total by remember { derivedStateOf { nums.fold(0L, { acc, n -> pyreonAdd(acc, n) }) } }')
    expect(code).toContain('val byId by remember { derivedStateOf { rows.associate { r -> r.id to r.tags.length }.toMutableMap() } }')
    expect(warnings.join('\n')).toContain(UNTYPED)
  })
})
