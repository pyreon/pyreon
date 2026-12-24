/**
 * `@pyreon/http/server` — per-request isolation for SSR.
 *
 * This is the ONLY entry that imports `node:async_hooks`. It must stay a
 * separate subpath: a top-level `node:*` import in the client-safe entry
 * pulls a Node-only module into every browser bundle, which is the exact
 * failure `scripts/check-client-bundle-node-imports.ts` gates against and
 * that PR #1125 shipped once already.
 *
 * Wire it once, at the top of your request handler:
 *
 * ```ts
 * import { runWithRequest } from '@pyreon/http/server'
 *
 * const handler = (request: Request) => runWithRequest(request, () => render(request))
 * ```
 *
 * After that, a relative `api.get('/api/users')` resolves against the
 * inbound origin instead of rejecting, and `forwardHeaders()` can copy
 * cookies through — each concurrent request seeing only its own.
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import { _setRequestSource, type AmbientRequest } from './request-context'

// The store is published for `@pyreon/runtime-server`: an effect or a listener of
// one request runs with this request too, whoever writes (see its
// `request-callbacks.ts`). A copy that finds a store uses it. The renderer keeps
// this name for its own server too (`_keepServerGlobal`), but it cannot tell whose
// store came first when this module loads late, and whose request a listener runs
// with must not depend on the order of imports.
const host = globalThis as { __PYREON_HTTP_REQUESTS__?: AsyncLocalStorage<AmbientRequest> }
const als = (host.__PYREON_HTTP_REQUESTS__ ??= new AsyncLocalStorage<AmbientRequest>())

// Registered at module load. Import order does not matter: the client-safe
// half holds `null` until this runs, and every consumer treats `null` as
// "no ambient request", which is the correct browser behaviour anyway.
_setRequestSource(requestInScope)

/**
 * Run `fn` with `request` as the ambient request.
 *
 * Accepts anything with `url` and `headers` — a WHATWG `Request`, a
 * `MiddlewareContext`'s `req`, or a hand-built object in a test.
 *
 * Nesting is safe: an inner call shadows the outer for its own subtree only.
 */
export function runWithRequest<T>(
  request: AmbientRequest,
  fn: () => T,
): T {
  return als.run({ url: request.url, headers: request.headers }, fn)
}

/** The request in scope, or `undefined` outside `runWithRequest`: what `getAmbientRequest()` of `@pyreon/http` reads. */
function requestInScope(): AmbientRequest | undefined {
  // Published by `@pyreon/runtime-server`, asked on every read because it may
  // load later. It notes the read, so a module-level `computed` over it has one
  // value per request.
  const own: unknown = (globalThis as { __PYREON_OWN_REQUEST_SOURCE__?: unknown }).__PYREON_OWN_REQUEST_SOURCE__
  const read = (): AmbientRequest | undefined => als.getStore()

  return typeof own === 'function' ? (own as (fn: typeof read) => typeof read)(read)() : read()
}

export type { AmbientRequest }
