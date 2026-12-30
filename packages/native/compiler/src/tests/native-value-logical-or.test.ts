// JS `a || b` over a number or string produces a VALUE from truthiness, and now lowers to it on both targets.
//
// BEFORE: Swift and Kotlin `||` are Bool-only, so `name() || 'anon'` and the parsed-field guard
// `Number(v) || 0` were passed through verbatim with a named warning and did not compile. Both are among the most
// common defaulting idioms in TypeScript.
//
// The left operand is evaluated ONCE (a call is bound first; a signal is read where it stands) and the right only when
// the left is falsy, exactly as JS does. Falsy is `""` for a string, `0` for an int, `0` or NaN for a double. A text
// child asks for a text, so there `&&` between two kinds gives one; as a value of its own it is `Any?`. A text beside
// an object has no native value and keeps the named warning.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const APP = [
  "import { Text, Stack, Field } from '@pyreon/primitives'",
  "import { signal, computed } from '@pyreon/reactivity'",
  'export function App() {',
  "  const name = signal('')",
  '  const count = signal(0)',
  '  const qty = signal(1)',
  "  const shown = computed(() => name() || 'anon')",
  '  const per = computed(() => count() || 1)',
  '  return (',
  '    <Stack>',
  '      <Field value={String(qty())} onChangeText={(v: string) => qty.set(Number(v) || 0)} />',
  '      <Text>{shown()} {String(per() * 2)} {String(qty() * 2)}</Text>',
  '    </Stack>',
  '  )',
  '}',
].join('\n')

const STILL_WARNS = [
  "import { Text } from '@pyreon/primitives'",
  "import { computed, signal } from '@pyreon/reactivity'",
  'export function App() {',
  "  const row = signal({ name: 'a' })",
  '  const count = signal(0)',
  '  const both = computed(() => count() && row())',
  '  return <Text>{String(both())}</Text>',
  '}',
].join('\n')

describe('Swift', () => {
  const out = transform(APP, { target: 'swift' })

  it('lowers each value-producing || with the left bound once', () => {
    expect(out.warnings).toEqual([])
    expect(out.code).toContain('(!(name).isEmpty ? name : "anon")')
    expect(out.code).toContain('(count != 0 ? count : 1)')
    expect(out.code).toContain('{ () -> Double in let pyreonLeft = pyreonToNumber(v); return pyreonTruthy(pyreonLeft) ? pyreonLeft : Double(0) }()')
    // The parsed value widens the signal to Double, as a bare `qty.set(Number(v))` does.
    expect(out.code).toContain('@State private var qty: Double = 1.0')
  })

  it.skipIf(!isSwiftcAvailable())('typechecks', () => {
    const r = validateSwiftWithStubs(out.code)
    expect(r.ok, r.ok ? '' : String(r.error)).toBe(true)
  })

  it('&& between a number and an object warns by name', () => {
    expect(transform(STILL_WARNS, { target: 'swift' }).warnings.join('\n')).toContain('`&&` with a non-boolean')
  })
})

describe('Kotlin', () => {
  const out = transform(APP, { target: 'kotlin' })

  it('lowers each value-producing || with the left bound once', () => {
    expect(out.warnings).toEqual([])
    expect(out.code).toContain('(if ((name).isNotEmpty()) name else "anon")')
    expect(out.code).toContain('(if (count != 0L) count else 1L)')
    expect(out.code).toContain('(pyreonToNumber(v)).let { pyreonLeft -> if (pyreonTruthy(pyreonLeft)) pyreonLeft else (0L).toDouble() }')
  })

  it.skipIf(!isKotlincAvailable())('compiles', () => {
    const r = validateKotlin(out.code)
    expect(r.ok, r.ok ? '' : String(r.error)).toBe(true)
  }, 180_000)

  it('&& between a number and an object warns by name', () => {
    expect(transform(STILL_WARNS, { target: 'kotlin' }).warnings.join('\n')).toContain('`&&` with a non-boolean')
  })
})
