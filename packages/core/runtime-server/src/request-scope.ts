/**
 * The HANDLER scope of one server request (#5012).
 *
 * A server entry (`@pyreon/server`'s `createHandler`, `@pyreon/zero`'s
 * `createServer` and its dev server) opens it for the incoming `Request`
 * before any user code runs. Its middleware, API routes, server actions and
 * response hooks run inside it, so every request-scoped primitive (a
 * `defineStore` store, a module-level `QueryClient`, `useCookie`, a state-tree
 * hook, `provide()`, the owner of an `effect()`) is per request there too.
 * Before, they ran with no request scope and fell back to the process-wide
 * instance every other request read.
 *
 * The page render does NOT run in it. Every render API opens its own render
 * frame and never inherits a handler frame, so nothing middleware put in its
 * scope reaches the page; data goes from middleware to the page only through
 * `ctx.locals`, and a page that receives visitor data that way marks the
 * request per-visitor ({@link _markPerVisitor}). Every response the entry
 * sends goes through {@link HandlerScope.finish}, which applies the
 * per-visitor header rule ({@link _privateResponse}).
 *
 * Lives in its own module so `@pyreon/runtime-server/internal` exports it
 * without the renderer; the renderer installs the implementation.
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import { _setServerGlobal } from '@pyreon/reactivity/internal'

/** A request's handler scope, as opened by a server entry. */
export interface HandlerScope {
  /**
   * Run `fn` inside the scope: its context stack, effect owner, per-request
   * registries and styler bag. Can be called again later (from another async
   * context) to re-enter it.
   */
  run<T>(fn: () => T): T
  /** Whether a render of this request received visitor data (request locals). */
  readonly perVisitor: boolean
  /**
   * Whether an `<ErrorBoundary>` rendered its fallback during a render of this
   * request: the page answers 200 but is not the page, so a cache never
   * stores it (see {@link _requestShowedFallback}).
   */
  readonly showedFallback: boolean
  /**
   * The response this entry sends, finished: when the request used the
   * session, for its visitor only (`_sessionAnswer`); when it is per-visitor,
   * with no shared-cache permission in any header ({@link _privateResponse});
   * when a render showed an `<ErrorBoundary>` fallback before this point, with
   * `Cache-Control: no-store` and the same headers removed; then this opener's
   * hold is released. Call it once, inside the scope.
   */
  finish(response: Response): Response
  /**
   * Drop this opener's hold without a response (a thrown error). The scope
   * ends (effects disposed, registries released) when the last hold goes: the
   * opener's, and any body held with `holdUntilBodyEnds`. Idempotent.
   */
  release(): void
}

/** What a cache learns of one render from the handlers that got its request (see {@link _awaitRender}). */
export interface AwaitedRender {
  /** The request to hand on. */
  readonly request: Request
  /** What each handler that got it says, up to now. Empty: none got it. */
  readonly marks: ReadonlySet<{ readonly perVisitor: boolean; readonly showedFallback: boolean }>
  /** Whether its code gave a handler another request, one that no cache waits for: the page may be that one's. */
  readonly calledOther: boolean
  /** Whether middleware of the app ran in the render: behind the cache, so not for a visitor who gets a stored page. */
  readonly ranMiddleware: boolean
  /** The answer ended, or nobody waits for it any more. Idempotent. */
  end(): void
}

