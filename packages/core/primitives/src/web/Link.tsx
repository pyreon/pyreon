// Web implementation of `<Link>` — navigation link (router-agnostic).

import type { VNode } from '@pyreon/core'
import { getNavigate } from '../config'
import type { LinkProps } from '../types/interaction'
import { contentOf, draw } from './passthrough'

/**
 * `<Link>` — navigation link. **Router-agnostic**: this package has no
 * router dependency. Internal links do client-side (SPA) navigation
 * only when the app has wired a handler via `init({ navigate })`;
 * otherwise they're a plain full-load `<a href>` — so links always
 * work, the config only upgrades them.
 *
 * Compiles to:
 * - Web (this impl): `<a href>` (+ SPA-nav click interception when
 *   `init({ navigate })` is configured)
 * - iOS (via PMTC): `PyreonLink(to) { … }` — pushes onto the native router
 * - Android (via PMTC): `PyreonLink(to) { navigate -> Box(Modifier.clickable { navigate() }) }`
 *
 * ## Internal vs external
 *
 * - **Internal** (`external` falsy): `<a href={to}>` — a real,
 *   right-clickable, SEO-visible, no-JS-navigable URL. On a plain
 *   left-click, if `init({ navigate })` configured a handler, the click
 *   is intercepted (`preventDefault`) and routed via `navigate(to)`.
 *   Modifier-clicks (⌘/Ctrl/Shift/Alt) and non-left-clicks are left to
 *   the browser so "open in new tab/window" keeps working.
 * - **External** (`external` true): `<a href={to} target="_blank"
 *   rel="noopener noreferrer">` — leaves the app, new tab, safe against
 *   reverse-tabnabbing. Never intercepted.
 */
export const Link = (props: LinkProps): VNode => {
  const onClick = (e: MouseEvent): void => {
    const navigate = getNavigate()
    // No app-configured navigation → let the browser do a normal nav.
    if (props.external === true || navigate === undefined) return
    // Respect the browser's open-in-new-tab/window affordances and any
    // upstream handler that already handled the event.
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(props.to)
  }

  return draw(
    'a',
    props,
    {
      attrs: (bind) => ({
        href: bind('to'),
        target: bind('external', (external) => (external === true ? '_blank' : undefined)),
        rel: bind('external', (external) => (external === true ? 'noopener noreferrer' : undefined)),
        onClick,
      }),
    },
    contentOf(props, 'children'),
  )
}
