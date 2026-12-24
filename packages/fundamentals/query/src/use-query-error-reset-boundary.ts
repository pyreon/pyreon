import type { Props, VNode, VNodeChild } from '@pyreon/core'
import { createContext, nativeCompat, provide, useContext } from '@pyreon/core'
import { _showsChildren } from '@pyreon/core/internal'
import { _useHookClient } from './query-client'

// ─── Context ────────────────────────────────────────────────────────────────

interface ErrorResetBoundaryValue {
  reset: () => void
}

const QueryErrorResetBoundaryContext = createContext<ErrorResetBoundaryValue | null>(null)

// ─── QueryErrorResetBoundary ─────────────────────────────────────────────────

export interface QueryErrorResetBoundaryProps extends Props {
  children?: VNodeChild
}

/**
 * Gives the components inside it a `reset()` through `useQueryErrorResetBoundary()`.
 * `reset()` starts every query of the client again whose last request failed.
 *
 * @example
 * function RetryAll() {
 *   const { reset } = useQueryErrorResetBoundary()
 *   return <button onClick={() => reset()}>Load the failed parts again</button>
 * }
 *
 * <QueryErrorResetBoundary>
 *   <Orders />
 *   <Messages />
 *   <RetryAll />
 * </QueryErrorResetBoundary>
 */
function QueryErrorResetBoundary(props: QueryErrorResetBoundaryProps): VNode {
  const client = _useHookClient()

  const value: ErrorResetBoundaryValue = {
    reset: () => {
      // Reset all active queries that are in error state so they refetch.
      client.refetchQueries({
        predicate: (query) => query.state.status === 'error',
      })
    },
  }

  provide(QueryErrorResetBoundaryContext, value)

  const ch = props.children
  return (typeof ch === 'function' ? (ch as () => VNodeChild)() : ch) as VNode
}

// Mark as native — compat-mode jsx() runtimes skip wrapCompatComponent so
// the provide() call runs inside Pyreon's setup frame.
// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
const _QueryErrorResetBoundary = /* @__PURE__ */ _showsChildren(/* @__PURE__ */ nativeCompat(QueryErrorResetBoundary))
export { _QueryErrorResetBoundary as QueryErrorResetBoundary }
// ─── useQueryErrorResetBoundary ──────────────────────────────────────────────

/**
 * Returns `{ reset }`. `reset()` starts every query of the client again whose
 * last request failed. It also works without a `QueryErrorResetBoundary` around it.
 *
 * @example
 * const { reset } = useQueryErrorResetBoundary()
 * <button onClick={() => reset()}>Load the failed parts again</button>
 */
export function useQueryErrorResetBoundary(): ErrorResetBoundaryValue {
  const boundary = useContext(QueryErrorResetBoundaryContext)
  // Always call useQueryClient to respect hook ordering rules
  const client = _useHookClient()

  if (boundary) return boundary

  // Fallback: no explicit boundary — use the QueryClient directly.
  return {
    reset: () => {
      client.refetchQueries({
        predicate: (query) => query.state.status === 'error',
      })
    },
  }
}
