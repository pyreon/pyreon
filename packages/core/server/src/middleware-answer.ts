/**
 * What the value a middleware returned means, for every place that runs one
 * (`createHandler`, zero's request pipeline and route middleware, `compose`,
 * API routes, the dev server). Server only.
 *
 * - A `Response` answers the request; nothing (`undefined`, or `null` as in
 *   `isAdminPath(ctx) ? new Response(…) : null`) continues.
 * - A `Response` of another class (undici's, node-fetch's) can only be meant as
 *   an answer, and serving the page would be the opposite of what it says. The
 *   request is refused: the reader throws, and whoever runs the middleware
 *   answers 500, as for any that throws.
 * - `false`, a string and an object with its own `redirect` continue, although
 *   they may be meant as an answer too. They are just as often the value of an
 *   expression: `(ctx) => isAdminPath(ctx) && new Response(…)` is `false` for
 *   every other path, `(ctx) => (ctx.locals.login = { user, redirect })` an
 *   object. Logged in production as well, because from 0.60 on they refuse.
 * - Any other value (`(ctx) => (ctx.locals.user = await load())`) continues,
 *   with a development warning.
 *
 * A value is logged once per middleware and type. Messages name the middleware
 * and the TYPE of the value, never its content (it can be a session or a token)
 * and never the request's path.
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
 * The types already logged for a middleware, by IDENTITY: two functions with one
 * name are two middleware. Weak: gone with the function. A function built anew
 * for every request (`(ctx) => compose((c) => …)(ctx)`) is a new one each time,
 * so {@link MAX_LINES} ends that.
 */
const logged = new WeakMap<object, Set<string>>()

/** Lines this module logs in one process; the last one says that it is the last. */
const MAX_LINES = 20
let lines = 0

/** Whether `value` is of a class called `name`, also another package's: `instanceof` knows only the global one. */
const isA = (name: string, value: unknown): boolean => Object.prototype.toString.call(value) === `[object ${name}]`

/** Whether `value` says where to redirect. Own: every `Request` inherits a `redirect`. */
function hasRedirect(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, 'redirect')) return false
  const { redirect } = value as { redirect: unknown }

  return typeof redirect === 'string' || isA('URL', redirect)
}

function typeOf(value: unknown): string {
  if (value === false) return 'false'
  if (Array.isArray(value)) return 'an array'
  if (hasRedirect(value)) return 'an object with a `redirect`'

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
 * `undefined` to continue. Throws for a `Response` of another class. `name`
 * gives what messages call the function (default: its own name); called only for
 * a message.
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
  if (isA('Response', value)) {
    throw Object.assign(
      new Error(
        `[Pyreon] ${name()} returned a Response that is not the global one, so the request was refused with a 500. ` +
          `Return the global Response, not the class a package such as undici or node-fetch exports. ${SEE}`,
      ),
      { [REFUSED]: true },
    )
  }
  const where = typeof value === 'string' || hasRedirect(value)
  const refusedSoon = where || value === false
  if (refusedSoon || process.env.NODE_ENV !== 'production') {
    logOnce(middleware, typeOf(value), (type) =>
      `[Pyreon] ${name()} returned ${type}, which is not an answer, so the request continued. ` +
      (refusedSoon ? 'From 0.60 on, this refuses the request. ' : '') +
      TO_CONTINUE +
      (where ? TO_REDIRECT : '') +
      TO_REFUSE +
      SEE,
    )
  }

  return undefined
}

function logOnce(middleware: object, type: string, message: (type: string) => string): void {
  if (lines >= MAX_LINES) return
  const types = logged.get(middleware) ?? new Set()
  if (types.has(type)) return
  logged.set(middleware, types.add(type))
  lines++
  // oxlint-disable-next-line no-console
  console.warn(message(type) + (lines === MAX_LINES ? ' This process logs no further lines about what a middleware returned.' : ''))
}

/** Start counting the logged lines again. For tests. @internal */
export function _resetMiddlewareAnswerLog(): void {
  lines = 0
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
