import { _awaitedRequest } from '@pyreon/runtime-server/internal'

/**
 * The query a page that will be STORED is rendered at. Server only.
 *
 * A page cache answers many addresses with one page, so the page may show only
 * what its key says. The cache says which query that is, for the `Request` it
 * hands on ({@link _renderForStore}); the handler renders at that query instead
 * of the address's, and the page states it, so the browser hydrates it as it
 * was rendered (`_hydrateStored` in `@pyreon/router`).
 *
 * Keyed by the `Request` object: nothing is kept past the request's lifetime. A
 * function between the cache and the handler may hand on a copy; the page of a
 * copy is stored as well, and is rendered at the copy's own URL. So a cache that
 * goes around such a function gives it a `Request` with the stored query in its
 * URL.
 *
 * The map lives on `globalThis` under a registry symbol, so two bundled copies
 * of this module (a cache's import and the server entry) share it.
 */
const QUERIES = Symbol.for('pyreon.storedQueries')

const queries = (): WeakMap<Request, string> =>
  ((globalThis as unknown as Record<symbol, WeakMap<Request, string> | undefined>)[QUERIES] ??= new WeakMap())

/** @internal The page `req` renders is stored: render it at `query` (`''`, or with its `?`). */
export function _renderForStore(req: Request, query: string): void {
  queries().set(req, query)
}

/** The query the page of `req` is rendered at and states, `undefined` when it is only for this visitor. */
export function storedQueryOf(req: Request): string | undefined {
  const query = queries().get(req)
  if (query !== undefined) return query
  const asked = _awaitedRequest(req)

  return asked !== undefined && queries().has(asked) ? new URL(req.url).search : undefined
}

const queryStart = (path: string): number => `${path}?`.indexOf('?')

/** The query of a path, with its `?`; `''` for none. */
export const queryOf = (path: string): string => path.slice(queryStart(path))

/** `path` with `query` for its own. */
export const withQuery = (path: string, query: string): string => path.slice(0, queryStart(path)) + query

const ENTITIES: Record<string, string> = { '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }

/** The head tag a stored page states its query with. */
export const storedQueryTag = (query: string): string =>
  `<meta name="pyreon-query" content="${query.replace(/[&"<>]/g, (char) => ENTITIES[char] as string)}">`
