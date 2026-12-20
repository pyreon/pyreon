import type { ComponentFn, Props } from '@pyreon/core'
import { h, lazy } from '@pyreon/core'

/**
 * A page's own `error` export as a route `errorComponent` in a code-split
 * routes module (fs-router generates the call). The error page's chunk loads
 * when it is first needed: the browser shows it once loaded, and a server render
 * waits for it. Creating the lazy component on first render (not here) keeps a
 * route whose page never fails from loading its error page at all.
 */
export function _errorPage(load: () => Promise<{ error: ComponentFn }>): ComponentFn {
  let page: ComponentFn | undefined
  return (props: Props) => h((page ??= lazy(() => load().then((m) => ({ default: m.error })))), props)
}
