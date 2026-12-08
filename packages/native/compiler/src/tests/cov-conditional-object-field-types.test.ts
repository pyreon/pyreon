// Coverage: expr-utils.ts — the conditional-field arms of struct synthesis (#4956) that
// `native-conditional-object-field.test.ts` does not write, asserted on the emit and on the named warning:
//
//   - a whole and a fractional number (scalar or array) are ONE fractional field, whichever branch is fractional;
//   - an empty `[]` branch under parens still takes the other branch's array type; a parenthesised conditional field;
//   - the refusals, each with its cause: two empty branches, branches of different types, a branch that is itself an
//     untypeable conditional, a field typed as a declared struct (optional, or an array of it), and the Swift
//     consequence that depends on the literal's shape (one field, a `nil` field, or a Codable-less tuple).
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const SRC = `import { WebView, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
type Row = { id: string }
function maybe(): Row | undefined { return undefined }
function rows(): Row[] { return [] }
export function App() {
  const on = signal(true)
  const w1 = { n: on() ? 1 : 2.5 }
  const w2 = { n: on() ? 1.5 : 2 }
  const w3 = { xs: on() ? [1.5] : [2] }
  const w4 = { xs: on() ? [1] : [2.5] }
  const w5 = { ys: on() ? ([]) : ['a'] }
  const w6 = { v: (on() ? 'a' : 'b') }
  const bad1 = { zs: on() ? [] : [] }
  const bad2 = { v: on() ? 'a' : 1, k: 1 }
  const bad3 = { v: on() ? (Math.random() > 2 ? 'x' : 3) : 'y', k: 2 }
  const bad4 = { row: maybe(), k: 3 }
  const bad5 = { rs: rows(), k: 4 }
  const bad6 = { only: on() ? 'a' : 2 }
  const bad7 = { v: on() ? 'a' : 2, z: null }
  return (
    <Stack>
      <WebView grow src="https://example.com/" data={w1} />
      <Text>{String(w2.n + w3.xs.length + w4.xs.length + w5.ys.length + w6.v.length)}</Text>
      <WebView grow src="https://example.com/" data={bad1} />
      <WebView grow src="https://example.com/" data={bad2} />
      <WebView grow src="https://example.com/" data={bad3} />
      <WebView grow src="https://example.com/" data={bad4} />
      <WebView grow src="https://example.com/" data={bad5} />
      <WebView grow src="https://example.com/" data={bad6} />
      <WebView grow src="https://example.com/" data={bad7} />
    </Stack>
  )
}`

const swift = transform(SRC, { target: 'swift' })
const kotlin = transform(SRC, { target: 'kotlin' })
const MISMATCH = 'the two branches of the conditional do not share one type the synthesis can name'

const warningFor = (warnings: readonly string[], fields: string): string => {
  const w = warnings.filter((x) => x.startsWith(`object literal { ${fields} }:`))
  expect(w, fields).toHaveLength(1)
  return w[0]!
}

describe('a conditional field that synthesizes', () => {
  it('a whole and a fractional number are one fractional field, whichever branch is the fraction', () => {
    expect(swift.code).toContain('let w1 = __Obj0(n: on ? Double(1) : 2.5)')
    expect(swift.code).toContain('let w2 = __Obj0(n: on ? 1.5 : Double(2))')
    expect(kotlin.code).toContain('val w1 = __Obj0(n = if (on) (1L).toDouble() else 2.5)')
    expect(kotlin.code).toContain('val w2 = __Obj0(n = if (on) 1.5 else (2L).toDouble())')
  })

  it('the same for arrays of numbers', () => {
    expect(swift.code).toContain('let w3 = __Obj1(xs: on ? [1.5] : [2])')
    expect(swift.code).toContain('let w4 = __Obj1(xs: on ? [1] : [2.5])')
    expect(kotlin.code).toContain('val w3 = __Obj1(xs = if (on) listOf(1.5) else listOf(2.0))')
    expect(kotlin.code).toContain('val w4 = __Obj1(xs = if (on) listOf(1.0) else listOf(2.5))')
  })

  it('a parenthesised empty branch takes the other branch`s array type; a parenthesised conditional types too', () => {
    expect(swift.code).toMatch(/let w5 = (__Obj\d+)\(ys: on \? \(\[\]\) : \["a"\]\)/)
    expect(swift.code).toMatch(/let w6 = __Obj\d+\(v: \(on \? "a" : "b"\)\)/)
    expect(kotlin.code).toMatch(/val w5 = __Obj\d+\(ys = if \(on\) \(listOf\(\)\) else listOf\("a"\)\)/)
    for (const fields of ['ys', 'v']) expect(swift.warnings.some((w) => w.startsWith(`object literal { ${fields} }`)), fields).toBe(false)
  })
})

describe('a conditional field that cannot synthesize is named, with what the fallback does', () => {
  it('two empty branches: Swift`s one-element tuple does not compile', () => {
    const w = warningFor(swift.warnings, 'zs')
    expect(w).toContain(`\`zs\`: ${MISMATCH}`)
    expect(w).toContain('So the emit falls back to a one-element labelled tuple, which does NOT compile')
  })

  it('branches of different types (two fields): Swift`s tuple compiles but is not Codable; Kotlin`s is invalid', () => {
    const both = swift.warnings.filter((x) => x.startsWith('object literal { v, k }:'))
    expect(both).toHaveLength(2)
    expect(both[0]).toContain(`\`v\`: ${MISMATCH}`)
    expect(both[0]).toContain('which COMPILES but is not `Codable`')
    // The nested conditional: the branch is named as the cause.
    expect(both[1]).toContain(`\`v\`: a branch of the conditional is untypeable: ${MISMATCH}`)
    for (const w of kotlin.warnings.filter((x) => x.startsWith('object literal { v, k }:'))) {
      expect(w).toContain('named arguments with no constructor, which is INVALID Kotlin')
    }
  })

  it('a field typed as a declared struct, optional or as an array, is named with its type', () => {
    for (const warnings of [swift.warnings, kotlin.warnings]) {
      expect(warningFor(warnings, 'row, k')).toContain('`row`: its type is `Row | undefined`, and a field holding a struct / class value')
      expect(warningFor(warnings, 'rs, k')).toContain('`rs`: its type is `Row[]`')
    }
  })

  it('one field, and a `nil` field: the Swift tuples that do not compile', () => {
    expect(warningFor(swift.warnings, 'only')).toContain('a one-element labelled tuple, which does NOT compile')
    const nil = warningFor(swift.warnings, 'v, z')
    expect(nil).toContain('`z`: a `null`/`undefined` literal carries no type')
    expect(nil).toContain("a labelled tuple with a `nil` field, which does NOT compile (swiftc: \"'nil' requires a contextual type\")")
  })
})
