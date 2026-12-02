/**
 * The current render's position in TREE order, for server code that must rank
 * what components registered by where they sit in the tree rather than by when
 * they ran: a streamed render's late Suspense boundaries resolve in any order,
 * but each takes a slot where it sits, and everything rendered inside it is
 * ranked under that slot. Compare positions element by element (a shorter
 * prefix first). `undefined` outside a render. `@pyreon/server`'s stream mode
 * uses it to resolve `useHead()` like string mode and the client.
 *
 * Lives in its own module so `@pyreon/runtime-server/internal` can export it
 * without the renderer; the renderer installs the reader (`_setRenderPositionReader`).
 */
let reader: () => readonly number[] | undefined = () => undefined

export function _renderPosition(): readonly number[] | undefined {
  return reader()
}

/** @internal Installed once by the renderer, which owns the request context. */
export function _setRenderPositionReader(read: () => readonly number[] | undefined): void {
  reader = read
}
