// A stored value that can be `null` (`useStorage<string | null>('draft', null)`).
//
// SwiftUI's `@AppStorage` has an initializer for an optional, and it takes no default: `@AppStorage("k") var x: String?`
// builds, `… = nil` and `… = "a"` do not. So such a value goes through the library's `@PyreonNullableStorage`. What it is
// at run time (nothing stored is the default, a stored `null` is `null`, also after a restart) is checked with the real
// SwiftUI in `packages/fundamentals/storage/native/tests/PyreonStorageTests.swift`.

import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'

const HEAD = `import { useStorage } from '@pyreon/storage'
import { Button } from '@pyreon/primitives'
type Tone = 'dark' | 'light'
type Row = { id: number; name: string }
function word(): string | null { return 'w' }
`

/** The types a stored value can have: name, type, a first value, another value. */
const TYPES: ReadonlyArray<readonly [string, string, string, string]> = [
  ['text', 'string', `'a'`, `'b'`],
  ['whole', 'number', '1', '2'],
  ['yes', 'boolean', 'true', 'false'],
  ['tone', 'Tone', `'dark'`, `'light'`],
  ['either', `'x' | 'y'`, `'x'`, `'y'`],
  ['row', 'Row', `{ id: 1, name: 'a' }`, `{ id: 2, name: 'b' }`],
  ['list', 'string[]', `['a']`, `['b']`],
  ['record', 'Record<string, number>', '{ a: 1 }', '{ b: 2 }'],
  ['marks', 'Set<string>', `new Set(['a'])`, `new Set(['b'])`],
]

/** One component with each type four times: plain, `null` by default, a value by default, and `undefined` by default. */
function everyType(): string {
  const all = TYPES.flatMap(([name, type, first, next]) => [
    [name, type, first, next],
    [`${name}OrNull`, `${type} | null`, 'null', next],
    [`${name}OrNullGiven`, `${type} | null`, first, 'null'],
    [`${name}OrNone`, `${type} | undefined`, 'undefined', next],
  ])
  all.push(['fromACall', 'string | null', 'word()', 'null'])
  const kept = all.map(([name, type, first]) => `  const ${name} = useStorage<${type}>('${name}', ${first})`)
  const sets = all.map(([name, , , next]) => `${name}.set(${next})`)

  return `${HEAD}export function App() {\n${kept.join('\n')}\n  return <Button onPress={() => { ${sets.join('; ')} }}>x</Button>\n}`
}

const swift = (type: string, first: string): string => {
  const out = transform(
    `${HEAD}export function App() { const x = useStorage<${type}>('k', ${first}); return <Button onPress={() => { x.set(${first}) }}>x</Button> }`,
    { target: 'swift' },
  )
  expect(out.warnings).toEqual([])

  return out.code.split('\n').find((line) => line.includes('private var x'))?.trim() ?? ''
}

describe('a stored value that can be null', () => {
  it.skipIf(!isSwiftcAvailable())('builds on iOS for every type storage takes', () => {
    const res = validateSwiftWithStubs(transform(everyType(), { target: 'swift' }).code)
    expect(res.error ?? '').toBe('')
    expect(res.ok).toBe(true)
  })

  it.skipIf(!isKotlincAvailable())('builds on Android for every type storage takes', () => {
    const res = validateKotlin(transform(everyType(), { target: 'kotlin' }).code)
    expect(res.error ?? '').toBe('')
    expect(res.ok).toBe(true)
  })

  it('has its own wrapper on iOS, with any default', () => {
    expect(swift('string | null', 'null')).toBe('@PyreonNullableStorage("k") private var x: String? = nil')
    expect(swift('number | undefined', 'undefined')).toBe('@PyreonNullableStorage("k") private var x: Int? = nil')
    expect(swift('string | null', `'a'`)).toBe('@PyreonNullableStorage("k") private var x: String? = "a"')
    expect(swift('Tone | null', `'dark'`)).toBe('@PyreonNullableStorage("k") private var x: Tone? = .dark')
    expect(swift('string | null', 'word()')).toBe('@PyreonNullableStorage("k") private var x: String? = word()')
  })

  it('leaves a value that cannot be null, and a struct that can, as they are', () => {
    expect(swift('string', `'a'`)).toBe('@AppStorage("k") private var x: String = "a"')
    expect(swift('Tone', `'dark'`)).toBe('@AppStorage("k") private var x: Tone = .dark')
    expect(swift('Row | null', 'null')).toBe('@PyreonAppStorage("k") private var x: Row? = nil')
  })
})

// The stand-in for SwiftUI refuses what SwiftUI refuses: a looser one would let a wrong line through unseen.
describe.skipIf(!isSwiftcAvailable())('the stand-in for the storage wrappers is as strict as the real ones', () => {
  const view = (line: string): string =>
    `import SwiftUI\nstruct NotCodable {}\nstruct V: View {\n  ${line}\n  var body: some View { Text("") }\n}`

  it.each([
    '@AppStorage("k") var x: String? = nil',
    '@AppStorage("k") var x: Int? = 1',
    '@AppStorage("k") var x: String',
    '@AppStorage("k") var x: [String] = []',
    '@PyreonNullableStorage("k") var x: [String]? = ["a"]',
    '@PyreonAppStorage("k") var x: NotCodable = NotCodable()',
  ])('refuses %s', (line) => {
    expect(validateSwiftWithStubs(view(line)).ok).toBe(false)
  })

  it('takes the same lines written right', () => {
    const lines = [
      '@AppStorage("a") var a: String?',
      '@AppStorage("b") var b: String = ""',
      '@PyreonNullableStorage("c") var c: Int? = 1',
      '@PyreonAppStorage("d") var d: [String]? = ["a"]',
    ]
    const res = validateSwiftWithStubs(view(lines.join('\n  ')))
    expect(res.error ?? '').toBe('')
    expect(res.ok).toBe(true)
  })
})
