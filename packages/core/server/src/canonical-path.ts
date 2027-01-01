/**
 * The ONE canonical form of a request's path, decided before any middleware
 * runs, so middleware and the router read the same path. Server only.
 *
 * The router is lenient about how a path is written: it ignores empty
 * segments (`//about` is `/about`) and percent-decodes the segments that
 * become params (`/docs/%69ntro` gives `slug: 'intro'`). Middleware compares
 * the path as text. So a request is reduced once, at the front of
 * `createHandler` and of zero's request pipeline:
 *
 * - runs of `/` are one `/`;
 * - a percent-encoded unreserved character (RFC 3986 §2.3: a letter, a digit,
 *   `-`, `.`, `_`, `~`) is that character, and any other escape has upper-case
 *   digits (`%C3`). A segment that does not decode is left as it is, as the
 *   router leaves it.
 *
 * `.` / `..` segments and `\` never get here: parsing the request URL has
 * resolved them. A trailing slash is KEPT (middleware that adds or removes it
 * has to see it) and so is letter case (the router matches it exactly).
 *
 * Some spellings of one page are not reduced, because each is a usual way to
 * write it: a path outside the app's `base` (a proxy may have removed it); a
 * character a URL may carry as it is or encoded (`@` as links are typed, `%40`
 * as `encodeURIComponent` writes it); and `%2F` in a catch-all
 * param (the router joins the decoded segments with `/`). Middleware runs for
 * the path as sent and as the router reads it ({@link _otherSpellings},
 * {@link _forEachUrl}).
 */
import type { RouteRecord } from '@pyreon/router'
import { resolveRoute, safeRedirectLocation } from '@pyreon/router'
import { _noteAppMiddleware } from '@pyreon/runtime-server/internal'
import { _canonicalPathname, decodeEscape, decodes, joinPath, segmentsOf } from './canonical-pathname'
import { changeBetween, changeLocals } from './change-locals'
import type { Middleware, MiddlewareContext, RequestLocals } from './middleware'
import { _isRefusedAnswer, _middlewareName, _readMiddlewareAnswer, _refusedInside } from './middleware-answer'
import { ONCE_PER_REQUEST } from './once-per-request'

export { _canonicalPathname }

/** `%XX` of a character URL parsing also accepts as it is: one of `!$&'()*+,:;=@[]^|`. */
const ENCODED_EITHER_WAY = /%(?:2[146-9a-c]|3[abd]|40|5[bde]|7c)/gi
const ENCODED_SLASH = /%2f/gi

function withPathname(url: URL, pathname: string): URL {
  const next = new URL(url.href)
  next.pathname = pathname

  return next
}

/**
 * `url` with its canonical pathname; `url` itself when it already has it.
 *
 * @internal
 */
export function _canonicalUrl(url: URL): URL {
  const pathname = _canonicalPathname(url.pathname)

  return pathname === url.pathname ? url : withPathname(url, pathname)
}

/**
 * The FIRST middleware of a server entry: every later one, the router and the
 * endpoints get the canonical path.
 *
 * A `GET` / `HEAD` of a page under another spelling is answered `308` to the
 * canonical one, so a page has one URL (a loader's `request`, a cache key and
 * the browser's address agree too). The target is always a path on this
 * origin: it starts with exactly one `/`. It is `no-store`, so no cache pins
 * it. Any other method, and an endpoint (`isEndpoint`, given the canonical
 * pathname), is not redirected (not every client follows a redirect or
 * repeats a body): `ctx.url` and `ctx.path` are rewritten and the request goes
 * on; `ctx.req.url` stays what was sent.
 *
 * @internal
 */
export function _canonicalRequest(isEndpoint?: (pathname: string) => boolean): Middleware {
  return (ctx) => {
    const url = _canonicalUrl(ctx.url)
    if (url === ctx.url) return undefined
    const path = url.pathname + url.search
    const { method } = ctx.req
    if ((method === 'GET' || method === 'HEAD') && isEndpoint?.(url.pathname) !== true) {
      return new Response(null, {
        status: 308,
        headers: { Location: safeRedirectLocation(path), 'Cache-Control': 'no-store' },
      })
    }
    ctx.url = url
    ctx.path = path

    return undefined
  }
}

