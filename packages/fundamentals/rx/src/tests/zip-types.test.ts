/**
 * #5227: `zip` with only plain arrays returns an array, and is typed as one.
 * Each arity's reactive overload (any argument a signal or an array) was listed
 * first, so it also matched the all-plain call: `zip([1, 2], ['a', 'b'])` was
 * typed `Computed<[number, string][]>`, and calling the result threw. This file
 * failed `tsc` (TS2344 on each plain `toEqualTypeOf`) before the overloads
 * were reordered. With a signal in any position the result is still a Computed.
 */
import { computed, signal } from '@pyreon/reactivity'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { zip } from '../index'

type C<T> = ReturnType<typeof computed<T>>

describe('zip types follow what it returns', () => {
  it('plain arrays give a plain array, for every arity', () => {
    const two = zip([1, 2], ['a', 'b'])
    const three = zip([1], ['a'], [true])
    const four = zip([1], ['a'], [true], [null])
    expectTypeOf(two).toEqualTypeOf<[number, string][]>()
    expectTypeOf(three).toEqualTypeOf<[number, string, boolean][]>()
    expectTypeOf(four).toEqualTypeOf<[number, string, boolean, null][]>()
    expect(two).toEqual([
      [1, 'a'],
      [2, 'b'],
    ])
    expect(Array.isArray(three)).toBe(true)
    expect(Array.isArray(four)).toBe(true)
  })

  it('a signal in any position gives a Computed, for every arity', () => {
    const n = signal([1, 2])
    const s = signal(['a', 'b'])
    const two = zip([1, 2], s)
    const three = zip(n, ['a'], [true])
    const four = zip([1], ['a'], [true], signal([null]))
    expectTypeOf(two).toEqualTypeOf<C<[number, string][]>>()
    expectTypeOf(three).toEqualTypeOf<C<[number, string, boolean][]>>()
    expectTypeOf(four).toEqualTypeOf<C<[number, string, boolean, null][]>>()
    expect(two()).toEqual([
      [1, 'a'],
      [2, 'b'],
    ])
    expect(three()).toEqual([[1, 'a', true]])
    expect(four()).toEqual([[1, 'a', true, null]])
  })
})
