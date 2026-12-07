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
  join<T>(fn: () => Promise<T>, request?: object): Promise<T>
  beginRender(): void
  perVisitor(): string | undefined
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
 * Run `fn` as a step of `request` (a page render, a fragment render, a data
 * endpoint): inside the active scope when a server entry opened it for THAT
 * request (or `request` is a subrequest linked to it), else in a fresh scope
 * of its own (`runWithRequestContext`), as outside any server request (SSG, a
 * test). A step that names no request, or another request (an API route
 * rendering a page for someone else), never sees the active request's state.
 */
export function _inRequestScope<T>(fn: () => Promise<T>, request?: object): Promise<T> {
  if (impl !== undefined) return impl.join(fn, request)

  /* v8 ignore next -- see `_openRequestScope` */
  return fn()
}

/**
 * Mark the start of the active request's PAGE render (before its loaders).
 * Request-scoped state touched before this point was written by middleware,
 * an API route or an action: a store the render never reads is not
 * serialised into the page, and one it reads makes the page per-visitor
 * (`_requestPerVisitor`). No-op outside a server entry's request.
 */
export function _beginRender(): void {
  impl?.beginRender()
}

/**
 * Why the active request's page is per-visitor: the first request-scoped
 * state its render read that was touched before the render (`store "id"`,
 * `query client`), or `undefined`. A shared cache (zero's ISR) must not store
 * such a page under a key that is not per visitor.
 */
export function _requestPerVisitor(): string | undefined {
  return impl?.perVisitor()
}

/**
 * Keep the active request's scope open while `response`'s body is being sent:
 * an API route's `ReadableStream` / server-sent-events body that pushes after
 * the handler returned still runs in its request (its effects live, its
 * stores and query cache readable) until the body ends, errors or is
 * cancelled (a client disconnect), or `request.signal` aborts. The user's
 * stream is pulled inside the scope. A response with no body, or outside a
 * server entry's request, is returned as is.
 */
export function _holdResponseBody(response: Response, request: object): Response {
  const body = response.body
  if (impl === undefined || body === null) return response
  const scope = impl.open(request)
  const reader = body.getReader()
  let held = true
  const signal = (request as { signal?: AbortSignal }).signal
  const release = (): void => {
    if (!held) return
    held = false
    signal?.removeEventListener('abort', release)
    scope.release()
  }
  if (signal?.aborted === true) release()
  else signal?.addEventListener('abort', release, { once: true })
  // `highWaterMark: 0`: pull the user's body only when the consumer reads,
  // never ahead (a body nobody reads is never started).
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const chunk = await scope.run(() => reader.read())
        if (chunk.done) {
          release()
          controller.close()
          return
        }
        controller.enqueue(chunk.value)
      } catch (err) {
        release()
        controller.error(err)
      }
    },
    cancel(reason) {
      release()
      return scope.run(() => reader.cancel(reason))
    },
  }, { highWaterMark: 0 })

  return new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers })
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