/** What the renderer installs. */
export interface RequestScopeImpl {
  /** Open a handler scope for `request`, or join the active one opened for the same `Request`. */
  openHandler(request: Request): HandlerScope
  /** See {@link _awaitRender}. */
  awaitRender(request: Request, mayBeCopied: boolean, onHandler: () => void, signal: AbortSignal | undefined): AwaitedRender
  /** See {@link _renderSignal}. */
  renderSignal(request: Request): AbortSignal | undefined
  /** See {@link _awaitedRequest}. */
  awaitedRequest(request: Request): Request | undefined
  /** See {@link _noteAppMiddleware}. */
  noteAppMiddleware(): void
  /** One more hold on the ACTIVE handler scope, or `undefined` outside one. */
  holdActive(): HandlerScope | undefined
  /** Mark the active request (handler or render frame) per-visitor. */
  markPerVisitor(): void
  /** Whether the active request is per-visitor. */
  perVisitor(): boolean
  /** See {@link _contextOfRequest}. */
  contextOfRequest(ctx: object): void
  /**
   * What marks the request of a middleware's `ctx` (else the active one) as one
   * that used the session, called when it is used: from any async context, and
   * also after middleware gave the request another `Request`. Zero's
   * `utils/signed-cookie.ts` calls it by the name of the registry
   * ({@link IMPL}): its preview module runs in the browser too, and cannot
   * import this one.
   */
  sessionMarker(ctx?: object): () => void
  /** See {@link _requestUsedSession}. */
  usedSession(): boolean
  /** See {@link _requestShowedFallback}. */
  showedFallback(): boolean
  /** The status the shown fallbacks of the active request ask for (see `_requestFallbackStatus`). */
  fallbackStatus(): number | undefined
  /** Hear each error a boundary of the active request caught (see `_onRequestCaughtError`). */
  onCaughtError(listener: (err: unknown) => void): void
  /** Whether a boundary of the active request caught and reported `err`. */
  reportedError(err: unknown): boolean
  /** The first real error a boundary of the active request caught (see `_requestCaughtError`). */
  caughtError(): { error: unknown } | undefined
  /** The active request's `Request` (see {@link _currentRequest}). */
  currentRequest(): Request | undefined
  /** Run `fn` outside every request: no handler or render frame, no styler bag. */
  outside<T>(fn: () => T): T
}

/**
 * Where the renderer installs the implementation: REGISTRY-keyed on
 * `globalThis`, not a module variable. A server can load this module twice, the
 * renderer from one copy of the package and the `./internal` subpath that other
 * packages import from another (`lib` and `src`, or two installed versions): with
 * a module variable, the copy that server entries call would never see the
 * implementation.
 */
const IMPL: unique symbol = Symbol.for('pyreon.request.scopeImpl') as never

function getImpl(): RequestScopeImpl | undefined {
  return (globalThis as unknown as Record<symbol, RequestScopeImpl | undefined>)[IMPL]
}

/** @internal Installed once by the renderer, which owns the request context. */
export function _setRequestScopeImpl(next: RequestScopeImpl): void {
  _setServerGlobal('@pyreon/runtime-server', IMPL, next)
}

/**
 * Open the handler scope for `request` (or join the active one opened for the
 * same `Request` object: zero's inner `createHandler` behind its ISR gate).
 * Any other request opened inside one (an ISR background revalidation, a form
 * action's re-render) gets its own scope. The caller must `finish` or
 * `release` it exactly once.
 */
export function _openHandlerScope(request: Request): HandlerScope {
  const impl = getImpl()
  if (impl !== undefined) return impl.openHandler(request)

  /* v8 ignore next 2 -- the renderer installs `impl` when it loads; every caller loads it */
  return { run: (fn) => fn(), perVisitor: false, showedFallback: false, finish: (r) => r, release: () => {} }
}

/**
 * For a cache that hands `request` to a function it did not write: hear from
 * every handler the request reaches whether its page is the same for everyone.
 *
 * Neither the async context nor the `Request` object can say it alone: a
 * function that queues runs the handler in the context of another request, and
 * a copy is another object. So a handler is found by the object, and with
 * `mayBeCopied` also by a random token in a header of the request, which a copy
 * keeps. `onHandler` runs when a handler is called at all: from then on a
 * cache stores a page only when a handler answered for it. `signal` ends the
 * render in place of the request's own (`_renderSignal`).
 */
export function _awaitRender(request: Request, mayBeCopied: boolean, onHandler: () => void, signal?: AbortSignal): AwaitedRender {
  /* v8 ignore next -- the renderer installs `impl` when it loads; every caller loads it */
  return getImpl()?.awaitRender(request, mayBeCopied, onHandler, signal) ?? { request, marks: new Set(), calledOther: false, ranMiddleware: false, end: () => {} }
}

