import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

/**
 * #4956: an object literal whose field is a CONDITIONAL (`flag ? ['a'] : ['b']`) was not synthesized into a struct.
 * It fell back to a labelled tuple on Swift (not `Codable`: `PyreonJSON.encode` for `<WebView data>` is wrong) and to
 * named arguments with no constructor on Kotlin (invalid), and `native check` said nothing, because the bail-site
 * warning explained only the literal shapes it had a rule for.
 *
 * Now a conditional field has the type its branches share (an untyped `[]` branch takes the other branch's array
 * type, as TypeScript does), a typed empty array (`[] as string[]`) types itself, and whether a field is untypeable is
 * decided by the synthesis itself, so a branch mismatch is named on both targets. Everything is compiled.
 */
const SRC = `
import { WebView, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

type Tag = { name: string }

export function App() {
  const on = signal(true)
  const info = { tags: on() ? ['x'] : ['y'] }
  const withEmpty = { tags: on() ? ['x'] : [] }
  const emptyFirst = { tags: on() ? [] : [1.5] }
  const typedEmpty = { tags: [] as string[] }
  const nested = { inner: on() ? { a: 1 } : { a: 2 } }
  const rows = { list: on() ? [{ name: 'a' }] : [{ name: 'b' }] }
  const deep = { deep: { tags: on() ? ['p'] : ['q'] } }
  return (
    <Stack>
      <WebView grow src="https://example.com/" data={info} />
      <WebView grow src="https://example.com/" data={deep} />
      <Text>{String(withEmpty.tags.length)}</Text>
      <Text>{String(emptyFirst.tags.length)}</Text>
      <Text>{String(typedEmpty.tags.length)}</Text>
      <Text>{String(nested.inner.a)}</Text>
      <Text>{String(rows.list.length)}</Text>
    </Stack>
  )
}
`

describe('an object literal with a conditional field (#4956)', () => {
  const swift = transform(SRC, { target: 'swift' })
  const kotlin = transform(SRC, { target: 'kotlin' })

  it('synthesizes a struct, never a tuple', () => {
    expect(swift.code).toContain('let info = __Obj0(tags: on ? ["x"] : ["y"])')
    expect(swift.code).toContain('let withEmpty = __Obj0(tags: on ? ["x"] : [])')
    expect(swift.code).toContain('let typedEmpty = __Obj0(tags: [String]())')
    expect(kotlin.code).toContain('val info = __Obj0(tags = if (on) listOf("x") else listOf("y"))')
    expect(kotlin.code).not.toMatch(/val \w+ = \(\w+ = /)
    expect(swift.code).not.toMatch(/let \w+ = \(\w+: /)
    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
  })

  it('constructs a nested literal as the struct its field names on Kotlin, as on Swift', () => {
    // `[{ name }]` matches the declared `Tag` by field names, but the field is typed with the synthesized element
    // struct; Kotlin used to build `Tag(...)` into a `List<__ObjN>` field.
    expect(kotlin.code).not.toContain('listOf(Tag(')
  })

  it('the emitted Swift type-checks', () => {
    const r = validateSwiftWithStubs(swift.code)
    expect(r.ok ? [] : [r.error]).toEqual([])
  })

  it('the emitted Kotlin compiles', async () => {
    const r = await validateKotlin(kotlin.code)
    expect(r.ok ? [] : [r.error]).toEqual([])
  })

  it('names a conditional whose branches have no one type, on both targets', () => {
    const src = `
import { Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
export function App() {
  const on = signal(true)
  const a = { v: on() ? ['x'] : [1] }
  const b = { w: on() ? [] : [] }
  const c = { u: on() ? { p: 1 } : { q: 2 } }
  return <Stack><Text>{String(on())}</Text></Stack>
}
`
    for (const target of ['swift', 'kotlin'] as const) {
      const w = transform(src, { target }).warnings.join('\n')
      for (const field of ['v', 'w', 'u']) {
        expect(w).toContain(`object literal { ${field} }: no struct could be synthesized because \`${field}\`: the two branches of the conditional do not share one type`)
      }
    }
  })
})
