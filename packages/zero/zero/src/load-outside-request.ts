// Load an app module outside the active server request (client-safe).
//
// `@pyreon/runtime-server` publishes `__PYREON_LOAD_OUTSIDE_REQUEST__`: the
// load runs with no request frame active, so the module's top-level code (a
// startup `registerErrorHandler`, `setSSRColorModeDefault`) belongs to the process
// and not to the request that first loaded it (on Node a module first imported
// during a request evaluates in that request's async context). Without the
// renderer (a browser) the load runs as is. `typeof`, not truthiness: page
// markup can make a `__PYREON_*` global an element.

/** `load()`, run outside any server request when the renderer is present. */
export function loadOutsideRequest<T>(load: () => Promise<T>): Promise<T> {
  const out: unknown = (globalThis as { __PYREON_LOAD_OUTSIDE_REQUEST__?: unknown }).__PYREON_LOAD_OUTSIDE_REQUEST__

  return typeof out === 'function' ? (out as (l: () => Promise<T>) => Promise<T>)(load) : load()
}
