/**
 * What the value a middleware returned means, for every place that runs one
 * (`createHandler`, zero's request pipeline and route middleware, `compose`,
 * API routes, the dev server). Server only.
 *
 * - A `Response` answers the request; nothing (`undefined`, or `null` as in
 *   `isAdminPath(ctx) ? new Response(…) : null`) continues.
 * - An object with its own `redirect` (a string or a `URL`: what the ROUTER's
 *   middleware returns) and a `Response` of another class (undici's,
 *   node-fetch's) can only be meant as an answer, and serving the page would be
 *   the opposite of what they say. The request is refused: the reader throws,
 *   and whoever runs the middleware answers 500, as for any that throws.
 * - `false` and a string continue, although they may be meant as an answer too:
 *   `(ctx) => isAdminPath(ctx) && new Response(…)` returns `false` for every
 *   other path. Logged once per middleware, in production as well, because
 *   from 0.60 on they refuse.
 * - Any other value (`(ctx) => (ctx.locals.user = await load())`) continues,
 *   with one development warning per middleware.
 *
 * Messages name the middleware and the TYPE of the value, never its content
 * (it can be a session or a token) and never the request's path.
 */

const REFUSED = Symbol.for('pyreon.server.refusedAnswer')
const REFUSALS = Symbol.for('pyreon.server.refusedAnswers')

const TO_REDIRECT = "To redirect, return Response.redirect(new URL('/login', ctx.url), 302). "
const TO_REFUSE = "To refuse the request, return new Response('Forbidden', { status: 403 }). "
const TO_CONTINUE =
  'Return a Response to answer the request, and nothing to continue: ' +
  'write `(ctx) => { if (isAdminPath(ctx)) return new Response(…) }` for `(ctx) => isAdminPath(ctx) && new Response(…)`, ' +
  'and `(ctx) => { ctx.locals.lang = … }` for `(ctx) => (ctx.locals.lang = …)`. '
const SEE = 'See https://pyreon.dev/docs/server#what-a-middleware-returns'

/**
 * Middleware whose returned value was already logged, by IDENTITY: two functions
 * with one name are two middleware. A function built anew for every request
 * (`(ctx) => compose((c) => …)(ctx)`) is therefore a new one each time, and is
 * logged each time. Weak: gone with the function.
 */
const logged = new WeakSet<object>()

function typeOf(value: unknown): string {
  if (value === false) return 'false'
  if (Array.isArray(value)) return 'an array'

  return typeof value === 'object' ? 'an object' : `a ${typeof value}`
}

/** Whether `value` is of a class called `name`, also another package's: `instanceof` knows only the global one. */
const isA = (name: string, value: unknown): boolean => Object.prototype.toString.call(value) === `[object ${name}]`

/** What is wrong with a value that can only be meant as an answer, and what to return for it. */
function refusal(value: unknown): [what: string, fix: string] | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  if (isA('Response', value)) {
    return ['a Response that is not the global one', 'Return the global Response, not the class a package such as undici or node-fetch exports. ']
  }
  // Own: every `Request` inherits a `redirect`.
  const to = Object.hasOwn(value, 'redirect') ? (value as { redirect: unknown }).redirect : undefined

  return typeof to === 'string' || isA('URL', to) ? ['an object with a `redirect`', TO_REDIRECT + TO_REFUSE] : undefined
}

/**
 * How a message names a middleware: by its function name, plus where it is
 * registered when the caller knows (`of "/admin"`: a pattern, not a request).
 *
 * @internal
 */
export function _middlewareName(middleware: { name: string }, where = ''): string {
  return (middleware.name ? `Middleware "${middleware.name}"` : 'An anonymous middleware') + (where && ` ${where}`)
}

/**
 * The answer in `value`, what a middleware returned: its `Response`, or
 * `undefined` to continue. Throws for a value that can only be meant as an
 * answer and is none. `name` gives what messages call the function (default:
 * its own name); called only for a message.
 *
 * @internal
 */
export function _readMiddlewareAnswer(
  value: unknown,
  middleware: { name: string },
  name: () => string = () => _middlewareName(middleware),
): Response | undefined {
  if (value === undefined || value === null) return undefined
  if (value instanceof Response) return value
  const refused = refusal(value)
  if (refused !== undefined) {
    throw Object.assign(
      new Error(
        `[Pyreon] ${name()} returned ${refused[0]}, so the request was refused with a 500. ` +
          `Only a Response answers a request; returning nothing continues. ${refused[1]}${SEE}`,
      ),
      { [REFUSED]: true },
    )
  }
  const text = typeof value === 'string'
  const refusedSoon = text || value === false
  if ((refusedSoon || process.env.NODE_ENV !== 'production') && !logged.has(middleware)) {
    logged.add(middleware)
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] ${name()} returned ${typeOf(value)}, which is not an answer, so the request continued. ` +
        (refusedSoon ? 'From 0.60 on, `false` and a string refuse the request. ' : '') +
        TO_CONTINUE +
        (text ? TO_REDIRECT : '') +
        TO_REFUSE +
        SEE,
    )
  }

  return undefined
}

/** Whether `err` is what {@link _readMiddlewareAnswer} throws (also from a bundled copy). @internal */
export function _isRefusedAnswer(err: unknown): err is Error {
  return err instanceof Error && REFUSED in err
}

/** Requests refused for a middleware's answer, shared by bundled copies. Weak: gone with the request. */
function refusals(): WeakMap<Request, Error> {
  const g = globalThis as unknown as Record<symbol, WeakMap<Request, Error> | undefined>

  return (g[REFUSALS] ??= new WeakMap())
}

/** Record that `req` was refused with `err`, for a caller that only sees its 500 (`prerender`). @internal */
export function _noteRefusedAnswer(req: Request, err: Error): void {
  refusals().set(req, err)
}

/** Why `req` was refused, if it was for a middleware's answer. @internal */
export function _refusedAnswerOf(req: Request): Error | undefined {
  return refusals().get(req)
}
