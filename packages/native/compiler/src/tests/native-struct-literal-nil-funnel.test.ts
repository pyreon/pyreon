// Every object literal the emitters construct as a named struct goes through ONE nil check (`nil-kind.ts`): a key
// whose written nil (`undefined`, `null`, a variable's type) is not the nil the struct's property declares is warned by
// name. A struct property holds one native nil read as its DECLARED type says, so a literal picked into a struct by its
// field names (`{ id, tag: undefined }` → `Q(id:, tag: nil)` with `Q.tag: string | null`) silently changed meaning
// wherever its value went: a schema parse, its JSON, its text. Review round 8 found it at a `??` operand, a nil branch, a
// spread of `??` and a nested field; the schema plugin now lowers those as dictionaries, and THIS check covers every
// struct literal that is still constructed — stored, returned from an un-annotated helper (#5079), or inside a form the
// plugin does not lower.
//
// The grep half locks the funnel: each emitter has one struct-literal constructor path for an object literal, and it
// calls the check. A new constructor path without it fails here, not in review.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { nilKind, nilMismatches, writtenNil } from '../nil-kind'
import { transform } from './first-party-plugins'

const src = (file: string): string => readFileSync(join(__dirname, '..', file), 'utf8')

/** The `case 'object':` arm of an emitter's expression switch (up to the next `case 'paren':`). */
function objectArm(text: string, fn: string): string {
  const start = text.indexOf(`function ${fn}(`)
  const arm = text.indexOf("case 'object': {", start)
  const end = text.indexOf("case 'paren':", arm)
  expect(start).toBeGreaterThan(-1)
  expect(arm).toBeGreaterThan(start)

  return text.slice(arm, end)
}

