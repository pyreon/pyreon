// Coverage: the pure helpers both emitters share, called directly with the IR / AST shapes no fixture produces in the
// combination below. Each is the ONE rule its emitters apply, so a wrong arm here is wrong on both targets at once:
//
//   - enum-string.ts: the String → enum lookup for an OPTIONAL String (kept optional, or defaulted to the first case),
//     the non-member detection without an enum table, the warning for an empty union, and the String reading of a
//     conditional whose enum branch sits under parens;
//   - enum-raw-string.ts: which union values are known at compile time (parens, templates without holes, a const chain
//     with a cycle, a list with a non-string element) and how a non-identifier list receiver is read;
//   - ts-enum-shape.ts: which `enum` declarations lower (string-literal member names, negative numbers, computed and
//     mixed members, an empty enum, a string member followed by an auto-increment);
//   - integer-field-coercion.ts: which values are whole by construction (parens, signs, ternaries, `Date.now()`).
import { madeIdentifier } from '../binding'
import { describe, expect, it } from 'vitest'
import { emitEnumAsString, enumRawStringEnv } from '../enum-raw-string'
import { choiceAsText, defaultedAsText } from '../enum-beside-text'
import { enumFromRawValue, knownNonMemberString, nonMemberEnumWarning } from '../enum-string'
import { emptyInferenceCtx } from '../infer-type'
import { isWholeValued } from '../integer-field-coercion'
import { classify, literalValue, memberName, type AnyNode } from '../ts-enum-shape'
import type { ExprIR, TypeIR } from '../types'

const id = (name: string): ExprIR => madeIdentifier(name)
const str = (value: string): ExprIR => ({ kind: 'literal', value })
const NONE: ReadonlySet<string> = new Set()
const num = (value: number): ExprIR => ({ kind: 'literal', value })

describe('enum-string.ts', () => {
  it('an optional String into an enum position: mapped, then kept optional or defaulted to the first case', () => {
    const raw = { text: 'maybe', optional: true }
    expect(enumFromRawValue('swift', 'Mode', 'grid', { ...raw, wantOptional: true })).toBe('(maybe).map { Mode(rawValue: $0) ?? Mode.grid }')
    expect(enumFromRawValue('swift', 'Mode', 'grid', { ...raw, wantOptional: false })).toBe('((maybe).map { Mode(rawValue: $0) ?? Mode.grid } ?? Mode.grid)')
    expect(enumFromRawValue('kotlin', 'Mode', 'grid', { ...raw, wantOptional: true })).toBe(
      '(maybe)?.let { pyreonRaw -> Mode.entries.firstOrNull { it.rawValue == pyreonRaw } ?: Mode.grid }',
    )
    expect(enumFromRawValue('kotlin', 'Mode', 'grid', { ...raw, wantOptional: false })).toBe(
      '((maybe)?.let { pyreonRaw -> Mode.entries.firstOrNull { it.rawValue == pyreonRaw } ?: Mode.grid } ?: Mode.grid)',
    )
  })

  it('knownNonMemberString: no answer without the enum, through parens otherwise', () => {
    const ctx = emptyInferenceCtx()
    expect(knownNonMemberString(str('tiles'), 'Mode', ctx)).toBeUndefined()
    ctx.enums = { cases: new Map([['Mode', new Set(['grid', 'list'])]]), constStrings: new Map([['DEFAULT', 'tiles']]) }
    expect(knownNonMemberString({ kind: 'paren', inner: str('tiles') }, 'Mode', ctx)).toBe('tiles')
    expect(knownNonMemberString(str('grid'), 'Mode', ctx)).toBeUndefined()
    expect(knownNonMemberString(id('DEFAULT'), 'Mode', ctx)).toBe('tiles')
    ctx.locals.set('DEFAULT', { kind: 'string' })
    expect(knownNonMemberString(id('DEFAULT'), 'Mode', ctx)).toBeUndefined()
  })

  it('nonMemberEnumWarning for a union with no members says its first member is ""', () => {
    expect(nonMemberEnumWarning('Empty', 'x', [])).toContain('so iOS and Android use its first member "" there')
  })

  it('choiceAsText: a choice of two Strings or of two cases is left alone; beside a String a case is read as its String, and one that may be missing stays missing', () => {
    const ctx = emptyInferenceCtx()
    ctx.enums = { cases: new Map([['Mode', new Set(['grid', 'list'])]]), constStrings: new Map() }
    const mode: TypeIR = { kind: 'typeRef', name: 'Mode', args: [] }
    ctx.locals.set('m', mode).set('o', { kind: 'union', branches: [mode, { kind: 'undefined' }] })
    const choose = (then: ExprIR, otherwise: ExprIR): ExprIR => ({ kind: 'ternary', cond: id('c'), then, otherwise })
    const text: ExprIR = { kind: 'member', object: id('m'), property: 'rawValue' }
    const rawOrMissing: ExprIR = { kind: 'member', object: id('o'), property: 'rawValue', optional: true }
    expect(choiceAsText(choose(str('a'), str('b')), ctx, NONE)).toBeUndefined()
    expect(choiceAsText(choose(id('m'), str('grid')), ctx, NONE)).toBeUndefined()
    expect(choiceAsText(id('m'), ctx, NONE)).toBeUndefined()
    expect(choiceAsText(choose(id('m'), str('none')), ctx, NONE)).toEqual(choose(text, str('none')))
    expect(choiceAsText(choose(str('none'), id('o')), ctx, NONE)).toEqual(choose(str('none'), rawOrMissing))
    expect(choiceAsText({ kind: 'logical', op: '??', left: id('o'), right: str('none') }, ctx, NONE)).toEqual({ kind: 'logical', op: '??', left: rawOrMissing, right: str('none') })
    expect(choiceAsText({ kind: 'logical', op: '??', left: id('o'), right: str('grid') }, ctx, NONE)).toBeUndefined()
  })

  it('a default for a case: read as a text where one is wanted, and gone where the left side is never absent', () => {
    const ctx = emptyInferenceCtx()
    ctx.enums = { cases: new Map([['Mode', new Set(['grid', 'list'])]]), constStrings: new Map() }
    const mode: TypeIR = { kind: 'typeRef', name: 'Mode', args: [] }
    const optional: TypeIR = { kind: 'union', branches: [mode, { kind: 'undefined' }] }
    ctx.locals.set('m', mode).set('o', optional).set('p', optional)
    const or = (left: ExprIR, right: ExprIR): ExprIR => ({ kind: 'logical', op: '??', left, right })
    const text: ExprIR = { kind: 'member', object: id('m'), property: 'rawValue' }
    const rawOrMissing: ExprIR = { kind: 'member', object: id('o'), property: 'rawValue', optional: true }
    expect(defaultedAsText({ kind: 'paren', inner: or(id('o'), str('grid')) }, ctx, NONE)).toEqual(or(rawOrMissing, str('grid')))
    expect(defaultedAsText(or(id('m'), str('grid')), ctx, NONE)).toEqual(text)
    expect(choiceAsText(or(id('m'), str('none')), ctx, NONE)).toEqual(text)
    // `m` means something else too, so its type is not sure.
    expect(choiceAsText(or(id('m'), str('none')), ctx, new Set(['m']))).toEqual(or(text, str('none')))
    // No text yet: a choice that may still be missing, a text beside it, and what is no default.
    expect(defaultedAsText(or(id('o'), id('p')), ctx, NONE)).toBeUndefined()
    expect(defaultedAsText(or(id('o'), str('none')), ctx, NONE)).toBeUndefined()
    expect(defaultedAsText(id('m'), ctx, NONE)).toBeUndefined()
  })
})

