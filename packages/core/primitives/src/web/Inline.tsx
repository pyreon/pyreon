// Web implementation of `<Inline>` — horizontal flex container.

import type { VNode } from '@pyreon/core'
import type { InlineProps } from '../types/layout'
import { contentOf, draw } from './passthrough'
import { stackStyle } from './Stack'

/**
 * `<Inline>` — horizontal flex container. Sugar for
 * `<Stack direction="row">` for the common case.
 *
 * Internally shares `stackStyle` with `<Stack>` — only the
 * default `flex-direction` differs (row vs column). Same prop shape,
 * same token resolution.
 *
 * Compiles to:
 * - Web (this impl): `<div style="display:flex;flex-direction:row">`
 * - iOS (via PMTC): `HStack`
 * - Android (via PMTC): `Row`
 */
export const Inline = (props: InlineProps): VNode =>
  draw('div', props, { style: () => stackStyle(props, 'row') }, contentOf(props, 'children'))
