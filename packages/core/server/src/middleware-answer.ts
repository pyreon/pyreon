/**
 * What the value a middleware returned means, for every place that runs one
 * (`createHandler`, zero's request pipeline and route middleware, `compose`,
 * API routes, the dev server). Server only.
 *
 * - A `Response` answers the request; nothing (`undefined`) continues.
 * - `false`, a string and an object with a `redirect` key read as an answer (a
 *   refusal, a redirect: what the ROUTER's middleware returns), but they are
 *   not one here. Serving the page anyway would be the opposite of what they
 *   say, so the request is refused: the reader throws, and whoever runs the
 *   middleware answers 500, as for any middleware that throws.
 * - Any other value (`(ctx) => (ctx.locals.user = await load())`) continues,
 *   with one development warning per middleware.
 *
 * Messages name the middleware and the TYPE of the value, never its content
 * (an object can hold a session) and never the request's path.
 */

const REFUSED = Symbol.for('pyreon.server.refusedAnswer')
const REFUSALS = Symbol.for('pyreon.server.refusedAnswers')

const HOW_TO_ANSWER =
  "To redirect: return Response.redirect(new URL('/login', ctx.url), 302). " +
  "To refuse: return new Response('Forbidden', { status: 403 }). " +
  'See https://pyreon.dev/docs/server#what-a-middleware-returns'

/** Middleware already warned about in development. Weak: gone with the function. */
const warned = new WeakSet<object>()

function typeOf(value: unknown): string {
  if (value === null || value === false) return String(value)
  if (Array.isArray(value)) return 'an array'

  return typeof value === 'object' ? 'an object' : `a ${typeof value}`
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
 * `undefined` to continue. Throws for a value that reads as an answer and is
 * none. `name` gives what messages call the function (default: its own name);
 * called only for a message.
 *
 * @internal
 */
export function _readMiddlewareAnswer(
  value: unknown,
  middleware: { name: string },
  name: () => string = () => _middlewareName(middleware),
): Response | undefined {
  if (value === undefined) return undefined
  if (value instanceof Response) return value
  const redirect = typeof value === 'object' && value !== null && 'redirect' in value
  if (value === false || typeof value === 'string' || redirect) {
    const type = redirect ? 'an object with a `redirect` key' : typeOf(value)

    throw Object.assign(
      new Error(
        `[Pyreon] ${name()} returned ${type}, so the request was refused with a 500. ` +
          `Only a Response answers a request; returning nothing continues. ${HOW_TO_ANSWER}`,
      ),
      { [REFUSED]: true },
    )
  }
  if (process.env.NODE_ENV !== 'production' && !warned.has(middleware)) {
    warned.add(middleware)
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] ${name()} returned ${typeOf(value)}, which is not an answer, so the request continued. ` +
        'Return a Response to answer the request, or nothing to continue: with braces, ' +
        `(ctx) => { ctx.locals.user = … } returns nothing. ${HOW_TO_ANSWER}`,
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