describe('enum-raw-string.ts', () => {
  const LANG: TypeIR = { kind: 'typeRef', name: 'Lang', args: [] }
  const env = (types: Record<string, TypeIR>, consts: Record<string, ExprIR> = {}) => {
    const infer = emptyInferenceCtx()
    const base = enumRawStringEnv({
      target: 'swift',
      enums: new Map([['Lang', new Set(['en', 'pt-BR'])]]),
      infer,
      componentConsts: new Map(Object.entries(consts)),
      moduleConsts: new Map(),
      expr: (e) => (e.kind === 'identifier' ? e.name : e.kind === 'call' ? 'pick()' : '<e>'),
      stringLiteral: (v) => JSON.stringify(v),
    })

    return { ...base, inferType: (e: ExprIR): TypeIR => (e.kind === 'identifier' ? (types[e.name] ?? { kind: 'string' }) : e.kind === 'call' ? { kind: 'array', element: LANG } : LANG) }
  }

  it('a compile-time String under parens or in a hole-free template is written as the literal', () => {
    const e = env({})
    expect(emitEnumAsString({ kind: 'paren', inner: str('en') }, e)).toBe('"en"')
    expect(emitEnumAsString({ kind: 'template', quasis: ['pt-BR'], exprs: [] }, e)).toBe('"pt-BR"')
    // A template with a hole is not known: its raw value is read at run time.
    expect(emitEnumAsString({ kind: 'template', quasis: ['a', ''], exprs: [id('x')] }, e)).toBe('(<e>).rawValue')
    // A non-string literal is not a known String either.
    expect(emitEnumAsString(num(1), e)).toBe('(<e>).rawValue')
  })

  it('a const chain that refers back to itself is not known (and does not loop)', () => {
    const e = env({ a: LANG, b: LANG }, { a: id('b'), b: id('a') })
    expect(emitEnumAsString(id('a'), e)).toBe('a.rawValue')
  })

  it('a list with a non-string element, and a list that is not a bare name, read each element`s raw value', () => {
    const list: TypeIR = { kind: 'array', element: LANG }
    const e = env({ langs: list }, { langs: { kind: 'array', elements: [str('en'), num(2)] } })
    expect(emitEnumAsString(id('langs'), e)).toBe('langs.map { $0.rawValue }')
    expect(emitEnumAsString({ kind: 'call', callee: id('pick'), args: [] }, e)).toBe('(pick()).map { $0.rawValue }')
  })

  it('constInit: a component const wins over a module const, and a value-shaped component const hides the module one', () => {
    const infer = emptyInferenceCtx()
    infer.valueConsts.set('hidden', { kind: 'string' })
    const e = enumRawStringEnv({
      target: 'kotlin',
      enums: new Map(),
      infer,
      componentConsts: new Map([['own', str('c')]]),
      moduleConsts: new Map([['own', str('m')], ['hidden', str('m')], ['mod', str('m')]]),
      expr: () => '',
      stringLiteral: (v) => v,
    })
    expect(e.constInit('own')).toEqual(str('c'))
    expect(e.constInit('hidden')).toBeUndefined()
    expect(e.constInit('mod')).toEqual(str('m'))
  })
})

