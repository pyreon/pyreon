import type { ComponentFn } from '@pyreon/core'
import { lazy } from '@pyreon/core'

/**
 * A page's own `error` export as a route `errorComponent` in a code-split
 * routes module (fs-router generates the call): a lazy component, so the error
 * page's chunk loads when it is first shown (core `lazy()` loads on first
 * use). The browser shows it once loaded, and a server render waits for it.
 */
export function _errorPage(load: () => Promise<{ error: ComponentFn }>): ComponentFn {
  return lazy(() => load().then((m) => ({ default: m.error })))
}
