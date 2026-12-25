import { computed, type ReadonlySignal } from '@pyreon/reactivity'
import type { KeyOf } from './types'
import { isSignal, resolveKey } from './types'


// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

function reactive<TIn, TOut>(source: TIn, fn: (val: any) => TOut): any {
  if (isSignal(source)) {
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('rx.transform.signal')
    return computed(() => fn((source as ReadonlySignal<any>)()))
  }
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('rx.transform.raw')
  return fn(source)
}

/** Count items in collection. */
export function count<T>(source: ReadonlySignal<readonly T[]>): ReturnType<typeof computed<number>>
export function count<T>(source: readonly T[]): number
export function count<T>(source: ReadonlySignal<readonly T[]> | readonly T[]): any {
  return reactive(source, (arr: readonly T[]) => arr.length)
}

/** Sum numeric values. Optionally by key. */
export function sum<T>(
  source: ReadonlySignal<readonly T[]>,
  key?: KeyOf<T>,
): ReturnType<typeof computed<number>>
export function sum<T>(source: readonly T[], key?: KeyOf<T>): number
export function sum<T>(source: ReadonlySignal<readonly T[]> | readonly T[], key?: KeyOf<T>): any {
  const getVal = key ? resolveKey(key) : (item: T) => item as unknown as number
  return reactive(source, (arr: readonly T[]) => {
    // A plain loop, not `reduce`: see `filter` in collections.ts for why.
    let acc = 0
    for (let i = 0; i < arr.length; i++) {
      if (i in arr) acc += Number(getVal(arr[i] as T))
    }
    return acc
  })
}

/** Find minimum item. Optionally by key. */
export function min<T>(
  source: ReadonlySignal<readonly T[]>,
  key?: KeyOf<T>,
): ReturnType<typeof computed<T | undefined>>
export function min<T>(source: readonly T[], key?: KeyOf<T>): T | undefined
export function min<T>(source: ReadonlySignal<readonly T[]> | readonly T[], key?: KeyOf<T>): any {
  const getVal = key ? resolveKey(key) : (item: T) => item as unknown as number
  return reactive(source, (arr: readonly T[]) => {
    if (arr.length === 0) return undefined
    let result = arr[0] as T
    let minVal = Number(getVal(result))
    for (let i = 1; i < arr.length; i++) {
      const val = Number(getVal(arr[i] as T))
      if (val < minVal) {
        minVal = val
        result = arr[i] as T
      }
    }
    return result
  })
}

/** Find maximum item. Optionally by key. */
export function max<T>(
  source: ReadonlySignal<readonly T[]>,
  key?: KeyOf<T>,
): ReturnType<typeof computed<T | undefined>>
export function max<T>(source: readonly T[], key?: KeyOf<T>): T | undefined
export function max<T>(source: ReadonlySignal<readonly T[]> | readonly T[], key?: KeyOf<T>): any {
  const getVal = key ? resolveKey(key) : (item: T) => item as unknown as number
  return reactive(source, (arr: readonly T[]) => {
    if (arr.length === 0) return undefined
    let result = arr[0] as T
    let maxVal = Number(getVal(result))
    for (let i = 1; i < arr.length; i++) {
      const val = Number(getVal(arr[i] as T))
      if (val > maxVal) {
        maxVal = val
        result = arr[i] as T
      }
    }
    return result
  })
}

/**
 * Fold an array into a single value via a reducer function.
 *
 * @example
 * ```ts
 * const items = signal([{ price: 10 }, { price: 20 }])
 * const total = rx.reduce(items, (acc, item) => acc + item.price, 0) // Computed<number>
 * ```
 */
export function reduce<T, U>(
  source: ReadonlySignal<readonly T[]>,
  reducer: (acc: U, item: T, index: number) => U,
  initial: U,
): ReturnType<typeof computed<U>>
export function reduce<T, U>(
  source: readonly T[],
  reducer: (acc: U, item: T, index: number) => U,
  initial: U,
): U
export function reduce<T, U>(
  source: ReadonlySignal<readonly T[]> | readonly T[],
  reducer: (acc: U, item: T, index: number) => U,
  initial: U,
): any {
  return reactive(source, (arr: readonly T[]) => {
    // Plain loops throughout this file, not the Array builtins: see `filter`
    // in collections.ts. Each keeps its builtin's arguments and hole handling.
    const fn = reducer as (acc: U, item: T, index: number, array: readonly T[]) => U
    let acc = initial
    for (let i = 0; i < arr.length; i++) {
      if (i in arr) acc = fn(acc, arr[i] as T, i, arr)
    }
    return acc
  })
}

/**
 * Check if every item matches a predicate.
 *
 * @example
 * ```ts
 * const users = signal([{ active: true }, { active: true }])
 * const allActive = rx.every(users, u => u.active) // Computed<boolean>
 * ```
 */
export function every<T>(
  source: ReadonlySignal<readonly T[]>,
  predicate: (item: T, index: number) => boolean,
): ReturnType<typeof computed<boolean>>
export function every<T>(source: readonly T[], predicate: (item: T, index: number) => boolean): boolean
export function every<T>(
  source: ReadonlySignal<readonly T[]> | readonly T[],
  predicate: (item: T, index: number) => boolean,
): any {
  return reactive(source, (arr: readonly T[]) => {
    const fn = predicate as (item: T, index: number, array: readonly T[]) => boolean
    for (let i = 0; i < arr.length; i++) {
      if (i in arr && !fn(arr[i] as T, i, arr)) return false
    }
    return true
  })
}

/**
 * Check if any item matches a predicate.
 *
 * @example
 * ```ts
 * const users = signal([{ admin: false }, { admin: true }])
 * const hasAdmin = rx.some(users, u => u.admin) // Computed<boolean>
 * ```
 */
export function some<T>(
  source: ReadonlySignal<readonly T[]>,
  predicate: (item: T, index: number) => boolean,
): ReturnType<typeof computed<boolean>>
export function some<T>(source: readonly T[], predicate: (item: T, index: number) => boolean): boolean
export function some<T>(
  source: ReadonlySignal<readonly T[]> | readonly T[],
  predicate: (item: T, index: number) => boolean,
): any {
  return reactive(source, (arr: readonly T[]) => {
    const fn = predicate as (item: T, index: number, array: readonly T[]) => boolean
    for (let i = 0; i < arr.length; i++) {
      if (i in arr && fn(arr[i] as T, i, arr)) return true
    }
    return false
  })
}

/** Average of numeric values. Optionally by key. */
export function average<T>(
  source: ReadonlySignal<readonly T[]>,
  key?: KeyOf<T>,
): ReturnType<typeof computed<number>>
export function average<T>(source: readonly T[], key?: KeyOf<T>): number
export function average<T>(source: ReadonlySignal<readonly T[]> | readonly T[], key?: KeyOf<T>): any {
  const getVal = key ? resolveKey(key) : (item: T) => item as unknown as number
  return reactive(source, (arr: readonly T[]) => {
    if (arr.length === 0) return 0
    let acc = 0
    for (let i = 0; i < arr.length; i++) {
      if (i in arr) acc += Number(getVal(arr[i] as T))
    }
    return acc / arr.length
  })
}
