import type { Signal } from '@pyreon/reactivity'
import { computed, signal } from '@pyreon/reactivity'
import { _lastingOn } from '@pyreon/reactivity/internal'
import type {
  DefaultError,
  QueryKey,
  QueryObserverOptions,
  QueryObserverResult,
} from '@tanstack/query-core'
import { QueriesObserver } from '@tanstack/query-core'
import { _trackField } from './client'
import { subscribeWhenRestored } from './is-restoring'
import { observeOptions } from './observe-options'
import { _useHookClient } from './query-client'
import { errorOf } from './result-proto'
import type { TransferOption } from './transfer-option'

export type UseQueriesOptions<TQueryKey extends QueryKey = QueryKey> = QueryObserverOptions<
  unknown,
  DefaultError,
  unknown,
  unknown,
  TQueryKey
> &
  TransferOption

/**
 * One entry of `useQueries`. Same as `UseQueriesOptions`, except `select` may
 * take the query's REAL data type: `select: (u: User) => u.name`. (With
 * `UseQueriesOptions` it had to accept `unknown`, which forced a cast.)
 */
export type UseQueriesInput = Omit<UseQueriesOptions, 'select'> & {
  select?: (data: never) => unknown
}

/** The data type one `useQueries` entry resolves to: `select`'s return, else `queryFn`'s. */
export type QueriesEntryData<Q> = Q extends { select: (...args: never[]) => infer S }
  ? S
  : Q extends { queryFn: (...args: never[]) => infer R }
    ? Awaited<R>
    : unknown

/**
 * The results of `useQueries`, index-aligned and typed per entry — a tuple of
 * queries gives a tuple of results, a mapped array gives an array.
 */
export type QueriesResults<T extends readonly unknown[]> = {
  -readonly [K in keyof T]: QueryObserverResult<QueriesEntryData<T[K]>>
}

/** The data of `useQueries`, index-aligned and typed per entry. */
export type QueriesData<T extends readonly unknown[]> = {
  -readonly [K in keyof T]: QueriesEntryData<T[K]>
}

/**
 * What `useQueries` returns: the signal of all results, which is also ONE
 * source over them, so `<Async of={…}>` takes it as it is.
 */
export interface UseQueriesResult<T extends readonly unknown[]> extends Signal<QueriesResults<T>> {
  /** True while any query has no data yet and is not in error. */
  pending: () => boolean
  /**
   * While data is missing: what a query without data failed with. Once every
   * query has data: what the last reload of any of them failed with. Else
   * `undefined`.
   */
  error: () => DefaultError | undefined
  /** The data of all queries, or `undefined` until every query has data. */
  data: () => QueriesData<T> | undefined
}

/**
 * Subscribe to multiple queries in parallel. Returns a single signal containing
 * the array of results — index-aligned with the `queries` array, and typed per
 * entry from each `queryFn` (or `select`).
 *
 * The signal also carries `pending`, `error` and `data` over all queries, so
 * `<Async of={results}>` shows the content once every query has data.
 *
 * `queries` is a reactive function so signal-based keys trigger re-evaluation
 * automatically.
 *
 * @example
 * const userIds = signal([1, 2, 3])
 * const results = useQueries(() =>
 *   userIds().map(id => ({
 *     queryKey: ['user', id],
 *     queryFn: () => fetchUser(id),
 *   }))
 * )
 * // results() — QueryObserverResult<User>[]
 * // results()[0].data — first user
 */
export function useQueries<const T extends readonly UseQueriesInput[]>(
  queries: () => T,
): UseQueriesResult<T> {
  return _lastingOn(useQueries, queries, makeQueries<T>)
}

function makeQueries<const T extends readonly UseQueriesInput[]>(
  follow: (use: (queries: T) => void) => void,
): UseQueriesResult<T> {
  const client = _useHookClient()
  // The per-entry types exist for the CALLER; the observer is untyped by
  // design (TanStack's QueriesObserver takes a homogeneous options array).
  const observer = observeOptions(
    (use: (queries: UseQueriesOptions[]) => void) => follow((q) => use(q as readonly UseQueriesInput[] as UseQueriesOptions[])),
    (q) => new QueriesObserver(client, q),
    (obs, q) => obs.setQueries(q),
  )

  const resultSig = signal(observer.getCurrentResult() as readonly QueryObserverResult[]) as Signal<
    QueryObserverResult[]
  >

  subscribeWhenRestored(client, observer, (results: readonly QueryObserverResult[]) => {
    resultSig.set(results as QueryObserverResult[])
  })

  // During a server request, a read of a field counts under its own name: `pending()` alone sends no data.
  const field = <V>(name: string, sig: () => V) => _trackField(observer, name, sig as Signal<unknown>) as Signal<V>
  let lastData: readonly unknown[] = []
  const all = {
    pending: field('pending', computed(() => resultSig().some((r) => r.isPending))),
    error: field(
      'error',
      computed(() => {
        const results = resultSig()
        const missing = results.filter((r) => r.data === undefined)
        const failed = (missing.length > 0 ? missing : results).find((r) => r.isError)

        return failed && errorOf(failed)
      }),
    ),
    // The same array for the same items: a refetch without news notifies nobody.
    data: field(
      'data',
      computed(() => {
        const next = resultSig().map((r) => r.data)
        if (next.includes(undefined)) return undefined
        if (next.length !== lastData.length || next.some((d, i) => d !== lastData[i])) lastData = next

        return lastData
      }),
    ),
  }

  return Object.assign(_trackField(observer, 'results', resultSig), all) as unknown as UseQueriesResult<T>
}
