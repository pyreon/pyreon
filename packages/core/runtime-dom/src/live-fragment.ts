import type { VNode, VNodeChild } from '@pyreon/core'
import { _isNativeItem, _isVNode } from '@pyreon/core/internal'

type Cleanup = () => void

type HydrateChild = (
  child: VNodeChild,
  node: ChildNode | null,
  parent: Node,
  anchor: Node | null,
) => [Cleanup, ChildNode | null]

/** What a component needs to show its content later, on the nodes the server sent for it. */
export type HydrateWalk = [
  /** The end of the range that starts at this mark. */
  close: (open: Comment) => Comment | null,
  /** This node, or the first one after it that a walk stops at. */
  next: (node: ChildNode | null) => ChildNode | null,
  /** Says whether a walk goes on. Gives back what was said before. */
  walking: (on: boolean) => boolean,
]

/** A Fragment that mounts itself and updates itself later: see `compat-instance.ts`. */
export interface LiveFragment {
  _mount?: (parent: Node, anchor: Node | null) => Cleanup
  /** `hydrate` is handed in, so an app that never hydrates does not load it. */
  _hydrate: (
    node: ChildNode | null,
    parent: Node,
    anchor: Node | null,
    hydrate: HydrateChild,
    ...walk: HydrateWalk
  ) => [Cleanup, ChildNode | null]
}

export const isLive = (v: unknown): v is VNode & Required<LiveFragment> => _isVNode(v) && '_mount' in v

/** What brings its own DOM, so that a boundary which shows the same one again leaves it in place. */
export const keepsItself = (v: unknown): boolean => _isNativeItem(v) || isLive(v)
