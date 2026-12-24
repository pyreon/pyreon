import { _currentRequest } from '@pyreon/runtime-server/internal'

/**
 * The incoming `Request` of the server request this code runs in, or
 * `undefined` outside one (the browser, a script, an SSG build, a bare
 * `renderToString` with no request).
 *
 * Request-scoped: it reads the active request's async context, never a module
 * slot, so concurrent requests each see their own. Defined in middleware, API
 * routes, server actions, loaders and the page render under `createHandler`
 * and `@pyreon/zero`; a custom server passes the request to
 * `runWithRequestContext(fn, { request })` (or `renderPage`'s `request`).
 *
 * Read during a page render, it makes the response per-visitor: it grants no
 * shared-cache permission, and ISR neither stores nor serves it, because a
 * page built from what the visitor sent (cookies, headers) is that visitor's.
 * `useCookie` reads cookies through it on the server.
 *
 * Server-only: import it from `@pyreon/server` in a file the browser does not
 * load. A component reads a cookie with `useCookie`, and what middleware put
 * into `ctx.locals` with `useRequestLocals()` from `@pyreon/server/client`.
 *
 * @example
 * import { currentRequest } from '@pyreon/server'
 *
 * // For middleware, API routes and actions.
 * export const language = () => currentRequest()?.headers.get('accept-language') ?? 'en'
 */
export function currentRequest(): Request | undefined {
  return _currentRequest()
}
