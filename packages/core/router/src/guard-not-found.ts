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
import type { GuardNotFoundHost, GuardNotFoundPages, GuardNotFoundPagesOptions, GuardStepOutcome, ResolvedRoute } from './types'

/**
 * The renderer's request scope (`@pyreon/runtime-server`'s `request-scope.ts`),
 * read through its `globalThis` registry key: the default `onDenial` starts
 * the active request's registries over. Absent in a browser; a no-op outside
 * a request.
 */
const SCOPE: unique symbol = Symbol.for('pyreon.request.scopeImpl') as never

/** `notFound()`'s realm-shared brand: `isNotFoundError` without importing `./not-found`. */
const NOT_FOUND = Symbol.for('pyreon.notFound')

const isNotFound = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as Record<symbol, unknown>)[NOT_FOUND] === true

function resetRequestRegistries(): void {
  ;(globalThis as unknown as Record<symbol, { resetRegistries(): void } | undefined>)[SCOPE]?.resetRegistries()
}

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
 * Run the WHOLE chain of `page`, as a navigation to it would: its route
 * middleware, the `beforeEnter` of each of its records, then every global
 * guard but those in `skip` (the global guards whose `notFound()` a page
 * answers). Each is called with the page as `to`. A `threw` outcome carries
 * the step (`pos`) in the denied route's own numbering.
 */
async function approve(
  host: GuardNotFoundHost,
  to: ResolvedRoute,
  page: ResolvedRoute,
  from: ResolvedRoute,
  skip: Set<number>,
): Promise<GuardStepOutcome> {
  // The page's records above its not-found leaf are `to`'s (`notFoundAt`).
  const depth = (i: number): number => Math.max(0, to.matched.indexOf(page.matched[i]!))
  const outcome = await host.middleware(page, from)
  if (outcome.action === 'threw') return { ...outcome, pos: ~depth(~(outcome.pos ?? -1)) }
  if (outcome.action !== 'continue') return outcome
  for (const [i, r] of page.matched.entries()) {
    for (const guard of r.beforeEnter ? [r.beforeEnter].flat() : []) {
      const result = await host.run(guard, page, from)
      if (result.action !== 'continue') return result.action === 'threw' ? { ...result, pos: depth(i) } : result
    }
  }
  for (const [k, guard] of host.guards.entries()) {
    if (skip.has(k)) continue
    const result = await host.run(guard, page, from)
    if (result.action !== 'continue') return result.action === 'threw' ? { ...result, pos: to.matched.length + k } : result
  }

  return outcome
}

/**
 * A guard or route middleware threw `notFound()` for `to` at step `pos`
 * (`GuardStepOutcome`'s `threw`). The not-found page above the record that
 * denied (`notFoundAt`), once ITS chain approves it: `onDenial` runs first
 * (a server starts the request's stores over), then the page's middleware,
 * every `beforeEnter` of its records and the global guards, from the start,
 * so what the page and its stores see is what its own chain wrote, on the
 * server and in the browser alike. The step that denied contributes nothing
 * to the page: it is not run again, and on the server what it wrote is
 * discarded with the request's stores (a route `beforeEnter`, a route
 * middleware and a global guard alike). So a guard that both loads shared
 * state (a session) and denies leaves the page without it: load it in an
 * earlier step. In a browser stores do not start over: the denier's writes
 * stay and the page's steps run a second time (keep their writes
 * idempotent). A redirect wins; another `notFound()`
 * moves the denier up. A cancel refuses the page, so the denial stays bare:
 * the `threw` outcome of the last `notFound()`, as when there is no page (or
 * the step cannot have one, a `beforeLeave`). Any other error a step of the
 * page's chain throws is the navigation's error, as on any route: the server
 * answers it as an error, the browser reports it (`onError`).
 */
async function guardNotFoundPage(
  host: GuardNotFoundHost & GuardNotFoundPagesOptions,
  to: ResolvedRoute,
  from: ResolvedRoute,
  error: unknown,
  pos: number | undefined,
): ReturnType<GuardNotFoundPages> {
  const n = to.matched.length
  // The global guards whose `notFound()` a page answers: not asked again.
  const skip = new Set<number>()
  // The loop ends: each `notFound()` of a page's chain either comes from a
  // record of the page, which is one of `to`'s ABOVE the last denier
  // (`notFoundAt` takes no other layout; the default chrome and the
  // not-found leaf have no steps), so the denier moves strictly up, or from
  // a global guard not yet in `skip`, which it joins.
  while (isNotFound(error) && pos !== undefined) {
    if (pos >= n) skip.add(pos - n)
    const at = notFoundAt(host, to, pos < 0 ? ~pos : pos < n ? pos : 0)
    if (at === null) break
    const page = host.page(to, { path: to.path, at })
    page._href = to._href
    host.onDenial?.()
    const outcome = await approve(host, to, page, from, skip)
    if (outcome.action === 'continue') return page
    if (outcome.action !== 'threw') return outcome.action === 'redirect' ? outcome : { action: 'threw', error }
    if (!isNotFound(outcome.error)) return outcome
    error = outcome.error
    pos = outcome.pos
  }

  return { action: 'threw', error }
}

/**
 * The router's `guardNotFound` option: a guard's or route middleware's
 * `notFound()` renders the app's not-found page inside the layouts above the
 * record that denied (#5114), once that page's own chain approves it.
 * `onDenial` runs at each denial a page is looked up for, before the page's
 * chain; by default it starts the active server request's store registries
 * over (`@pyreon/runtime-server`; nothing in a browser or outside a request).
 * `@pyreon/server` and zero pass it to their server routers, and
 * `lazyGuardNotFoundPages` to their browser routers; SSG passes neither (a
 * guard-denied path is not prerendered).
 *
 * @example
 * const router = createRouter({ routes, guardNotFound: guardNotFoundPages() })
 */
export function guardNotFoundPages(options?: GuardNotFoundPagesOptions): GuardNotFoundPages {
  const onDenial = options?.onDenial ?? resetRequestRegistries

  return (host, to, from, error, pos) => guardNotFoundPage({ ...host, onDenial }, to, from, error, pos)
}
