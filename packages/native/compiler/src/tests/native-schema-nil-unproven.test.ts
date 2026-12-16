// The DEFAULT of the nil class: a nil reaching a native schema `parse` whose kind the compiler did not prove from the
// source is an ABSENT key (`undefined`); it is `null` only where the source proves `null`. A fallback that ACCEPTED an
// unproven nil for every reader (both `.optional()` and `.nullable()`) made every shape the lowering had not settled a
// silent wrong answer; an absent key is right for `.optional()` and fails a `.nullable()` field loudly.
//
// Each case is executed on both targets and compared with zod on the same JavaScript, or checks the emitted text where
// the lowering IS the contract (the struct a literal is matched to, the warning codes, where a warning points).

import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { transform } from './first-party-plugins'
import { judge, nilTags, SHAPE_MATRIX, subjectsOf, type Fn } from './nil-matrix'
import { canRunKotlinTypedSchema, canRunSwiftSchema, runKotlinTypedSchema, runSwiftSchema, schemaCode } from './schema-native-harness'

const SRC = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
export interface Q { id: string; tag: string | null }
export interface E { k: string; tag?: string | null }
export const Opt = zodSchema(z.object({ id: z.string(), tag: z.string().optional() }))
export const Nul = zodSchema(z.object({ id: z.string(), tag: z.string().nullable() }))
export const Loose = zodSchema(z.object({ tag: z.string().optional() }))
export const NulK = zodSchema(z.object({ k: z.string(), tag: z.string().nullable() }))
export function storedOmit(k: boolean) { const o = { id: 'i' }; return Nul.parse(o) }
export function storedOmitOpt(k: boolean) { const o = { id: 'i' }; return Opt.parse(o) }
export function storedUndef(k: boolean) { const o = { id: 'i', tag: undefined }; return Opt.parse(o) }
export function storedNull(k: boolean) { const o = { id: 'i', tag: null }; return Nul.parse(o) }
export function synthNull(t: string, n: string | null) { const o = { id: t, tag: n, zz: 1 }; return Nul.parse(o) }
export function mkUndef(v: string) { return { id: 'i', tag: undefined } }
export function helperUndef(v: string) { return Opt.parse(mkUndef(v)) }
export function eitherNul(e: E) { return NulK.parse(e) }
export function wholeTernary(c: boolean) { return Loose.parse(c ? { tag: 'x' } : undefined) }
export function wholeTyped(p: { tag?: string } | undefined) { return Loose.parse(p) }
`

const Opt = z.object({ id: z.string(), tag: z.string().optional() })
const Nul = z.object({ id: z.string(), tag: z.string().nullable() })
const Loose = z.object({ tag: z.string().optional() })
const NulK = z.object({ k: z.string(), tag: z.string().nullable() })
const v = (r: { success: boolean }): string => (r.success ? 'ok' : 'fail')

/** [label, web verdict, Swift call, Kotlin call]: each executed natively and compared with zod. */
const CASES: readonly (readonly [string, string, string, string])[] = [
  // M1: `{ id }` must not become `Q(id:, tag: nil)` read as a `null` (Q is the only struct `{ id }` fits by subset).
  ['stored literal omitting a T | null key', v(Nul.safeParse({ id: 'i' })), 'storedOmit(true)', 'storedOmit(true)'],
  ['stored literal omitting the key, .optional()', v(Opt.safeParse({ id: 'i' })), 'storedOmitOpt(true)', 'storedOmitOpt(true)'],
  // The literal is matched to Q by its field names; it WROTE `undefined`, whatever Q declares.
  ['stored literal writing undefined into a Q', v(Opt.safeParse({ id: 'i', tag: undefined })), 'storedUndef(true)', 'storedUndef(true)'],
  ['stored literal writing null', v(Nul.safeParse({ id: 'i', tag: null })), 'storedNull(true)', 'storedNull(true)'],
  ['synthesized struct holding a T | null null', v(Nul.safeParse({ id: 'i', tag: null, zz: 1 })), 'synthNull("i", nil)', 'synthNull("i", null)'],
  ['helper returning a literal that wrote undefined', v(Opt.safeParse({ id: 'i', tag: undefined })), 'helperUndef("v")', 'helperUndef("v")'],
  // A property typed both holding a nil: unproven, so an absent key (warned), never accepted by `.nullable()` as well.
  ['typed both, nil, .nullable()', v(NulK.safeParse({ k: 'i', tag: undefined })), 'eitherNul(E(k: "i", tag: nil))', 'eitherNul(E(k = "i", tag = null))'],
  // A nil WHOLE input is not an object.
  ['whole input nil (ternary)', v(Loose.safeParse(undefined)), 'wholeTernary(false)', 'wholeTernary(false)'],
  ['whole input value (ternary)', v(Loose.safeParse({ tag: 'x' })), 'wholeTernary(true)', 'wholeTernary(true)'],
  ['whole input nil (typed)', v(Loose.safeParse(undefined)), 'wholeTyped(nil)', 'wholeTyped(null)'],
]

const SWIFT_MAIN = `func v<T>(_ r: PyreonValidationResult<T>) -> String { r.ok ? "ok" : "fail" }
${CASES.map((c) => `print(v(${c[2]}))`).join('\n')}`

const KOTLIN_MAIN = CASES.map((c) => `    println(if (${c[3]}.ok) "ok" else "fail")`).join('\n')

const expected = CASES.map((c) => `${c[0]}: ${c[1]}`)

describe('an unproven nil is an absent key; a nil whole input is not an object', () => {
  it.skipIf(!canRunSwiftSchema())('Swift: every case gives the web verdict', () => {
    const { out } = runSwiftSchema(schemaCode(SRC, 'swift').code, SWIFT_MAIN, { collections: true })
    expect(out.map((o, i) => `${CASES[i]?.[0]}: ${o}`)).toEqual(expected)
  }, 600_000)

  it.skipIf(!canRunKotlinTypedSchema())('Kotlin: every case gives the web verdict (the real kotlinx serializer)', () => {
    const { code } = schemaCode(SRC, 'kotlin', { keepSerialization: true })
    const { out } = runKotlinTypedSchema(code, KOTLIN_MAIN)
    expect(out.map((o, i) => `${CASES[i]?.[0]}: ${o}`)).toEqual(expected)
  }, 600_000)

  it('the typed-both nil and every value of unknown type are warned by code', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const tags = nilTags(transform(SRC, { target }).warnings)
      expect(tags).toContainEqual({ code: 'nil-either', subject: 'e' })
      const unknown = nilTags(transform(`${SRC}\nexport function anyArg(a: any) { return Opt.parse(a) }\n`, { target }).warnings)
      expect(unknown).toContainEqual({ code: 'nil-unknown', subject: 'a' })
    }
  })
})

describe('a literal is matched to a declared struct by subset only where TypeScript lets it omit the property', () => {
  it('`{ id }` beside `Q { tag: T | null }` is not constructed as a Q, on both targets', () => {
    // Q is the ONLY struct here, so a subset rung that treated `T | null` as omittable would pick it.
    const src = `export interface Q { id: string; tag: string | null }\nexport function f(k: boolean) { const o = { id: 'i' }; return o.id }\n`
    const swift = transform(src, { target: 'swift' }).code
    const kotlin = transform(src, { target: 'kotlin' }).code
    expect(swift).toMatch(/let o = __Obj\w*\(id: "i"\)/)
    expect(kotlin).toMatch(/val o = __Obj\w*\(id = "i"\)/)
  })

  it('`{ id }` beside `P { tag?: T }` still is (the omitted property may be absent)', () => {
    const src = `export interface P { id: string; tag?: string }\nexport function f(k: boolean) { const o = { id: 'i' }; return o.id }\n`
    expect(transform(src, { target: 'swift' }).code).toMatch(/let o = P\(id: "i"\)/)
    expect(transform(src, { target: 'kotlin' }).code).toMatch(/val o = P\(id = "i"\)/)
  })
})

describe('the nil warnings name what they are about', () => {
  it('a struct-literal warning carries the literal position, its function and the code (S3)', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const w = transform(SRC, { target }).warnings.find((x) => x.includes('lowered to the struct `Q`'))
      expect(w).toMatch(/^\[\d+:\d+ in `storedUndef`\] /)
      expect(w).toMatch(/\[nil-struct: Q\]$/)
    }
  })

  it('an empty `{}` spread operand that the lowering writes as nothing is not warned as an empty literal (N2)', () => {
    const src = `import { zodSchema } from '@pyreon/validation'\nimport { z } from 'zod'\nexport const Opt = zodSchema(z.object({ id: z.string(), tag: z.string().optional() }))\nexport function f(c: boolean) { return Opt.parse({ id: 'i', ...(c ? { tag: null } : {}) }) }\n`
    for (const target of ['swift', 'kotlin'] as const) expect(transform(src, { target }).warnings.filter((w) => w.includes('EMPTY object literal'))).toEqual([])
  })

  it('`a ?? { … }` with `a` of unknown type keeps the fallback (N1)', () => {
    const src = `import { zodSchema } from '@pyreon/validation'\nimport { z } from 'zod'\nexport const Opt = zodSchema(z.object({ id: z.string(), tag: z.string().optional() }))\nexport function f(a: any) { return Opt.parse(a ?? { id: 'i' }) }\n`
    expect(transform(src, { target: 'swift' }).code).toContain('pyreonSchemaOptional(a).map { $0 as? [String: Any] ?? [:] } ?? ["id": "i"] as [String: Any]')
    expect(transform(src, { target: 'kotlin' }).code).toContain('(a)?.let { pyreonSchemaObjectOf(it) } ?: mapOf<String, Any?>("id" to "i")')
  })
})

describe('the matrix judge attributes a warning to the operand it is about (S1)', () => {
  // `c ? lit : b` with c false: `b` reaches the parse; with c true: the literal (its `v`, its struct).
  const fn = SHAPE_MATRIX.fns.find((f) => f.shape.name === 'ternary' && f.d.key === 'fd' && f.w.name === 'vNU' && f.reader === 'nul')!
  const cells = SHAPE_MATRIX.cells.filter((c) => c.fn === fn)

  it('a cell lists only the operands its run takes', () => {
    expect([...subjectsOf(cells.find((c) => c.run.c)!)].sort()).toEqual(['Qd', 'v'])
    expect([...subjectsOf(cells.find((c) => !c.run.c)!)]).toEqual(['b'])
  })

  it('a warning about `v` does not excuse a cell where `b` reaches the parse, nor an unrelated warning any cell', () => {
    const only = { ...SHAPE_MATRIX, cells }
    const wrong = cells.map(() => 'fail:?')
    const about = (subject: string) => (f: Fn): string[] => (f === fn ? [`x [nil-either: ${subject}]`] : [])
    // Warned about `v`: the c=true cells are excused, the c=false ones (where `b` reaches) are not.
    const byV = judge(only, about('v'), wrong)
    expect(byV.silent.length).toBe(cells.filter((c) => !c.run.c).length)
    // An unrelated warning (no nil code) excuses nothing.
    expect(judge(only, (f) => (f === fn ? ['some other warning'] : []), wrong).silent.length).toBe(cells.length)
  })
})

describe('a body-local declared more than once is not read through its first literal', () => {
  // The outer `o` was initialized with `{ id: 'i' }`; the inner `o` holds `q`, a Q whose `tag` may be `null`. Read
  // through the outer literal, the inner parse took `tag` as a key the literal left out (absent) and failed a
  // `.nullable()` field the web accepts, with no warning.
  const src = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
export interface Q { id: string; tag: string | null }
export const Nul = zodSchema(z.object({ id: z.string(), tag: z.string().nullable() }))
export function sh(q: Q, c: boolean) { const o = { id: 'i' }; if (c) { const o = q; return Nul.parse(o) } return Nul.parse(o) }
`
  const Nul = z.object({ id: z.string(), tag: z.string().nullable() })
  const web = [v(Nul.safeParse({ id: 'q', tag: null })), v(Nul.safeParse({ id: 'i' }))]

  /** Each cell gives the web verdict, or the build warned `nil-unknown` about `o`; and it did warn. */
  const check = (target: 'swift' | 'kotlin', out: readonly string[]): void => {
    const warned = nilTags(transform(src, { target }).warnings).some((t) => t.code === 'nil-unknown' && t.subject === 'o')
    expect(warned).toBe(true)
    out.forEach((o, i) => expect(o === web[i] || warned, `cell ${i}`).toBe(true))
  }

  it.skipIf(!canRunSwiftSchema())('Swift: the shadowed name is warned as unknown, never read by the outer literal', () => {
    const main = `func v<T>(_ r: PyreonValidationResult<T>) -> String { r.ok ? "ok" : "fail" }\nprint(v(sh(Q(id: "q", tag: nil), true)))\nprint(v(sh(Q(id: "q", tag: nil), false)))`
    check('swift', runSwiftSchema(schemaCode(src, 'swift').code, main, { collections: true }).out)
  }, 600_000)

  it.skipIf(!canRunKotlinTypedSchema())('Kotlin: the shadowed name is warned as unknown, never read by the outer literal', () => {
    const main = `    println(if (sh(Q(id = "q", tag = null), true).ok) "ok" else "fail")\n    println(if (sh(Q(id = "q", tag = null), false).ok) "ok" else "fail")`
    check('kotlin', runKotlinTypedSchema(schemaCode(src, 'kotlin', { keepSerialization: true }).code, main).out)
  }, 600_000)
})

