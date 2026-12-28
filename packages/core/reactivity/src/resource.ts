import { effect } from './effect'
import type { Signal } from './signal'
import { signal } from './signal'
import { runUntracked } from './tracking'

export interface Resource<T> {
  /** The latest resolved value. A later fetch that fails keeps it. */
  data: Signal<T | undefined>
  /** True while a fetch is in flight. */
  pending: Signal<boolean>
  /** What the last fetch failed with, or `undefined`. A rejection without a reason is an `Error` too. */
  error: Signal<unknown>
  /** Re-run the fetcher with the current source value. */
  refetch(): void
  /**
   * Stop the source-tracking effect. After dispose(), source changes no
   * longer trigger fetches and any in-flight response is ignored. Idempotent.
   * Required for resources created outside an `EffectScope` to avoid leaking
   * the source-tracking effect for the lifetime of the program.
   */
  dispose(): void
}

/**
 * Async data primitive. Fetches data reactively whenever `source()` changes.
 *
 * @example
 * const userId = signal(1)
 * const user = createResource(userId, (id) => fetchUser(id))
 * // user.data() — the fetched user (undefined while loading)
 * // user.pending() — true while in flight
 * // user.error() — last error
 */
export function createResource<T, P>(
  source: () => P,
  fetcher: (param: P) => Promise<T>,
): Resource<T> {
  const data = signal<T | undefined>(undefined)
  const pending = signal(false)
  const error = signal<unknown>(undefined)
  let requestId = 0

  const doFetch = (param: P) => {
    const id = ++requestId
    pending.set(true)
    error.set(undefined)
    fetcher(param)
      .then((result) => {
        if (id !== requestId) return
        data.set(result)
        pending.set(false)
      })
      .catch((err: unknown) => {
        if (id !== requestId) return
        // A reader with no data, no error and nothing pending would show "nothing found".
        error.set(err ?? new Error('[Pyreon] createResource: the fetcher rejected without a reason. Reject with an Error.'))
        pending.set(false)
      })
  }

  let disposed = false
  const sourceEffect = effect(() => {
    const param = source()
    runUntracked(() => doFetch(param))
  })

  return {
    data,
    pending,
    error,
    refetch() {
      if (disposed) return
      runUntracked(() => doFetch(source()))
    },
    dispose() {
      if (disposed) return
      disposed = true
      // Bump requestId so any pending in-flight response is treated as stale
      // and discarded by the .then/.catch handlers — prevents post-dispose
      // writes to data/pending/error.
      requestId++
      sourceEffect.dispose()
    },
  }
}
