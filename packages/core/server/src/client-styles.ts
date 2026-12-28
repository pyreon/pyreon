import { escapeJsonForScript } from '@pyreon/core'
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
  /** What an island brings, by its name: a page links them for the islands that it shows. */
  islands?: Readonly<Record<string, readonly string[]>> | undefined
  /** Vite's `html.cspNonce`, which its own links carry. */
  nonce?: string | undefined
}

/**
 * The stylesheets of the page that `router` shows: the shared ones, then those of its routes from the outermost layout
 * to the page, then those of its islands (`shown`, by name). A file that two of them bring stands where the first one
 * put it, as when the browser loads them.
 */
export function pageStylesheets(styles: ClientStyles | undefined, router: Router, shown: ReadonlySet<string>): string[] {
  if (styles === undefined) return []
  const own = _shownRoutes(router).flatMap((file) => styles.routes?.[file] ?? [])
  const { islands = {} } = styles
  const parts = [...shown].flatMap((name) => (Object.hasOwn(islands, name) ? islands[name]! : []))

  return [...new Set([...(styles.shared ?? []), ...own, ...parts])]
}

const inAttribute = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')

/** One link per stylesheet, written as Vite writes its own: its loader finds the link by the address and does not ask for the file again. */
export function stylesheetLinks(hrefs: readonly string[], nonce?: string): string {
  const own = nonce ? ` nonce="${inAttribute(nonce)}"` : ''

  return hrefs.map((href) => `<link rel="stylesheet" crossorigin href="${inAttribute(href)}"${own}>\n`).join('')
}

export interface StreamedLinks {
  /** Takes the names of the islands as they render. */
  shown: Set<string>
  inHead: () => string
  late: () => string
}

/** Adds links to the `<head>`, then takes itself and the `<noscript>` before it out: they stand in the element that the app starts on. */
const ADD_TO_HEAD =
  'function(a,n){var d=document,c=d.currentScript;a.forEach(function(h){var l=d.createElement("link");l.rel="stylesheet";l.crossOrigin="";'
  + 'if(n)l.nonce=n;l.href=h;d.head.appendChild(l)});c.previousSibling.remove();c.remove()}'

/**
 * The links of a page that streams: those known when its head goes out, then those of the islands that render later.
 * Each stylesheet is given once. `nonceAttr` is what an inline script of the page needs.
 */
export function streamedLinks(styles: ClientStyles | undefined, router: Router, nonceAttr: string): StreamedLinks {
  const shown = new Set<string>()
  const given = new Set<string>()
  const fresh = (): string[] => {
    const hrefs = pageStylesheets(styles, router, shown).filter((href) => !given.has(href))
    for (const href of hrefs) given.add(href)

    return hrefs
  }

  return {
    shown,
    inHead: () => stylesheetLinks(fresh(), styles?.nonce),
    late: () => {
      const hrefs = fresh()
      if (hrefs.length === 0) return ''
      const args = escapeJsonForScript(JSON.stringify([hrefs, styles?.nonce]).slice(1, -1))

      return `<noscript>${stylesheetLinks(hrefs, styles?.nonce)}</noscript><script${nonceAttr}>(${ADD_TO_HEAD})(${args})</script>`
    },
  }
}