describe('the struct-literal nil funnel', () => {
  it('Swift: the one struct-initializer emit of an object literal calls the nil check', () => {
    const arm = objectArm(src('emit-swift.ts'), 'emitSwiftExpr')
    // The struct initializer is built in exactly one place: from the struct's field order.
    expect(arm.match(/orderFieldsByStruct\(/g)).toHaveLength(1)
    const init = arm.indexOf('orderFieldsByStruct(')
    const check = arm.indexOf('warnStructLiteralNil(structName, e.fields, fieldT)')
    expect(check).toBeGreaterThan(init)
    // Every `Name(args)` the arm returns is that one initializer (a spread copy has its own check, `spreadNilWarning`).
    expect(arm.match(/return `\$\{swiftIdent\(/g)).toHaveLength(1)
    expect(arm).toContain('spreadNilWarning(')
  })

  it('Kotlin: every data-class constructor emit of an object literal calls the nil check', () => {
    const text = src('emit-kotlin.ts')
    const ctor = text.slice(text.indexOf('function kotlinStructCtorArgs('), text.indexOf('function kotlinStructCtorArgs(') + 1500)
    expect(ctor).toContain('warnStructLiteralNilKotlin(structName, fields, fieldT)')
    const arm = objectArm(text, 'emitKotlinExpr')
    const constructs = arm.match(/return `\$\{kotlinIdent\(/g)?.length ?? 0
    const viaCtorArgs = arm.match(/kotlinStructCtorArgs\(/g)?.length ?? 0
    const viaCheck = arm.match(/warnStructLiteralNilKotlin\(/g)?.length ?? 0
    // Each constructor emit either builds its arguments through `kotlinStructCtorArgs` (which checks) or checks itself.
    expect(constructs).toBeGreaterThan(0)
    expect(viaCtorArgs + viaCheck).toBe(constructs)
    expect(arm).toContain('spreadNilWarning(')
    // And there is ONE nil rule: the spread copy check and the plugin read it from `nil-kind.ts`.
    expect(src('spread-lowering.ts')).toContain("import { nilMismatches } from './nil-kind'")
    expect(src('plugin-api.ts')).toContain("export { nilKind, writtenNil, type NilKind } from './nil-kind'")
    expect(src('../../../fundamentals/validation/src/native-plugin/safe-parse.ts')).toMatch(/const kind = nilKind\(t\)/)
  })
})

describe('nilKind / writtenNil / nilMismatches (the one nil rule)', () => {
  it('reads a bare nil type as its own kind (finding 3: `v: undefined` is `undefined`)', () => {
    expect(nilKind({ kind: 'undefined' })).toBe('undefined')
    expect(nilKind({ kind: 'null' })).toBe('null')
    expect(nilKind({ kind: 'union', branches: [{ kind: 'string' }, { kind: 'null' }, { kind: 'undefined' }] })).toBe('either')
    expect(nilKind({ kind: 'string' })).toBeUndefined()
    expect(writtenNil({ kind: 'literal', value: null, undefined: true }, () => ({ kind: 'unknown' }))).toBe('undefined')
    expect(writtenNil({ kind: 'paren', inner: { kind: 'literal', value: null } }, () => ({ kind: 'unknown' }))).toBe('null')
  })

  it('names each key whose written nil differs from the declared one, and only those', () => {
    const declared: Record<string, import('../types').TypeIR> = {
      n: { kind: 'union', branches: [{ kind: 'string' }, { kind: 'null' }] },
      u: { kind: 'union', branches: [{ kind: 'string' }, { kind: 'undefined' }] },
      e: { kind: 'union', branches: [{ kind: 'string' }, { kind: 'null' }, { kind: 'undefined' }] },
      s: { kind: 'string' },
    }
    const undef = { kind: 'literal', value: null, undefined: true } as const
    const nul = { kind: 'literal', value: null } as const
    const got = nilMismatches(
      [
        { name: 'n', value: undef },
        { name: 'u', value: nul },
        { name: 'e', value: undef },
        { name: 's', value: nul },
        { name: 'n', value: nul },
        { name: 'u', value: { kind: 'literal', value: 'x' } },
      ],
      (name) => declared[name],
      () => ({ kind: 'string' }),
    )
    expect(got).toEqual([
      '`n` (written `undefined`, declared to hold `null`)',
      '`u` (written `null`, declared to hold `undefined`)',
      '`s` (written `null`, declared to hold no nil)',
    ])
  })
})

const DECLS = `import { zodSchema } from '@pyreon/validation'
import { z } from 'zod'
export interface Q { id: string; tag: string | null }
export const Opt = zodSchema(z.object({ id: z.string(), tag: z.string().optional() }))
`

const structNil = (ws: readonly string[]): string[] => ws.filter((w) => w.includes('lowered to the struct `Q` writes a nil'))

describe('every struct literal that can reach a parse is lowered as a dictionary or warned (both targets)', () => {
  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: forms the schema plugin lowers construct no struct, so give no struct warning`, () => {
      for (const body of [
        'return Opt.parse(m ?? { id: "i", tag: undefined })',
        'return Opt.parse(c ? { id: "i", tag: undefined } : undefined)',
        'return Opt.parse({ box: m ?? { id: "i", tag: undefined } })',
        'return Opt.parse({ ...(m ?? { id: "i", tag: undefined }) })',
        'return Opt.parse(m || { id: "i", tag: undefined })',
        'return Opt.parse(c ? (d ? { id: "i", tag: undefined } : undefined) : m ?? { id: "j", tag: undefined })',
      ]) {
        const { code, warnings } = transform(`${DECLS}export function f(c: boolean, d: boolean, m: Q | undefined) { ${body} }\n`, { target })
        expect(structNil(warnings), body).toEqual([])
        expect(code, body).not.toMatch(/Q\(id[:=] ?"[ij]"/)
      }
    })

    it(`${target}: a struct literal stored, returned from an un-annotated helper (#5079), or in a form not lowered is warned`, () => {
      for (const fn of [
        'export function f(m: Q | undefined) { const o = { id: "i", tag: undefined }; return Opt.parse(o) }',
        'export function mk(n: number) { return { id: "i", tag: undefined } }\nexport function f(m: Q | undefined) { return Opt.parse(mk(1)) }',
        'export function f(c: boolean, m: Q | undefined) { return Opt.parse((c ? { id: "i", tag: undefined } : undefined) ?? m) }',
      ]) {
        const { warnings } = transform(`${DECLS}${fn}\n`, { target })
        expect(structNil(warnings), fn).toHaveLength(1)
        expect(structNil(warnings)[0]).toContain('`tag` (written `undefined`, declared to hold `null`)')
      }
    })

    it(`${target}: a struct literal whose nils are the declared ones is not warned`, () => {
      const { warnings } = transform(`${DECLS}export function f(m: Q | undefined) { const o = { id: "i", tag: null }; return Opt.parse(o) }\n`, { target })
      expect(structNil(warnings)).toEqual([])
    })
  }
})
