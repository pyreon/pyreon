import type { NativeItem, VNode } from '@pyreon/core'

/** A compiled element that is built by its mount (`LateItem` in template.ts, `LateNode` in late-node.ts). */
export type LateNative = NativeItem & { t?(parent: Node): NativeItem | VNode }

/**
 * What a mount inserts into `parent`: a late element builds here, once per mount. One
 * that has no template gives its VNode. Asked by method, not by class: a bundle that
 * only mounts carries no template code.
 */
export function _take(item: NativeItem, parent: Node): NativeItem | VNode {
  const late = item as LateNative

  return late.t ? late.t(parent) : item
}
