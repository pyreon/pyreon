// Where a nil reaching a native schema `parse` comes from, beyond the one-field matrix (native-schema-null-presence):
//
//   - a `Record` of structs at any depth (a record of structs holding a list of structs, a record of records): its
//     values' nil properties get the same per-property rules as a struct's (`PyreonSchemaNils(each:)`);
//   - a literal mixing a key whose nil is ABSENT with one whose nil is a `null`: only the absent one is left out, on
//     both targets (Swift's `pyreonSchemaWithUndefined` dropped every nil entry);
//   - the build warnings: a value whose type the compiler does not know warns; a both-optional-and-nullable nil warns
//     only where the schema parses its two nils differently (not for `.nullish()`, not for a property the schema does
//     not have).
//
// Every verdict is compared with zod's on the same value, by EXECUTION on both targets.

import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  canRunKotlinTypedSchema,
  canRunSwiftSchema,
  runKotlinTypedSchema,
  runSwiftSchema,
  schemaCode,
} from './schema-native-harness'

const SRC = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
export const ListIn = zodSchema(z.object({ id: z.string(), byId: z.record(z.string(), z.object({ items: z.array(z.object({ tag: z.string().optional() })) })) }))
export const Deep = zodSchema(z.object({ id: z.string(), byId: z.record(z.string(), z.object({ sub: z.record(z.string(), z.object({ tag: z.string().nullable() })) })) }))
export const Two = zodSchema(z.object({ id: z.string(), other: z.string().optional(), tag: z.string().optional() }))
export interface Leaf { tag: string | null }
export interface LeafOpt { tag?: string }
export interface Holder { items: Leaf[] }
export interface Mid { sub: Record<string, LeafOpt> }
export interface PL { id: string; byId: Record<string, Holder> }
export interface PD { id: string; byId: Record<string, Mid> }
export function listIn(p: PL) { return ListIn.parse(p) }
export function deep(p: PD) { return Deep.parse(p) }
export function deepLit(m: Record<string, Mid>) { return Deep.parse({ id: 'i', byId: m }) }
export function two(other: string | undefined, t: string, b: boolean) { return Two.parse({ id: 'i', other, tag: b ? t : null }) }
`

const ListInWeb = z.object({ id: z.string(), byId: z.record(z.string(), z.object({ items: z.array(z.object({ tag: z.string().optional() })) })) })
const DeepWeb = z.object({ id: z.string(), byId: z.record(z.string(), z.object({ sub: z.record(z.string(), z.object({ tag: z.string().nullable() })) })) })
const TwoWeb = z.object({ id: z.string(), other: z.string().optional(), tag: z.string().optional() })

/** Each case: the web value zod parses, and the same value constructed natively. */
const CASES: readonly { readonly name: string; readonly web: boolean; readonly swift: string; readonly kotlin: string }[] = [
  {
    name: 'record of structs holding a list of structs, a `string | null` holding null, against `.optional()`',
    web: ListInWeb.safeParse({ id: 'i', byId: { a: { items: [{ tag: 'x' }, { tag: null }] } } }).success,
    swift: 'listIn(PL(id: "i", byId: ["a": Holder(items: [Leaf(tag: "x"), Leaf(tag: nil)])])).ok',
    kotlin: 'listIn(PL(id = "i", byId = mutableMapOf("a" to Holder(items = listOf(Leaf(tag = "x"), Leaf(tag = null)))))).ok',
  },
  {
    name: 'the same holding values only',
    web: ListInWeb.safeParse({ id: 'i', byId: { a: { items: [{ tag: 'x' }] } } }).success,
    swift: 'listIn(PL(id: "i", byId: ["a": Holder(items: [Leaf(tag: "x")])])).ok',
    kotlin: 'listIn(PL(id = "i", byId = mutableMapOf("a" to Holder(items = listOf(Leaf(tag = "x")))))).ok',
  },
  {
    name: 'a record of records of structs, a `tag?: string` left out, against `.nullable()`',
    web: DeepWeb.safeParse({ id: 'i', byId: { a: { sub: { b: {} } } } }).success,
    swift: 'deep(PD(id: "i", byId: ["a": Mid(sub: ["b": LeafOpt()])])).ok',
    kotlin: 'deep(PD(id = "i", byId = mutableMapOf("a" to Mid(sub = mutableMapOf("b" to LeafOpt()))))).ok',
  },
  {
    name: 'the same held in a `Record` variable of a literal',
    web: DeepWeb.safeParse({ id: 'i', byId: { a: { sub: { b: {} } } } }).success,
    swift: 'deepLit(["a": Mid(sub: ["b": LeafOpt()])]).ok',
    kotlin: 'deepLit(mutableMapOf("a" to Mid(sub = mutableMapOf("b" to LeafOpt())))).ok',
  },
  {
    name: 'the same holding a value',
    web: DeepWeb.safeParse({ id: 'i', byId: { a: { sub: { b: { tag: 'x' } } } } }).success,
    swift: 'deep(PD(id: "i", byId: ["a": Mid(sub: ["b": LeafOpt(tag: "x")])])).ok',
    kotlin: 'deep(PD(id = "i", byId = mutableMapOf("a" to Mid(sub = mutableMapOf("b" to LeafOpt(tag = "x")))))).ok',
  },
  {
    name: 'a literal with an absent-nil variable and a null-nil expression: only the absent key is left out',
    // `b ? t : null` with `b` false.
    web: TwoWeb.safeParse({ id: 'i', other: undefined, tag: null }).success,
    swift: 'two(nil, "t", false).ok',
    kotlin: 'two(null, "t", false).ok',
  },
  {
    name: 'the same with both holding values',
    web: TwoWeb.safeParse({ id: 'i', other: 'o', tag: 't' }).success,
    swift: 'two("o", "t", true).ok',
    kotlin: 'two("o", "t", true).ok',
  },
]

describe('nils from records at any depth and mixed literals', () => {
  it('the web verdicts the cases pin (a broken oracle cannot agree on nothing)', () => {
    expect(CASES.map((c) => c.web)).toEqual([false, true, false, false, true, false, true])
  })

  it('emits an `each` rule for a Record\'s values, at every depth, on both targets', () => {
    const swift = schemaCode(SRC, 'swift').code
    expect(swift).toContain('PyreonSchemaNils(nested: ["byId": PyreonSchemaNils(each: PyreonSchemaNils(nested: ["items": PyreonSchemaNils(nulls: ["tag"])]))])')
    expect(swift).toContain('PyreonSchemaNils(nested: ["byId": PyreonSchemaNils(each: PyreonSchemaNils(nested: ["sub": PyreonSchemaNils(each: PyreonSchemaNils(absent: ["tag"]))]))])')
    expect(swift).toContain('pyreonSchemaWithUndefined(["id": "i", "other": (other).map { $0 as Any }, "tag": (b ? t : nil).map { $0 as Any } ?? NSNull()], ["other"])')
    const kotlin = schemaCode(SRC, 'kotlin').code
    expect(kotlin).toContain('PyreonSchemaNils(nested = mapOf("byId" to PyreonSchemaNils(each = PyreonSchemaNils(nested = mapOf("items" to PyreonSchemaNils(nulls = setOf("tag")))))))')
    expect(kotlin).toContain('pyreonSchemaWithUndefined(mapOf<String, Any?>("id" to "i", "other" to other, "tag" to if (b) t else null), setOf("other"))')
  })

  it('a Record of lists of structs (no schema reads one): the list adds no level, its structs get the rule', () => {
    const src = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
export const S = zodSchema(z.object({ id: z.string() }))
export interface Leaf { tag: string | null }
export interface P { id: string; groups: Record<string, Leaf[]> }
export function f(p: P) { return S.parse(p) }
`
    expect(schemaCode(src, 'swift').code).toContain('nils: PyreonSchemaNils(nested: ["groups": PyreonSchemaNils(each: PyreonSchemaNils(nulls: ["tag"]))])')
    expect(schemaCode(src, 'kotlin').code).toContain('PyreonSchemaNils(nested = mapOf("groups" to PyreonSchemaNils(each = PyreonSchemaNils(nulls = setOf("tag")))))')
  })

  it.skipIf(!canRunSwiftSchema())(
    'Swift: every case gives the web verdict',
    () => {
      const { code } = schemaCode(SRC, 'swift')
      const { out, warnings } = runSwiftSchema(code, CASES.map((c) => `print(${c.swift})`).join('\n'), { collections: true })
      expect(out).toEqual(CASES.map((c) => String(c.web)))
      expect(warnings).toEqual([])
    },
    300_000,
  )

  it.skipIf(!canRunKotlinTypedSchema())(
    'Kotlin: every case gives the web verdict (the real kotlinx serializer)',
    () => {
      const { code } = schemaCode(SRC, 'kotlin', { keepSerialization: true })
      const { out, warnings } = runKotlinTypedSchema(code, CASES.map((c) => `    println(${c.kotlin})`).join('\n'))
      expect(out).toEqual(CASES.map((c) => String(c.web)))
      expect(warnings).toEqual([])
    },
    300_000,
  )
})

