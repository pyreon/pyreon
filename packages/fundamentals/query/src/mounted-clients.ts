import { _consumeTransfer } from '@pyreon/reactivity/internal'
import { partialMatchKey, type QueryClient, type QueryKey } from '@tanstack/query-core'
import type { WithHydration } from './client'

/**
 * The clients under a mounted provider, one entry per provider, removed by
 * identity: two providers of one client may unmount in any order. Browser
 * only (`onMount`).
 */
const _mounted: QueryClient[] = []

/** A server action named these keys (`ctx.invalidate`): what is on screen refetches, the rest is stale. */
function invalidateMounted(keys: unknown): void {
  // One call for all keys: a query that two of them match is fetched once.
  const predicate = (query: { queryKey: QueryKey }) =>
    (keys as readonly QueryKey[]).some((key) => partialMatchKey(query.queryKey, key))
  for (const client of new Set(_mounted)) void client.invalidateQueries({ predicate })
}

/**
 * @internal What a provider does when it mounts: TanStack's `client.mount()`
 * (window focus and online handling), and from the first one on, the
 * invalidations of server actions reach the page's clients. Returns the
 * cleanup.
 */
export function _mountClient(client: QueryClient): () => void {
  client.mount()
  if (_mounted.push(client) === 1 && (globalThis as WithHydration).__PYREON_HYDRATES__ !== false) {
    _consumeTransfer('invalidate', invalidateMounted)
  }

  return () => {
    _mounted.splice(_mounted.lastIndexOf(client), 1)
    client.unmount()
  }
}
