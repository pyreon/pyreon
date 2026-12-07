// Coverage: emit-swift.ts / emit-kotlin.ts number and array method arms: `toFixed()` with no count and with a
// FRACTIONAL count (Swift truncates it to an `Int`, as JS's ToIntegerOrInfinity does), a seedless `reduce` over a
// chained receiver (named on Swift: the lowering would evaluate the receiver twice), and a multi-statement `sort`
// comparator (named on both targets).
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const SRC = `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
export function App() {
  const n = signal(2.5)
  const d = signal(0.5)
  const xs = signal<number[]>([3, 1])
  const out = signal('')
  const go = () => {
    out.set(n().toFixed(d()))
    out.set(n().toFixed())
    out.set(String(xs().filter((v) => v > 0).reduce((a, b) => a + b)))
    out.set(String(xs().sort((a, b) => { const k = a - b; return k }).length))
  }
  return <Stack><Text>{out()}</Text><Button onPress={go}>go</Button></Stack>
}`

describe('number / array method edges', () => {
  it('Swift', () => {
    const { code, warnings } = transform(SRC, { target: 'swift' })
    expect(code).toContain('out = pyreonToFixed(n, Int(d))')
    expect(code).toContain('out = pyreonToFixed(n, 0)')
    expect(warnings.some((w) => w.startsWith('seedless `.reduce(fn)` on a non-trivial receiver (a chained method call) is not supported on Swift'))).toBe(true)
    expect(warnings.some((w) => w.startsWith('.sort with a multi-statement comparator is not lowered'))).toBe(true)
  })

  it('Kotlin', () => {
    const { code, warnings } = transform(SRC, { target: 'kotlin' })
    expect(code).toContain('out = pyreonToFixed(n, 0)')
    expect(code).toContain('out = (xs.filter({ v -> v > 0L }).reduce({ a, b -> pyreonAdd(a, b) })).toString()')
    expect(warnings.some((w) => w.startsWith('.sort with a multi-statement comparator is not lowered'))).toBe(true)
  })
})