describe('ts-enum-shape.ts', () => {
  const lit = (value: unknown): AnyNode => ({ type: 'Literal', value })
  const member = (name: AnyNode, initializer?: AnyNode, computed = false): AnyNode => ({ id: name, initializer, computed })
  const ident = (name: string): AnyNode => ({ type: 'Identifier', name })

  it('memberName: an identifier, a string-literal name, else nothing', () => {
    expect(memberName({ id: ident('A') })).toBe('A')
    expect(memberName({ id: lit('two words') })).toBe('two words')
    expect(memberName({ id: lit(3) })).toBeUndefined()
    expect(memberName({})).toBeUndefined()
  })

  it('literalValue: a negated number, but not a negated string', () => {
    expect(literalValue({ type: 'UnaryExpression', operator: '-', argument: lit(2) })).toBe(-2)
    expect(literalValue({ type: 'UnaryExpression', operator: '-', argument: lit('x') })).toBeUndefined()
    expect(literalValue(undefined)).toBeUndefined()
  })

  it('classify: what lowers, read from `body.members` or `members`', () => {
    expect(classify({ body: { members: [member(lit('a-b'), lit('A')), member(ident('C'), lit('c'))] } })).toEqual({
      kind: 'string',
      members: new Map([['a-b', 'A'], ['C', 'c']]),
    })
    expect(classify({ members: [member(ident('Lo'), { type: 'UnaryExpression', operator: '-', argument: lit(1) }), member(ident('Next'))] })).toEqual({
      kind: 'number',
      members: new Map([['Lo', -1], ['Next', 0]]),
    })
  })

  it('classify: what does not lower', () => {
    expect(classify({ members: [] })).toBeUndefined()
    expect(classify({})).toBeUndefined()
    expect(classify({ members: [member(ident('A'), lit('a'), true)] })).toBeUndefined()
    expect(classify({ members: [member(lit(1), lit('a'))] })).toBeUndefined()
    // A string member must be followed by an initializer: there is no auto-increment after it.
    expect(classify({ members: [member(ident('A'), lit('a')), member(ident('B'))] })).toBeUndefined()
    // Mixed string / number.
    expect(classify({ members: [member(ident('A'), lit(1)), member(ident('B'), lit('b'))] })).toBeUndefined()
    // A non-literal initializer.
    expect(classify({ members: [member(ident('A'), ident('other'))] })).toBeUndefined()
  })
})

describe('integer-field-coercion.ts — isWholeValued', () => {
  const never = () => false

  it('whole by construction through parens, signs, ternaries and Date.now()', () => {
    const dateNow: ExprIR = { kind: 'call', callee: { kind: 'member', object: id('Date'), property: 'now' }, args: [] }
    expect(isWholeValued({ kind: 'paren', inner: num(2) }, never)).toBe(true)
    expect(isWholeValued({ kind: 'unary', op: '-', argument: num(2) }, never)).toBe(true)
    expect(isWholeValued({ kind: 'unary', op: '+', argument: dateNow }, never)).toBe(true)
    expect(isWholeValued({ kind: 'ternary', cond: id('c'), then: num(1), otherwise: dateNow }, never)).toBe(true)
  })

  it('not whole: a fraction in any branch, logical not, or an operand the inferencer does not call integer', () => {
    expect(isWholeValued({ kind: 'ternary', cond: id('c'), then: num(1), otherwise: num(1.5) }, never)).toBe(false)
    expect(isWholeValued({ kind: 'unary', op: '!', argument: num(1) }, never)).toBe(false)
    expect(isWholeValued(id('n'), never)).toBe(false)
    expect(isWholeValued(id('n'), () => true)).toBe(true)
  })
})
