/**
 * The code of a route that is loaded on demand. Everything a router does for it
 * hangs on the value of {@link lazy}, so an app without a lazy route does not carry it.
 *
 * A navigation starts the code of its pages beside their loaders and commits when
 * both are there (`_start`). A view loads the rest itself (`_show`): the first page,
 * a page with a `loading` component, a not-found page.
 */
import { isClient } from '@pyreon/reactivity'
import { isStaleChunk, loadWithRetry } from './stale-chunk'
import { type ComponentFn, type GuardStepOutcome, LAZY_SYMBOL, type LazyComponent, type ResolvedRoute, type RouteRecord, type RouterInstance } from './types'

type Code = ComponentFn | { default: ComponentFn }

export function lazy(
  loader: () => Promise<Code>,
  { loading, error, hmrId }: { loading?: ComponentFn; error?: ComponentFn; hmrId?: string } = {},
): LazyComponent {
  /** The load that is under way: one for everybody who asks. */
  let code: Promise<Code> | undefined

  /** Load the code of `record`, for a navigation (it has a `signal`) or for a view. Never rejects. */
  const load = async (router: RouterInstance, record: RouteRecord, to: ResolvedRoute, signal?: AbortSignal): Promise<GuardStepOutcome> => {
    const turn = router._busy()
    try {
      code ??= loadWithRetry(loader).finally(() => {
        code = undefined
      })
      await Promise.race([
        // The route's lazy `search` as well: the page never renders before its search is read (#5085).
        Promise.all([code, router._loadSearches([record])]).then(([mod]) => {
          router._componentCache.set(record, typeof mod === 'function' ? mod : mod.default)
          router._erroredChunks.delete(record)
        }),
        // A page that is not wanted any more must not hold `useTransition()`.
        // The signal belongs to this one navigation, so the listener goes with it.
        new Promise((end) => signal?.addEventListener('abort', end)),
      ])
    } catch (reason) {
      const { path } = to
      // The navigation is over: another one, a redirect or a not-found page came first.
      if (signal && router._busy() !== turn) return { action: 'cancel' }
      // A navigation loads the document, which has the code of the new build, as for
      // a loader. A view does it once per tab and address, never in a loop.
      if (isStaleChunk(reason) && (signal || router._reloadForStaleChunk(path))) return { action: 'threw', error: reason }
      if (router._reportFailure(reason, path) === false && signal && !to._coldStart) return { action: 'cancel' }
      router._erroredChunks.set(record, reason)
    }
    // A view that shows `record` looks again.
    router._viewTick.update((n) => n + 1)

    return { action: 'continue' }
  }

  return {
    [LAZY_SYMBOL]: true,
    loader,
    loadingComponent: loading,
    errorComponent: error,
    _hmrId: hmrId,
    _show: load,
    _start(router, record, to, signal) {
      if (!isClient || router._componentCache.has(record)) return
      const arrived = load(router, record, to, signal)
      if (!loading) return arrived
      // It shows that it loads, not what went wrong on an earlier visit.
      router._erroredChunks.delete(record)
    },
  }
}
