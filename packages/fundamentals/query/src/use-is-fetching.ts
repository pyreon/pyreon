import type { Signal } from '@pyreon/reactivity'
import { effect, signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import type { MutationFilters, QueryFilters } from '@tanstack/query-core'
import type { QueryClient } from './client'
import { _onCacheChange, _useHookClient } from './query-client'

// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

type HookCache = Parameters<typeof _onCacheChange>[1]

/** A signal with what `countOf` finds: counted again when the cache changes, and when another run of the body brings other filters. */
function makeCount<F>(now: () => F, cacheOf: (client: QueryClient) => HookCache, countOf: (client: QueryClient, filters: F) => number): Signal<number> {
  const client = _useHookClient()
  const count = signal(0)
  let filters: F
  const look = (): void => {
    // One scan of the whole cache for each event in it, so the counter grows with cacheEvents × cacheSize. High values
    // mean that the global count is the dominant cost of a page with many updates.
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('query.isFetchingScan')
    count.set(countOf(client, filters))
  }
  effect(() => {
    filters = now()
    look()
  })
  _onCacheChange(client, cacheOf(client), look)

  return count
}

/**
 * Returns a signal that tracks how many queries are currently in-flight.
 * Useful for global loading indicators.
 *
 * @example
 * const fetching = useIsFetching()
 * // h('span', null, () => fetching() > 0 ? 'Loading…' : '')
 */
export function useIsFetching(filters?: QueryFilters): Signal<number> {
  return _lasting(useIsFetching, filters, (now) =>
    makeCount(now, (client) => client.getQueryCache(), (client, wanted) => client.isFetching(wanted)),
  )
}

/**
 * Returns a signal that tracks how many mutations are currently in-flight.
 *
 * @example
 * const mutating = useIsMutating()
 * // h('span', null, () => mutating() > 0 ? 'Saving…' : '')
 */
export function useIsMutating(filters?: MutationFilters): Signal<number> {
  return _lasting(useIsMutating, filters, (now) =>
    makeCount(now, (client) => client.getMutationCache(), (client, wanted) => client.isMutating(wanted)),
  )
}
