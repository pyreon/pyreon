import type { Router } from '@pyreon/router'
import { _shownRoutes } from '@pyreon/router/internal'

/**
 * The stylesheets of the built client that its `index.html` does not link, by what brings them, as addresses ready for a
 * link (base and host included), each list in the order in which the browser would load it. `@pyreon/zero` reads them
 * from the manifest of the client build.
 */
export interface ClientStyles {
  /** What every page has besides the client entry: the styles of the layouts, the error pages and the not-found page of an entry that loads them on demand (`startClientLazy`). */
  shared?: readonly string[] | undefined
  /** What a route file and its imports bring, by the id that `lazy(…, { hmrId })` gave the route. */
  routes?: Readonly<Record<string, readonly string[]>> | undefined
  /** Vite's `html.cspNonce`, which its own links carry. */
  nonce?: string | undefined
}

/**
 * The stylesheets of the page that `router` shows: the shared ones, then those of its routes from the outermost layout
 * to the page. A file that two of them bring stands where the first one put it, as when the browser loads them.
 */
export function pageStylesheets(styles: ClientStyles | undefined, router: Router): string[] {
  if (styles === undefined) return []
  const own = _shownRoutes(router).flatMap((file) => styles.routes?.[file] ?? [])

  return [...new Set([...(styles.shared ?? []), ...own])]
}

const inAttribute = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')

/** One link per stylesheet, written as Vite writes its own: its loader finds the link by the address and does not ask for the file again. */
export function stylesheetLinks(hrefs: readonly string[], nonce?: string): string {
  const own = nonce ? ` nonce="${inAttribute(nonce)}"` : ''

  return hrefs.map((href) => `<link rel="stylesheet" crossorigin href="${inAttribute(href)}"${own}>\n`).join('')
}
