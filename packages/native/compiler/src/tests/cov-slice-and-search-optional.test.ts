// Coverage: emit-kotlin.ts / emit-swift.ts slice and positioned-search arms: a run-time bound on an OPTIONAL string or
// array (`pyreonSlice` through `?.let` / `.map`), `slice()` with no bounds (a copy of an array, the string itself),
// `split(sep, limit)`, and a positioned `indexOf` on an optional receiver, which has no lowering and is NAMED (not
// emitted silently wrong).
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const SRC = `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
export function App() {
  const s = signal<string | undefined>('hello')
  const t = signal('world')
  const n = signal(1)
  const xs = signal<number[]>([1, 2, 3])
  const ys = signal<number[] | undefined>(undefined)
  const out = signal('')
  const go = () => {
    out.set(s()?.slice(n()) ?? '')
    out.set(String(ys()?.slice(n())?.length ?? 0))
    out.set(String(xs().slice().length))
    out.set(t().slice())
    out.set(t().split('o', 1).join('|'))
    out.set(String(s()?.indexOf('l', 1) ?? -1))
  }
  return <Stack><Text>{out()}</Text><Button onPress={go}>go</Button></Stack>
}`

const named = (t: 'Swift' | 'Kotlin') => `\`.indexOf(…)\` on a string with 2 arguments has no ${t} lowering for this argument shape`

describe('slice / split / positioned search at their edges', () => {
  it('Swift', () => {
    const { code, warnings } = transform(SRC, { target: 'swift' })
    expect(code).toContain('out = (s.map({ pyreonSlice($0, n) }) ?? "")')
    expect(code).toContain('out = String((ys.map({ pyreonSlice($0, n) })?.count ?? 0))')
    expect(code).toContain('out = pyreonSplit(t, "o", 1).joined(separator: "|")')
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain(named('Swift'))
  })

  it('Kotlin', () => {
    const { code, warnings } = transform(SRC, { target: 'kotlin' })
    expect(code).toContain('out = (s?.let { pyreonRecv -> pyreonSlice(pyreonRecv, n) } ?: "")')
    expect(code).toContain('out = ((ys?.let { pyreonRecv -> pyreonSlice(pyreonRecv, n) }?.length ?: 0L)).toString()')
    expect(code).toContain('out = (xs.toList().length).toString()')
    expect(code).toMatch(/\n\s+out = t\n/)
    expect(code).toContain('out = pyreonSplit(t, "o", 1L).joinToString("|")')
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain(named('Kotlin'))
  })
})
