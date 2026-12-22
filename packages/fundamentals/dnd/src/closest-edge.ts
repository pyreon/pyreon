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
// (a devDependency used only as the test oracle).

/** The pointer position, as pragmatic-drag-and-drop's `input` reports it. */
export interface PointerPosition {
  readonly clientX: number
  readonly clientY: number
}

/** The drop target data `getData` returns: string keys plus private symbols. */
export type TargetData = Record<string | symbol, unknown>

const CLOSEST_EDGE = Symbol('pyreon.dnd.closestEdge')

/** Distance from the pointer to one side of the rect, measured on that side's axis. */
function distanceTo(edge: DropEdge, rect: DOMRect, pointer: PointerPosition): number {
  switch (edge) {
    case 'top':
      return Math.abs(pointer.clientY - rect.top)
    case 'bottom':
      return Math.abs(rect.bottom - pointer.clientY)
    case 'left':
      return Math.abs(pointer.clientX - rect.left)
    case 'right':
      return Math.abs(rect.right - pointer.clientX)
  }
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
  let bestDistance = 0
  for (const edge of allowedEdges) {
    const distance = distanceTo(edge, rect, pointer)
    // The first edge always counts, so a NaN distance cannot leave the result
    // empty; after it, only a strictly smaller distance replaces it.
    if (best === null || distance < bestDistance) {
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
  options: { element: Element; input: PointerPosition; allowedEdges: readonly DropEdge[] },
): TargetData {
  const edge = closestEdge(options.element.getBoundingClientRect(), options.input, options.allowedEdges)
  return { ...data, [CLOSEST_EDGE]: edge }
}

/** The edge {@link attachClosestEdge} stored in `data`, or `null` when there is none. */
export function extractClosestEdge(data: TargetData): DropEdge | null {
  const edge = data[CLOSEST_EDGE]
  return isDropEdge(edge) ? edge : null
}

function isDropEdge(value: unknown): value is DropEdge {
  return value === 'top' || value === 'bottom' || value === 'left' || value === 'right'
}