describe('parse-site nil warnings', () => {
  const warningsOf = (body: string): string[] => {
    const src = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
export const Opt = zodSchema(z.object({ id: z.string(), tag: z.string().optional() }))
export const Nsh = zodSchema(z.object({ id: z.string(), tag: z.string().nullish() }))
export interface P { id: string; tag?: string | null; deletedAt?: string | null }
${body}
`
    const swift = schemaCode(src, 'swift').warnings
    expect(schemaCode(src, 'kotlin').warnings).toEqual(swift)

    return swift
  }

  it('warns for a both-ways property where the schema parses its two nils differently (`.optional()`)', () => {
    const ws = warningsOf('export function f(p: P) { return Opt.parse(p) }')
    expect(ws).toHaveLength(1)
    expect(ws[0]).toContain('property `tag` of `p` is both optional and nullable')
    expect(ws[0]).toMatch(/\[nil-either: p\]$/)
  })

  it('is silent for `.nullish()`, where both nils parse to nil, and for a property the schema does not have', () => {
    expect(warningsOf('export function f(p: P) { return Nsh.parse(p) }')).toEqual([])
    // `deletedAt` is typed both ways too, but `Opt` has no such field: zod strips it, so nothing can differ.
    expect(warningsOf('export function f(p: P) { return Opt.parse(p) }').some((w) => w.includes('deletedAt'))).toBe(false)
  })

  it('is silent for `.nullish()` on a literal value typed both ways, and warns for `.optional()`', () => {
    expect(warningsOf('export function f(v: string | null | undefined) { return Nsh.parse({ id: "i", tag: v }) }')).toEqual([])
    const ws = warningsOf('export function f(v: string | null | undefined) { return Opt.parse({ id: "i", tag: v }) }')
    expect(ws).toHaveLength(1)
    expect(ws[0]).toContain('the value of `tag` (`v`) may be `null` or `undefined`')
  })

  it('warns when a branch of a nil-making expression is untyped, so what its nil is cannot be settled', () => {
    const ws = warningsOf('export function f(v: any, b: boolean) { return Opt.parse({ id: "i", tag: b ? v : undefined }) }')
    expect(ws.filter((w) => w.includes('does not know'))).toHaveLength(1)
    // `x ?? ''` is never nil, whatever `x` is; a key the schema does not have cannot matter.
    expect(warningsOf('export function f(v: any) { return Opt.parse({ id: "i", tag: v ?? "" }) }')).toEqual([])
    expect(warningsOf('export function f(v: any, b: boolean) { return Opt.parse({ id: "i", extra: b ? v : undefined }) }')).toEqual([])
  })

  it('warns by name for `a && b` with a non-boolean `b` (no native lowering), not for a boolean one', () => {
    // The compiler's own `&&` warning names every non-boolean operand, plain or optional (the plugin adds none).
    for (const t of ['string', 'string | undefined', 'string | null']) {
      const ws = warningsOf(`export function f(v: ${t}, b: boolean) { return Opt.parse({ id: "i", tag: b && v }) }`)
      expect(ws.filter((w) => w.includes('non-boolean'))).toHaveLength(1)
    }
    const Bool = 'export const B = zodSchema(z.object({ ok: z.boolean() }))\n'
    expect(warningsOf(`${Bool}export function f(a: boolean, b: boolean) { return B.parse({ ok: a && b }) }`)).toEqual([])
  })

  it('warns for an untyped literal value, not for a form read emitted with a literal default', () => {
    expect(warningsOf('export function f(v: any) { return Opt.parse({ id: "i", tag: v }) }').filter((w) => w.includes('does not know'))).toHaveLength(1)
  })

  // Review round 6, C3: whether a value can be nil is a TYPE the read declares (the form plugin types `form.values()`
  // from its initial values, and `onSubmit`'s `values` the same), never a pattern matched on emitted text.
  describe('a form read is typed by the form plugin, not recognised by its emitted text', () => {
    const formSrc = (read: string): string => `import { useForm } from '@pyreon/form'
import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
import { Stack, Text } from '@pyreon/primitives'
export const Opt = zodSchema(z.object({ tag: z.string().optional() }))
export function C() {
  const form = useForm({ initialValues: { name: '' }, onSubmit: (values) => { Opt.parse({ tag: values.name }) } })
  const ok = () => Opt.parse({ tag: ${read} }).ok
  return <Stack><Text>{ok() ? 'y' : 'n'}</Text></Stack>
}`
    it.each(['swift', 'kotlin'] as const)('%s: `form.values().name` and `values.name` go in bare, with no warning', (target) => {
      const { code, warnings } = schemaCode(formSrc('form.values().name'), target)
      expect(warnings).toEqual([])
      expect(code).not.toContain('pyreonSchemaUntyped')
      expect(code).toContain(target === 'swift' ? '["tag": (form.values["name"] ?? "")]' : '"tag" to (form.values.value["name"] ?: "")')
    })
    it.each(['swift', 'kotlin'] as const)('%s: a read the form does not type is floored and warned, though its text has the same shape', (target) => {
      // `notAKey` is not an initial value: its read emits the same `(… ?? "")` text, and is not typed.
      const { code, warnings } = schemaCode(formSrc('form.values().notAKey'), target)
      expect(code).toContain(target === 'swift' ? 'pyreonSchemaUntyped((form.values["notAKey"] ?? ""))' : 'pyreonSchemaUntyped((form.values.value["notAKey"] ?: ""))')
      expect(warnings.filter((w) => w.includes('does not know'))).toHaveLength(1)
    })
  })

  it('names the schema of an inline adapter call too', () => {
    const ws = warningsOf('export function f(p: P) { return zodSchema(z.object({ tag: z.string().nullable() })).parse(p) }')
    expect(ws).toHaveLength(1)
    expect(ws[0]).toContain('property `tag`')
  })
})

// Review round 7: an object literal with spreads keeps each part's own nil rule (the matrix's `spread` path executes
// it). These are its warnings, and the class it belongs to: a nil whose rule was read from a declared type that is not
// the type of the value reaching parse.
describe('spread and conditional object literals: what is warned', () => {
  const src = (body: string): string => `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
export const Opt = zodSchema(z.object({ id: z.string(), tag: z.string().optional() }))
export interface P { id: string; tag?: string }
export interface Q { id: string; tag: string | null }
export interface R { id: string; tag?: string | null }
${body}
`
  const warningsOf = (body: string): string[] => {
    const swift = schemaCode(src(body), 'swift').warnings
    expect(schemaCode(src(body), 'kotlin').warnings).toEqual(swift)

    return swift
  }

  it('is silent for a spread the literal lowers part by part, and for a both-ways base property it replaces', () => {
    expect(warningsOf('export function f(q: Q, n: number) { return Opt.parse({ ...q, tag: undefined }) }')).toEqual([])
    expect(warningsOf('export function f(r: R, n: number) { return Opt.parse({ ...r, tag: undefined }) }')).toEqual([])
    // Not replaced, the both-ways property reaches the schema and is warned as a typed value's is.
    const ws = warningsOf('export function f(r: R, n: number) { return Opt.parse({ id: "j", ...r }) }')
    expect(ws).toHaveLength(1)
    expect(ws[0]).toContain('property `tag` of `r` is both optional and nullable')
    expect(ws[0]).toMatch(/\[nil-either: r\]$/)
  })

  it('lowers the spread as its parts merged in source order, on both targets', () => {
    const swift = schemaCode(src('export function f(q: Q, n: number) { return Opt.parse({ tag: undefined, ...q }) }'), 'swift').code
    expect(swift).toContain('pyreonSchemaSpread([["tag": PyreonUndefined()] as [String: Any], pyreonSchemaValue(q, nils: PyreonSchemaNils(nulls: ["tag"]))])')
    const kotlin = schemaCode(src('export function f(q: Q, n: number) { return Opt.parse({ tag: undefined, ...q }) }'), 'kotlin').code
    expect(kotlin).toContain('pyreonSchemaSpread(mapOf<String, Any?>("tag" to PyreonUndefined), pyreonSchemaValue(q, PyreonSchemaNils(nulls = setOf("tag"))))')
  })

  it('warns for a spread value whose type is not known: its nils cannot be settled', () => {
    const ws = warningsOf('export function f(x: any, n: number) { return Opt.parse({ ...x, id: "i" }) }')
    expect(ws.filter((w) => w.includes('the spread `x` has a type the native compiler does not know') && w.endsWith('[nil-unknown: x]'))).toHaveLength(1)
  })

  it('warns for a conditional with an object-literal branch whose condition is not a boolean (lowered whole)', () => {
    const ws = warningsOf('export function f(q: Q | undefined, p: P) { return Opt.parse({ id: "i", tag: q ? { ...p }.tag : undefined }) }')
    expect(ws.filter((w) => w.includes('condition that is not a boolean'))).toEqual([])
    const top = warningsOf('export function f(s: string | undefined, q: Q) { return Opt.parse(s ? { ...q, tag: undefined } : q) }')
    expect(top.filter((w) => w.includes('the conditional has an object literal in a branch and a condition (`s`) that is not a boolean') && w.endsWith('[nil-condition: s]'))).toHaveLength(1)
    expect(warningsOf('export function f(c: boolean, q: Q) { return Opt.parse(c ? { ...q, tag: undefined } : q) }')).toEqual([])
  })

  // A spread lowered OUTSIDE a parse (stored, returned) is a copy of its source: a struct, whose property's nil is
  // read as its declared type says. Writing the other nil into it is named where the copy is made.
  it('warns where a spread copy is given a nil its source type cannot hold, and only then', () => {
    const named = (body: string): string[] => warningsOf(body).filter((w) => w.includes('writes a nil its type cannot hold'))
    const one = named('export function f(q: Q, n: number) { const o = { ...q, tag: undefined }; return Opt.parse(o) }')
    expect(one).toHaveLength(1)
    expect(one[0]).toContain('`tag` (written `undefined`, declared to hold `null`)')
    expect(named('export function f(p: P, n: number) { const o = { ...p, tag: null }; return Opt.parse(o) }')[0]).toContain('`tag` (written `null`, declared to hold `undefined`)')
    expect(named('export function f(p: P, v: string | null) { const o = { ...p, tag: v }; return Opt.parse(o) }')).toHaveLength(1)
    // The nil the type declares, a value, or a property typed both: nothing to name.
    expect(named('export function f(q: Q, n: number) { const o = { ...q, tag: null }; return Opt.parse(o) }')).toEqual([])
    expect(named('export function f(p: P, v: string | undefined) { const o = { ...p, tag: v }; return Opt.parse(o) }')).toEqual([])
    expect(named('export function f(r: R, n: number) { const o = { ...r, tag: undefined }; return Opt.parse(o) }')).toEqual([])
    expect(named('export function f(q: Q, n: number) { const o = { ...q, tag: "x" }; return Opt.parse(o) }')).toEqual([])
  })
})
