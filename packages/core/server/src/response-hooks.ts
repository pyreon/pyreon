import { _privateIfPerVisitor, _releaseResponseBody } from '@pyreon/runtime-server/internal'
import type { MiddlewareContext } from './middleware'

// ─── response-hooks.ts ──────────────────────────────────────────────────────
//
// Internal (`@pyreon/server/internal`): lets a middleware act on the FINAL
// response of its request.
//
// `Middleware` runs before the render and can only set headers or answer
// early; it never sees the response. A middleware whose job is a property of
// the response (compression, a request logger) registers a hook here, and the
// OUTERMOST entry that answers the request (the one that claimed it, see
// `withResponseHooks`) runs the hooks on the response it is about to return.
// `createHandler` claims every request it is handed first; `@pyreon/zero`'s
// `createServer` and its dev pipeline claim the request before the handlers
// they compose, so hooks run once, outside the ISR cache and `og:image`
// injection, never inside a nested handler.
//
// Keyed by the `Request` object, in `WeakMap`/`WeakSet`s: nothing is kept past
// the request's lifetime. A request the framework builds for itself (an ISR
// background revalidation, a form action's re-render GET) is claimed when it
// is built and its hooks are never applied to a client response. The maps
// live on `globalThis` under registry symbols so two bundled copies of this
// module (a middleware import and the server entry) share them.

/**
 * What the server caught while answering a request, handed to its hooks.
 * `error`: the request FAILED (a throwing middleware, API route or render,
 * answered with an error status). `reported`: an error code reported through
 * `ctx.reportError` (a failed server action) while the request was still
 * answered normally.
 */
export interface ResponseOutcome {
  error?: unknown
  reported?: unknown
}

/** Transform a request's final response (return it unchanged to pass). */
export type ResponseHook = (
  response: Response,
  request: Request,
  outcome?: ResponseOutcome,
) => Response | Promise<Response>

const HOOKS = Symbol.for('pyreon.responseHooks')
const OUTCOMES = Symbol.for('pyreon.responseOutcomes')
const CLAIMED = Symbol.for('pyreon.responseHooksClaimed')

/** A registry-keyed weak collection on `globalThis`, shared by bundled copies. */
function shared<T extends object>(key: symbol, make: () => T): T {
  const g = globalThis as unknown as Record<symbol, T | undefined>

  return (g[key] ??= make())
}

const hookMap = (): WeakMap<Request, ResponseHook[]> => shared(HOOKS, () => new WeakMap())
const outcomeMap = (): WeakMap<Request, ResponseOutcome> => shared(OUTCOMES, () => new WeakMap())
const claimedSet = (): WeakSet<Request> => shared(CLAIMED, () => new WeakSet())

/**
 * Register `hook` to run on the final response of `ctx.req`. Hooks run in
 * registration order (middleware order), each receiving the previous one's
 * result.
 */
export function onResponse(ctx: Pick<MiddlewareContext, 'req'>, hook: ResponseHook): void {
  const map = hookMap()
  const list = map.get(ctx.req)
  if (list) list.push(hook)
  else map.set(ctx.req, [hook])
}

/**
 * Record an error the server caught while answering `req` (the first of each
 * kind wins) for its hooks: `reported: false` for a failure the server
 * answered with an error status, `true` for one reported through
 * `ctx.reportError`. Kept only for a request that has hooks.
 */
export function recordResponseError(req: Request, error: unknown, reported = false): void {
  if (!hookMap().has(req)) return
  const outcomes = outcomeMap()
  let outcome = outcomes.get(req)
  if (!outcome) {
    outcome = {}
    outcomes.set(req, outcome)
  }
  if (reported) {
    if (!('reported' in outcome)) outcome.reported = error
  } else if (!('error' in outcome)) {
    outcome.error = error
  }
}

/**
 * Claim `req`: the caller becomes the entry that runs its response hooks.
 * Returns `false` when an outer entry already claimed it (the caller then
 * leaves the hooks alone).
 */
export function claimResponseHooks(req: Request): boolean {
  const set = claimedSet()
  if (set.has(req)) return false
  set.add(req)

  return true
}

/**
 * Run (and forget) the hooks registered for `req`.
 *
 * Contract for a hook: it may give up (throw) only BEFORE it touches the
 * response body. Once it has read or locked the body, the original response
 * is no longer sendable, so the hook must return a response built on a
 * replay of what it read (carrying a source error as a STREAM error, as
 * zero's `compression.ts` does). Enforced here: a hook that throws is skipped
 * only while the response it was given is still unread; if the body is locked
 * or used, the request gets a 500 rather than a body no transport can read.
 */
export async function applyResponseHooks(req: Request, response: Response): Promise<Response> {
  const map = hookMap()
  const list = map.get(req)
  if (!list) return response
  map.delete(req)
  const outcomes = outcomeMap()
  const outcome = outcomes.get(req)
  outcomes.delete(req)
  let out = response
  for (const hook of list) {
    try {
      const next = await hook(out, req, outcome)
      // A held server-sent-events body the hook replaced without reading it
      // would keep its request scope open: release it (#5012). A body the
      // hook locked or read (compression piping it) is left to its reader.
      if (next !== out) _releaseResponseBody(out)
      out = next
    } catch (err) {
      if (out.bodyUsed || out.body?.locked === true) {
        // oxlint-disable-next-line no-console
        console.error('[Pyreon] A response hook failed after reading the body; answering 500:', err)

        return new Response('Internal Server Error', {
          status: 500,
          headers: { 'Content-Type': 'text/plain' },
        })
      }
      // oxlint-disable-next-line no-console
      console.error('[Pyreon] A response hook failed; the response is sent untransformed:', err)
    }
  }

  return keepPrivate(out)
}

/**
 * The per-visitor `Cache-Control` downgrade, applied again to the FINAL
 * response (#5031 review): a hook that set `public` on a per-visitor
 * request's response must not undo it. Runs inside the request's scope (every
 * entry calls `applyResponseHooks` there). Immutable headers (a
 * `Response.redirect`) are copied onto a new response only when they change.
 */
function keepPrivate(response: Response): Response {
  try {
    _privateIfPerVisitor(response.headers)

    return response
  } catch {
    const headers = new Headers(response.headers)
    if (!_privateIfPerVisitor(headers)) return response

    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  }
}

/**
 * Wrap a request handler so it runs the response hooks of every request it
 * claims (see `claimResponseHooks`) on the response it returns. A request an
 * outer entry already claimed passes straight through. A handler that rejects
 * still runs the hooks on a stand-in 500 (a logger reports the failure), then
 * the rejection goes on to the caller.
 */
export function withResponseHooks(
  handler: (req: Request) => Promise<Response>,
): (req: Request) => Promise<Response> {
  return async (req) => {
    if (!claimResponseHooks(req)) return handler(req)
    let response: Response
    try {
      response = await handler(req)
    } catch (err) {
      recordResponseError(req, err)
      await applyResponseHooks(req, new Response(null, { status: 500 }))
      throw err
    }

    return applyResponseHooks(req, response)
  }
}
