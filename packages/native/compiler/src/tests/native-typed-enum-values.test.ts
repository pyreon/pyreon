// #4972: a value typed as a string-literal union (an enum natively) was emitted as a String wherever the union came
// from an ANNOTATION rather than from a position the emitter already typed. `const m: Mode = 'off'; show(m)` emitted
// `let m = "off"` and passed a String where `Mode` is expected — a swiftc / kotlinc error with no warning.
//
// Every place a union annotation types a value now emits the value against it, so a string literal there is the case:
// a component-body const, a helper-body local, `x as Mode`, `computed<Mode>(…)` (expression and block bodies), a
// prop of a component, a helper argument (also #4967's shape), and a module const holding a case read in such a
// position. The values then flow on as the enum: into parameters, props, struct fields, `.set`, and returns.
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

  it('emits every annotated value as the case', () => {
    for (const line of [
      'let m: Mode = .off',
      'let cast: Mode = .on',
      'let named: Mode = .off',
      'let maybe: Mode? = .on',
      'private var c: Mode { (s == .on ? .off : .on) }',
      'let x: Mode = s == .on ? .off : .on',
      'let next: Mode = m == .on ? .off : .on',
      'Badge(mode: .on)',
      'label(.on)',
    ]) {
      expect(swift.code).toContain(line)
    }
    for (const line of [
      'val m = Mode.off',
      'val cast = Mode.on',
      'val named = Mode.off',
      'derivedStateOf { (if (s == Mode.on) Mode.off else Mode.on) }',
      'val next = if (m == Mode.on) Mode.off else Mode.on',
      'Badge(mode = Mode.on)',
      'label(Mode.on)',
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
    expect(transform(src, { target: 'swift' }).code).toContain('let plain = NAME')
    expect(transform(src, { target: 'kotlin' }).code).toContain('val plain = NAME')
  })
})
