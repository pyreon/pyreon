import { nearestErrorBoundary } from '@pyreon/core/internal'
import { _errorHandler } from '@pyreon/reactivity/internal'
import { shouldThrowError } from '@tanstack/query-core'
import { errorOf } from './result-proto'

type ThrowOnError = ((error: never, query: never) => boolean) | boolean

/** The observer of a query, of several queries or of a mutation, as far as its failure goes. */
interface FailingObserver {
  options: { throwOnError?: ThrowOnError | undefined }
  getCurrentResult(): { isError: boolean; isFetching?: boolean; error: unknown }
  getCurrentQuery?(): unknown
  hasListeners(): boolean
}

export type Observed = FailingObserver | { getObservers(): FailingObserver[] }

/**
 * `throwOnError`: when the request of a hook has failed and the option says so, the nearest error boundary shows the
 * error, as if the component had thrown it. Without a boundary the error handlers of the app get it, and the component
 * keeps its page.
 *
 * Call it in the body of the hook, and what it returns on every change of the observer. `isSetup`: the component is still
 * being built, so it throws. On a server that is the only way to the boundary.
 */
export function watchFailure(observed: Observed): (isSetup?: boolean) => void {
  // Asked now: when a request fails, the component is not the current one any more.
  const boundary = nearestErrorBoundary()
  // By observer and not by place: `useQueries` keeps its observers when its queries are put in another order.
  const told = new WeakMap<FailingObserver, unknown>()

  return (isSetup) => {
    const observers = 'getObservers' in observed ? observed.getObservers() : [observed]
    for (const observer of observers) {
      const result = observer.getCurrentResult()
      // The error of the request before does not count: not while it is loaded again, and not when one of several queries has
      // not been started yet.
      const error = result.isFetching || !observer.hasListeners() ? undefined : errorOf(result)
      if (error === undefined) told.delete(observer)
      else if (told.get(observer) !== error && shouldThrowError(observer.options.throwOnError as () => boolean, [error, observer.getCurrentQuery?.()] as never)) {
        told.set(observer, error)
        if (isSetup && boundary) throw error
        // A boundary that takes it ends this component, and with it the other observers.
        if (!boundary?.(error)) _errorHandler(error)
      }
    }
  }
}
