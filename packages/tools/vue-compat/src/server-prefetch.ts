import { reportError } from '@pyreon/core'
import { _isFlowControl, type ErrorBoundaryHandler } from '@pyreon/core/internal'
import { runAs } from './current'
import { isStopped } from './errors'
import type { Instance } from './instance'

type Boundary = ErrorBoundaryHandler | null

async function runPrefetch(prefetch: () => unknown, component: string, boundary: Boundary): Promise<void> {
  try {
    await prefetch()
  } catch (error) {
    if (!_isFlowControl(error) && !isStopped(error, 'serverPrefetch hook', boundary)) {
      console.error(`[Pyreon] onServerPrefetch() failed in <${component}>, which renders without that data:`, error)
      reportError({ component, phase: 'setup', error, timestamp: Date.now() })
    }
    throw error
  }
}

/**
 * Start all of them together and wait until each has ended or one has failed,
 * as Vue does. A failure is reported and the component renders without its
 * data; a `redirect()` or `notFound()` is an answer, so it goes on.
 */
async function runPrefetches({ name, boundary }: Instance, prefetches: (() => unknown)[]): Promise<void> {
  try {
    await Promise.all(prefetches.map((prefetch) => runPrefetch(prefetch, name, boundary)))
  } catch (error) {
    if (_isFlowControl(error)) throw error
  }
}

/** Let the server render of `instance` wait for `fn`, together with those before it. */
export function waitFor(instance: Instance, fn: () => unknown): void {
  const prefetches = (instance.prefetches ??= [])
  prefetches.push(() => runAs(instance, fn))
  instance.prefetch = () => runPrefetches(instance, prefetches.splice(0))
}
