/**
 * A stored page: rendered once (prerendered, or kept by a page cache) and
 * answered for many addresses of its path. Two sides of one rule, that a page
 * never shows more of an address than it was rendered from:
 *
 * - the server renders it at the shortest query that means the same
 *   ({@link _storedQuery}), and the page states that query;
 * - the browser hydrates it at the query it states, then goes to the one in
 *   the address bar ({@link _hydrateStored}). A client that does not carry that
 *   code renders such a page afresh ({@link _otherQuery} tells it).
 */
import { _searchText } from '@pyreon/reactivity/internal'
import { hydrateLoaderData } from './loader'
import { isRefused, resolveRoute, sameMatchedRoute } from './match'
import { _pendingSearches, type RouteRecord, type RouterInstance } from './types'

/** An address with more parameters than this is not stored. */
const MAX_PARAMS = 32

const textOf = (params: URLSearchParams): string => {
  const text = params.toString()

  return text === '' ? '' : `?${text}`
}

/**
 * @internal The query a page cache renders and stores `address` (path and
 * query) at: without the parameters that change neither what the route's
 * `search` reads nor what `tells` says of a query (the app's own cache key).
 * A value the `search` reads as text, a number or a boolean is written the way
 * it was read (`?page=03` is `?page=3`), so equal searches are one page.
 * `null`: do not store it (the `search` refuses it, or it cannot be told
 * apart from another). `routes` is `null` for a route without a `search`.
 */
export async function _storedQuery(
  address: string,
  routes: RouteRecord[] | null,
  tells: (query: string) => string,
): Promise<string | null> {
  const cut = `${address}?`.indexOf('?')
  const path = address.slice(0, cut)
  const asked = address.slice(cut)
  const names = [...new Set(new URLSearchParams(asked).keys())].sort()
  if (names.length > MAX_PARAMS) return null
  if (routes) {
    try {
      await Promise.all(_pendingSearches(resolveRoute(path, routes).matched).map((record) => record.search!._defineSearch.load!()))
    } catch {
      return null
    }
  }

  const searchAt = (query: string): Record<string, unknown> | null => {
    if (!routes) return {}
    const route = resolveRoute(path + query, routes)

    return isRefused(route) ? null : (route.search ?? {})
  }
  const meaningOf = (query: string): string | null => {
    const search = searchAt(query)
    const text = search && _searchText(search)

    return text && `${text} ${tells(query)}`
  }

  const meaning = meaningOf(asked)
  if (meaning === null) return null
  const params = new URLSearchParams(asked)
  for (const name of names) {
    const values = params.getAll(name)
    params.delete(name)
    if (meaningOf(textOf(params)) !== meaning) for (const value of values) params.append(name, value)
  }

  const read = searchAt(textOf(params))
  const written = new URLSearchParams()
  for (const name of new Set(params.keys())) {
    const value = read && Object.hasOwn(read, name) ? read[name] : undefined
    const plain = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    for (const text of plain ? [String(value)] : params.getAll(name)) written.append(name, text)
  }

  return textOf(meaningOf(textOf(written)) === meaning ? written : params)
}

/**
 * @internal The query the page on screen was rendered with, `null` when it is
 * the one in the address bar. Read it once, when the client starts: its loader
 * data belongs to that query, and may only be put in place for this address
 * when it is `null`.
 */
export function _otherQuery(): string | null {
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only: it runs before hydration
  const asked = location.search
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr, pyreon/no-dom-in-setup -- client-only, as above
  const stated = document.querySelector<HTMLMetaElement>('meta[name="pyreon-query"]')?.content ?? asked

  return stated === asked ? null : stated
}

/**
 * @internal Hydrate the markup of a page that was `stated` to be rendered with
 * another query than the address bar's ({@link _otherQuery}), with `hydrate`.
 * It happens at the stated query, so what the components read is what the
 * markup shows; then the router goes to the address bar's: through a
 * navigation when a loader's data depends on the difference, in place when not.
 * `null`, without calling `hydrate`, when the address names another page than
 * the stored one (its `search` refuses the query): render it afresh.
 */
export function _hydrateStored<T>(router: RouterInstance, stated: string, data: unknown, hydrate: () => T): T | null {
  const here = router._currentPath.peek()
  const at = here.replace(/[?#].*$/s, '') + stated
  const stored = router._resolve(at)
  const asked = router._resolve(here)
  if (!sameMatchedRoute(stored, asked)) return null

  router._currentPath.set(at)
  hydrateLoaderData(router, data)
  const result = hydrate()
  // The page navigated while it mounted: that navigation decides.
  if (router._currentPath.peek() !== at || router._busy() !== 0) return result

  const loads = asked.matched.some((record) => record.loader || record.serverLoader || record.hasServerLoader)
  // The value of a `search` compares: an app without one does not bundle how.
  const differs = asked.matched.some(
    (record) => record.search && record.search._defineSearch.text(record, stored) !== record.search._defineSearch.text(record, asked),
  )
  if (loads && differs) {
    // The router's path has no fragment, and `replace` writes what it is given.
    // The browser went to it with the page: no scroll.
    // `afterEach` hears of the page at this address, and of the stored one only when that is what stays.
    router._isStored = true
    // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- client-only: it runs after hydration
    const gone = router.replace(here + location.hash, { scroll: false }).catch((error: unknown) => router._reportFailure(error, here))
    void gone.then(() => {
      router._isStored = false
      if (router._shows) router._show(router._shows)
    })
  } else {
    router._currentPath.set(here)
    router._moved()
  }

  return result
}
