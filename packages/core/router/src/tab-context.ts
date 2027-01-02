import { createContext, useContext } from '@pyreon/core'
import type { Router } from './types'

/**
 * Where in the views of `router` a subtree is: `depth` is the matched record
 * that its next `RouterView` shows, so the page around it is the record before
 * that. `tab`: the tab of a tab-bar router (`createRouter({ tabs:
 * routerTabs([...]) })`) it belongs to; its views and hooks read THAT tab's
 * stack, so a hidden tab keeps rendering its own page while another one is
 * active. Provided by each `RouterView` and by `router.withTab()`.
 */
export interface ViewScope {
  router: Router
  tab: string | null
  depth: number
  /** In a tab, beside its view: the scope around the tab. A component there belongs to the layout that holds the tab, whatever the tab shows. */
  around?: ViewScope
}

export const ViewScopeContext = createContext<ViewScope | null>(null)

/** The scope of the component that calls it: outside every view of `router`, the start of its chain. */
export function viewScopeOf(router: Router): ViewScope {
  const scope = useContext(ViewScopeContext)

  return scope?.router === router ? scope : { router, tab: null, depth: 0 }
}
