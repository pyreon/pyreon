/** Which stored page an address gets, for a request and for a purge. The one place that decides the key of a page cache. */
import { resolveRoute, type RouteRecord } from '@pyreon/router'
import { _storedQuery } from '@pyreon/router/internal'
import { _canonicalUrl, type CacheFront } from '@pyreon/server/internal'
import type { ISRConfig } from './types'
import { _carryPlatformProperties } from './visitor-request'

/** A page with a longer query than this is rendered for its visitor and not stored. */
const MAX_QUERY = 512

/** The stored page of an address. */
export interface PageAddress {
  /** Its key in the store. */
  readonly key: string
  /** The query it is rendered with: with the path, all of the address it may depend on. */
  readonly query: string
  /** Addresses with another query get it too, so it is rendered at `query` and states it. */
  readonly shared: boolean
  /** The app's own key, for a page that is one of several under it: it has a query as well. */
  readonly own: string | null
}

/**
 * What the keys of the pages with a query under the app's `own` key start with.
 * With no query behind it, it is the key of no page: the store keeps there when
 * `own` was purged.
 */
export const pagesUnder = (own: string): string => `${own}\n`

/** Why a page with this key of the app is not stored, `undefined` for a key that is fine. */
export function ownKeyProblem(own: unknown): string | undefined {
  if (typeof own !== 'string') {
    // Its type only: each text is reported once, and is remembered for that.
    const got = own instanceof Promise ? 'a promise' : own === undefined ? 'undefined' : `a value of the type ${typeof own}`

    return `[Pyreon ISR] \`cacheKey\` returned ${got}, so the page is not stored. Return a string, not a promise: put what the key needs into the request in middleware.`
  }

  return own.includes('\n')
    ? '[Pyreon ISR] A key from `cacheKey` has a line break, so its page is not stored: a line break parts the key from the '
      + 'query of the page. Return a key without one.'
    : undefined
}

/** Does a route of `routes` declare a `search`? Only then does an own key have several pages. */
export const hasSearch = (routes: readonly RouteRecord[]): boolean =>
  routes.some((route) => route.search !== undefined || hasSearch(route.children ?? []))

/** The URL of an address as a visitor opens it: `/orders?page=2`, or with the origin. `null` for anything else. */
export function urlOfPage(page: string): URL | null {
  const text = page.startsWith('/') ? `http://localhost${page}` : page

  return /^https?:/i.test(text) && URL.canParse(text) ? new URL(text) : null
}

const withPath = (url: URL, segments: readonly string[], slash: string): URL => {
  const next = new URL(url)
  next.pathname = `${segments.join('/')}${slash}`

  return next
}

/** `segment` with `write` for its text, or as it is when it does not decode. */
function rewritten(segment: string, write: (text: string) => string): string {
  try {
    return write(decodeURIComponent(segment))
  } catch {
    return segment
  }
}

/**
 * The addresses a visitor may open the page of `url` at, for a purge: each has
 * a stored page of its own. A request gets the canonical path before it is
 * looked up; what stays apart is the slash at the end, and `@`, `[` or `(` as
 * links are typed, as `encodeURIComponent` writes them, or with every mark encoded.
 */
export function spellingsOf(url: URL): URL[] {
  const canonical = _canonicalUrl(url)
  const segments = canonical.pathname.replace(/\/$/, '').split('/')
  // A URL keeps `[`, `]` and `|`, which `encodeURI` encodes.
  const typed = segments.map((segment) =>
    rewritten(segment, (text) => encodeURI(text).replace(/%5B|%5D|%7C/g, decodeURIComponent).replace(/[/?#]/g, encodeURIComponent)),
  )
  const encoded = segments.map((segment) => rewritten(segment, encodeURIComponent))
  const strict = encoded.map((segment) => segment.replace(/[!'()*]/g, (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`))
  const all = [url, canonical, ...[segments, typed, encoded, strict].flatMap((path) => ['', '/'].map((slash) => withPath(url, path, slash)))]

  return [...new Map(all.map((at) => [at.href, at])).values()]
}

/** `req` for the same page with another query, for the app's `cacheKey`. */
function requestAt(req: Request, url: URL, query: string): Request {
  const at = new URL(url)
  at.search = query
  const other = new Request(at, { headers: req.headers })
  _carryPlatformProperties(other, req)

  return other
}

/**
 * The stored page of an address, `null` for one that is not stored. The rule: a
 * page is rendered from exactly what its key says.
 *
 * - A route that declares a `search` is stored under its path (or the app's
 *   `cacheKey`) and what that `search` reads: parameters it does not know make
 *   no page of their own, and none at all is stored for a query it refuses.
 * - Another route is stored under its path and query as they came.
 * - With `cacheKey`, the parameters the key does not tell apart are not
 *   rendered either, so the page holds nothing its key does not say.
 */
export function pageAddress(
  cacheKey: ISRConfig['cacheKey'],
  cached: CacheFront['pages'],
): (req: Request, url: URL) => PageAddress | null | Promise<PageAddress | null> {
  const own = typeof cacheKey === 'function' ? cacheKey : undefined
  const reported = new Set<string>()

  /** The page of an address some of whose parameters may say nothing. `routes`: when its route declares a `search`. */
  async function sharedPage(req: Request, url: URL, path: string, routes: RouteRecord[] | null): Promise<PageAddress | null> {
    const key: unknown = own?.(req)
    const problem = own && ownKeyProblem(key)
    if (problem) {
      // The answer of an async `cacheKey` that fails is nobody's.
      if (key instanceof Promise) key.catch(() => {})
      // oxlint-disable-next-line no-console
      if (!reported.has(problem)) console.error(problem)
      reported.add(problem)

      return null
    }

    const query = await _storedQuery(path + url.search, routes, (at) => (own ? own(requestAt(req, url, at)) : ''))
    if (query === null || query.length > MAX_QUERY) return null
    if (typeof key !== 'string') return { key: url.pathname + query, query, shared: true, own: null }

    return routes && query
      ? { key: pagesUnder(key) + query, query, shared: true, own: key }
      : { key, query, shared: true, own: null }
  }

  return (req, url) => {
    const { pathname, search } = url
    const path = cached?.base && `${pathname}/`.startsWith(`${cached.base}/`) ? pathname.slice(cached.base.length) || '/' : pathname
    const declares = cached !== undefined && resolveRoute(path, cached.routes).matched.some((record) => record.search)
    if (declares || cacheKey !== undefined) return sharedPage(req, url, path, declares ? cached.routes : null)

    return search.length > MAX_QUERY ? null : { key: pathname + search, query: search, shared: false, own: null }
  }
}
