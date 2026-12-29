import { isLazy, type Router, type RouterInstance } from './types'

/** Have `router` note what its views show, for {@link _shownRoutes}. Call it before the render. */
export function _noteViews(router: Router): void {
  ;(router as RouterInstance)._views = new Map()
}

/**
 * The route files whose layout or page a server answer shows, from the outermost layout to the page: the ids that
 * `lazy(…, { hmrId })` gave them. A route that threw and whose `errorComponent` stands in for it is not among them, and
 * neither is what would be inside it. None for a refused page, whose routes stay hidden.
 *
 * Asked while a stream is still rendering, a view that has not rendered yet counts as shown.
 */
export function _shownRoutes(router: Router): string[] {
  const { _views, currentRoute } = router as RouterInstance
  const files: string[] = []
  for (const record of currentRoute().matched) {
    if (_views?.get(record)?.boundaryErrored) break
    // A group has no component: its child stands in its place.
    if (isLazy(record.component) && record.component._hmrId) files.push(record.component._hmrId)
  }

  return files
}
