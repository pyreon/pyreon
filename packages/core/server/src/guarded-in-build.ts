import type { ResolvedRoute, Router } from '@pyreon/router'
import { isIslandsOnlyMeta } from './render-page'
import { routeChainApproved } from './transfer-script'

/**
 * For a build that writes pages as files, once `renderPage` answered: did a
 * guard or route middleware decide about the page, and who asks it again?
 *
 * It ran without a visitor, so a refusal or another path is an answer for
 * nobody, and no file may hold it. `'browser'`: the app starts on the page and
 * runs the guard. `'nobody'`: an islands-only page starts no app. `undefined`:
 * the page was let through, or the redirect is a loader's or the route's own
 * `redirect`, the same for everybody.
 */
export function _guardedInBuild(router: Router, answer: 'page' | 'redirect'): 'browser' | 'nobody' | undefined {
  if (routeChainApproved(router)) return undefined
  // Without the gate: `currentRoute()` hides the chain that was refused.
  const { matched, meta } = (router as unknown as { _routeAtPath: () => ResolvedRoute })._routeAtPath()
  if (answer === 'redirect' && matched.at(-1)?.redirect !== undefined) return undefined

  return isIslandsOnlyMeta(meta as Record<string, unknown>) ? 'nobody' : 'browser'
}
