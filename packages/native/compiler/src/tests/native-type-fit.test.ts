// Which type several values share, and whether a slot holds a value without a conversion that neither target makes
// (`type-unify.ts`). Swift and Kotlin convert nothing on their own, so "it does not fit" is what the warnings say.

import { madeIdentifier } from '../binding'
import { describe, expect, it } from 'vitest'
import { argumentFitWarning, fits, fullyKnown, propertyWriteClashWarning, sameType, typesClash, unifyTypes, widenLiteralForSlot } from '../type-unify'
import type { ExprIR, TypeIR } from '../types'

const WHOLE: TypeIR = { kind: 'number' }
const FRACTION: TypeIR = { kind: 'number', float: true }
const TEXT: TypeIR = { kind: 'string' }
const FLAG: TypeIR = { kind: 'boolean' }
const NULL: TypeIR = { kind: 'null' }
const MISSING: TypeIR = { kind: 'undefined' }
const UNKNOWN: TypeIR = { kind: 'unknown' }
const listOf = (element: TypeIR): TypeIR => ({ kind: 'array', element })
const either = (...branches: TypeIR[]): TypeIR => ({ kind: 'union', branches })
const named = (name: string, ...args: TypeIR[]): TypeIR => ({ kind: 'typeRef', name, args })

const literal = (value: string | number): ExprIR => ({ kind: 'literal', value })
const name = (n: string): ExprIR => madeIdentifier(n)
const paren = (inner: ExprIR): ExprIR => ({ kind: 'paren', inner })
const minus = (argument: ExprIR): ExprIR => ({ kind: 'unary', op: '-', argument })
const member = (object: ExprIR, property: string): ExprIR => ({ kind: 'member', object, property })
const at = (object: ExprIR): ExprIR => ({ kind: 'index', object, index: literal(0) })

describe('the one type of several values', () => {
  it.each([
    ['none', [], undefined],
    ['the same', [TEXT, TEXT], TEXT],
    ['a whole number and a fraction', [WHOLE, FRACTION], FRACTION],
    ['a time and a whole number', [{ kind: 'number', date: true } as TypeIR, WHOLE], WHOLE],
    ['two kinds', [WHOLE, TEXT], undefined],
    ['one that is not known', [WHOLE, UNKNOWN], undefined],
    ['only one that is not known', [UNKNOWN], UNKNOWN],
    ['only one that says there is no value', [{ kind: 'unknown', isVoid: true }], { kind: 'unknown', isVoid: true }],
    ['only nothing', [NULL, MISSING], undefined],
    ['a value or nothing', [TEXT, NULL, either(TEXT, MISSING)], either(TEXT, NULL, MISSING)],
    ['lists of numbers', [listOf(WHOLE), listOf(FRACTION)], listOf(FRACTION)],
    ['a list and an empty one', [listOf(TEXT), listOf(UNKNOWN)], listOf(TEXT)],
    ['an empty list and one', [listOf(UNKNOWN), listOf(TEXT)], listOf(TEXT)],
    ['lists of two kinds', [listOf(TEXT), listOf(WHOLE)], undefined],
  ] satisfies readonly (readonly [string, readonly TypeIR[], TypeIR | undefined])[])('%s', (_name, types, one) => {
    expect(unifyTypes(types)).toEqual(one)
  })

  it('types are the same when every part is', () => {
    expect(sameType(listOf(named('Row')), listOf(named('Row')))).toBe(true)
    expect(sameType(named('Row'), named('Row', TEXT))).toBe(false)
    expect(sameType([TEXT], { 0: TEXT })).toBe(false)
    expect(sameType(FRACTION, WHOLE)).toBe(false)
  })
})

