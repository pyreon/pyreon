import type { Signal } from '@pyreon/reactivity'
import { effect, signal } from '@pyreon/reactivity'
import { _lastingOn } from '@pyreon/reactivity/internal'
import { type Mutation, type MutationFilters, type MutationState, replaceEqualDeep } from '@tanstack/query-core'
import { _onCacheChange, _useHookClient } from './query-client'

export interface UseMutationStateOptions<TResult = MutationState> {
  /** Narrow which mutations to read (status, mutationKey, predicate). */
  filters?: MutationFilters | undefined
  /** Map each matched mutation to a value. Defaults to `mutation.state`. */
  select?: ((mutation: Mutation) => TResult) | undefined
}

/**
 * Reactively read state from the MutationCache — e.g. to render in-flight
 * mutations globally (optimistic-UI lists, a "saving…" indicator). Mirrors
 * TanStack's `useMutationState`.
 *
 * Returns a `Signal<TResult[]>` that notifies whenever a matching mutation is
 * added / updated / removed. `options` is a function so reactive filters
 * (signal-driven status, mutationKey) re-evaluate automatically.
 *
 * @example
 * const pending = useMutationState(() => ({
 *   filters: { status: 'pending' },
 *   select: (m) => m.state.variables,
 * }))
 * // pending() — array of variables of every in-flight mutation
 */
export function useMutationState<TResult = MutationState>(
  options: () => UseMutationStateOptions<TResult> = () => ({}),
): Signal<TResult[]> {
  return _lastingOn(useMutationState, options, makeMutationState<TResult>)
}

function makeMutationState<TResult>(
  options: () => UseMutationStateOptions<TResult> | undefined,
): readonly [Signal<TResult[]>, () => void] {
  const client = _useHookClient()
  const cache = client.getMutationCache()
  const states = signal<TResult[]>([])
  let wanted: UseMutationStateOptions<TResult> = {}
  const look = (): void => {
    const { filters, select = (mutation: Mutation) => mutation.state as unknown as TResult } = wanted
    // The same array for the same content: an event of another mutation tells nobody.
    states.update((last) => replaceEqualDeep(last, cache.findAll(filters).map((mutation) => select(mutation))))
  }
  const follow = (): void => {
    const next = options()
    if (!next) return
    wanted = next
    look()
  }
  // Again when a signal that the options read has changed.
  effect(follow)
  _onCacheChange(client, cache, look)

  return [states, follow]
}