const isUnder = (pathname: string, base: string): boolean =>
  base === '' || pathname === base || pathname.startsWith(`${base}/`)

/**
 * `url` under the app's `base` (without its trailing slash); `url` itself when
 * it already is. Pages and endpoints answer with or without the base.
 *
 * @internal
 */
export function _underBase(url: URL, base: string): URL {
  return isUnder(url.pathname, base) ? url : withPathname(url, base + url.pathname)
}

/**
 * The pattern of the page the router resolves `path` (without the base) to,
 * joined over the matched records (`/users/:id`); `null` when it is no page.
 *
 * @internal
 */
export function _pagePattern(path: string, routes: RouteRecord[]): string | null {
  const { matched, isNotFound } = resolveRoute(path, routes)

  return matched.length === 0 || isNotFound === true ? null : `/${patternOf(matched).join('/')}`
}

function patternOf(matched: readonly RouteRecord[]): string[] {
  let pattern: string[] = []
  // A nested record's path is absolute, or relative to its parent's.
  for (const { path: own } of matched) {
    pattern = own.startsWith('/') ? segmentsOf(own) : [...pattern, ...segmentsOf(own)]
  }

  return pattern
}

/**
 * `path` (without the base) as the router reads it: a character a URL may
 * carry either way as itself, and `%2F` in a catch-all param as `/`. The
 * not-found page of a layout is read with the names of that layout. `path`
 * itself when nothing is shown for it.
 */
function asRouted(path: string, routes: RouteRecord[]): string {
  if (!path.includes('%')) return path
  const { matched } = resolveRoute(path, routes)
  if (matched.length === 0) return path
  const pattern = patternOf(matched)
  // `:slug*`: every segment from its place on belongs to the param.
  const catchAll = pattern.findIndex((s) => s.startsWith(':') && s.endsWith('*'))

  return joinPath(
    segmentsOf(path).flatMap((segment, i) => {
      if (!decodes(segment)) return [segment]
      const own = segment.replace(ENCODED_EITHER_WAY, decodeEscape)

      return catchAll === -1 || i < catchAll ? [own] : segmentsOf(own.replace(ENCODED_SLASH, '/'))
    }),
    path,
  )
}

/**
 * The other URLs under which the router serves the page at `url` (canonical):
 * the same path under `base` when `url` is outside it, and as the router reads
 * it (`%40` as `@`, a catch-all param's `%2F` as `/`).
 * Empty for nearly every request. A rule written for one of them has to hold
 * for all, so an entry runs its middleware for each.
 *
 * @internal
 */
export function _otherSpellings(url: URL, routes: RouteRecord[], base: string): URL[] {
  const { pathname } = url
  const outside = !isUnder(pathname, base)
  if (!outside && !pathname.includes('%')) return []
  const own = outside ? pathname : pathname.slice(base.length) || '/'
  const routed = asRouted(own, routes)
  const others = new Map([base + own, base + routed, ...(outside ? [routed] : [])].map((path) => {
    const other = withPathname(url, path)

    return [other.pathname, other]
  }))
  others.delete(pathname)

  return [...others.values()]
}

/** `ctx.locals` at one point: the object, and what it held. */
interface KeptLocals {
  locals: RequestLocals
  held: PropertyDescriptorMap
  /** Whether the object took new keys. */
  open: boolean
}

const keepLocals = ({ locals }: MiddlewareContext): KeptLocals => ({
  locals,
  held: Object.getOwnPropertyDescriptors(locals),
  open: Object.isExtensible(locals),
})

function restoreLocals(ctx: MiddlewareContext, { locals, held, open }: KeptLocals): void {
  ctx.locals = locals
  changeLocals(ctx, changeBetween(Object.getOwnPropertyDescriptors(locals), held), open && !Object.isExtensible(locals))
}

