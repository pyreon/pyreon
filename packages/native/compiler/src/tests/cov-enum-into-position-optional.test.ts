// Coverage: the String → enum funnel (#4972, `emitSwiftAgainst` / `emitKotlinAgainst`) for OPTIONAL Strings and
// fallbacks, asserted on the emit and compiled on both targets:
//
//   - `mode() ?? typed()` (an optional enum with a String fallback) keeps the enum and looks the fallback up;
//   - an optional String into an OPTIONAL enum parameter / signal stays optional (`.map` / `?.let`);
//   - `opt() ?? typed()` (two Strings), `opt() ?? 'grid'` (an optional String with a member literal) and a cast of a String fallback are looked up whole,
//     defaulting to the union's first member.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const SRC = `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
type Mode = 'list-view' | 'grid'
function label(m: Mode): string { return m === 'grid' ? 'G' : 'L' }
function maybeLabel(m?: Mode): string { return m === undefined ? '-' : label(m) }
export function App() {
  const mode = signal<Mode | undefined>(undefined)
  const typed = signal('grid')
  const opt = signal<string | undefined>(undefined)
  const other = signal<string | undefined>('x')
  const out = signal('')
  const go = () => {
    out.set(label(mode() ?? typed()))
    out.set(maybeLabel(opt()))
    out.set(label(opt() ?? 'grid'))
    out.set(label((other() ?? typed()) as Mode))
    mode.set(opt())
    out.set(label(opt() ?? typed()))
  }
  return <Stack><Text>{out()}</Text><Button onPress={go}>go</Button></Stack>
}`

describe('a String reaching an enum position through an optional or a fallback', () => {
  it('Swift', () => {
    const { code, warnings } = transform(SRC, { target: 'swift' })
    expect(warnings).toEqual([])
    expect(code).toContain('out = label((mode ?? (Mode(rawValue: typed) ?? Mode.listView)))')
    expect(code).toContain('out = maybeLabel((opt).map { Mode(rawValue: $0) ?? Mode.listView })')
    expect(code).toContain('out = label((Mode(rawValue: (opt ?? "grid")) ?? Mode.listView))')
    expect(code).toContain('out = label((Mode(rawValue: ((other ?? typed))) ?? Mode.listView))')
    expect(code).toContain('mode = (opt).map { Mode(rawValue: $0) ?? Mode.listView }')
    // Two Strings: the whole fallback is the String looked up (not the enum-fallback form).
    expect(code).toContain('out = label((Mode(rawValue: (opt ?? typed)) ?? Mode.listView))')
    const r = validateSwiftWithStubs(code)
    expect(r.ok, r.error).toBe(true)
  })

  it('Kotlin', () => {
    const { code, warnings } = transform(SRC, { target: 'kotlin' })
    expect(warnings).toEqual([])
    const lookup = '{ pyreonRaw -> Mode.entries.firstOrNull { it.rawValue == pyreonRaw } ?: Mode.listView }'
    expect(code).toContain(`out = label((mode ?: (typed).let ${lookup}))`)
    expect(code).toContain(`out = maybeLabel((opt)?.let ${lookup})`)
    expect(code).toContain(`out = label(((opt ?: "grid")).let ${lookup})`)
    expect(code).toContain(`mode = (opt)?.let ${lookup}`)
    const r = validateKotlin(code)
    expect(r.ok, r.error).toBe(true)
  })
})
