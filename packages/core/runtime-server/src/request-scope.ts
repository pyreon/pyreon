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
  beginRender(streaming: boolean): void
  perVisitor(): string | undefined
}

/**
 * Where the renderer installs the implementation: REGISTRY-keyed on
 * `globalThis`, not a module variable. A server bundle can load this module
 * twice (zero's build aliases `@pyreon/runtime-server` to a path, so the
 * renderer's `./request-scope` and the `./internal` subpath other packages
 * import resolve to two module ids): with a module variable, the copy that
 * server entries call never saw the implementation, so every request ran with
 * no scope at all (middleware locals never reached the page). Every copy now
 * reaches the renderer that is loaded.
 */
const IMPL: unique symbol = Symbol.for('pyreon.request.scopeImpl') as never

function getImpl(): RequestScopeImpl | undefined {
  return (globalThis as unknown as Record<symbol, RequestScopeImpl | undefined>)[IMPL]
}

/**
 * Open the scope for `request`, or join the active one when it was opened for
 * the same request. The caller must `release()` it exactly once, when it is
 * done with the request (a streamed page body holds the scope on its own until
 * the stream ends).
 */
export function _openRequestScope(request: object): RequestScope {
  const impl = getImpl()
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
  const impl = getImpl()
  if (impl !== undefined) return impl.join(fn, request)

  /* v8 ignore next -- see `_openRequestScope` */
  return fn()
}

/**
 * Mark the start of the active request's render (a page, a server-island
 * fragment, an OG image, the data endpoint's loaders). From here on, the
 * render LOOKING UP request-scoped state created before this point (by
 * middleware, an API route or an action: a session store, a warmed query, a
 * cookie the request sent) marks the request per-visitor
 * (`_requestPerVisitor`), and that state is never written into what the
 * render sends to the browser unless the app opts in for it. `streaming`: the
 * response's headers go out before its body renders, so every header decision
 * for it uses the conservative check (any such state exists). No-op outside a
 * server entry's request.
 */
export function _beginRender(streaming = false): void {
  getImpl()?.beginRender(streaming)
}

/**
 * Why the active request is per-visitor, or `undefined`. The reason starts
 * with its channel kind: `store "id"`, `query "hash"`, `storage "key"`,
 * `state-tree "id"`, `context …`. One rule for every channel (#5031 review
 * round 4): the RENDER read request-scoped state created before it (however
 * that state was written), a store created before it was written, or
 * middleware provided a context frame. Before the render (a cache HIT that
 * never renders) it reports what is known so far; for a streamed render
 * (`_beginRender(true)`), any request-scoped state created before the render.
 * Every cache the framework owns or advises (ISR, the `Cache-Control` of
 * pages, OG images, server-island fragments) asks this, through
 * {@link _sharedCacheControl} for headers.
 */
export function _requestPerVisitor(): string | undefined {
  return getImpl()?.perVisitor()
}

/**
 * Response header naming why a page was kept out of shared caches: the
 * request-scoped state written before its render (`store "session"`,
 * `the query client`, `state-tree "session"`, …). Set by `createHandler` when
 * it downgrades a `public` `Cache-Control`, and by zero's ISR next to
 * `x-isr-cache: BYPASS`.
 */
export const PER_VISITOR_HEADER = 'x-pyreon-per-visitor'

/**
 * {@link _requestPerVisitor} as a header value (printable ASCII only). In
 * production only the channel kind is sent (`store`, `query`, `storage`,
 * `state-tree`, `context`): a store id or a storage key can name a session
 * cookie or carry a user id, and response headers reach intermediaries' logs.
 * The detailed reason stays in development and in the server-side warning.
 */
export function _perVisitorHeaderValue(reason: string): string {
  const value = process.env.NODE_ENV !== 'production' ? reason : reason.split(' ', 1)[0]!

  return value.replace(/[^\x20-\x7e]/g, '?')
}

/**
 * Headers that grant a SHARED cache (a CDN, a reverse proxy) permission to
 * store a response, besides `Cache-Control`: the targeted fields of RFC 9213
 * (`CDN-Cache-Control` and every vendor's `*-CDN-Cache-Control`), Fastly's
 * and Akamai's `Surrogate-Control` / `Edge-Control`, and nginx's
 * `X-Accel-Expires`. Each overrides `Cache-Control` at the cache it targets.
 */
function isSharedCacheHeader(name: string): boolean {
  return (
    name === 'cdn-cache-control' ||
    name.endsWith('-cdn-cache-control') ||
    name === 'surrogate-control' ||
    name === 'edge-control' ||
    name === 'x-accel-expires'
  )
}

/**
 * Make a per-visitor response's `headers` grant no shared cache permission to
 * store it, in ANY header (#5031 review round 5): `Cache-Control` loses
 * `public` / `s-maxage` / `proxy-revalidate` and gets `private` (set to
 * `private` when absent, so neither a CDN that caches responses without
 * `Cache-Control` by default nor an `Expires` lets it be shared), and every
 * targeted CDN header is removed. Names the reason in
 * {@link PER_VISITOR_HEADER}. Does nothing when the active request is not
 * per-visitor. True when it changed anything.
 *
 * `known`: a reason already decided for this response (an ISR HIT of a page
 * that was per-visitor when it rendered, its stored header value): applies
 * whatever the active request says. Throws when `headers` is immutable (a
 * `Response.redirect`'s).
 */
