import { computed } from '@pyreon/reactivity'
import type { ReadableSignal } from './types'
import { isSignal } from './types'

/**
 * Search items by substring matching across specified keys.
 * Case-insensitive. Signal-aware — reactive when either source or query is a signal.
 *
 * @example
 * ```ts
 * const results = rx.search(users, searchQuery, ["name", "email"])
 * ```
 */
export function search<T>(
  source: ReadableSignal<readonly T[]>,
  query: ReadableSignal<string> | string,
  keys: readonly (keyof T)[],
): ReturnType<typeof computed<T[]>>
export function search<T>(
  source: readonly T[],
  query: ReadableSignal<string>,
  keys: readonly (keyof T)[],
): ReturnType<typeof computed<T[]>>
export function search<T>(source: readonly T[], query: string, keys: readonly (keyof T)[]): T[]
export function search<T>(
  source: ReadableSignal<readonly T[]> | readonly T[],
  query: ReadableSignal<string> | string,
  keys: readonly (keyof T)[],
): any {
  const isReactive = isSignal(source) || isSignal(query)

  const doSearch = (): T[] => {
    const arr = isSignal(source) ? (source as ReadableSignal<readonly T[]>)() : source
    const q = (isSignal(query) ? (query as ReadableSignal<string>)() : query).toLowerCase().trim()
    // A copy, like every other result: the source may be a readonly array.
    if (!q) return arr.slice()

    return arr.filter((item) =>
      keys.some((key) => {
        const val = item[key]
        return typeof val === 'string' && val.toLowerCase().includes(q)
      }),
    )
  }

  return isReactive ? computed(doSearch) : doSearch()
}
