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
import type { GuardNotFoundHost, GuardNotFoundPages, GuardStepOutcome, ResolvedRoute, RouteRecord } from './types'

type Threw = Extract<GuardStepOutcome, { action: 'threw' }>

/** `notFound()`'s realm-shared brand: `isNotFoundError` without importing `./not-found`. */
const NOT_FOUND = Symbol.for('pyreon.notFound')

const isNotFound = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as Record<symbol, unknown>)[NOT_FOUND] === true

/**
 * The path the not-found page for `to` is looked up for when the record at
 * `depth` of `to.matched` (0: a global guard) denied it, or `null` when
 * there is none. The page is the one a loader's `notFound()` renders (the
 * deepest `notFoundComponent`, inside its layouts; a catch-all route is never
 * chosen), looked up for the deepest layout above the denier whose not-found
 * chain runs only through layouts above it, else for `/`. So nothing of the
 * denier or below renders.
 */
function notFoundAt(host: GuardNotFoundHost, to: ResolvedRoute, depth: number): string | null {
  const above = to.matched.slice(0, depth)
  const paths = ['/']
  let parent = ''
  for (const r of above) {
    parent = r.path.startsWith('/') ? r.path : `${parent}/${r.path}`.replace(/\/+/g, '/')
    paths.unshift(parent)
  }

  return (
    paths.find((at) => {
      const chain = host.page(to, { path: to.path, at }).matched
      // Every record but the not-found leaf is a layout above the denier (or
      // the default chrome around a layout-less not-found page).
      return chain.length > 0 && chain.every((r, i) => i === chain.length - 1 || !r.children || above.includes(r))
    }) ?? null
  )
}

/**
 * The records of `to` with a step that RAN before the first denial: every
 * record's middleware runs before any `beforeEnter`, and those before any
 * global guard. The step that denied is not counted, an earlier one of the
 * same record is.
 */
function ranBefore(to: ResolvedRoute, { pos = 0, nth = 0 }: Threw): Set<RouteRecord> {
  const ran = new Set<RouteRecord>()
  const count = (r: RouteRecord, i: number, steps: unknown, denier: number): void => {
    if ([steps || []].flat().length > 0 && (i < denier || (i === denier && nth > 0))) ran.add(r)
  }
  for (const [i, r] of to.matched.entries()) {
    count(r, i, r.middleware, pos < 0 ? ~pos : Infinity)
    count(r, i, r.beforeEnter, pos < 0 ? -1 : pos)
  }

  return ran
}

/**
 * The steps of `page`'s chain that the denied navigation has NOT run yet,
 * each once, in the navigation's order, with the page as `to`. The page's
 * records are `to`'s above the step that denied (`notFoundAt`; the default
 * chrome and the not-found leaf have no steps), so their middleware already
 * ran; their `beforeEnter` still has to run when a middleware denied; the
 * global guards after the denier always do. A `threw` outcome carries the
 * step (`pos`) in the denied route's own numbering. Adds the records whose
 * steps ran to `ran`.
 */
async function runRest(
  host: GuardNotFoundHost,
  { to, page, from }: { to: ResolvedRoute; page: ResolvedRoute; from: ResolvedRoute },
  pos: number,
  ran: Set<RouteRecord>,
): Promise<GuardStepOutcome> {
  if (pos < 0) {
    for (const r of page.matched) {
      for (const guard of [r.beforeEnter || []].flat()) {
        const result = await host.run(guard, page, from, Math.max(0, to.matched.indexOf(r)))
        if (result.action !== 'continue') return result
        ran.add(r)
      }
    }
  }

  return host.runGlobals(page, from)
}

/** Development: the routes whose bare 404 was explained (weak: gone with the router's records). */
const explained = new WeakSet<RouteRecord>()

/** Development: say once per route why its denial is a bare 404 although the app has a not-found page. */
function explainBare(to: ResolvedRoute, ran: RouteRecord | undefined): void {
  const leaf = to.matched[to.matched.length - 1]!
  if (explained.has(leaf)) return
  explained.add(leaf)
  // oxlint-disable-next-line no-console
  // pyreon-lint-disable-next-line pyreon/dev-guard-warnings -- the one caller asks for development, so production has no call
  console.warn(
    `[Pyreon Router] notFound() refused "${to.path}" after ${ran ? `a step of the matched route "${ran.path}" (its middleware or a beforeEnter)` : 'another global guard'} had run, so the answer is a bare 404 (in the browser: the navigation is cancelled), not the app's not-found page: what that step loaded could be in the page. To get the page: load data in the route's loader, which never runs for a refused route; give a layout whose own steps approve its own notFoundComponent, so the page renders inside it; and refuse in the first step that runs (the middleware of all matched routes, then their beforeEnter, then the global guards).`,
  )
}

/**
 * A guard or route middleware threw `notFound()` for `to` (`threw`): the
 * not-found page above the record that denied (`notFoundAt`). A denied
 * navigation is ONE run: no step runs twice.
 *
 * The page renders only if NOTHING of the app ran before the denial but the
 * steps of the page's own layouts: no step of another matched record, and no
 * other global guard. The page shares the request's state (stores, middleware
 * data), so what such a step loaded for the refused route could be in its HTML
 * or its transfer, and the guard that refuses cannot know: a child's
 * middleware runs before its parent's `beforeEnter`. The denial is then bare.
 * What the page's own layouts' steps wrote stays, and so do the denier's own
 * writes: decide before you write protected data.
 *
 * The steps of the page's chain that had not run yet run once (`runRest`); the
 * denier never runs again. Of those, a redirect wins, except to the URL being
 * asked for, which a document load would follow for ever: that denial is bare.
 * A second `notFound()` falls to the next not-found page further out, or to
 * the bare denial when there is none; a cancel refuses the page, so the denial
 * stays bare (the `threw` outcome of the first `notFound()`, as when there is
 * no page, or the step cannot have one, a `beforeLeave`). Any other error is
 * the navigation's error, as on any route: the server answers it as an
 * error (500), the browser reports it (`onError`). The denied route's loaders
 * never run; the page's run once, after this.
 */
async function guardNotFoundPage(
  host: GuardNotFoundHost,
  to: ResolvedRoute,
  from: ResolvedRoute,
  first: Threw,
): ReturnType<GuardNotFoundPages> {
  const n = to.matched.length
  const ran = ranBefore(to, first)
  let threw = first
  let previous: string | null = null
  // The loop ends: each further `notFound()` comes from a step after the
  // last one (`runRest` only runs steps that had not run), and its page must
  // lie further out than the last one's.
  while (isNotFound(threw.error) && threw.pos !== undefined) {
    const { pos } = threw
    const at = notFoundAt(host, to, pos < 0 ? ~pos : pos < n ? pos : 0)
    if (at === null || at === previous) break
    previous = at
    // With `to`'s middleware data: what the page's own layouts wrote, and the denier.
    const page = host.page(to, { path: to.path, at })
    const leaked = to.matched.find((r) => ran.has(r) && !page.matched.includes(r))
    if (leaked || pos > n) {
      if (process.env.NODE_ENV !== 'production') explainBare(to, leaked)
      break
    }
    const outcome = await runRest(host, { to, page, from }, pos, ran)
    if (outcome.action === 'continue') return page
    if (outcome.action === 'cancel') return first
    if (outcome.action === 'redirect') return withoutHash(outcome.target) === withoutHash(host.href) ? first : outcome
    threw = outcome
  }

  return threw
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
