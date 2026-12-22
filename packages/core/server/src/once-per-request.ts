import type { Middleware, MiddlewareContext, RequestLocals } from './middleware'

/** Marks an {@link oncePerRequest} middleware: its reading the URL does not make the ones after it run again. */
export const ONCE_PER_REQUEST: unique symbol = Symbol.for('pyreon.server.oncePerRequest') as never

/** What `after` has that `before` has not, or has with another value. */
function changes(before: RequestLocals, after: RequestLocals): RequestLocals {
  const changed = { ...after }
  for (const key of Reflect.ownKeys(changed) as string[]) {
    if (Object.hasOwn(before, key) && before[key] === changed[key]) delete changed[key]
  }

  return changed
}

/**
 * `middleware`, run once for a request that has more than one URL.
 *
 * Middleware that reads `ctx.url` or `ctx.path` runs for each URL a request
 * stands for: a page's param may have an escape (`/verify/YWJj%3D%3D` is
 * `/verify/YWJj==`), a proxy may have removed the app's `base`, a server
 * action acts for the page that declares it. Wrap middleware that must not
 * start over: one that uses up a one-time token, counts, or rotates a cookie.
 *
 * It runs for the first of those URLs, and what it put in `ctx.locals` is
 * there for all of them. So do not wrap a rule that admits or refuses by path:
 * that one has to see every URL.
 *
 * @example
 * // src/routes/verify/[token].tsx: a link that works once
 * export const middleware = oncePerRequest(async (ctx) => {
 *   const token = decodeURIComponent(ctx.url.pathname.split('/').pop() ?? '')
 *   if (!(await redeem(token))) return new Response('This link was already used', { status: 410 })
 * })
 */
export function oncePerRequest(middleware: Middleware): Middleware {
  /** What it wrote to `ctx.locals`, which start over for each URL. */
  const written = new WeakMap<MiddlewareContext, RequestLocals>()
  const once: Middleware = (ctx) => {
    const own = written.get(ctx)
    if (own !== undefined) {
      Object.assign(ctx.locals, own)

      return undefined
    }
    written.set(ctx, {})
    const before = { ...ctx.locals }
    const note = <T>(answer: T): T => {
      written.set(ctx, changes(before, ctx.locals))

      return answer
    }
    const answer = middleware(ctx)

    return answer instanceof Promise ? answer.then(note) : note(answer)
  }

  // A message about its answer names the app's own function.
  Object.defineProperty(once, 'name', { value: middleware.name })

  return Object.assign(once, { [ONCE_PER_REQUEST]: true })
}
