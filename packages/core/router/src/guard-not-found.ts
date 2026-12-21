/**
 * A guard's `notFound()` page (#5114), as a VALUE the app passes:
 * `createRouter({ guardNotFound: guardNotFoundPages() })`. A router without
 * it keeps the bare outcome (the server's bare 404, a cancelled client
 * navigation), and its bundle does not carry the page selection (the
 * `serverData()` / `routerTabs()` pattern, #4702).
 */
import { isNotFoundError } from './not-found'
import { resolveLoaderNotFound } from './match'
import type { GuardNotFoundHost, GuardNotFoundPages, GuardNotFoundPagesOptions, GuardStepOutcome, ResolvedRoute, RouteRecord } from './types'

/** The host, with the app's `onDenial` (`GuardNotFoundPagesOptions`). */
type PageHost = GuardNotFoundHost & GuardNotFoundPagesOptions

/**
 * The path the not-found page for `to` is looked up for when the record at
 * `depth` of `to.matched` (0: a global guard) denied it, or `null` when
 * there is none. The page is the one a loader's `notFound()` renders (the
 * deepest `notFoundComponent`, inside its layouts; a catch-all route is never
 * chosen), looked up for the deepest layout above the denier whose not-found
 * chain runs only through layouts above it, else for `/`. So nothing of the
 * denier or below renders.
 */
function notFoundAt(host: PageHost, to: ResolvedRoute, depth: number): string | null {
  const above = to.matched.slice(0, depth)
  const paths = ['/']
  let parent = ''
  for (const r of above) {
    parent = r.path.startsWith('/') ? r.path : `${parent}/${r.path}`.replace(/\/+/g, '/')
    paths.unshift(parent)
  }

  return (
    paths.find((at) => {
      const chain = resolveLoaderNotFound(to, host.routes, { path: to.path, at }).matched
      // Every record but the not-found leaf is a layout above the denier (or
      // the default chrome around a layout-less not-found page).
      return chain.length > 0 && chain.every((r, i) => i === chain.length - 1 || !r.children || above.includes(r))
    }) ?? null
  )
}

/**
 * Run the guards of `page` that have not run yet: the `beforeEnter` of its
 * records not `done.approved` (each added once it approves), then the global
 * guards from `done.next`. A `threw`
 * outcome carries the step (`pos`) in the denied route's own numbering.
 */
async function approve(
  host: PageHost,
  to: ResolvedRoute,
  page: ResolvedRoute,
  from: ResolvedRoute,
  done: { approved: Set<RouteRecord>; next: number },
): Promise<GuardStepOutcome> {
  const { approved } = done
  for (const r of page.matched) {
    if (approved.has(r) || !r.beforeEnter) continue
    for (const guard of [r.beforeEnter].flat()) {
      const outcome = await host.run(guard, page, from)
      if (outcome.action !== 'continue') return outcome.action === 'threw' ? { ...outcome, pos: to.matched.indexOf(r) } : outcome
    }
    approved.add(r)
  }
  for (let k = done.next; k < host.guards.length; k++) {
    const outcome = await host.run(host.guards[k]!, page, from)
    if (outcome.action !== 'continue') return outcome.action === 'threw' ? { ...outcome, pos: to.matched.length + k } : outcome
  }

  return { action: 'continue' }
}

/**
 * A guard or route middleware threw `notFound()` for `to` at step `pos`
 * (`GuardStepOutcome`'s `threw`). The not-found page above the record that
 * denied (`notFoundAt`), once ITS guards approve: the `beforeEnter` of its
 * layouts that has not run yet, then the global guards still to run, each
 * called with the page as `to`. A redirect wins; another `notFound()` moves
 * the denier up. Anything else they end with (a cancel, a thrown error)
 * refuses the page, so the denial stays bare: the `threw` outcome of the
 * last `notFound()`, as when there is no page (or the step cannot have one,
 * a `beforeLeave`). `onDenial` runs at each denial a page is looked up for,
 * before that page's guards.
 */
async function guardNotFoundPage(
  host: PageHost,
  to: ResolvedRoute,
  from: ResolvedRoute,
  error: unknown,
  pos: number | undefined,
): ReturnType<GuardNotFoundPages> {
  const n = to.matched.length
  // A middleware denial: no `beforeEnter` ran yet. A `beforeEnter` one: the
  // records above it approved. A global one: every record did.
  const done = {
    approved: new Set(pos === undefined || pos < 0 ? [] : to.matched.slice(0, pos)),
    next: pos !== undefined && pos >= n ? pos - n + 1 : 0,
  }
  while (isNotFoundError(error) && pos !== undefined) {
    const at = notFoundAt(host, to, pos < 0 ? ~pos : pos < n ? pos : 0)
    if (at === null) break
    const page = resolveLoaderNotFound(to, host.routes, { path: to.path, at })
    page._href = to._href
    page._middlewareData = to._middlewareData
    host.onDenial?.()
    const outcome = await approve(host, to, page, from, done)
    if (outcome.action === 'continue') return page
    if (outcome.action === 'redirect') return outcome
    if (outcome.action === 'cancel' || !isNotFoundError(outcome.error)) {
      if (process.env.NODE_ENV !== 'production' && outcome.action === 'threw') {
        console.warn(`[Pyreon] A guard of the not-found page for "${to.path}" threw, so the guard's notFound() is answered without a page. Fix the guard, or let it return false.`, outcome.error)
      }
      break
    }
    error = outcome.error
    pos = outcome.pos
    if (pos !== undefined && pos >= n) done.next = pos - n + 1
  }

  return { action: 'threw', error }
}

/**
 * The router's `guardNotFound` option: a guard's or route middleware's
 * `notFound()` renders the app's not-found page inside the layouts above the
 * record that denied (#5114), once that page's own guards approve it.
 * `@pyreon/server` and zero pass it to their server routers (with an
 * `onDenial` that resets the request's stores), and `lazyGuardNotFoundPages`
 * to their browser routers; SSG passes neither (a guard-denied path is not
 * prerendered).
 *
 * @example
 * const router = createRouter({ routes, guardNotFound: guardNotFoundPages() })
 */
export function guardNotFoundPages(options?: GuardNotFoundPagesOptions): GuardNotFoundPages {
  const onDenial = options?.onDenial
  if (onDenial === undefined) return guardNotFoundPage

  return (host, to, from, error, pos) => guardNotFoundPage({ ...host, onDenial }, to, from, error, pos)
}
