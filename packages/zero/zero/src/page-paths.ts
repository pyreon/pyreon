/** Which route file answers a concrete URL path, for the steps after a prerender. */
import { resolveRoute, type RouteRecord } from '@pyreon/router'
import { filesOfRecords } from './fs-router'
import type { FileRoute } from './types'

/**
 * Find the file that the router answers a path with. Several patterns can match
 * (`/docs` and `/docs/:slug*`), and which one wins is the router's rule, so the
 * router decides: it resolves the path against one flat record per page, and one
 * per layout. A layout wins where no page has the address of its folder: it is
 * shown alone. Nothing wins where the app shows its not-found page.
 */
export function createFileFinder(routes: readonly FileRoute[]): (path: string) => FileRoute | undefined {
  const files = new Map(filesOfRecords(routes).map((file): [RouteRecord, FileRoute] => [{ path: file.urlPath, component: () => null, ...(file.isLayout && { children: [] }) }, file]))
  const records = [...files.keys()]

  return (path) => {
    const record = resolveRoute(path, records).matched.at(-1)

    return record && files.get(record)
  }
}
