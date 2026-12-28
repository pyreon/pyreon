import { getCurrentScope } from '@pyreon/reactivity'
import { _t } from '@pyreon/reactivity/internal'
import { getCurrentCtx } from './jsx-runtime'

/** A ref, a `computed` or a property that may hold an element: whether a render shows its value. */
export interface RenderNode {
  shown: boolean
  /** A `computed` no render has read yet: what it read, shown together with it. */
  reads: Set<RenderNode> | null
}

export const renderNode = (): RenderNode => ({ shown: false, reads: null })

/** The `computed` being evaluated. */
let evaluating: RenderNode | null = null

function show(node: RenderNode): void {
  if (node.shown) return
  node.shown = true
  const { reads } = node
  node.reads = null
  if (reads !== null) for (const read of reads) show(read)
}

/**
 * Whether a read made now may be one of a render. A component body runs
 * untracked, so a tracked read is one of a watcher and shows nothing. Pyreon's
 * own components have no render context but a scope: a `<For>` row or a native
 * component's body reads a value once and is made anew by the render of the
 * component around it.
 */
export const mayBeShown = (): boolean =>
  evaluating !== null || (_t.e === null && (getCurrentCtx() !== null || getCurrentScope() !== null))

/**
 * Note a read of `node`. One by a `computed` counts once a render reads that
 * `computed`, which may be later and from its cache.
 */
export function noteRead(node: RenderNode): void {
  if (node.shown || !mayBeShown()) return
  if (evaluating === null || evaluating.shown) show(node)
  else (evaluating.reads ??= new Set()).add(node)
}

/** Evaluate a `computed`: what `getter` reads is what `node` read. */
export function evaluate<T>(node: RenderNode, getter: () => T): T {
  const outer = evaluating
  evaluating = node
  node.reads = null
  try {
    return getter()
  } finally {
    evaluating = outer
  }
}

/** A value that an element leaves in its template ref: the element, or nothing. */
export const isNodeOrNone = (value: unknown): boolean =>
  value === null || value === undefined || (typeof value === 'object' && 'nodeType' in value)
