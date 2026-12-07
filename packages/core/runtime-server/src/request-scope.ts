/**
 * ONE request scope per server request (#5012).
 *
 * A server entry (`@pyreon/server`'s `createHandler`, `@pyreon/zero`'s
 * `createServer` and its dev server) opens the scope for the incoming
 * `Request` BEFORE any user code runs, and everything that request runs (its
 * middleware, API route, server action, loaders, page render and response
 * hooks) runs inside it. So every request-scoped primitive (a `defineStore`
 * store, a module-level `QueryClient`, `useCookie`, a state-tree hook, the
 * owner of an `effect()` / `computed()`) behaves the same in a route handler
 * as in a render, and what a middleware writes is what that request's loader
 * and render read. Before, middleware, API routes and actions ran with no
 * request scope, so their writes to such state landed on the process-wide
 * instance every other request read.
 *
 * Nesting rule: an entry nested in another JOINS it only for the same request
 * (the same `Request` object, or one linked to it with {@link _linkSubrequest},
 * e.g. a form action's re-render). Any other request opened inside a request
 * (an ISR background revalidation) gets its own scope, never its trigger's.
 *
 * Lives in its own module so `@pyreon/runtime-server/internal` exports it
 * without the renderer; the renderer installs the implementation.
 */

/** A server request's scope, as opened by a server entry. */
export interface RequestScope {
  /**
   * Run `fn` inside the request's scope: its context stack, effect owner and
   * per-request registries. Can be called again later (from another async
   * context) to re-enter the same scope.
   */
  run<T>(fn: () => T): T
  /**
   * Drop this opener's hold. The scope ends (effects disposed, per-request
   * registries released) when the last hold goes: the opener's, and any
   * streamed render still writing the response. Idempotent.
   */
  release(): void
}

interface RequestScopeImpl {
  open(request: object): RequestScope
  join<T>(fn: () => Promise<T>): Promise<T>
}

let impl: RequestScopeImpl | undefined

/**
 * Open the scope for `request`, or join the active one when it was opened for
 * the same request. The caller must `release()` it exactly once, when it is
 * done with the request (a streamed page body holds the scope on its own until
 * the stream ends).
 */
export function _openRequestScope(request: object): RequestScope {
  if (impl !== undefined) return impl.open(request)

  /* v8 ignore next 2 -- the renderer installs `impl` when it loads; every caller loads it */
  return { run: (fn) => fn(), release: () => {} }
}

/**
 * Run `fn` as a step of the request whose scope is active (a page render, a
 * fragment render, a data endpoint): inside that scope when a server entry
 * opened one, else in a fresh scope of its own (`runWithRequestContext`), as
 * when called outside any server request (SSG, a test).
 */
export function _inRequestScope<T>(fn: () => Promise<T>): Promise<T> {
  if (impl !== undefined) return impl.join(fn)

  /* v8 ignore next -- see `_openRequestScope` */
  return fn()
}

/** Registry-keyed, so a second bundled copy of this module links the same way. */
const PARENT: unique symbol = Symbol.for('pyreon.request.parent') as never

/**
 * Mark `child`, a request the server builds in-process to answer `parent`
 * (a form action's re-render GET), as part of `parent`: an entry handling
 * `child` inside `parent`'s scope joins it instead of opening its own.
 */
export function _linkSubrequest(child: object, parent: object): void {
  ;(child as Record<symbol, unknown>)[PARENT] = parent
}

/** The request `request` was linked to with {@link _linkSubrequest}, if any. */
export function _parentRequest(request: object): object | undefined {
  return (request as Record<symbol, object | undefined>)[PARENT]
}

/** @internal Installed once by the renderer, which owns the request context. */
export function _setRequestScopeImpl(next: RequestScopeImpl): void {
  impl = next
}
