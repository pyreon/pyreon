// Web implementation of `<Text>` — inline text content.

import type { VNode } from '@pyreon/core'
import type { TextProps } from '../types/content'
import { contentOf, draw } from './passthrough'
import { resolveColor } from './tokens'

const SIZE_PX: Record<string, string> = {
  xs: '12px',
  sm: '14px',
  md: '16px',
  lg: '20px',
  xl: '24px',
}

const WEIGHT: Record<string, string> = {
  regular: '400',
  medium: '500',
  bold: '700',
}

/**
 * `<Text>` — inline text content.
 *
 * Compiles to:
 * - Web (this impl): `<span style="...">`
 * - iOS (via PMTC): `Text(...)`
 * - Android (via PMTC): `Text(text=..., color=..., ...)`
 */
export const Text = (props: TextProps): VNode => {
  const style = (): Record<string, string> => {
    const own: Record<string, string> = {}
    if (props.color !== undefined) own.color = resolveColor(props.color)
    const size = SIZE_PX[props.size as string]
    if (size !== undefined) own['font-size'] = size
    const weight = WEIGHT[props.weight as string]
    if (weight !== undefined) own['font-weight'] = weight
    // Custom font family — the materialized @font-face the host CSS
    // declares (font name === the bundled fonts/<name> basename).
    if (props.font !== undefined) own['font-family'] = props.font
    if (props.truncate) Object.assign(own, { overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' })

    return own
  }

  return draw('span', props, { style }, contentOf(props, 'children'))
}