export function _privateIfPerVisitor(headers: Headers, known?: string): boolean {
  const reason = known ?? _requestPerVisitor()
  if (reason === undefined) return false
  let changed = false
  const value = headers.get('cache-control')
  const next = value === null ? 'private' : stripShared(value)
  if (next !== value) {
    headers.set('cache-control', next)
    changed = true
  }
  const targeted: string[] = []
  headers.forEach((_v, name) => {
    if (isSharedCacheHeader(name.toLowerCase())) targeted.push(name)
  })
  for (const name of targeted) headers.delete(name)
  if (targeted.length > 0) changed = true
  if (changed) headers.set(PER_VISITOR_HEADER, known ?? _perVisitorHeaderValue(reason))

  return changed
}

/**
 * The `Cache-Control` a response of the active request may carry. When the
 * request is per-visitor ({@link _requestPerVisitor}), the directives that let
 * a SHARED cache (a CDN) store it are removed (`public`, `s-maxage`,
 * `proxy-revalidate`) and `private` is added: the browser may still cache it,
 * a CDN must not replay it to the next visitor. Otherwise (or with no header)
 * `value` is returned unchanged.
 */
export function _sharedCacheControl(value: string | null): string | null {
  if (value === null || _requestPerVisitor() === undefined) return value

  return stripShared(value)
}

/** `value` without the directives that let a shared cache store it, `private` first. */
function stripShared(value: string): string {
  const kept = value
    .split(',')
    .map((t) => t.trim())
    .filter((t) => {
      const name = t.split('=')[0]!.trim().toLowerCase()

      return t !== '' && name !== 'public' && name !== 's-maxage' && name !== 'proxy-revalidate' && name !== 'private'
    })

  return ['private', ...kept].join(', ')
}

/** Is `response` a server-sent-events stream? Reads ONLY its headers (see `_holdResponseBody`). */
function isEventStream(response: Response): boolean {
  const type = response.headers.get('content-type')

  return type !== null && type.trimStart().toLowerCase().startsWith('text/event-stream')
}

/**
 * Backstop for a held body nobody ever reads (a wrapper that answers with a
 * different response, an in-process caller that drops it): when the held
 * stream is garbage, its request is released. The explicit paths (end,
 * error, cancel, `request.signal` abort) release first in every other case.
 */
const _unreadBodies: FinalizationRegistry<() => void> | undefined =
  typeof FinalizationRegistry === 'function' ? new FinalizationRegistry((release) => release()) : undefined

/**
 * Keep the active request's scope open while a SERVER-SENT-EVENTS body
 * (`Content-Type: text/event-stream`) is being sent: the stream an API route
 * returns pushes after the handler returned (from an `effect()`, a
 * subscription), and still runs in its request (its effects live, its stores
 * and query cache readable) until the body ends, errors or is cancelled (a
 * client disconnect), `request.signal` aborts, or the held stream is dropped
 * unread. The user's stream is pulled inside the scope.
 *
 * Every other response is returned AS IS (the same object), and its body is
 * never touched: reading `.body` of a string, `Blob`, `ArrayBuffer`,
 * `FormData` or `Bun.file` response makes Bun drop its implicit
 * `Content-Type`, its `Content-Length` and its sendfile / `Range` path, and
 * re-wrapping it sends HEAD responses chunked. Only the headers are read to
 * decide (not even those for a HEAD request, which sends no body: reading
 * them makes Bun add a Content-Type to the HEAD answer). Outside a server
 * entry's request, the response is returned as is.
 */
export function _holdResponseBody(response: Response, request: object): Response {
  // A HEAD answer sends no body: nothing to hold, and the response is not
  // touched at all (reading its headers makes Bun add the GET's Content-Type).
  const impl = getImpl()
  if (impl === undefined || (request as { method?: string }).method === 'HEAD' || !isEventStream(response)) {
    return response
  }
  const body = response.body
  if (body === null) return response
  const scope = impl.open(request)
  const reader = body.getReader()
  let held = true
  const signal = (request as { signal?: AbortSignal }).signal
  const release = (): void => {
    if (!held) return
    held = false
    signal?.removeEventListener('abort', release)
    _unreadBodies?.unregister(release)
    scope.release()
  }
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
  if (signal?.aborted === true) release()
  else {
    signal?.addEventListener('abort', release, { once: true })
    // The STREAM, not the response: a server reading the body holds the
    // stream (through its reader) even after it dropped the response object.
    _unreadBodies?.register(stream, release, release)
  }

  const out = new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers })
  _heldResponses.add(out)

  return out
}

/**
 * Responses {@link _holdResponseBody} returned holding their request. Weak,
 * and registry-keyed on `globalThis`: `zero dev` holds a body through Vite's
 * SSR copy of this module and releases a replaced one through the config-side
 * copy (`applyResponseHooks`), so both copies must see the same set.
 */
const _heldResponses: WeakSet<Response> = ((globalThis as unknown as Record<symbol, WeakSet<Response> | undefined>)[
  Symbol.for('pyreon.request.heldResponses')
] ??= new WeakSet<Response>())

/**
 * Release the hold {@link _holdResponseBody} put on `response`'s request when
 * the response is REPLACED and nobody reads it (a response hook that answers
 * with a different response): its body is cancelled, which ends the hold. A
 * replacement that reads it (a compression hook piping the body) has locked
 * it, and the hold then ends with that read. Any other response is left
 * alone (its body is never touched).
 */
export function _releaseResponseBody(response: Response): void {
  if (!_heldResponses.has(response)) return
  const body = response.body
  if (body === null || body.locked || response.bodyUsed) return
  _heldResponses.delete(response)
  body.cancel('replaced').catch(() => {})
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
  ;(globalThis as unknown as Record<symbol, RequestScopeImpl | undefined>)[IMPL] = next
}
