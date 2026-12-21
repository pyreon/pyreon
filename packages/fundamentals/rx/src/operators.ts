import { computed, effect, signal } from '@pyreon/reactivity'
import type { ReadableSignal } from './types'
import { isSignal } from './types'

/**
 * Distinct — skip consecutive duplicate values from a signal.
 * Uses `Object.is` by default, or a custom equality function.
 *
 * **Lifecycle**: like {@link debounce}/{@link throttle}, `distinct` owns an
 * eager `effect()`. Created inside a component / `effectScope` it is torn
 * down automatically on unmount; created standalone (module scope, a store
 * setup) call the returned `.dispose()` to release the source subscription.
 */
export function distinct<T>(
  source: ReadableSignal<T>,
  equals: (a: T, b: T) => boolean = Object.is,
): ReadableSignal<T> & { dispose: () => void } {
  const result = signal(source())

  const fx = effect(() => {
    const val = source()
    // Loop-prevention: read own output untracked so writing it back
    // doesn't re-trigger this effect. `source()` is the only dep.
    // pyreon-lint-disable-next-line pyreon/no-peek-in-tracked
    if (!equals(val, result.peek())) {
      result.set(val)
    }
  })

  return Object.assign(result as ReadableSignal<T>, { dispose: () => fx.dispose() })
}

/**
 * Scan — running accumulator over signal changes.
 * Like Array.reduce but emits the accumulated value on each source change.
 *
 * @example
 * ```ts
 * const clicks = signal(0)
 * const total = rx.scan(clicks, (acc, val) => acc + val, 0)
 * // clicks: 1 → total: 1
 * // clicks: 3 → total: 4
 * // clicks: 2 → total: 6
 * ```
 *
 * The reducer runs on the CURRENT source value immediately (the initial
 * `source()` counts as the first emission). Like {@link distinct}, `scan`
 * owns an eager `effect()` — auto-torn-down inside a component / `effectScope`,
 * else call the returned `.dispose()`.
 */
export function scan<T, U>(
  source: ReadableSignal<T>,
  reducer: (acc: U, value: T) => U,
  initial: U,
): ReadableSignal<U> & { dispose: () => void } {
  const result = signal(initial)

  const fx = effect(() => {
    const val = source()
    // Loop-prevention: read the running accumulator untracked; the
    // tracked dependency is `source()`, not `result`.
    // pyreon-lint-disable-next-line pyreon/no-peek-in-tracked
    result.set(reducer(result.peek(), val))
  })

  return Object.assign(result as ReadableSignal<U>, { dispose: () => fx.dispose() })
}

/**
 * Combine multiple signals into a single computed value.
 *
 * @example
 * ```ts
 * const fullName = rx.combine(firstName, lastName, (f, l) => `${f} ${l}`)
 * ```
 */
export function combine<A, B, R>(
  a: ReadableSignal<A>,
  b: ReadableSignal<B>,
  fn: (a: A, b: B) => R,
): ReturnType<typeof computed<R>>
export function combine<A, B, C, R>(
  a: ReadableSignal<A>,
  b: ReadableSignal<B>,
  c: ReadableSignal<C>,
  fn: (a: A, b: B, c: C) => R,
): ReturnType<typeof computed<R>>
export function combine<A, B, C, D, R>(
  a: ReadableSignal<A>,
  b: ReadableSignal<B>,
  c: ReadableSignal<C>,
  d: ReadableSignal<D>,
  fn: (a: A, b: B, c: C, d: D) => R,
): ReturnType<typeof computed<R>>
export function combine<A, B, C, D, E, R>(
  a: ReadableSignal<A>,
  b: ReadableSignal<B>,
  c: ReadableSignal<C>,
  d: ReadableSignal<D>,
  e: ReadableSignal<E>,
  fn: (a: A, b: B, c: C, d: D, e: E) => R,
): ReturnType<typeof computed<R>>
export function combine<A, B, C, D, E, F, R>(
  a: ReadableSignal<A>,
  b: ReadableSignal<B>,
  c: ReadableSignal<C>,
  d: ReadableSignal<D>,
  e: ReadableSignal<E>,
  f: ReadableSignal<F>,
  fn: (a: A, b: B, c: C, d: D, e: E, f: F) => R,
): ReturnType<typeof computed<R>>
export function combine(...args: any[]): any {
  const fn = args[args.length - 1] as (...vals: any[]) => any
  const sources = args.slice(0, -1) as ReadableSignal<any>[]
  // Arity-specialize the common cases. `combine` recomputes on every input
  // change (e.g. per keystroke for a derived field), and the variadic form
  // allocates a fresh `sources.map(...)` array plus a spread arguments object
  // on every emit. Reading the fixed 2–4 sources directly avoids both; the
  // signals are captured once here, not per emit.
  const n = sources.length
  if (n === 2) {
    const a = sources[0]!
    const b = sources[1]!
    return computed(() => fn(a(), b()))
  }
  if (n === 3) {
    const a = sources[0]!
    const b = sources[1]!
    const c = sources[2]!
    return computed(() => fn(a(), b(), c()))
  }
  if (n === 4) {
    const a = sources[0]!
    const b = sources[1]!
    const c = sources[2]!
    const d = sources[3]!
    return computed(() => fn(a(), b(), c(), d()))
  }
  return computed(() => fn(...sources.map((s) => s())))
}

