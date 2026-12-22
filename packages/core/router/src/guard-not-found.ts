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
import type { GuardNotFoundHost, GuardNotFoundPages, GuardStepOutcome, ResolvedRoute } from './types'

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
 * The steps of `page`'s chain that the denied navigation has NOT run yet,
 * each once, in the navigation's order, with the page as `to`. The page's
 * records are `to`'s above the step that denied (`notFoundAt`; the default
 * chrome and the not-found leaf have no steps), so their middleware already
 * ran; their `beforeEnter` still has to run when a middleware denied; the
 * global guards after the denier always do. A `threw` outcome carries the
 * step (`pos`) in the denied route's own numbering.
 */
async function runRest(
  host: GuardNotFoundHost,
  to: ResolvedRoute,
  page: ResolvedRoute,
  from: ResolvedRoute,
  pos: number,
): Promise<GuardStepOutcome> {
  const n = to.matched.length
  if (pos < 0) {
    for (const r of page.matched) {
      for (const guard of r.beforeEnter ? [r.beforeEnter].flat() : []) {
        const result = await host.run(guard, page, from)
        if (result.action !== 'continue') {
          return result.action === 'threw' ? { ...result, pos: Math.max(0, to.matched.indexOf(r)) } : result
        }
      }
    }
  }
  for (let k = pos >= n ? pos - n + 1 : 0; k < host.guards.length; k++) {
    const result = await host.run(host.guards[k]!, page, from)
    if (result.action !== 'continue') return result.action === 'threw' ? { ...result, pos: n + k } : result
  }

  return { action: 'continue' }
}

/**
 * A guard or route middleware threw `notFound()` for `to` at step `pos`
 * (`GuardStepOutcome`'s `threw`): the not-found page above the record that
 * denied (`notFoundAt`). A denied navigation is ONE run: no step runs twice.
 * The page renders in the request state as it stands at the denial: what the
 * steps that ran wrote stays, the denier's writes before it threw included,
 * and so does its middleware data (`ctx.data`). So decide before you write
 * protected data: what a guard writes before it denies is part of the page it
 * denies to. The steps of the page's chain that had not run yet run once
 * (`runRest`); the denier never runs again. Of those, a redirect wins; a
 * second `notFound()` falls to the next not-found page further out, or to the
 * bare denial when there is none; a cancel refuses the page, so the denial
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
  error: unknown,
  pos: number | undefined,
): ReturnType<GuardNotFoundPages> {
  const n = to.matched.length
  const first = error
  let previous: string | null = null
  // The loop ends: each further `notFound()` comes from a step after the
  // last one (`runRest` only runs steps that had not run), and its page must
  // lie further out than the last one's.
  while (isNotFound(error) && pos !== undefined) {
    const at = notFoundAt(host, to, pos < 0 ? ~pos : pos < n ? pos : 0)
    if (at === null || at === previous) break
    previous = at
    const page = host.page(to, { path: to.path, at })
    page._href = to._href
    // What the denied navigation's middleware wrote, the denier's included.
    page._middlewareData = to._middlewareData
    const outcome = await runRest(host, to, page, from, pos)
    if (outcome.action === 'continue') return page
    if (outcome.action !== 'threw') return outcome.action === 'redirect' ? outcome : { action: 'threw', error: first }
    if (!isNotFound(outcome.error)) return outcome
    error = outcome.error
    pos = outcome.pos
  }

  return { action: 'threw', error }
}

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
