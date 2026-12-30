// Web implementation of `<Stack>` — flex container.

import type { VNode } from '@pyreon/core'
import type { InlineProps, StackProps } from '../types/layout'
import { applyBaseLayoutStyle } from './base-style'
import { contentOf, draw } from './passthrough'
import { resolveAlign, resolveJustify, resolveSpace } from './tokens'

/** The style of `<Stack>` and `<Inline>`, which differ in the direction alone. */
export function stackStyle(props: StackProps | InlineProps, direction: 'column' | 'row'): Record<string, string> {
  const style: Record<string, string> = { display: 'flex', 'flex-direction': direction }
  if (props.wrap) style['flex-wrap'] = 'wrap'
  if (props.gap !== undefined) style.gap = resolveSpace(props.gap)
  const align = resolveAlign(props.align)
  if (align !== undefined) style['align-items'] = align
  const justify = resolveJustify(props.justify)
  if (justify !== undefined) style['justify-content'] = justify

  return applyBaseLayoutStyle(style, props)
}

/**
 * `<Stack>` — flex container. Default vertical (`direction="column"`).
 *
 * Compiles to:
 * - Web (this impl): `<div style="display:flex;flex-direction:...">`
 * - iOS (via PMTC): `VStack` / `HStack`
 * - Android (via PMTC): `Column` / `Row`
 *
 * Internally produces a single `<div>` with computed inline style.
 * NO classes — no CSS-in-JS plumbing. The render path goes through
 * Pyreon's standard `h()` so all reactivity primitives (signal-bound
 * children, etc.) work natively.
 */
export const Stack = (props: StackProps): VNode =>
  draw('div', props, { style: () => stackStyle(props, props.direction ?? 'column') }, contentOf(props, 'children'))
