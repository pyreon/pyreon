import { normalizeStyleValue, toKebabCase } from '@pyreon/core'
import { _setDeclaration } from '@pyreon/runtime-dom/internal'
import type { CSSProperties } from './types'

/** `marginTop` → `margin-top`; `--x` is a name already. */
export const cssName = (key: string): string => (key.startsWith('--') ? key : toKebabCase(key))

/**
 * Writes kinetic's style onto an element, with the renderer's rules: a number
 * gets its unit, `--x` is a custom property, and `!important` counts. Assigned
 * to `el.style` as they are, the browser ignores all three.
 */
export const assignStyle = (el: HTMLElement, style: CSSProperties | undefined) => {
  for (const key in style) {
    const value = style[key]
    if (value != null) _setDeclaration(el.style, cssName(key), normalizeStyleValue(key, value))
  }
}