/**
 * Zip multiple arrays element-by-element. Truncates to the shortest array.
 * Signal inputs produce a reactive Computed that updates when any source changes.
 *
 * @example
 * ```ts
 * const names = signal(['Alice', 'Bob'])
 * const ages = signal([30, 25])
 * const pairs = rx.zip(names, ages) // Computed<[string, number][]>
 * // [['Alice', 30], ['Bob', 25]]
 * ```
 */
export function zip<A, B>(a: readonly A[], b: readonly B[]): [A, B][]
export function zip<A, B>(
  a: ReadableSignal<readonly A[]> | readonly A[],
  b: ReadableSignal<readonly B[]> | readonly B[],
): ReturnType<typeof computed<[A, B][]>>
export function zip<A, B, C>(a: readonly A[], b: readonly B[], c: readonly C[]): [A, B, C][]
export function zip<A, B, C>(
  a: ReadableSignal<readonly A[]> | readonly A[],
  b: ReadableSignal<readonly B[]> | readonly B[],
  c: ReadableSignal<readonly C[]> | readonly C[],
): ReturnType<typeof computed<[A, B, C][]>>
export function zip<A, B, C, D>(a: readonly A[], b: readonly B[], c: readonly C[], d: readonly D[]): [A, B, C, D][]
export function zip<A, B, C, D>(
  a: ReadableSignal<readonly A[]> | readonly A[],
  b: ReadableSignal<readonly B[]> | readonly B[],
  c: ReadableSignal<readonly C[]> | readonly C[],
  d: ReadableSignal<readonly D[]> | readonly D[],
): ReturnType<typeof computed<[A, B, C, D][]>>
export function zip(...sources: any[]): any {
  const hasSignal = sources.some(isSignal)
  const resolve = () => {
    const arrays = sources.map((s) => (isSignal(s) ? (s as ReadableSignal<any>)() : s)) as any[][]
    const minLen = Math.min(...arrays.map((a) => a.length))
    const result: any[][] = []
    for (let i = 0; i < minLen; i++) {
      result.push(arrays.map((a) => a[i]))
    }
    return result
  }
  return hasSignal ? computed(resolve) : resolve()
}

/**
 * Concatenate multiple arrays into one. Signal inputs produce a reactive Computed.
 *
 * @example
 * ```ts
 * const a = signal([1, 2])
 * const b = signal([3, 4])
 * const all = rx.merge(a, b) // Computed<number[]> → [1, 2, 3, 4]
 * ```
 */
export function merge<T>(a: ReadableSignal<readonly T[]>, ...rest: (ReadableSignal<readonly T[]> | readonly T[])[]): ReturnType<typeof computed<T[]>>
export function merge<T>(...sources: (readonly T[])[]): T[]
export function merge<T>(...sources: any[]): any {
  const hasSignal = sources.some(isSignal)
  const resolve = () => {
    const arrays = sources.map((s) => (isSignal(s) ? (s as ReadableSignal<any>)() : s)) as T[][]
    return arrays.flat()
  }
  return hasSignal ? computed(resolve) : resolve()
}
