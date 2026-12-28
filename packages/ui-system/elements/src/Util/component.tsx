/**
 * Utility wrapper that injects className and/or style props into its
 * children without adding any DOM nodes of its own. What a child sets itself
 * stays: the classes are joined, the styles merged.
 */

import { _rp, type ClassValue, cx, type VNode, type VNodeChild } from '@pyreon/core'
import { renderChild, withProps } from '@pyreon/ui-core/internal'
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

const Component: PyreonComponent<Props> = ((props: Props) => {
  // An accessor stays one, so the child follows it.
  const className = () => (typeof props.className === 'function' ? props.className : cx(props.className))
  const values = () => {
    const given: Record<string, unknown> = {}
    const classes = className()
    if (props.style) given.style = props.style
    if (classes) given.className = classes

    return given
  }
  const live = hasGetterProps(props, ['className', 'style'])
  const given = {
    attach: withProps,
    each: true,
    // An element follows a value that changes, and keeps its state.
    element: live ? { className: _rp(className), style: _rp(() => props.style) } : values(),
    // Read here, so a component is made again with the new value. It may be one that reads its props once.
    get component() {
      return values()
    },
  }
  const renderBody = () => renderChild(props.children, given) as VNode | null

  return live || hasGetterProps(props, ['children']) ? () => renderBody() : renderBody()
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
