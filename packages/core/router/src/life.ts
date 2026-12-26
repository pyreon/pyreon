import type { Router, RouterInstance } from './types'

/**
 * @internal Ask before the first wait, and call the answer before anything is
 * written after it: whether this is still the life of the router the work
 * started in. `resetScope()` and `destroy()` end one (`_cancel`), so what the
 * work loaded, read or was given is not the page's any more, and is dropped.
 * A newer navigation does not end it: a step of one asks for its turn as well.
 *
 * const alive = _lifeOf(router)
 * await router.preloadComponents(path)
 * if (alive()) hydrateLoaderData(router, data)
 */
export function _lifeOf(router: Router | RouterInstance): () => boolean {
  const { _loaderInflight: flights } = router as RouterInstance

  // `_cancel` replaces the map and nothing else does.
  return () => flights === (router as RouterInstance)._loaderInflight
}