/**
 * After the last URL: what only the run for the URL as sent wrote to
 * `ctx.locals` (`asSent`) is there too, for the page and the endpoint. No
 * middleware decides by it any more. A key the last run had and removed
 * (`had`) stays removed.
 */
function addMissing(ctx: MiddlewareContext, asSent: PropertyDescriptorMap, had: ReadonlySet<PropertyKey>): void {
  const missing = Reflect.ownKeys(asSent).filter((key) => !had.has(key) && !Object.hasOwn(ctx.locals, key))
  changeLocals(ctx, new Map(missing.map((key) => [key, asSent[key]])))
}

/** A request whose middleware runs for more than one URL ({@link _forEachUrl}). */
interface Passes {
  /** What `ctx.url` and `ctx.path` hold now. */
  url: URL
  path: string
  /** Whether a middleware has read one of them. */
  read: boolean
  /** Whether this is a later URL than the first. */
  again: boolean
  /** Each middleware that ran, and whether that was before any of them read the URL. */
  ran: Map<Middleware, boolean>
  /** `ctx.locals` as the middleware before the first one that read the URL left them. */
  kept: KeptLocals
  /** Every key `ctx.locals` had after some middleware of the run for this URL. */
  had: Set<PropertyKey>
}

const passes = new WeakMap<MiddlewareContext, Passes>()

/**
 * Start another URL. What the middleware that can depend on the URL wrote to
 * `ctx.locals` belongs to the URL it saw: a decision kept there ("this page is
 * public") must not count for the next one.
 */
function startAgain(ctx: MiddlewareContext, pass: Passes): void {
  pass.again = true
  if (pass.read) restoreLocals(ctx, pass.kept)
  pass.had = new Set(Reflect.ownKeys(ctx.locals))
}

/** `ctx.url` for the framework: reading it does not count as middleware reading it. @internal */
export function _shownUrl(ctx: MiddlewareContext): URL {
  return (passes.get(ctx) ?? ctx).url
}

/** Make `ctx.url` / `ctx.path` note that they were read, until the returned function is called. */
function watchUrl(ctx: MiddlewareContext): () => void {
  const pass: Passes = {
    url: ctx.url,
    path: ctx.path,
    read: false,
    again: false,
    ran: new Map(),
    kept: keepLocals(ctx),
    had: new Set(),
  }
  const watch = <K extends 'url' | 'path'>(key: K): void => {
    Object.defineProperty(ctx, key, {
      configurable: true,
      enumerable: true,
      get: () => {
        pass.read = true

        return pass[key]
      },
      set: (value: Passes[K]) => {
        pass[key] = value
      },
    })
  }
  watch('url')
  watch('path')
  passes.set(ctx, pass)

  return () => {
    passes.delete(ctx)
    for (const key of ['url', 'path'] as const) {
      Object.defineProperty(ctx, key, { configurable: true, enumerable: true, writable: true, value: pass[key] })
    }
  }
}

/** Show `ctx` as a request for `url` while `run` runs, then put the request's own URL back. */
async function showing<T>(ctx: MiddlewareContext, url: URL, run: () => Promise<T>): Promise<T> {
  const shown = passes.get(ctx) ?? ctx
  const own = { url: shown.url, path: shown.path }
  shown.url = url
  shown.path = url.pathname + url.search
  try {
    return await run()
  } finally {
    shown.url = own.url
    shown.path = own.path
  }
}

/**
 * Within {@link _forEachUrl}: run the middleware (`run`) for one more URL.
 *
 * @internal
 */
export async function _alsoForUrl<T>(ctx: MiddlewareContext, url: URL, run: () => Promise<T>): Promise<T> {
  const pass = passes.get(ctx)
  if (pass !== undefined) startAgain(ctx, pass)

  return showing(ctx, url, run)
}

/**
 * Run a request's middleware (`run`, through {@link _runMiddleware}) for each
 * of `urls`; the first answer wins. The request's own URL is `ctx` as it is:
 * a middleware may rewrite it. For any other URL, `ctx` shows that one.
 *
 * Only what can depend on the URL is run again: the first middleware that
 * reads `ctx.url` or `ctx.path`, and everything after it. What ran before it
 * (a session, a one-time token) ran for the request, once. `ctx.locals` start
 * at that point again too, so afterwards they are the last URL's, with what
 * only the run for the request's own URL wrote ({@link addMissing}).
 *
 * @internal
 */
