/** The JSX runtime of the layer for Solid. */
import type { ComponentFn, VNode } from '@pyreon/core'
import { type Content, element, type Given } from './element'
import { noteJsx } from './unseen'

export { Fragment } from '@pyreon/core'
export type { TagJSX as JSX } from './jsx-types'

/**
 * A component with typed props takes exactly those props, as `h()` does: a `ComponentFn` overload alone rejected every
 * component whose props have a required field (`Show`'s `when`, `ErrorBoundary`'s `fallback`).
 */
export function jsx<P extends object>(
  type: ComponentFn<P>,
  props: P & { children?: Content },
  key?: string | number | null,
): VNode
export function jsx(type: string | ComponentFn | symbol, props: Given, key?: string | number | null): VNode
export function jsx(type: string | ComponentFn | symbol, props: Given, key?: string | number | null): VNode {
  if (process.env.NODE_ENV !== 'production') noteJsx(undefined)

  return element(type, props, key)
}

export const jsxs = jsx
