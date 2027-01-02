// A defaulted helper parameter (`places: number = 0`) CROSSES as a native
// default parameter — Swift and Kotlin both have them, so nothing needs
// desugaring. Previously the AssignmentPattern case was unhandled and the
// parameter silently VANISHED from the signature while the body kept reading
// it: `func currency(_ symbol: String)` with `places` unresolved inside —
// the exact 'cannot find places in scope' the chart engine's formatters hit.

import { describe, expect, it } from 'vitest'
import { transform } from '../index'
import {
  isKotlincAvailable,
  isSwiftUIAvailable,
  validateKotlin,
  validateSwiftWithStubs,
} from '../validate'

const SRC = `
  function pad(s: string, width: number = 4, fill: string = 'x'): string {
    if (s.length >= width) return s
    return fill + s
  }
  export function P() {
    return <Text>{pad('a') + pad('b', 8) + pad('c', 2, 'y')}</Text>
  }
`

const swift = transform(SRC, { target: 'swift' }).code
const kotlin = transform(SRC, { target: 'kotlin' }).code

describe('defaulted helper parameters', () => {
  it('keeps the parameter AND its default in the Swift signature', () => {
    expect(swift).toContain('func pad(_ s: String, _ width: Int = 4, _ fill: String = "x") -> String')
  })

  it('emits the Kotlin twin', () => {
    expect(kotlin).toMatch(/fun pad\(s: String, width: Long = 4L, fill: String = "x"\)/)
  })

  it('call sites omit, partially supply, or fully supply — all verbatim', () => {
    expect(swift).toContain('pad("a")')
    expect(swift).toContain('pad("b", 8)')
    expect(swift).toContain('pad("c", 2, "y")')
  })

  it('a fractional default stays a Double', () => {
    const sw = transform(
      `
      function scale2(v: Double, k: Double = 1.5): Double { return v * k }
      export function P() { return <Text>{String(scale2(2.0))}</Text> }
      `,
      { target: 'swift' },
    ).code
    expect(sw).toContain('_ k: Double = 1.5')
  })

  it.runIf(isSwiftUIAvailable())('the emitted Swift type-checks', () => {
    const r = validateSwiftWithStubs(swift)
    expect(r.ok ? [] : [r.error]).toEqual([])
  })

  it.runIf(isKotlincAvailable())('the emitted Kotlin compiles', async () => {
    const r = await validateKotlin(kotlin)
    expect(r.ok ? [] : [r.error]).toEqual([])
  })
})

describe('optional (`?`) helper parameters', () => {
  const SRC2 = `
    type Formatter = (v: Double) => string
    function label(v: Double, format?: Formatter): string {
      // Coalesce to a non-optional, THEN call — calling through the optional
      // needs the optional-call lowering, a separate frontier this spec must
      // not borrow.
      const f = format ?? ((x: Double): string => String(x))
      return f(v)
    }
    export function P() { return <Text>{label(1.5) + label(2.0, (v: Double) => 'x')}</Text> }
  `
  it('emits an optional type with a nil default — both halves of the TS contract', () => {
    const sw = transform(SRC2, { target: 'swift' }).code
    // Optional-typed AND omittable; a bare fn type before `?` must parenthesize.
    expect(sw).toContain('_ format: ((Double) -> String)? = nil')
    const kt = transform(SRC2, { target: 'kotlin' }).code
    expect(kt).toContain('format: ((Double) -> String)? = null')
  })

  it.runIf(isSwiftUIAvailable())('the omitting AND passing call sites both type-check', () => {
    const r = validateSwiftWithStubs(transform(SRC2, { target: 'swift' }).code)
    expect(r.ok ? [] : [r.error]).toEqual([])
  })
})

describe('a default that reads a parameter or the component', () => {
  const app = (helper: string, call: string): string => `
    const a = 100
    ${helper}
    export function Card(props: { a: number }) {
      const inner = (a: number, b: number = props.a): number => a + b
      return <Text>{String(inner(1)) + String(${call})}</Text>
    }
  `
  const ONE = app('function add(a: number, b: number = a): number { return a + b }', 'add(1)')

  it('is the first line of a Swift body: a Swift signature knows neither', () => {
    const { code } = transform(ONE, { target: 'swift' })
    expect(code).toContain('func add(_ a: Int, _ b: Int? = nil) -> Int { let b = b ?? a; return pyreonAdd(a, b) }')
    expect(code).toContain('func inner(_ a: Int, _ b: Int? = nil) -> Int { let b = b ?? self.a; return pyreonAdd(a, b) }')
  })

  it('stays in the Kotlin signature, and is not the constant or the prop of that name', () => {
    const { code } = transform(ONE, { target: 'kotlin' })
    expect(code).toContain('fun add(a: Long, b: Long = a): Long')
    expect(code).toContain('fun inner(a: Long, b: Long = __pyreonProp_a): Long')
  })

  it('a default of the file, or of a callback inside it, stays in the Swift signature', () => {
    const { code } = transform(app('function add(c: number, b: number = a, d: number[] = [1].map((c) => c)): number { return c + b + d.length }', 'add(1)'), { target: 'swift' })
    expect(code).toMatch(/func add\(_ c: Int, _ b: Int = a, _ d: \[Int\] = \[1\]\.map/)
  })

  it('a body of several statements takes it too', () => {
    const { code } = transform(app('function add(a: number, b: number = a): number { if (a > 1) return b; return a }', 'add(1)'), { target: 'swift' })
    expect(code).toMatch(/func add\(_ a: Int, _ b: Int\? = nil\) -> Int \{\n\s+let b = b \?\? a\n/)
  })

  it('an async function takes it when it is called, not when its task runs', () => {
    const { code } = transform(app("async function short(a: number, b: number = a) { console.log(b) }\n async function long(a: number, b: number = a) { const c = a + b; console.log(c) }", '1'), { target: 'swift' })
    expect(code).toMatch(/func short\(_ a: Int, _ b: Int\? = nil\) \{\s+let b = b \?\? a\n\s+_Concurrency\.Task/)
    expect(code).toMatch(/func long\(_ a: Int, _ b: Int\? = nil\) \{\s+let b = b \?\? a\n\s+_Concurrency\.Task/)
  })

  it('keeps the declared type of a parameter that the body tests for `undefined`', () => {
    const { code } = transform(app('function add(a: number, b: number | undefined = a): number { if (b === undefined) return 0; return a + b }', 'add(1)'), { target: 'swift' })
    expect(code).toContain('let b: Int? = b ?? a')
  })

  it('stops the iOS build where the parameter may be `null`, which Swift cannot tell from a call without it', () => {
    const source = app('function add(a: number, b: number | null = a): number { return a + (b ?? 0) }', 'add(1)')
    expect(() => transform(source, { target: 'swift' })).toThrow(/default value of `b` in `add`.*Take the `null` out of its type/)
    expect(transform(source, { target: 'kotlin' }).code).toContain('b: Long? = a')
  })
})
