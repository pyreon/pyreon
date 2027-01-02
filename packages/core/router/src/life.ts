import { untrack } from '@pyreon/reactivity'
import { lacksData } from './loader-data-store'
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
 * @internal Before a client mounts a page that no server has drawn: when the
 * middleware of the page runs on the server, it is asked before anything of the
 * page shows, as on a click. Every other first page is loaded when it is
 * mounted. Not again after a failure, which is on the screen then.
 */
export function _askFirst(router: Router): void {
  const { _initialError: failure, _routeAtPath: route, _visit: visit } = router as RouterInstance
  if (!failure.peek() && untrack(route).matched.some((record) => record.hasServerMiddleware)) void visit(true)
}

/**
 * @internal What a client waits for before it hydrates the page the server
 * sent: the guards have decided, the code of the route is there, and a loader
 * whose data did not come along has answered (`hasData`: the data is another
 * address's, so nothing is asked for). A failure ends the wait, too: the
 * router shows it. A refusal does not: the page of the server stays as it is,
 * with nothing of the app running in it, until a navigation has a page to show.
 * Unless there is no page to keep: the server refused it as well, or sent none
 * (a client-only app with something in its container while it starts).
 *
 * A navigation away that starts meanwhile and comes to nothing leaves the page
 * where it was, so the router asks for it again (`endNavigation`), and it is
 * hydrated then. While it decides, the page waits for its data as well, because
 * that navigation goes first.
 *
 * `false`: the markup is not the page's any more, because the visitor signed
 * out or went elsewhere, a guard chose another not-found page, or the app is
 * gone. Mount afresh.
 */
export async function _beforeHydration(router: RouterInstance, hasData: boolean): Promise<boolean> {
  const { _currentPath: path, _initialGate: gate, _initialError: failure, _guardNotFound: served } = router
  const isAlive = _lifeOf(router)
  const at = path.peek()
  router._isHeld = true
  // Refused (`null`: or a navigation is still on its way, or out of this document), or the data comes after a navigation.
  const isHeld = (): boolean | undefined =>
    isAlive() && (gate.peek() ? failure.peek() === null || failure.peek()?.isRefused : !hasData && router._busy() > 0 && lacksData(router))
  // Nothing is on the screen when the markup is not of a page: a text that says that the app loads.
  // pyreon-lint-disable-next-line pyreon/no-dom-in-setup, pyreon/no-window-in-ssr -- called by a client entry, never during a render
  const isDrawn = document.querySelector('[data-pyreon-router-view]:not(:empty)') !== null
  if (isDrawn) router._shows = 'drawn'
  let isSame = true
  while (isSame) {
    await Promise.allSettled([router.preloadComponents(at), hasData || router._loadFirst()])
    if (!isHeld()) break
    if (isDrawn) {
      await new Promise<void>((resolve) => {
        const look = (): void => void (isHeld() || resolve())
        // The signals are the router's own, so this ends with it.
        failure.subscribe(look)
        // Every navigation counts itself there when it starts, and last of all when it ends.
        router._loadingSignal.subscribe(look)
      })
    }
    // It is still the page of the server, unless its own steps refused it, or another one has come.
    isSame = router._shows === 'drawn' && path.peek() === at
  }
  // The views take it over, and say what they show: this page, another one, or nothing.
  if (router._shows === 'drawn') router._shows = undefined
  router._isHeld = false

  // Another not-found page than the server's: the guards of the browser chose it.
  return isSame && isAlive() && path.peek() === at && router._guardNotFound === served
}

/** Whether the page that shows has replaced an error: its first load was refused, or failed. Asked in an `afterEach`. */
export const _isAfterError = (router: Router): boolean => (router as RouterInstance)._isAfterError === true
