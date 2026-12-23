import { _createVNode } from './h'
import type { Props, VNode, VNodeChild } from './types'

/**
 * Symbol used as the VNode type for a Portal — runtime-dom mounts the
 * children into `target` instead of the normal parent.
 */
export const PortalSymbol: unique symbol = Symbol('pyreon.Portal')

export interface PortalProps {
  /** Where the children go: an element such as `document.body`, or a shadow root. */
  target: Element | ShadowRoot
  children: VNodeChild
}

/**
 * Portal — renders `children` into a different DOM node than the
 * current parent tree.
 *
 * Useful for modals, tooltips, dropdowns, and any overlay that needs to
 * escape CSS overflow/stacking context restrictions.
 *
 * @example
 * // Render a modal at document.body level regardless of where in the
 * // component tree <Modal> is used:
 * Portal({ target: document.body, children: h(Modal, { onClose }) })
 *
 * // JSX:
 * <Portal target={document.body}>
 *   <Modal onClose={close} />
 * </Portal>
 */
export function Portal(props: PortalProps): VNode {
  return _createVNode(PortalSymbol, props as unknown as Props, [], null)
}