/**
 * What ends the render of `request` early: its own signal (the visitor left),
 * or the one of the cache that waits for the render, which is for others too.
 */
export function _renderSignal(request: Request): AbortSignal | undefined {
  /* v8 ignore next -- the renderer installs `impl` when it loads; every caller loads it */
  return getImpl()?.renderSignal(request) ?? request.signal
}

/**
 * The `Request` a cache gave to {@link _awaitRender} when it waits for the
 * answer to `request`: the same one, or the one `request` is a copy of.
 */
export function _awaitedRequest(request: Request): Request | undefined {
  return getImpl()?.awaitedRequest(request)
}

/**
 * Middleware of the app is about to run for the active request. A cache that
 * waits for the render of that request hears of it (`AwaitedRender.ranMiddleware`):
 * it cannot run it for the next visitor, so it stores no such page. Middleware
 * that a cache runs in front of itself runs before the render starts, and is
 * not heard. What a framework adds itself does not say it. No-op outside a request.
 */
export function _noteAppMiddleware(): void {
  getImpl()?.noteAppMiddleware()
}

/**
 * Wrap a server entry's request handler in the request's handler scope: the
 * scope opens before `handler` runs (or joins the one an outer entry opened
 * for the same `Request`), and every response leaves through
 * {@link HandlerScope.finish}. A rejection releases the scope and rethrows.
 */
