/**
 * What the value a middleware returned means, for every place that runs one
 * (`createHandler`, zero's request pipeline and route middleware, `compose`,
 * API routes, the dev server). Server only.
 *
 * - A `Response` answers the request; nothing (`undefined`, or `null` as in
 *   `isAdminPath(ctx) ? new Response(…) : null`) continues.
 * - Any other value refuses the request: the reader throws, and whoever runs
 *   the middleware answers 500, as for any that throws. `false`, `'/login'`,
 *   `{ status: 403 }` or a `Response` of undici's class can be meant as an
 *   answer, and serving the page would be the opposite of what it says. The
 *   value of an expression, as in `(ctx) => (ctx.locals.user = await load())`,
 *   looks the same, so it refuses too.
 *
 * A message is logged once for each middleware the app registered. It names the
 * function that returned the value and the TYPE of the value, never its content
 * (it can be a session or a token) and never the request's path.
 */

const REFUSED = Symbol.for('pyreon.server.refusedAnswer')
const REFUSALS = Symbol.for('pyreon.server.refusedAnswers')

/** What {@link _readMiddlewareAnswer} throws, with the middleware the log counts it for. */
type RefusedAnswer = Error & { [REFUSED]: object }

const NOT_GLOBAL = 'a Response that is not the global one'

const ANSWERS =
  'Return a Response to answer the request (Response.json(data) for data), and nothing to continue: ' +
  'write `(ctx) => { if (isAdminPath(ctx)) return new Response(…) }` for `(ctx) => isAdminPath(ctx) && new Response(…)`, ' +
  'and `(ctx) => { ctx.locals.lang = … }` for `(ctx) => (ctx.locals.lang = …)`. ' +
  "To redirect, return new Response(null, { status: 302, headers: { Location: '/login' } }) (with your `base` in front, if you set one). " +
  "To refuse the request, return new Response('Forbidden', { status: 403 }). "

const SEE = 'See https://pyreon.dev/docs/server#what-a-middleware-returns'

/**
 * The messages already logged for a middleware, by IDENTITY: two functions with
 * one name are two middleware. Weak: gone with the function.
 */
const logged = new WeakMap<object, Set<string>>()

/** Lines this module logs in one process; the last one says that it is the last. */
const MAX_LINES = 20
let lines = 0

/** Whether `value` is of a class called `name`, also another package's: `instanceof` knows only the global one. */
const isA = (name: string, value: unknown): boolean => Object.prototype.toString.call(value) === `[object ${name}]`

function typeOf(value: unknown): string {
  if (isA('Response', value)) return NOT_GLOBAL
  if (value instanceof Error) return 'an Error'
  if (Array.isArray(value)) return 'an array'
  if (typeof value === 'boolean') return String(value)

  return typeof value === 'object' ? 'an object' : `a ${typeof value}`
}

/**
 * How a message names a middleware: by its function name, plus where it is
 * registered when the caller knows (`of "/admin"`: a pattern, not a request).
 * Without the `$1` a bundler puts behind a name that two files declare, as
 * every route file does with `middleware`.
 *
 * @internal
 */
export function _middlewareName(middleware: { name: string }, where = ''): string {
  const name = middleware.name.replace(/(?<=.)\$\d+$/, '')

  return (name ? `Middleware "${name}"` : 'An anonymous middleware') + (where && ` ${where}`)
}

/**
 * The answer in `value`, what a middleware returned: its `Response`, or
 * `undefined` to continue. Throws for any other value. `name` gives what the
 * message calls the function (default: its own name).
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
  const type = typeOf(value)
  const problem =
    type === NOT_GLOBAL
      ? `${type}, so the request was refused with a 500. Return the global Response, not the class a package such as undici or node-fetch exports. `
      : `${type}, which is not an answer, so the request was refused with a 500. ${ANSWERS}`
  throw Object.assign(new Error(`[Pyreon] ${name()} returned ${problem}${SEE}`), { [REFUSED]: middleware })
}

/**
 * `err` came out of `middleware`, which the app registered: a function inside
 * it (`compose(…)`) returned the value. The log counts it for `middleware`,
 * because the one inside can be new for every request, and the message says
 * `where` that is registered.
 *
 * @internal
 */
export function _refusedInside(err: RefusedAnswer, middleware: object, where?: string): RefusedAnswer {
  err[REFUSED] = middleware
  if (where && !err.message.includes(where)) err.message = err.message.replace(' returned ', () => ` ${where} returned `)

  return err
}

/** Log the message of what {@link _readMiddlewareAnswer} threw, unless the log has it. @internal */
export function _logRefusedAnswer(err: RefusedAnswer): void {
  logOnce(err[REFUSED], err.message)
}

/**
 * For an option that answers in the place of a default (`onLimit`): log that it
 * returned `value`, no `Response`, so `instead` happened.
 *
 * @internal
 */
export function _logNoResponse(value: unknown, option: object, name: string, instead: string): void {
  logOnce(option, `[Pyreon] ${name} returned ${typeOf(value)}, so ${instead}. Return the global Response. ${SEE}`)
}

function logOnce(middleware: object, message: string): void {
  if (lines >= MAX_LINES) return
  const messages = logged.get(middleware) ?? new Set()
  if (messages.has(message)) return
  logged.set(middleware, messages.add(message))
  lines++
  // oxlint-disable-next-line no-console
  console.error(message + (lines === MAX_LINES ? ' This process logs no further lines about what a middleware returned.' : ''))
}

/** Start counting the logged lines again. For tests. @internal */
export function _resetMiddlewareAnswerLog(): void {
  lines = 0
}

/** Whether `err` is what {@link _readMiddlewareAnswer} throws (also from a bundled copy). @internal */
export function _isRefusedAnswer(err: unknown): err is RefusedAnswer {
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