describe('a slot holds a value', () => {
  it.each([
    ['of its own type', TEXT, TEXT, undefined, true],
    ['of another kind', TEXT, WHOLE, undefined, false],
    ['a fraction in a whole number', FRACTION, WHOLE, undefined, false],
    ['a whole number that is written out, in a fraction', WHOLE, FRACTION, paren(minus(paren(literal(2)))), true],
    ['a whole number of a variable, in a fraction', WHOLE, FRACTION, name('n'), false],
    ['nothing in one that can be empty', NULL, either(TEXT, NULL), undefined, true],
    ['nothing in one that cannot', NULL, either(TEXT, WHOLE), undefined, false],
    ['a value that can be missing, in one that can be empty', either(TEXT, NULL), either(TEXT, NULL), undefined, true],
    ['a value that can be missing, in one that cannot', either(TEXT, NULL), TEXT, undefined, false],
    ['one of two kinds that it takes', either(TEXT, TEXT), TEXT, undefined, true],
    ['something not known', UNKNOWN, TEXT, undefined, false],
    ['a new empty list', listOf(UNKNOWN), listOf(TEXT), { kind: 'array', elements: [] } as ExprIR, true],
    ['a new empty list, when it can be empty', listOf(UNKNOWN), either(NULL, listOf(TEXT)), { kind: 'array', elements: [] } as ExprIR, true],
    ['a new empty list in a text', listOf(UNKNOWN), TEXT, { kind: 'array', elements: [] } as ExprIR, false],
    ['a list of whole numbers in one of fractions', listOf(WHOLE), listOf(FRACTION), undefined, false],
    ['a list of its type', listOf(TEXT), listOf(TEXT), undefined, true],
    ['a text that is written out, in a named one', TEXT, named('Role'), literal('admin'), true],
    ['a text of a variable, in a named one', TEXT, named('Role'), name('role'), false],
    ['a native name for a fraction', FRACTION, named('Double'), undefined, true],
    ['a native name for a whole number', WHOLE, named('Int'), undefined, true],
    ['a native name for a boolean', FLAG, named('Bool'), undefined, true],
    ['a native name for a text', TEXT, named('String'), undefined, true],
    ['lists of native names', listOf(FRACTION), listOf(named('Float')), undefined, true],
  ] satisfies readonly (readonly [string, TypeIR, TypeIR, ExprIR | undefined, boolean])[])('%s', (_name, value, slot, written, holds) => {
    expect(fits(value, slot, written)).toBe(holds)
  })

  it('a type is known when every part of it is', () => {
    expect([listOf(UNKNOWN), either(TEXT, UNKNOWN), { kind: 'map', key: TEXT, value: UNKNOWN } as TypeIR, { kind: 'object', fields: [{ name: 'a', type: UNKNOWN }] } as unknown as TypeIR].map(fullyKnown)).toEqual([false, false, false, false])
    expect([listOf(TEXT), either(TEXT, NULL), { kind: 'map', key: TEXT, value: WHOLE } as TypeIR, named('Row')].map(fullyKnown)).toEqual([true, true, true, true])
  })
})

describe('what is said about a value that a slot does not hold', () => {
  it('names the member it is written to, and both types', () => {
    expect(propertyWriteClashWarning(member(at(name('rows')), 'size'), WHOLE, FRACTION, name('half'))).toMatch(/^`rows\[…\]\.size` is typed an integer \(Int\) natively .* stores a fractional number \(Double\)/)
    expect(propertyWriteClashWarning(at({ kind: 'call', callee: name('all'), args: [] }), TEXT, listOf(FLAG), name('x'))).toMatch(/^`a property` is typed a string natively .* stores an array of booleans/)
    expect(propertyWriteClashWarning(member(name('o'), 'v'), either(TEXT, NULL), WHOLE, name('n'))).toMatch(/typed a string or a null natively/)
  })

  it('and says nothing where it holds it, where a type is not known, and where a variable is written', () => {
    expect(propertyWriteClashWarning(member(name('o'), 'v'), FRACTION, WHOLE, literal(2))).toBeUndefined()
    expect(propertyWriteClashWarning(member(name('o'), 'v'), named('Row'), WHOLE, literal(2))).toBeUndefined()
    expect(propertyWriteClashWarning(member(name('o'), 'v'), TEXT, UNKNOWN, name('x'))).toBeUndefined()
    expect(propertyWriteClashWarning(name('n'), WHOLE, FRACTION, name('half'))).toBeUndefined()
  })

  it('counts the arguments from one', () => {
    expect(argumentFitWarning('half', 1, WHOLE, FRACTION, name('n'))).toMatch(/^`half\(…\)`: argument 2 is a fractional number \(Double\) and the parameter is typed an integer \(Int\)/)
    expect(argumentFitWarning('half', 0, FRACTION, WHOLE, literal(1))).toBeUndefined()
    expect(argumentFitWarning('half', 0, named('Row'), WHOLE, literal(1))).toBeUndefined()
  })

  it('a value contradicts a property when both are plain and of two kinds', () => {
    expect(typesClash(TEXT, WHOLE)).toBe(true)
    expect(typesClash(TEXT, either(WHOLE, NULL))).toBe(true)
    expect(typesClash(TEXT, either(WHOLE, FLAG))).toBe(false)
    expect(typesClash(named('Row'), WHOLE)).toBe(false)
    expect(typesClash(FRACTION, WHOLE)).toBe(false)
    expect(typesClash(FRACTION, WHOLE, true)).toBe(true)
  })
})

it('a whole number that is written out is a fraction where a fraction is held', () => {
  const written = (value: ExprIR, slot: TypeIR): unknown => {
    widenLiteralForSlot(value, slot)
    let at = value
    while (at.kind === 'paren' || at.kind === 'unary') at = at.kind === 'paren' ? at.inner : at.argument

    return at
  }
  expect(written(literal(2), FRACTION)).toEqual({ kind: 'literal', value: 2, float: true })
  expect(written(paren(minus(literal(2))), either(FRACTION, NULL))).toEqual({ kind: 'literal', value: 2, float: true })
  expect(written(literal(2), WHOLE)).toEqual({ kind: 'literal', value: 2 })
  expect(written(literal('2'), FRACTION)).toEqual({ kind: 'literal', value: '2' })
})
