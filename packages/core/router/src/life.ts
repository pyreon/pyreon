import type { NavigationGuard, Router, RouterInstance } from './types'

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

/**
 * @internal A global guard that is asked twice: with the others, and when the steps of
 * the records have run, before any loader. By then it is known what they did.
 */
export function _askAgain(router: Pick<Router, 'beforeEach'>, guard: NavigationGuard): void {
  router.beforeEach(guard)
  ;(router as RouterInstance)._askAgain = guard
}

/**
 * @internal What a client waits for before it hydrates the page the server
 * sent: the guards have decided, the code of the route is there, and a loader
 * whose data did not come along has answered (`hasData`: the data is another
 * address's, so nothing is asked for). A failure ends the wait, too: the
 * router shows it.
 *
 * `false`: the markup is not the page's any more, because the visitor signed
 * out or went elsewhere, or the app is gone. Mount afresh.
 */
export async function _beforeHydration(router: RouterInstance, hasData: boolean): Promise<boolean> {
  const isAlive = _lifeOf(router)
  const at = router._currentPath.peek()
  // Nothing is on the screen when the markup is not of a page: a text that says that the app loads.
  // pyreon-lint-disable-next-line pyreon/no-dom-in-setup, pyreon/no-window-in-ssr -- called by a client entry, never during a render
  if (document.querySelector('[data-pyreon-router-view]:not(:empty)')) router._shows = 'drawn'
  await Promise.allSettled([router.preloadComponents(at), hasData || router._loadFirst()])
  // The views take it over, and say what they show: this page, another one, or nothing.
  if (router._shows === 'drawn') router._shows = undefined

  return isAlive() && router._currentPath.peek() === at
}