export async function _forEachUrl(
  ctx: MiddlewareContext,
  urls: readonly URL[],
  run: (url: URL, index: number) => Promise<Response | undefined>,
): Promise<Response | undefined> {
  const sent = ctx.url
  const show = (url: URL, index: number): Promise<Response | undefined> =>
    url === sent ? run(url, index) : showing(ctx, url, () => run(url, index))
  if (urls.length === 1) return show(urls[0] as URL, 0)
  const unwatch = watchUrl(ctx)
  const pass = passes.get(ctx) as Passes
  let asSent: PropertyDescriptorMap = {}
  try {
    for (const [index, url] of urls.entries()) {
      if (index > 0) startAgain(ctx, pass)
      const answer = await show(url, index)
      if (answer !== undefined) return answer
      if (url === sent) asSent = Object.getOwnPropertyDescriptors(ctx.locals)
    }
    addMissing(ctx, asSent, pass.had)

    return undefined
  } finally {
    unwatch()
  }
}

/**
 * Run one app or route middleware for the URL `ctx` shows, unless it already
 * ran for an earlier one and could not depend on it ({@link _forEachUrl}).
 * `where` says in a message where it is registered ({@link _middlewareName}).
 *
 * @internal
 */
export async function _runMiddleware(
  ctx: MiddlewareContext,
  middleware: Middleware,
  where?: string,
): Promise<Response | undefined> {
  const pass = passes.get(ctx)
  if (pass?.again === true && pass.ran.get(middleware) === true) return undefined
  const wasRead = pass?.read === true
  let result: Response | void
  try {
    result = await middleware(ctx)
  } catch (err) {
    throw _isRefusedAnswer(err) ? _refusedInside(err, middleware, where) : err
  }
  if (pass !== undefined) {
    // It does its work once, whatever it reads.
    if (ONCE_PER_REQUEST in middleware) pass.read = wasRead
    pass.ran.set(middleware, !pass.read && pass.ran.get(middleware) !== false)
    if (!pass.read) pass.kept = keepLocals(ctx)
    for (const key of Reflect.ownKeys(ctx.locals)) pass.had.add(key)
  }

  return _readMiddlewareAnswer(result, middleware, () => _middlewareName(middleware, where))
}

/** Run `middleware` in order for the URL `ctx` shows; the first answer wins. @internal */
export async function _runAllMiddleware(
  ctx: MiddlewareContext,
  middleware: readonly Middleware[],
  where?: string,
): Promise<Response | undefined> {
  for (const mw of middleware) {
    const answer = await _runMiddleware(ctx, mw, where)
    if (answer !== undefined) return answer
  }

  return undefined
}

const OWN_PAGE_GATES = Symbol.for('pyreon.server.ownPageGates')

/**
 * @internal Mark `middleware` as one whose request already has its canonical
 * path and whose gates already ran for every spelling (zero's pipeline):
 * `createHandler` then runs it once, as it is.
 */
export function _bringsOwnPageGates(middleware: Middleware): Middleware {
  return Object.assign(middleware, { [OWN_PAGE_GATES]: true })
}

/**
 * `createHandler`'s middleware chain: the canonical path first, then the app's
 * middleware, for the URL as sent and for the page's other spellings.
 *
 * @internal
 */
export function _pageMiddleware(middleware: readonly Middleware[], routes: RouteRecord[], base: string): readonly Middleware[] {
  if (middleware.length > 0 && middleware.every((mw) => OWN_PAGE_GATES in mw)) return middleware

  return [
    _canonicalRequest(),
    (ctx) => {
      if (middleware.length > 0) _noteAppMiddleware()

      return _forEachUrl(ctx, [ctx.url, ..._otherSpellings(ctx.url, routes, base)], () => _runAllMiddleware(ctx, middleware))
    },
  ]
}
