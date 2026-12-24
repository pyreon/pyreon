type Load = <T>(load: () => Promise<T>) => Promise<T>

/**
 * @internal Run a dynamic import outside the server request that asks for it.
 *
 * On Node a module evaluates in the async context of its first importer, so
 * the top-level code of a lazy chunk would belong to the first request that
 * shows it: an `effect()` or `computed()` there ends with that request, for
 * every later one too. `@pyreon/runtime-server` publishes the way out; without
 * it (a browser) the load runs as it is. `typeof`, not truthiness: page markup
 * can make a `__PYREON_*` global an element.
 */
export const _loadOutsideRequest: Load = (load) => {
  const out: unknown = (globalThis as { __PYREON_LOAD_OUTSIDE_REQUEST__?: unknown })
    .__PYREON_LOAD_OUTSIDE_REQUEST__

  return typeof out === 'function' ? (out as Load)(load) : load()
}