describe('a value a literal wrote whose type the compiler does not know is never silently "no nil"', () => {
  const src = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
export interface Q { id: string; tag: string | null }
export const Nul = zodSchema(z.object({ id: z.string(), tag: z.string().nullable() }))
export function decl(a: any) { const o = { id: 'i', tag: a }; return Nul.parse(o) }
export function synth(a: any) { const o = { id: 'i', tag: a, zz: 1 }; return Nul.parse(o) }
`

  it('takes the nil of the property of the struct the literal was built as, on both targets', () => {
    expect(transform(src, { target: 'swift' }).code).toContain('pyreonSchemaInput(o, nils: PyreonSchemaNils(nulls: ["tag"]))')
    expect(transform(src, { target: 'kotlin' }).code).toContain('pyreonSchemaInput(o, PyreonSchemaNils(nulls = setOf("tag")))')
  })

  it('is warned `nil-unknown` where that struct does not type it either, on both targets', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const unknown = transform(src, { target }).warnings.filter((w) => w.includes('property `tag` of `o` was written by an object literal'))
      expect(unknown).toHaveLength(1)
      expect(nilTags(unknown)).toEqual([{ code: 'nil-unknown', subject: 'o' }])
    }
  })
})

describe("a helper's written values are typed in the helper's scope", () => {
  // `{ id, tag: b.tag ?? null }` is built as P (`tag?: string`) by its field names; it WROTE `string | null`, which only
  // typing `b.tag ?? null` with the helper's parameter `b: P` says. Read as P's declared nil, its `null` was absent.
  const src = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
export interface P { id: string; tag?: string }
export const Nul = zodSchema(z.object({ id: z.string(), tag: z.string().nullable() }))
export function mk(b: P) { return { id: 'i', tag: b.tag ?? null } }
export function h(b: P) { return Nul.parse(mk(b)) }
`

  it('a `??` over a parameter member writes the nil it makes, on both targets', () => {
    expect(transform(src, { target: 'swift' }).code).toContain('pyreonSchemaInput(mk(b), nils: PyreonSchemaNils(nulls: ["tag"]))')
    expect(transform(src, { target: 'kotlin' }).code).toContain('pyreonSchemaInput(mk(b), PyreonSchemaNils(nulls = setOf("tag")))')
  })
})
