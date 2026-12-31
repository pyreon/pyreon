// #4972: a value typed as a string-literal union (an enum natively) was emitted as a String wherever the union came
// from an ANNOTATION rather than from a position the emitter already typed. `const m: Mode = 'off'; show(m)` emitted
// `let m = "off"` and passed a String where `Mode` is expected — a swiftc / kotlinc error with no warning.
//
// The binding stays the String it is on main (retyping it broke every String use of it: see
// `native-enum-holder-matrix.test.ts`); the ENUM-TYPED position converts: a parameter, a prop, a struct field, `.set`,
// a return, a default. A case literal there is the case; any other String (an annotated const, `x as Mode`, a
// `computed<Mode>`, a module const) is looked up by its raw value, a non-member being the union's first case.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const SRC = `import { signal, computed } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
type Mode = 'on' | 'off'
type Box = { mode: Mode; alt?: Mode }
const DEFAULT_NAME = 'off'
const label = (m: Mode): string => (m === 'on' ? 'ON' : 'OFF')
function flip(m: Mode): Mode {
  const next: Mode = m === 'on' ? 'off' : 'on'
  return next
}
function pick(flag: boolean): Mode {
  const fallback: Mode | undefined = flag ? undefined : 'off'
  return fallback ?? 'on'
}
function Badge(props: { mode: Mode }) {
  return <Text>{label(props.mode)}</Text>
}
export function Screen() {
  const m: Mode = 'off'
  const cast = 'on' as Mode
  const named: Mode = DEFAULT_NAME
  const maybe: Mode | undefined = 'on'
  const s = signal<Mode>('on')
  const c = computed<Mode>(() => (s() === 'on' ? 'off' : 'on'))
  const d = computed<Mode>(() => {
    const x: Mode = s() === 'on' ? 'off' : 'on'
    return x
  })
  const box: Box = { mode: m, alt: maybe }
  const onTap = () => {
    const next: Mode = s() === 'on' ? 'off' : 'on'
    s.set(next)
  }
  return (
    <Stack>
      <Text>{label(m)}</Text>
      <Text>{label(cast)}</Text>
      <Text>{label(named)}</Text>
      <Text>{label(maybe ?? 'off')}</Text>
      <Text>{label(c())}</Text>
      <Text>{label(d())}</Text>
      <Text>{label(flip(m))}</Text>
      <Text>{label(pick(true))}</Text>
      <Text>{label(box.mode)}</Text>
      <Text>{label('on')}</Text>
      <Badge mode={m} />
      <Badge mode="on" />
      <Button onPress={onTap}>flip</Button>
      <Button onPress={() => s.set(cast)}>cast</Button>
    </Stack>
  )
}
`

describe('#4972: a value typed by a union annotation is the enum on both targets', () => {
  const swift = transform(SRC, { target: 'swift' })
  const kotlin = transform(SRC, { target: 'kotlin' })

  it('keeps each binding a String and converts it where the enum is required', () => {
    for (const line of [
      'let m = "off"',
      'let cast = "on"',
      'let fallback: String? = flag ? nil : "off"',
      'label((Mode(rawValue: m) ?? Mode.on))',
      'label((Mode(rawValue: named) ?? Mode.on))',
      'Badge(mode: (Mode(rawValue: m) ?? Mode.on))',
      'Badge(mode: .on)',
      'label(.on)',
      's = (Mode(rawValue: next) ?? Mode.on)',
      'return (Mode(rawValue: next) ?? Mode.on)',
    ]) {
      expect(swift.code).toContain(line)
    }
    const lookup = (x: string): string => `(${x}).let { pyreonRaw -> Mode.entries.firstOrNull { it.rawValue == pyreonRaw } ?: Mode.on }`
    for (const line of [
      'val m = "off"',
      'val cast = "on"',
      'val fallback: String? = if (flag) null else "off"',
      `label(${lookup('m')})`,
      `Badge(mode = ${lookup('m')})`,
      'Badge(mode = Mode.on)',
      'label(Mode.on)',
      `s = ${lookup('next')}`,
    ]) {
      expect(kotlin.code).toContain(line)
    }
    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
  })

  it('compiles on both targets', () => {
    const s = validateSwiftWithStubs(swift.code)
    expect(s.ok, s.error).toBe(true)
    const k = validateKotlin(kotlin.code)
    expect(k.ok, k.error).toBe(true)
  }, 300_000)

  it('leaves a String-typed binding alone: a const used only as text keeps its type', () => {
    const src = `import { Text } from '@pyreon/primitives'
type Mode = 'on' | 'off'
const NAME = 'on'
export function T() {
  const plain = NAME
  const m: Mode = 'on'
  return <Text>{plain + m}</Text>
}
`
    expect(transform(src, { target: 'swift' }).code).toContain('let plain_ = NAME')
    expect(transform(src, { target: 'kotlin' }).code).toContain('val plain_ = NAME')
  })
})
