/**
 * Utility wrapper that injects className and/or style props into its
 * children without adding any DOM nodes of its own. What a child sets itself
 * stays: the classes are joined, the styles merged.
 */

import { type ClassValue, cx, type VNode, type VNodeChild } from '@pyreon/core'
import { renderChild } from '@pyreon/ui-core/internal'
import { PKG_NAME } from '../constants'
import type { PyreonComponent } from '../types'
import { hasGetterProps } from '../utils'

export interface Props {
  /**
   * Children to be rendered within **Util** component.
   */
  children: VNodeChild
  /**
   * Class name(s) to be added to children component.
   */
  className?: ClassValue | (() => ClassValue)
  /**
   * Style property to extend children component inline styles
   */
  style?: Record<string, unknown> | undefined
}

/** The values of now, without the ones that are not set. */
const pickSet = (props: Record<string, unknown>) => Object.fromEntries(Object.entries(props).filter(([, value]) => value))

const UTIL_KEYS = ['children', 'className', 'style'] as const

const Component: PyreonComponent<Props> = ((props: Props) => {
  const readers = {
    // An accessor stays one, so the child follows it.
    className: () => (typeof props.className === 'function' ? props.className : cx(props.className)),
    style: () => props.style,
  }
  const element: Record<string, unknown> = {}
  for (const key of ['className', 'style'] as const) {
    if (hasGetterProps(props, [key])) {
      Object.defineProperty(element, key, { get: readers[key], enumerable: true, configurable: true })
    } else {
      const value = readers[key]()
      if (value) element[key] = value
    }
  }
  const given = {
    each: true,
    // It follows a value that changes, and keeps its state.
    element,
    // Read here, so a component is made again with the new value. It may be one that reads its props once.
    get component() {
      return pickSet(element)
    },
  }
  const renderBody = () => renderChild(props.children, given) as VNode | null

  return hasGetterProps(props, UTIL_KEYS) ? () => renderBody() : renderBody()
}) as PyreonComponent<Props>

const name = `${PKG_NAME}/Util` as const

// PURE-form branding (sibling of the PURE-form nativeCompat sweep, #2368).
// A top-level `Component.x = y` assignment is an unremovable side effect the
// moment ANY binding of this module is used — it pinned EVERY component in
// this package into every consumer bundle (importing just <Portal> paid the
// whole 7.5KB gz of @pyreon/elements; measured: stripping these assignments
// took Portal-only to 2.36KB). `Object.assign` returns the SAME function
// (identity, call sites, stack traces unchanged); the PURE marker makes the
// branding droppable exactly when this component is unused.
export default /* @__PURE__ */ Object.assign(Component, {
  displayName: name,
  pkgName: PKG_NAME,
  PYREON__COMPONENT: name,
})
