/**
 * Where the current render sits in the TREE, for server code that must rank
 * what components registered by tree position rather than by when they ran,
 * and drop what a subtree registered once that subtree is no longer in the
 * document. A streamed render's late Suspense boundaries resolve in any order,
 * but each takes a slot where it sits: its fallback renders under
 * `[...slot, 0]`, its content under `[...slot, 1]`. Compare paths element by
 * element (a shorter prefix first).
 *
 * `live()` turns false for good once the subtree is gone from the document: a
 * fallback when its boundary swaps the content in; a boundary's content when
 * the boundary times out, throws or is aborted (the fallback stays); anything
 * nested in either. `fallback` is true inside a fallback (at any depth).
 *
 * `undefined` outside a render. `@pyreon/server`'s stream mode uses it to
 * resolve `useHead()` like string mode and the client.
 *
 * Lives in its own module so `@pyreon/runtime-server/internal` can export it
 * without the renderer; the renderer installs the reader (`_setRenderPositionReader`).
 */
export interface RenderSlot {
  readonly path: readonly number[]
  /** Rendered inside a Suspense fallback (at any depth). */
  readonly fallback: boolean
  /** Whether the subtree this slot is in is still part of the document. */
  live(): boolean
}

type Reader = () => RenderSlot | undefined

/**
 * Also on `globalThis`, like the state in `request-scope.ts`: a server can hold
 * this module twice, and the copy that `./internal` gives has no renderer.
 */
const READER: unique symbol = Symbol.for('pyreon.request.renderPosition') as never
const shared = globalThis as { [READER]?: Reader }
let reader: Reader | undefined

export function _renderPosition(): RenderSlot | undefined {
  return (reader ?? shared[READER])?.()
}

/** @internal Installed once by the renderer, which owns the request context. */
export function _setRenderPositionReader(read: Reader): void {
  reader = read
  shared[READER] = read
}
