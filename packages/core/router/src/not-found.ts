import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { _appComponent, _readServerFallback, createErrorBoundary } from '@pyreon/core/internal'
import { _markFlowControl } from '@pyreon/reactivity/internal'

// ─── NotFound symbol + throw ────────────────────────────────────────────────

const NOT_FOUND = Symbol.for('pyreon.notFound')

/**
 * Signal "matched route, missing resource". Inspired by Next.js's `notFound()`.
 *
 * - From a route `loader` / `serverLoader`: the route enters the router's
 *   not-found state — it renders the nearest `notFoundComponent` (`_404.tsx`)
 *   inside its layouts, SSR answers HTTP 404, and the hydrating client and
 *   client navigations resolve the same chain.
 * - From a component while it renders: the nearest `NotFoundBoundary`.
 *
 * @example
 * ```ts
 * // In a loader:
 * loader: async ({ params }) => {
 *   const user = await fetchUser(params.id)
 *   if (!user) notFound()
 *   return user
 * }
 * ```
 */
export function notFound(message?: string): never {
  const err = new Error(message ?? 'Not Found')
  ;(err as unknown as Record<symbol, unknown>)[NOT_FOUND] = true
  _markFlowControl(err)
  throw err
}

/** Check if an error is a NotFoundError thrown by `notFound()`. */
export function isNotFoundError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as Record<string | symbol, unknown>)[NOT_FOUND] === true
  )
}

// ─── NotFoundBoundary ──────────────────────────────────────────────────────

export interface NotFoundBoundaryProps extends Props {
  /** Component or VNode to render when notFound() is thrown */
  fallback: ComponentFn | VNodeChild
  children?: VNodeChild
}

/**
 * An error boundary that takes `notFound()` only: every other error goes to the
 * boundary outside it. A server answer whose page shows its fallback is a 404,
 * and hydration adopts the server's fallback (`read`) instead of running the
 * children again.
 */
const NotFoundCatch = /* @__PURE__ */ createErrorBoundary({ accepts: isNotFoundError, status: 404, read: _readServerFallback })

/**
 * Catches `notFound()` errors from child route components or loaders
 * and renders the fallback, in a browser and during a server render. Built on
 * Pyreon's ErrorBoundary: any other error goes to the error boundary outside
 * it. A plain `<ErrorBoundary>` between the two passes the `notFound()` on.
 *
 * @example
 * ```tsx
 * <NotFoundBoundary fallback={<NotFoundPage />}>
 *   <RouterView />
 * </NotFoundBoundary>
 * ```
 */
export const NotFoundBoundary: ComponentFn<NotFoundBoundaryProps> = (props) => {
  return h(
    NotFoundCatch,
    {
      fallback: (err: unknown, reset: () => void) => {
        const fb = props.fallback
        if (typeof fb === 'function' && fb.length <= 1) {
          return h(_appComponent(fb as ComponentFn), { error: err, reset })
        }
        return fb as VNodeChild
      },
    },
    props.children,
  )
}
