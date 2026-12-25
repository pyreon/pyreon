import { getActiveRouter } from '@pyreon/router'
import { actionBase } from './action-wire'
import type { FaviconPluginConfig } from './favicon'
import { joinBase } from './join-base'
import { currentTheme } from './color-mode-state'

/** A `<link>` for a favicon or the web manifest. */
interface FaviconLink {
  rel: string
  type?: string
  sizes?: string
  href: string
  'data-favicon-theme'?: string
  media?: string
}

/** The `media` of the icon for `mode`: the visitor's choice of theme decides, and without one the system does. */
function mediaFor(mode: 'light' | 'dark'): string {
  const chosen = currentTheme()
  if (chosen === 'system') return `(prefers-color-scheme: ${mode})`

  return chosen === mode ? 'all' : 'not all'
}

/**
 * Get favicon link tags for a specific locale, under the app's base.
 * Returns link objects suitable for `useHead()`. The base comes from the running app, so call it in a component.
 * With a `darkSource` the links depend on the theme: `useHead(() => ({ link: faviconLinks(…) }))` follows it.
 *
 * @example
 * ```ts
 * const links = faviconLinks("de", { source: "./icon.svg", locales: { de: { source: "./icon-de.svg" } } })
 * // → [{ rel: "icon", type: "image/svg+xml", href: "/de/favicon.svg" }, ...]
 * ```
 */
export function faviconLinks(locale: string | undefined, config: FaviconPluginConfig): FaviconLink[] {
  const own = locale ? config.locales?.[locale] : undefined
  const { source, darkSource } = own ?? config
  const base = actionBase(getActiveRouter())
  const href = (file: string) => joinBase(base, own ? `${locale}/${file}` : file)
  const links: FaviconLink[] = []

  // Mirror transformIndexHtml: a single static SVG link would always
  // win over the theme-toggled PNGs (browsers prefer SVG), silently
  // killing reactive switching for SSR'd pages too. Emit the two
  // theme-aware SVG variants. `media` names the right one from the start:
  // links that are added after initColorMode() have missed its swap.
  if (source.endsWith('.svg') && darkSource) {
    links.push(
      { rel: 'icon', type: 'image/svg+xml', href: href('favicon-light.svg'), 'data-favicon-theme': 'light', media: mediaFor('light') },
      { rel: 'icon', type: 'image/svg+xml', href: href('favicon-dark.svg'), 'data-favicon-theme': 'dark', media: mediaFor('dark') },
    )
  } else if (source.endsWith('.svg')) {
    links.push({ rel: 'icon', type: 'image/svg+xml', href: href('favicon.svg') })
  }

  links.push(
    { rel: 'icon', type: 'image/png', sizes: '32x32', href: href('favicon-32x32.png') },
    { rel: 'icon', type: 'image/png', sizes: '16x16', href: href('favicon-16x16.png') },
    { rel: 'apple-touch-icon', sizes: '180x180', href: href('apple-touch-icon.png') },
  )
  if (config.manifest !== false) links.push({ rel: 'manifest', href: href('site.webmanifest') })

  return links
}
