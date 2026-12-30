// Coverage + regression, parse.ts `tryParseMapFromPairs` / `describeMapValueType`.
//
// `new Map(xs.map((x) => [k, v]))` lowers to a native dictionary built from pairs. Every other argument shape falls
// through to the copy / literal-pair paths and is NAMED: a non-`map` call, an index callback `(x, i)`, a function
// reference, a block body that does more than `return [k, v]`, a one-element or spread pair, a computed `['map']`.
//
// Regression: a PARENTHESISED pair (`(x) => ([x, 1])`, what a formatter writes for a long pair) was refused: the AST
// check saw through the parens but the IR check did not. It now lowers like the bare pair, on both targets, and
// compiles.
//
// Regression: a Map's / Set's `.size` is a Kotlin Int, but a TS integer is Long natively, so `out.set(m.size)` did not
// compile on Kotlin ("actual type is 'Int', but 'Long' was expected"). It is read as `.size.toLong()`, like a
// String's `.length`.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const body = (stmt: string) => `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
export function App() {
  const xs = signal<string[]>(['a'])
  const out = signal(0)
  const go = () => {
    ${stmt}
    out.set(m.size)
  }
  return <Stack><Text>{String(out())}</Text><Button onPress={go}>go</Button></Stack>
}`

const REFUSED = 'only a copy of another Map / Record lowers natively (or a literal `[[k, v], …]` array, or `xs.map((x) => [k, v])`)'

describe('new Map(pairs): what is not the pairs idiom is named', () => {
  it.each([
    ['a non-map call', 'const m = new Map(xs().filter((x) => x !== ""))'],
    ['an index callback', 'const m = new Map(xs().map((x, i) => [x, i]))'],
    ['a function reference', 'const m = new Map(xs().map(String))'],
    ['a block body with more than the return', 'const m = new Map(xs().map((x) => { const k = x + "!"; return [k, x] }))'],
    ['a one-element pair', 'const m = new Map(xs().map((x) => [x]))'],
    ['a spread in the pair', 'const m = new Map(xs().map((x) => [...x, x]))'],
    ['a computed member', 'const m = new Map(xs()["map"]((x) => [x, x]))'],
  ])('%s', (_label, stmt) => {
    for (const target of ['swift', 'kotlin'] as const) {
      expect(transform(body(stmt), { target }).warnings.join('\n'), target).toContain(REFUSED)
    }
  })
})

describe('new Map<K, V>() with a value that has no native type names it', () => {
  it.each([
    ['an array of a union', 'const m = new Map<string, (string[] | number)[]>()', '`new Map<K, a union[]>()`'],
    ['an optional', 'const m = new Map<string, boolean | null>()', '`new Map<K, a union>()`'],
  ])('%s', (_label, stmt, text) => {
    expect(transform(body(stmt), { target: 'swift' }).warnings.join('\n')).toContain(text)
  })
})

describe('a Set`s size is a Long too (regression)', () => {
  it('Kotlin compiles', () => {
    const { code } = transform(body('const s = new Set<string>(xs())\n    const m = s'), { target: 'kotlin' })
    expect(code).toContain('out = m.size.toLong()')
    const r = validateKotlin(code)
    expect(r.ok, r.error).toBe(true)
  })
})

describe('a parenthesised pair is the pairs idiom (regression)', () => {
  const SRC = body('const m = new Map(xs().map((x) => ([x, 1])))')

  it('Swift: a PyreonMap built from the pairs, no warning, and it compiles', () => {
    const { code, warnings } = transform(SRC, { target: 'swift' })
    expect(warnings).toEqual([])
    expect(code).toContain('var m = PyreonMap(xs.map { x in (x, 1) })')
    const r = validateSwiftWithStubs(code)
    expect(r.ok, r.error).toBe(true)
  })

  it('Kotlin: associate, no warning, and it compiles', () => {
    const { code, warnings } = transform(SRC, { target: 'kotlin' })
    expect(warnings).toEqual([])
    expect(code).toContain('val m = xs.associate { x -> x to 1L }.toMutableMap()')
    // A Map's `.size` is Kotlin's Int: into the Long signal it is converted (it did not compile before).
    expect(code).toContain('out = m.size.toLong()')
    const r = validateKotlin(code)
    expect(r.ok, r.error).toBe(true)
  })
})
