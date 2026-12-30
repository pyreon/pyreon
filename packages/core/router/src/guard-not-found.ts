/**
 * A guard's `notFound()` page (#5114), as a VALUE the app passes:
 * `createRouter({ guardNotFound: guardNotFoundPages() })`. A router without
 * it keeps the bare outcome (the server's bare 404, a cancelled client
 * navigation), and its bundle does not carry the page selection (the
 * `serverData()` / `routerTabs()` pattern, #4702).
 *
 * This module has no runtime import: what it needs of the router comes
 * through the host (`GuardNotFoundHost`), so the browser chunk that loads it
 * on the first denial moves no module out of the bundle every route loads.
 */
import type { GuardNotFoundHost, GuardNotFoundPages, Refusal, ResolvedRoute, RouteRecord } from './types'

/** `notFound()`'s realm-shared brand: `isNotFoundError` without importing `./not-found`. */
const NOT_FOUND = Symbol.for('pyreon.notFound')

const isNotFound = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as Record<symbol, unknown>)[NOT_FOUND] === true

/**
 * The path the not-found page for `to` is looked up for when a step below the
 * layouts `above` denied it, or `null` when there is none. The page is the one
 * a loader's `notFound()` renders (the deepest `notFoundComponent`, inside its
 * layouts; a catch-all route is never chosen): the closest one whose chain runs
 * only through `above`. So nothing of the denier or below renders. A route
 * group has the path of what is around it, so its own page is stepped over.
 */
function notFoundAt(host: GuardNotFoundHost, to: ResolvedRoute, above: RouteRecord[]): string | null {
  const paths = ['/']
  let parent = ''
  for (const r of above) {
    parent = r.path.startsWith('/') ? r.path : `${parent}/${r.path}`.replace(/\/+/g, '/')
    paths.unshift(parent)
  }

  const found = paths.flatMap((path) => {
    let last: readonly RouteRecord[] | undefined
    for (let nth = 0; ; nth++) {
      const at = nth ? `${path}#${nth}` : path
      const chain = host.page(to, { path: to.path, at }).matched.at(-1)?._notFoundOf
      if (!chain || chain === last) return []
      last = chain
      // Every layout that the page belongs to is above the denier. fs-router
      // gives the page of a layout to each page in it too, which has no children.
      if (chain.every((r) => !(r.layout || r.children) || above.includes(r))) return [{ at, nth, depth: chain.length }]
    }
  })

  return found.sort((a, b) => b.depth - a.depth || a.nth - b.nth)[0]?.at ?? null
}

const hasSteps = (r: RouteRecord): boolean => [r.middleware || [], r.beforeEnter || []].flat().length > 0

/** Development: the routes whose bare 404 was explained (weak: gone with the router's records). */
const explained = new WeakSet<RouteRecord>()

/** Development: say once per route why its denial is a bare 404 although the app has a not-found page. */
function explainBare(to: ResolvedRoute, ran: RouteRecord | undefined): void {
  const leaf = to.matched[to.matched.length - 1]!
  if (explained.has(leaf)) return
  explained.add(leaf)
  const what = ran ? `a step of the matched route "${ran.path}" (its middleware or a beforeEnter)` : 'an earlier step of the same route, or an earlier global guard,'
  // oxlint-disable-next-line no-console
  // pyreon-lint-disable-next-line pyreon/dev-guard-warnings -- the one caller asks for development, so production has no call
  console.warn(
    `[Pyreon Router] notFound() refused "${to.path}" after ${what} had run, so the answer is a bare 404 (in the browser: the navigation is cancelled), not the app's not-found page: what that step loaded could be in the page. To get the page: load data in the route's loader, which never runs for a refused route; give a layout whose own steps approve its own notFoundComponent, so the page renders inside it; and refuse in the route's first step (its middleware runs before its beforeEnter).`,
  )
}

/**
 * A guard or route middleware threw `notFound()` for `to`: the
 * not-found page above the record that denied (`notFoundAt`). A denied
 * navigation is ONE run: no step runs twice, and none after the denier.
 *
 * The page's layouts are above the denier, so all their steps have run and
 * approved, and so have the global guards when a record denied. What they
 * wrote stays, and so do the denier's own writes: decide before you write
 * protected data. The page renders only if nothing else ran: no step of
 * another record, no earlier step of the denying record, and no global guard
 * before one that denies. The page shares the request's state (stores,
 * middleware data), so what such a step loaded for the refused route could be
 * in its HTML or its transfer, and the denier cannot know. The denial is then
 * bare (the `threw` outcome, as when there is no page, or for a `beforeLeave`,
 * which has none).
 *
 * The global guards that nobody has asked yet (those after a global one that
 * denies) are asked for the page. A redirect wins, except to the URL being
 * asked for, which a document load would follow for ever: that denial is bare.
 * A cancel or a second `notFound()` refuses the page: bare, too. Any other
 * error is the navigation's error, as on any route: the server answers it as
 * an error (500), the browser reports it (`onError`). The denied route's
 * loaders never run; the page's run once, after this.
 *
 * The same for a layout around the not-found page of an address without a page
 * that says `false` to the browser's first page (`Refusal`). A browser has one
 * visitor, so there it does not matter what ran before.
 */
async function guardNotFoundPage(host: GuardNotFoundHost, to: ResolvedRoute, from: ResolvedRoute, refusal: Refusal): ReturnType<GuardNotFoundPages> {
  const { pos } = refusal
  const isThrown = refusal.action === 'threw'
  if (pos === undefined || (isThrown && !isNotFound(refusal.error))) return refusal
  const before = to.matched.slice(0, pos)
  // All records have run: a global guard that was added meanwhile denies, and it stands above every one of them.
  const at = notFoundAt(host, to, pos < to.matched.length ? before : [])
  if (at === null) return refusal
  // With `to`'s middleware data: what the page's own layouts wrote, and the denier.
  const page = host.page(to, { path: to.path, at })
  const ran = before.find((r) => hasSteps(r) && !page.matched.includes(r))
  if (isThrown && (ran || refusal.nth)) {
    if (process.env.NODE_ENV !== 'production') explainBare(to, ran)

    return refusal
  }
  const outcome = await host.runGlobals(page, from)
  if (outcome.action === 'continue') return page
  if (outcome.action === 'cancel') return refusal

  return outcome.action === 'redirect' && withoutHash(outcome.target) === withoutHash(host.href) ? refusal : outcome
}

const withoutHash = (path: string): string => path.split('#', 1)[0]!

/**
 * The router's `guardNotFound` option: a guard's or route middleware's
 * `notFound()` renders the app's not-found page inside the layouts above the
 * record that denied (#5114), in one run of the navigation's steps (see
 * `guardNotFoundPage`). `@pyreon/server` and zero pass it to their server
 * routers, and `lazyGuardNotFoundPages` to their browser routers; SSG passes
 * neither (a guard-denied path is not prerendered).
 *
 * @example
 * const router = createRouter({ routes, guardNotFound: guardNotFoundPages() })
 */
export function guardNotFoundPages(): GuardNotFoundPages {
  return guardNotFoundPage
}
