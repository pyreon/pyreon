/**
 * #5193: every operator accepts `readonly T[]` and `Signal<readonly T[]>`.
 *
 * No operator mutates its input, so an immutable list (`as const`, a readonly
 * prop, `signal<readonly T[]>`) must pass. Before, each one was typed for a
 * mutable `T[]` and this file failed `tsc` (TS2769, "The type 'readonly
 * number[]' is 'readonly' and cannot be assigned to the mutable type
 * 'number[]'"). The results stay mutable `T[]`: they are new arrays.
 *
 * The runtime assertions also check that nothing wrote to the frozen inputs.
 */
import { signal } from '@pyreon/reactivity'
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  average,
  chunk,
  compact,
  count,
  countBy,
  difference,
  distinct,
  dropWhile,
  every,
  filter,
  find,
  first,
  flatMap,
  flatten,
  groupBy,
  intersection,
  keyBy,
  last,
  map,
  max,
  merge,
  min,
  partition,
  pipe,
  reduce,
  reverse,
  search,
  skip,
  some,
  sortBy,
  sum,
  take,
  takeWhile,
  union,
  uniqBy,
  unique,
  zip,
} from '../index'

type Item = { readonly id: number; readonly name: string }

const items: readonly Item[] = Object.freeze([
  Object.freeze({ id: 3, name: 'c' }),
  Object.freeze({ id: 1, name: 'a' }),
  Object.freeze({ id: 2, name: 'b' }),
])

const nums: readonly number[] = Object.freeze([3, 1, 2])

describe('plain readonly arrays', () => {
  it('collections', () => {
    expect(filter(nums, (n) => n > 1)).toEqual([3, 2])
    expect(map(nums, (n) => n * 2)).toEqual([6, 2, 4])
    expect(flatMap(nums, (n) => [n, n])).toHaveLength(6)
    expect(sortBy(items, 'id').map((i) => i.id)).toEqual([1, 2, 3])
    expect(sortBy(items, 'id', 'desc').map((i) => i.id)).toEqual([3, 2, 1])
    expect(Object.keys(groupBy(items, 'name'))).toEqual(['c', 'a', 'b'])
    expect(Object.keys(keyBy(items, 'id'))).toHaveLength(3)
    expect(countBy(items, 'name')).toEqual({ c: 1, a: 1, b: 1 })
    expect(uniqBy(items, 'name')).toHaveLength(3)
    expect(take(nums, 2)).toEqual([3, 1])
    expect(skip(nums, 2)).toEqual([2])
    expect(last(nums, 1)).toEqual([2])
    expect(first(nums)).toBe(3)
    expect(chunk(nums, 2)).toEqual([[3, 1], [2]])
    expect(flatten([Object.freeze([1]), Object.freeze([2])] as const)).toEqual([1, 2])
    expect(find(items, (i) => i.id === 2)?.name).toBe('b')
    expect(compact(Object.freeze([0, 1, null, 2] as const))).toEqual([1, 2])
    expect(reverse(nums)).toEqual([2, 1, 3])
    expect(partition(nums, (n) => n > 1)).toEqual([[3, 2], [1]])
    expect(takeWhile(nums, (n) => n > 2)).toEqual([3])
    expect(dropWhile(nums, (n) => n > 2)).toEqual([1, 2])
    expect(intersection(nums, Object.freeze([1, 9]))).toEqual([1])
    expect(difference(nums, Object.freeze([1]))).toEqual([3, 2])
    expect(union(nums, Object.freeze([9]))).toEqual([3, 1, 2, 9])
    expect(search(items, 'b', ['name'] as const)).toHaveLength(1)
    expect(unique(Object.freeze([1, 1, 2]))).toEqual([1, 2])
  })

  it('aggregations', () => {
    expect(count(nums)).toBe(3)
    expect(sum(nums)).toBe(6)
    expect(min(nums)).toBe(1)
    expect(max(nums)).toBe(3)
    expect(average(nums)).toBe(2)
    expect(reduce(nums, (a, n) => a + n, 0)).toBe(6)
    expect(every(nums, (n) => n > 0)).toBe(true)
    expect(some(nums, (n) => n > 2)).toBe(true)
  })

  it('combinators', () => {
    expect(zip(nums, Object.freeze(['a', 'b', 'c']))).toEqual([
      [3, 'a'],
      [1, 'b'],
      [2, 'c'],
    ])
    expect(merge(nums, Object.freeze([4]))).toEqual([3, 1, 2, 4])
  })

  it('results are mutable new arrays', () => {
    expectTypeOf(filter(nums, (n) => n > 1)).toEqualTypeOf<number[]>()
    expectTypeOf(sortBy(items, 'id')).toEqualTypeOf<Item[]>()
    expect(filter(nums, () => true)).not.toBe(nums)
  })
})

describe('signals of readonly arrays', () => {
  it('stay reactive, and inside pipe the step after a readonly signal type-checks', () => {
    const list = signal<readonly Item[]>(items)
    const sorted = sortBy(list, 'id')
    const total = sum(list, 'id')
    const names = pipe(
      list,
      (xs) => filter(xs, (i) => i.id > 1),
      (xs) => map(xs, (i) => i.name),
    )
    expect(sorted().map((i) => i.id)).toEqual([1, 2, 3])
    expect(total()).toBe(6)
    expect(names()).toEqual(['c', 'b'])
    list.set(Object.freeze([{ id: 9, name: 'z' }]))
    expect(sorted().map((i) => i.id)).toEqual([9])
    expect(total()).toBe(9)
    expect(names()).toEqual(['z'])
    expectTypeOf(sorted()).toEqualTypeOf<Item[]>()
  })

  it('distinct and the two-input operators take readonly signals too', () => {
    const a = signal<readonly number[]>([1, 2])
    const b = signal<readonly number[]>([2, 3])
    expect(union(a, b)()).toEqual([1, 2, 3])
    expect(zip(a, b)()).toEqual([
      [1, 2],
      [2, 3],
    ])
    expect(merge(a, b)()).toEqual([1, 2, 2, 3])
    expect(distinct(a)()).toEqual([1, 2])
  })

  it('search with an empty or whitespace query returns the source array itself, so nothing downstream re-notifies', () => {
    const rows = Object.freeze([{ name: 'Ada' }, { name: 'Bob' }])
    expect(search(rows, '', ['name'])).toBe(rows)
    expect(search(rows, '   ', ['name'])).toBe(rows)
    const q = signal('')
    const found = search(rows, q, ['name'])
    const first = found()
    q.set('  ')
    expect(found()).toBe(first)
  })
})
