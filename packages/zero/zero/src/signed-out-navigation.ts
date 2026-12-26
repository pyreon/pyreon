import { type ResolvedRoute, stringifyQuery } from '@pyreon/router'
import { isSignedOut } from './signed-out-mark'

/**
 * The navigation guard for a sign-out zero did not send itself (the app
 * called an API route, or a route's loader ended the session): the page it
 * navigates to loads as a document, and `startSignedOut` (signed-out.ts) clears
 * there.
 */
export function signedOutNavigation(
  base: string,
  assign: (href: string) => void = (href) => globalThis.location.assign(href),
): (to: ResolvedRoute) => boolean | undefined {
  // Still there when the page starts: this browser does not let it go, and
  // loading documents for it would never end.
  if (isSignedOut()) return () => undefined

  return (to) => {
    if (!isSignedOut()) return undefined
    // Without the hash: to the page on screen it would scroll, not load.
    assign(`${base}${to.path}${stringifyQuery(to.query as Record<string, string>)}`)

    return false
  }
}
