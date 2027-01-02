// Web implementation of `<Scroll>` — scrollable container.

import type { VNode } from '@pyreon/core'
import type { ScrollProps } from '../types/layout'
import { applyBaseLayoutStyle } from './base-style'
import { contentOf, draw } from './passthrough'

/**
 * `<Scroll>` — overflow container. Vertically scrollable by default;
 * `axis="horizontal"` flips to horizontal scroll.
 *
 * Compiles to:
 * - Web (this impl): `<div style="overflow-y:auto">` (or `overflow-x`)
 * - iOS (via PMTC): `ScrollView` (`.horizontal` axis variant)
 * - Android (via PMTC): `Column(verticalScroll)` / `Row(horizontalScroll)`, or one `LazyColumn` with a `<For>` in it
 *
 * Only the scrolled axis gets `auto`; the cross axis stays `hidden` so
 * a vertical scroller doesn't grow a spurious horizontal scrollbar from
 * sub-pixel child overflow. Accepts the full `BaseLayoutProps` styling
 * surface (padding / margin / background / radius) like the other
 * layout primitives.
 */
export const Scroll = (props: ScrollProps): VNode => {
  const style = (): Record<string, string> => {
    const horizontal = props.axis === 'horizontal'

    return applyBaseLayoutStyle({ 'overflow-x': horizontal ? 'auto' : 'hidden', 'overflow-y': horizontal ? 'hidden' : 'auto' }, props)
  }

  return draw('div', props, { style }, contentOf(props, 'children'))
}
