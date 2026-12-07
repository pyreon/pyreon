import type { MiddlewareContext } from '@pyreon/server'

// ─── response-hooks.ts ──────────────────────────────────────────────────────
//
// Internal: lets a middleware act on the FINAL response of its request.
//
// `Middleware` runs before the render and can only set headers or answer
// early; it never sees the response. A middleware whose job is a property of
// the response (compression) used to record its decision in `ctx.locals` and
// rely on "someone downstream" to apply it — nobody did, so
// `compressionMiddleware` compressed nothing (#4992). The rule now: a
// middleware that must transform the response registers a hook here, and
// `createServer` (the one place that holds the request's final response,
// after ISR, `og:image` injection and every per-mode handler) runs the hooks
// for that request before returning.
//
// Keyed by the `Request` object: `createServer`, the ISR gate in front of the
// cache and every `createHandler` it composes see the SAME request, so a hook
// registered by any middleware of the chain reaches the outermost handler.
// A request the framework builds for itself (background ISR revalidation, a
// form action's re-render GET) gets its own entry, never applied to a client
// response, and collected with the request: a `WeakMap` holds nothing past
// the request's lifetime. The map is registry-keyed on `globalThis` so two
// bundled copies of this module (a middleware import and the server entry)
// share it, as `RequestLocalsCtx` does in `@pyreon/server`.

/**
 * Transform a request's final response (return it unchanged to pass). `error`
 * is the error the server caught while answering this request (a throwing
 * middleware, API route, action or render, answered with a 500), if any.
 */
export type ResponseHook = (
  response: Response,
  request: Request,
  error?: unknown,
) => Response | Promise<Response>

const REGISTRY = Symbol.for('pyreon.zero.responseHooks')
const ERRORS = Symbol.for('pyreon.zero.responseErrors')

/** Errors caught while answering a request, for its hooks. Collected with the request. */
function errorMap(): WeakMap<Request, unknown> {
  const g = globalThis as unknown as Record<symbol, WeakMap<Request, unknown> | undefined>
  let map = g[ERRORS]
  if (!map) {
    map = new WeakMap()
    g[ERRORS] = map
  }

  return map
}

/**
 * Record the error the server caught while answering `req` (the first one
 * wins), so the request's response hooks receive it. Only for a request that
 * has hooks: nothing is kept otherwise.
 */
export function recordResponseError(req: Request, error: unknown): void {
  if (!hookMap().has(req)) return
  const errors = errorMap()
  if (!errors.has(req)) errors.set(req, error)
}

function hookMap(): WeakMap<Request, ResponseHook[]> {
  const g = globalThis as unknown as Record<symbol, WeakMap<Request, ResponseHook[]> | undefined>
  let map = g[REGISTRY]
  if (!map) {
    map = new WeakMap()
    g[REGISTRY] = map
  }

  return map
}

/**
 * Register `hook` to run on the final response of `ctx.req`. Hooks run in
 * registration order (middleware order), each receiving the previous one's
 * result.
 */
export function onResponse(ctx: MiddlewareContext, hook: ResponseHook): void {
  const map = hookMap()
  const list = map.get(ctx.req)
  if (list) list.push(hook)
  else map.set(ctx.req, [hook])
}

/**
 * Run (and forget) the hooks registered for `req`.
 *
 * Contract for a hook: it may give up (throw) only BEFORE it touches the
 * response body. Once it has read or locked the body, the original response
 * is no longer sendable, so the hook must return a response built on a
 * replay of what it read (carrying a source error as a STREAM error, as
 * `compression.ts` does). Enforced here: a hook that throws is skipped only
 * while the response it was given is still unread; if the body is locked or
 * used, the request gets a 500 rather than a body no transport can read (the
 * node runner used to crash on exactly that: "ReadableStream is locked").
 */
export async function applyResponseHooks(req: Request, response: Response): Promise<Response> {
  const map = hookMap()
  const list = map.get(req)
  if (!list) return response
  map.delete(req)
  const errors = errorMap()
  const error = errors.get(req)
  errors.delete(req)
  let out = response
  for (const hook of list) {
    try {
      out = await hook(out, req, error)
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

  return out
}
