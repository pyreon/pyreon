// Coverage: emit-swift.ts / emit-kotlin.ts string and array method arms the method suites do not reach: an OPTIONAL
// receiver for `localeCompare` and `charAt` (with a fractional index), `localeCompare` with a locale (named, not
// lowered), and the positioned searches (`indexOf(x, from)`, `includes(x, from)`, `startsWith(s, pos)`,
// `endsWith(s, end)`) with a literal and a fractional position.
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const SRC = `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
export function App() {
  const s = signal<string | undefined>('héllo')
  const t = signal('world')
  const xs = signal<number[]>([1, 2, 3])
  const f = signal(1.5)
  const out = signal('')
  const go = () => {
    out.set(String(s()?.localeCompare(t())))
    out.set(String(t().localeCompare('a', 'de')))
    out.set(s()?.charAt(f()) ?? '')
    out.set(String(xs().indexOf(2, 1)))
    out.set(String(xs().includes(2, 1)))
    out.set(String(t().startsWith('w', f())))
    out.set(String(t().endsWith('d', 3)))
  }
  return <Stack><Text>{out()}</Text><Button onPress={go}>go</Button></Stack>
}`

const LOCALE = '.localeCompare(…) with a locale or options argument has no native lowering — only `a.localeCompare(b)` (the default locale) lowers. Emitting the raw call, which fails to compile.'

describe('string / array methods at their edges', () => {
  it('Swift', () => {
    const { code, warnings } = transform(SRC, { target: 'swift' })
    expect(warnings).toEqual([LOCALE])
    expect(code).toContain('out = pyreonOptionalText(s.map({ $0.localizedCompare(t).rawValue }), "undefined")')
    expect(code).toContain('out = (s.map({ pyreonCharAt($0, pyreonSliceIndex(f)) }) ?? "")')
    expect(code).toContain('return __pyRecv[__pyFrom...].firstIndex(of: 2) ?? -1 }())')
    expect(code).toContain('return __pyRecv[__pyFrom...].contains(2) }())')
    // A fractional position is ToIntegerOrInfinity'd (`Int(f)` trapped on NaN / Infinity).
    expect(code).toContain('out = String(pyreonStartsWith(t, "w", pyreonSliceIndex(f)))')
    expect(code).toContain('out = String(pyreonEndsWith(t, "d", 3))')
  })

  it('Kotlin', () => {
    const { code, warnings } = transform(SRC, { target: 'kotlin' })
    expect(warnings).toEqual([LOCALE])
    expect(code).toContain('out = pyreonOptionalText(s?.let { pyreonRecv -> java.text.Collator.getInstance().compare(pyreonRecv, t).toLong() }, "undefined")')
    expect(code).toContain('out = (s?.let { pyreonRecv -> (pyreonRecv.getOrNull((f).toInt())?.toString() ?: "") } ?: "")')
    expect(code).toContain('(pyreonNumIncludes(xs, 2L, 1L)).toString()')
    expect(code).toContain('__pyRecv.drop(maxOf(0, (f).toInt())).startsWith("w") }).toString()')
    expect(code).toContain('__pyRecv.take((3).coerceIn(0, __pyRecv.length)).endsWith("d") }).toString()')
  })
})
