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
  return <Stack><Text>{String(a.v.length + b.w.length)}</Text><Text>{String(c.u)}</Text></Stack>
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

/**
 * Untypeable ⇒ named, by construction (review of #4961): the bail-site warning takes its cause from the synthesis
 * itself, with a generic cause when no rule explains a field, so a literal the synthesis rejects can never reach the
 * tuple fallback in silence. Each shape either becomes a struct or is named — on both targets — and a tuple in the
 * emit always has a warning naming its literal.
 */
describe('every object literal either synthesizes a struct or is named', () => {
  const SHAPES: readonly string[] = [
    '{ items: list(), tags: [\'x\'] }',
    '{ sel: maybe(), n: [1, 2] }',
    '{ items: list(), meta: { a: 1 } }',
    '{ tags: list() }',
    '{ tags: list() ?? [] }',
    '{ n: maybe()?.id }',
    '{ id: maybe()?.id ?? \'z\' }',
    '{ w: on() ? [1.5] : [2] }',
    '{ v: on() ? [\'x\'] : [1] }',
    '{ row: maybe() }',
  ]
  const src = (shape: string): string => `
import { Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
type Row = { id: string }
export function App() {
  const on = signal(true)
  const list = signal<string[]>([])
  const maybe = signal<Row | null>(null)
  const lit = ${shape}
  return <Stack><Text>{String(on())}</Text></Stack>
}
`
  for (const shape of SHAPES) {
    it(shape, () => {
      for (const target of ['swift', 'kotlin'] as const) {
        const out = transform(src(shape), { target })
        const field = /\{ (\w+)/.exec(shape)![1]!
        const tuple = new RegExp(`(?:let|val) lit = \\(${field} ?[:=] `).test(out.code)
        const named = out.warnings.some((w) => w.startsWith(`object literal { ${field}`))
        expect({ target, tuple, named }).toEqual({ target, tuple, named: tuple })
      }
    })
  }

  it('types the inferred array / optional scalar fields instead of naming them', async () => {
    const shapes = ["{ items: list(), tags: ['x'] }", '{ tags: list() }', '{ n: maybe()?.id }', "{ id: maybe()?.id ?? 'z' }", '{ w: on() ? [1.5] : [2] }']
    for (const shape of shapes) {
      const swift = transform(src(shape), { target: 'swift' })
      const kotlin = transform(src(shape), { target: 'kotlin' })
      // A struct initializer (synthesized, or the declared `Row` its fields match), never a tuple.
      expect(swift.code, shape).toMatch(/let lit = [A-Z_]\w*\(/)
      expect(kotlin.code, shape).toMatch(/val lit = [A-Z_]\w*\(/)
      const s = validateSwiftWithStubs(swift.code)
      expect(s.ok ? [] : [s.error], shape).toEqual([])
      const k = await validateKotlin(kotlin.code)
      expect(k.ok ? [] : [k.error], shape).toEqual([])
    }
  })
})

/**
 * A struct initializer takes its fields in DECLARATION order; JavaScript runs an object literal's values in SOURCE
 * order. Two effectful values the reorder would swap are bound in source order on Swift, and passed in source order
 * (named arguments) on Kotlin.
 */
describe('a struct literal keeps the source evaluation order of its values', () => {
  const SRC = `
import { Stack, Text } from '@pyreon/primitives'
type P = { b: string; a: string }
let seen = ''
function first(): string { seen = seen + 'f'; return 'x' }
function second(): string { seen = seen + 's'; return 'y' }
export function App() {
  const p: P = { a: first(), b: second() }
  return <Stack><Text>{p.a + p.b}</Text></Stack>
}
`
  it('binds in source order on Swift and keeps it on Kotlin; both compile', async () => {
    const swift = transform(SRC, { target: 'swift' }).code
    const kotlin = transform(SRC, { target: 'kotlin' }).code
    expect(swift).toContain('{ let __field0 = first(); let __field1 = second(); return P(b: __field1, a: __field0) }()')
    expect(kotlin).toContain('P(a = first(), b = second())')
    const s = validateSwiftWithStubs(swift)
    expect(s.ok ? [] : [s.error]).toEqual([])
    const k = await validateKotlin(kotlin)
    expect(k.ok ? [] : [k.error]).toEqual([])
  })

  it('a reorder that moves no effect keeps the plain initializer', () => {
    const swift = transform(SRC.replace('{ a: first(), b: second() }', "{ a: 'k', b: second() }"), { target: 'swift' }).code
    expect(swift).toContain('P(b: second(), a: "k")')
  })
})

/**
 * Review of #4961. (1) The Swift consequence was worded "a labelled tuple, which COMPILES" for every literal; a
 * one-field `(a: …)` and a `nil` field do not compile (each checked with swiftc here). (2) Identical warnings are one
 * line, in first-seen order. (3) The survival filter searched the SOURCE field name, but Swift writes the label
 * through `swiftIdent`, so `{ 'my-row': … }` → `(myRow: …)` lost a true warning. (4) A field whose type WAS inferred
 * as a declared struct is named as refused, with its type, not as "could not be inferred".
 */
describe('the tuple fallback is described truly (#4961 review)', () => {
  const app = (body: string, use = "'x'"): string => `
import { Stack, Text } from '@pyreon/primitives'
interface Row { id: string }
function maybe(): Row | undefined { return undefined }
function num(): number { return 1 }
export function App() {
  ${body}
  return <Stack><Text>{${use}}</Text></Stack>
}
`
  const swiftWarning = (src: string): string => {
    const w = transform(src, { target: 'swift' }).warnings.filter((x) => x.startsWith('object literal {'))
    expect(w).toHaveLength(1)
    return w[0]!
  }

  it('a one-field tuple and a `nil` field are said not to compile, and swiftc agrees', () => {
    for (const [body, said, swiftc] of [
      ["const q = { a: num() === 1 ? [] : [1, 'x'] }", 'one-element labelled tuple, which does NOT compile', 'single-element tuple with an element label'],
      ["const q = { a: null, b: num() }", 'with a `nil` field, which does NOT compile', "'nil' requires a contextual type"],
    ] as const) {
      const src = app(body)
      expect(swiftWarning(src)).toContain(said)
      expect(swiftWarning(src)).not.toContain('COMPILES')
      const v = validateSwiftWithStubs(transform(src, { target: 'swift' }).code)
      expect(v.ok, body).toBe(false)
      expect(v.error ?? '', body).toContain(swiftc)
    }
  })

  it('a several-field tuple with typed values is said to compile, and swiftc agrees', () => {
    const src = app("const q = { a: num() === 1 ? [] : [1, 'x'], b: num() }")
    expect(swiftWarning(src)).toContain('labelled tuple, which COMPILES but is not `Codable`')
    const v = validateSwiftWithStubs(transform(src, { target: 'swift' }).code)
    expect(v.ok ? [] : [v.error]).toEqual([])
  })

  it('a non-identifier key keeps its warning on Swift, where the tuple label is rewritten', () => {
    const src = app("const q = { 'my-row': maybe() }")
    const swift = transform(src, { target: 'swift' })
    expect(swift.code).toContain('let q = (myRow: maybe())')
    expect(swift.warnings.filter((x) => x.startsWith('object literal { my-row }'))).toHaveLength(1)
    const kotlin = transform(src, { target: 'kotlin' })
    expect(kotlin.code).toContain('(my-row = maybe())')
    expect(kotlin.warnings.filter((x) => x.startsWith('object literal { my-row }'))).toHaveLength(1)
  })

  it('a struct-typed field is named as refused, with its type', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const w = transform(app('const q = { row: maybe() }'), { target }).warnings.join('\n')
      expect(w, target).toContain('`row`: its type is `Row | undefined`, and a field holding a struct / class value')
      expect(w, target).not.toContain('could not be inferred')
    }
  })

  it('the same warning reached several times is reported once, in first-seen order', () => {
    const src = app(
      "const q = [{ a: null }, { a: null }, { a: null }]\n  const r = { b: null }\n  const s = { a: null }",
      'String(q.length) + String(r) + String(s)',
    )
    for (const target of ['swift', 'kotlin'] as const) {
      const w = transform(src, { target }).warnings.filter((x) => x.startsWith('object literal {'))
      expect(new Set(w).size, target).toBe(w.length)
      expect(w.map((x) => x.slice(0, x.indexOf('}') + 1)), target).toEqual(['object literal { a }', 'object literal { b }'])
    }
  })
})
