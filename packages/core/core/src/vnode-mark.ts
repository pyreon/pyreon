import type { NativeItem, VNode } from './types'

/**
 * How a renderer knows a VNode or a NativeItem from every other object: the
 * value of its own `$$pyreon` property. `h()` and the template runtime write
 * it; the tests below are the only code that reads it.
 *
 * - The value is a symbol, which JSON has no syntax for, so an object that came
 *   out of `JSON.parse` never carries the mark: data stays data, whatever its
 *   keys are called.
 * - The symbols are REGISTERED (`Symbol.for`), so two copies of `@pyreon/core`
 *   on one page (and core's own separately bundled entries) agree on them.
 * - It is an own, enumerable property and not a prototype, so
 *   `{ ...vnode, props }` is still a VNode. (`structuredClone` cannot copy a
 *   symbol value, so it throws on a VNode.)
 * - Both kinds use the one key with two values, so a renderer classifies a
 *   child object with one property read.
 *
 * Never test the SHAPE of an object (`'type' in v && 'props' in v`) to decide
 * that it is a VNode: call these. `scripts/check-vnode-shape-tests.ts` holds
 * the repo to that.
 */
export const VNODE_MARK: symbol = /* @__PURE__ */ Symbol.for('pyreon.vnode')
export const NATIVE_MARK: symbol = /* @__PURE__ */ Symbol.for('pyreon.native')

/** A VNode: what JSX and `h()` create. */
export function _isVNode(v: unknown): v is VNode {
  return typeof v === 'object' && v !== null && (v as Partial<VNode>).$$pyreon === VNODE_MARK
}

/** A NativeItem: what `_tpl()` and `createTemplate()` create. */
export function _isNativeItem(v: unknown): v is NativeItem {
  return typeof v === 'object' && v !== null && (v as Partial<NativeItem>).$$pyreon === NATIVE_MARK
}

/** A VNode or a NativeItem: the two kinds of object a renderer mounts. */
export function _isVNodeLike(v: unknown): v is VNode | NativeItem {
  if (typeof v !== 'object' || v === null) return false
  const mark = (v as Partial<VNode>).$$pyreon

  return mark === VNODE_MARK || mark === NATIVE_MARK
}
