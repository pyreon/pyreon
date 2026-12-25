import type { DropEdge } from './types'

// ─── Closest-edge detection ─────────────────────────────────────────────────
// Which side of a drop target the pointer is nearest to. `getData` of a drop
// target stores the edge in the target's data on every drag event, and the
// target's handlers read it back from `self.data`.
//
// The edge is stored under a module-private symbol, so it never collides with
// a consumer's own keys and nothing outside this module can read or forge it.
//
// An independent implementation written from the documented behaviour of
// `attachClosestEdge` / `extractClosestEdge` in
// `@atlaskit/pragmatic-drag-and-drop-hitbox` (Apache-2.0); no upstream source
// is copied. `tests/closest-edge.test.ts` checks it against that package
// (a devDependency: the oracle in that test, and the hand-rolled baseline in
// `bench/dnd-wrapper-tax.ts`).
//
// One difference: an edge that is not a `DropEdge` (possible only from untyped
// code) is ignored here, where upstream throws.

/** The pointer position, as pragmatic-drag-and-drop's `input` reports it. */
export interface PointerPosition {
  readonly clientX: number
  readonly clientY: number
}

const CLOSEST_EDGE = Symbol('closestEdge')

/** The drop target data `getData` returns: the consumer's keys plus the private edge. */
export type TargetData = Record<string | symbol, unknown> & {
  [CLOSEST_EDGE]?: DropEdge | null
}

/**
 * The allowed edge nearest to the pointer. On a tie the edge listed first in
 * `allowedEdges` wins, so the caller's order is the tie-break. `null` when no
 * edge is allowed.
 */
export function closestEdge(
  rect: DOMRect,
  pointer: PointerPosition,
  allowedEdges: readonly DropEdge[],
): DropEdge | null {
  let best: DropEdge | null = null
  let bestDistance = Infinity
  for (const edge of allowedEdges) {
    // Distance to that side, measured on its own axis.
    const at = edge === 'top' || edge === 'bottom' ? pointer.clientY : pointer.clientX
    const distance = Math.abs(at - rect[edge])
    if (distance < bestDistance) {
      best = edge
      bestDistance = distance
    }
  }

  return best
}

/**
 * Returns a copy of `data` carrying the allowed edge of `element` nearest to
 * the pointer. `data` itself is not changed. Read the edge back with
 * {@link extractClosestEdge}.
 */
export function attachClosestEdge(
  data: TargetData,
  element: Element,
  pointer: PointerPosition,
  allowedEdges: readonly DropEdge[],
): TargetData {
  return {
    ...data,
    [CLOSEST_EDGE]: closestEdge(element.getBoundingClientRect(), pointer, allowedEdges),
  }
}

/** The edge {@link attachClosestEdge} stored in `data`, or `null` when there is none. */
export function extractClosestEdge(data: TargetData): DropEdge | null {
  return data[CLOSEST_EDGE] ?? null
}