export function _withHandlerScope(handler: (req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  return async (req) => {
    const scope = _openHandlerScope(req)
    let res: Response
    try {
      res = await scope.run(() => handler(req))
    } catch (err) {
      scope.release()
      throw err
    }

    return scope.run(() => scope.finish(res))
  }
}

/**
 * Mark the active request per-visitor: its page received data that varies by
 * visitor (`ctx.locals`), or a route guard decides who sees it. Every response
 * of the request then grants no shared cache permission
 * ({@link _privateResponse}), and ISR neither serves it from nor stores it in
 * the cache. No-op outside a request.
 */
export function _markPerVisitor(): void {
  getImpl()?.markPerVisitor()
}

/** Whether the active request is per-visitor (see {@link _markPerVisitor}). */
export function _requestPerVisitor(): boolean {
  return getImpl()?.perVisitor() === true
}

/**
 * `ctx` is the middleware context of the active request. Whoever runs the
 * middleware says so before the first one: an app may run one through a queue,
 * and there another request is the active one.
 */
export function _contextOfRequest(ctx: object): void {
  getImpl()?.contextOfRequest(ctx)
}

/**
 * Whether the active request read or wrote the visitor's session, or has the
 * mark of a preview: its answer is for that visitor only (`_sessionAnswer`).
 * False outside a request.
 */
export function _requestUsedSession(): boolean {
  return getImpl()?.usedSession() === true
}

/**
 * Whether a render of the active request gave a page that is not whole: an
 * `<ErrorBoundary>` rendered its fallback in place of a child that threw
 * (#5185), a streamed `<Suspense>` kept its fallback (its content failed or
 * did not come in time), or the render ended early (its signal was aborted).
 * The page answers 200, but it is a degraded page: ISR never stores it (a revalidation keeps the
 * good page it has) and a prerender fails that path, as the 500 did before
 * boundaries worked on the server. The same goes for a stream that left a
 * failing component out, or a `<Suspense>` boundary on its fallback because it
 * failed or timed out. No-op outside a request (false).
 */
export function _requestShowedFallback(): boolean {
  return getImpl()?.showedFallback() === true
}

/**
 * The status the active request's page answers with because of a boundary
 * that showed its fallback, or `undefined` (the status stays): 500 when a
 * route's `errorComponent` stands in for the page, 404 when a
 * `NotFoundBoundary` caught a component's `notFound()`, the higher of the two
 * when both did. A boundary inside a part an enclosing boundary dropped does
 * not count. Any other boundary leaves the status alone (a small failed part of
 * a working page answers 200).
 */
export function _requestFallbackStatus(): number | undefined {
  return getImpl()?.fallbackStatus()
}

/**
 * Hear each error an `<ErrorBoundary>` catches while the active request
 * renders, once, with the error thrown (the handler's `onError`). The first
 * listener of a request wins (zero's handler and the `createHandler` inside it
 * share one `onError`). No-op outside a request.
 */
export function _onRequestCaughtError(listener: (err: unknown) => void): void {
  getImpl()?.onCaughtError(listener)
}

/**
 * Whether a boundary caught `err` during the active request and reported it
 * (a fallback that rethrew it failed the render): the handler then does not
 * report it a second time.
 */
export function _requestReportedError(err: unknown): boolean {
  return getImpl()?.reportedError(err) === true
}

const REPORTED: unique symbol = Symbol.for('pyreon.reportedErrors') as never

/**
 * Note an error that is in the log or that `onError` has heard. One error can
 * fail several promises, and one of them may be a promise that nothing waits
 * for (`p.finally(…)` beside `await p`): the servers that `@pyreon/zero` writes
 * do not report that one again. Asked after the request too, so the set is on
 * `globalThis`; it holds nothing (weak).
 */
export function _noteReported(err: unknown): void {
  if (Object(err) !== err) return
  const set = ((globalThis as { [REPORTED]?: WeakSet<object> })[REPORTED] ??= new WeakSet())
  set.add(err as object)
}

/**
 * The first error a boundary caught during the active request, boxed because
 * any value can be thrown. A `notFound()` or `redirect()` a boundary took is
 * the app's answer and not an error, so a page that shows a fallback for one
 * has none here. This is what tells the two apart: the status cannot, because
 * a page can answer 404 and hold a crashed part as well.
 */
export function _requestCaughtError(): { error: unknown } | undefined {
  return getImpl()?.caughtError()
}

/**
 * The incoming `Request` of the active server request, or `undefined` outside
 * one (a browser, a script, an SSG build, a bare `renderToString` with no
 * request). A handler frame knows the `Request` it serves; a render frame
 * inherits it from the frame it opens in, or takes it from
 * `runWithRequestContext(fn, { request })`.
 *
 * Read during a page render, it marks the request per-visitor
 * ({@link _markPerVisitor}): whatever the render reads from the request
 * (cookies, `Authorization`, any header) can vary by visitor, so the response
 * grants no shared-cache permission and ISR neither stores nor serves it.
 * Middleware, API routes and actions (a handler frame) answer their own
 * request and are not marked by reading it.
 *
 * `@pyreon/server` exports it as `currentRequest`; client-safe packages that
 * cannot import this module (`@pyreon/storage`) read it through
 * `globalThis.__PYREON_CURRENT_REQUEST__`, which the renderer publishes.
 */
export function _currentRequest(): Request | undefined {
  return getImpl()?.currentRequest()
}

/**
 * Load a module OUTSIDE the active request: `load()` (a dynamic `import()`)
 * runs with no request frame active, so whatever the module does while it
 * first evaluates (a top-level `registerErrorHandler`, `setSSRColorModeDefault`,
 * any startup registration) belongs to the process, not to the request that
 * happened to load it. On Node a module first imported during a request
 * evaluates inside that request's async context, so without this a lazily
 * loaded route module's startup code was tied to the first request that
 * reached it. The caller's own `await` resumes in its request as before.
 *
 * Every framework point that first loads app modules while serving calls it:
 * the router's lazy route components, server islands, OG images, server
 * actions, zero's route warm-up. Client-safe packages reach it through
 * `globalThis.__PYREON_LOAD_OUTSIDE_REQUEST__`.
 */
export function _loadOutsideRequest<T>(load: () => Promise<T>): Promise<T> {
  const impl = getImpl()

  return impl === undefined ? load() : impl.outside(load)
}

/**
 * Response header saying a response was kept out of shared caches because its
 * request is per-visitor. Its value says why: `locals` (the mark's wire form:
 * the request's page received visitor data or is behind a route guard) or
 * `locale` (zero's locale negotiation chose the answer from the visitor's
 * cookie and `Accept-Language`). Informational only: nothing decides from it
 * (ISR asks the mark).
 */
export const PER_VISITOR_HEADER = 'x-pyreon-per-visitor'

/**
 * Headers that grant a SHARED cache (a CDN, a reverse proxy) permission to
 * store a response, besides `Cache-Control`: the targeted fields of RFC 9213
 * (`CDN-Cache-Control` and every vendor's `*-CDN-Cache-Control`) and any other
 * vendor `*-Cache-Control` (`Akamai-Cache-Control`), Fastly's and Akamai's
 * `Surrogate-Control` / `Edge-Control`, and nginx's `X-Accel-Expires`. Each
 * overrides `Cache-Control` at the cache it targets. `name` lower-cased.
 */
export function _isSharedCacheHeader(name: string): boolean {
  return (
    (name !== 'cache-control' && name.endsWith('cache-control')) ||
    name === 'surrogate-control' ||
    name === 'edge-control' ||
    name === 'x-accel-expires'
  )
}

/** `value` without the directives that let a shared cache store it, `private` first; `private, no-cache` when there is none. */
export function _privateCacheControl(value: string | null): string {
  if (value === null) return 'private, no-cache'
  const kept = value
    .split(',')
    .map((t) => t.trim())
    .filter((t) => {
      const name = t.split('=')[0]!.trim().toLowerCase()

      return t !== '' && name !== 'public' && name !== 's-maxage' && name !== 'proxy-revalidate' && name !== 'private'
    })

  return ['private', ...kept].join(', ')
}

/**
 * Make `headers` grant no shared cache permission in ANY header:
 * `Cache-Control` loses `public` / `s-maxage` / `proxy-revalidate` and gets
 * `private` (set to `private, no-cache` when absent, so neither a CDN that caches
 * responses without `Cache-Control` by default nor an `Expires` lets it be
 * shared), every targeted CDN header is removed, and {@link PER_VISITOR_HEADER}
 * is set to `reason` (`null`: not set, the response is not per-visitor).
 *
 * `noStore`: `Cache-Control` is `no-store` instead, whatever it said: no cache
 * keeps it at all (a page an `<ErrorBoundary>` rendered its fallback in,
 * #5185). Throws when `headers` is immutable.
 */
export function _privateHeaders(headers: Headers, reason: 'locals' | 'locale' | null = 'locals', noStore = false): void {
  headers.set('cache-control', noStore ? 'no-store' : _privateCacheControl(headers.get('cache-control')))
  const targeted: string[] = []
  headers.forEach((_v, name) => {
    if (_isSharedCacheHeader(name.toLowerCase())) targeted.push(name)
  })
  for (const name of targeted) headers.delete(name)
  if (reason !== null) headers.set(PER_VISITOR_HEADER, reason)
}

/**
 * `response` with {@link _privateHeaders} applied: the same object when its
 * headers are mutable, else a copy (a `Response.redirect`, a proxied `fetch`).
 * Its body is never read.
 */
export function _privateResponse(response: Response, reason: 'locals' | 'locale' | null = 'locals', noStore = false): Response {
  try {
    _privateHeaders(response.headers, reason, noStore)
    return response
  } catch {
    const headers = new Headers(response.headers)
    _privateHeaders(headers, reason, noStore)
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  }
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

/** Dev: the missing-Content-Type warning of {@link _holdResponseBody} is said once per process. */
let _warnedUntyped = false

/**
 * Keep the ACTIVE handler scope open while `response`'s body is being sent, so
 * a stream an API route or middleware returns keeps running in its request
 * (its effects live, its stores and query cache readable) until the body ends,
 * errors or is cancelled (a client disconnect), `request.signal` aborts, or the
 * held stream is dropped unread. The body is pulled inside the scope.
 *
 * Without it, the handler scope ends when the handler returns, and an effect
 * created later in the body is disposed at once (dev warns).
 * `holdUntilBodyEnds` (`@pyreon/server`) is the public form; a
 * `text/event-stream` answer is held automatically.
 *
 * Returns `response` as is outside a handler scope, for a HEAD request or a
 * response with no body. Reads only the headers of `request`, and of
 * `response` its headers (copied FIRST) and then its `.body`: on Bun, reading
 * `.body` first drops the type a `Blob` body carries. A string or
 * `ArrayBuffer` body's implicit type is never in Bun's `headers` (Bun adds it
 * when it sends the original), so a held one needs an explicit `Content-Type`
 * (dev warns when it has none).
 */
export function _holdResponseBody(response: Response, request: object): Response {
  const impl = getImpl()
  // Already held (a gate's answer passing through a second entry): once is enough.
  if (impl === undefined || (request as { method?: string }).method === 'HEAD' || _heldResponses.has(response)) return response
  const headers = new Headers(response.headers)
  const body = response.body
  if (body === null) return response
  const scope = impl.holdActive()
  if (scope === undefined) return response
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
  const stream = new ReadableStream<Uint8Array>(
    {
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
    },
    { highWaterMark: 0 },
  )
  if (signal?.aborted === true) release()
  else {
    signal?.addEventListener('abort', release, { once: true })
    // The STREAM, not the response: a server reading the body holds the
    // stream (through its reader) even after it dropped the response object.
    _unreadBodies?.register(stream, release, release)
  }

  if (process.env.NODE_ENV !== 'production' && !_warnedUntyped && !headers.has('content-type')) {
    _warnedUntyped = true
    console.warn(
      '[Pyreon] holdUntilBodyEnds: the held response has no Content-Type header. Set one explicitly: the body is ' +
        're-wrapped to keep its request open, and Bun adds the implicit type of a string or ArrayBuffer body only ' +
        'when it sends the original response.',
    )
  }
  const out = new Response(stream, { status: response.status, statusText: response.statusText, headers })
  _heldResponses.add(out)

  return out
}

/**
 * {@link _holdResponseBody} for a middleware's or API route's answer, applied
 * by the server entries: only a `text/event-stream` body is held automatically
 * (decided from its headers alone). Every other response is returned AS IS
 * (the same object) and its body is never touched: reading `.body` of a
 * string, `Blob`, `ArrayBuffer`, `FormData` or `Bun.file` response makes Bun
 * drop its implicit `Content-Type`, its `Content-Length` and its sendfile /
 * `Range` path. A HEAD answer is not touched at all (reading its headers makes
 * Bun add the GET's Content-Type).
 */
export function _holdEventStream(response: Response, request: object): Response {
  if ((request as { method?: string }).method === 'HEAD' || !isEventStream(response)) return response

  return _holdResponseBody(response, request)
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
 * `to` takes over `from`'s hold: a copy of a held response built on its body
 * (a header added by `@pyreon/server`'s `_copyResponse`) is the one the request
 * answers with, so replacing THAT copy is what must end the hold. `from` is no
 * longer held, so replacing it with its copy never cancels the shared body.
 */
export function _carryHeldBody(from: Response, to: Response): void {
  if (_heldResponses.delete(from)) _heldResponses.add(to)
}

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

/**
 * A runner for background work a request triggers (an ISR revalidation), so
 * that work never inherits the triggering visitor's context. Take it once at
 * server start.
 *
 * With `AsyncLocalStorage.snapshot()` (Node 18.16+, Bun, Deno, workerd), the
 * function runs in the async context of THIS call: every AsyncLocalStorage
 * store (a request scope, a tracing span, a foreign per-request store) is
 * what it was here. A runtime without it gets the fallback, which guarantees
 * less: the function runs outside every Pyreon request (no handler or render
 * frame, no styler bag), so nothing of the visitor's request scope reaches
 * it, but other AsyncLocalStorage stores (a tracing span) are the caller's.
 */
export function _detachedRunner(): <T>(fn: () => T) => T {
  const snapshot = (AsyncLocalStorage as { snapshot?: () => <T>(fn: () => T) => T }).snapshot
  if (typeof snapshot === 'function') return snapshot.call(AsyncLocalStorage)

  return (fn) => {
    const impl = getImpl()
    /* v8 ignore next -- the renderer installs `impl` when it loads; every caller loads it */
    if (impl === undefined) return fn()

    return impl.outside(fn)
  }
}
