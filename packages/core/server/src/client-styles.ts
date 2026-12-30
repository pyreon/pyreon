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
  /**
   * What `lazy()` loads in those files. Only an islands-only page links it, because the browser never runs their code
   * there. `always`: no page of the app is another one.
   */
  lazy?: (Pick<ClientStyles, 'shared' | 'routes'> & { always?: boolean | undefined }) | undefined
  /** What an island brings, by its name: a page links them for the islands that it shows. */
  islands?: Readonly<Record<string, readonly string[]>> | undefined
  /** Vite's `html.cspNonce`, which its own links carry. */
  nonce?: string | undefined
}

/**
 * The stylesheets of the page that `router` shows: the shared ones, then those of its routes from the outermost layout
 * to the page, on an islands-only page what those load with `lazy()`, then those of its islands (by name). A file that two of them bring stands where the first one
 * put it, as when the browser loads them.
 */
export function pageStylesheets(styles: ClientStyles | undefined, router: Router, page: ShownPage): string[] {
  if (styles === undefined) return []
  const files = _shownRoutes(router)
  const ofRoutes = ({ shared = [], routes = {} }: ClientStyles): string[] => [...shared, ...files.flatMap((file) => routes[file] ?? [])]
  const { islands = {}, lazy = {} } = styles
  const parts = [...page.islands].flatMap((name) => (Object.hasOwn(islands, name) ? islands[name]! : []))

  return [...new Set([...ofRoutes(styles), ...(page.islandsOnly || lazy.always ? ofRoutes(lazy) : []), ...parts])]
}

export interface ShownPage {
  /** The page starts no app in the browser (route meta `hydrate: 'islands'`). */
  islandsOnly: boolean
  /** The names of the islands that rendered. */
  islands: ReadonlySet<string>
}

const inAttribute = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')

/** Written as Vite writes its own: its loader finds the link by the address and does not ask for the file again. */
const link = (href: string, nonce: string | undefined, more = ''): string =>
  `<link rel="stylesheet" crossorigin href="${inAttribute(href)}"${nonce ? ` nonce="${inAttribute(nonce)}"` : ''}${more}>`

/** One link per stylesheet. */
export function stylesheetLinks(hrefs: readonly string[], nonce?: string): string {
  return hrefs.map((href) => `${link(href, nonce)}\n`).join('')
}

export interface StreamedLinks {
  /** Takes the names of the islands as they render. */
  shown: Set<string>
  inHead: () => string
  /** What stands in front of an island that renders after the head went out. */
  late: () => string
}

/** Marks a link that is there only until its stylesheet has loaded. */
const LATE = ' data-pyreon-late'

/** Puts links into the `<head>`, where they stay when the app starts on the elements around this script. */
const ADD_TO_HEAD =
  'function(a,n){var d=document,c=d.currentScript;a.forEach(function(h){var l=d.createElement("link");l.rel="stylesheet";l.crossOrigin="";'
  + 'if(n)l.nonce=n;l.href=h;d.head.appendChild(l)});c.remove()}'

/** The document is then as if none of it was ever there. */
const TAKE_OUT = 'document.querySelectorAll("[data-pyreon-late]").forEach(function(l){l.remove()});document.currentScript.remove()'

/**
 * The links of a page that streams: those known when its head goes out, then those of the islands that render later.
 * Each stylesheet is given once. `nonceAttr` is what an inline script of the page needs.
 *
 * A late link stands in front of what it styles. The parser waits at the script behind it until the stylesheet has
 * loaded or failed, as it does for one in the `<head>`, so the island is never on the screen without its styles.
 * Without scripts the link stays where it is.
 */
export function streamedLinks(styles: ClientStyles | undefined, router: Router, islandsOnly: boolean, nonceAttr: string): StreamedLinks {
  const shown = new Set<string>()
  const given = new Set<string>()
  const fresh = (): string[] => {
    const hrefs = pageStylesheets(styles, router, { islandsOnly, islands: shown }).filter((href) => !given.has(href))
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
      const links = hrefs.map((href) => link(href, styles?.nonce, LATE)).join('')

      return `<script${nonceAttr}>(${ADD_TO_HEAD})(${args})</script>${links}<script${nonceAttr}>${TAKE_OUT}</script>`
    },
  }
}
