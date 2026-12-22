/**
 * Server half of page form posts — the no-JavaScript path of `<Form>` and
 * the route-level `action` export. See `form.tsx` for the protocol.
 *
 * A POST to a PAGE URL is an action submission when it names one
 * (`?_action=<id>`, what `<Form>` renders) or when the matched route
 * exports `action` (a plain `<form method="post">`). The action runs
 * behind the SAME origin check and body limit as `/_zero/actions/*`, and
 * AFTER the app's and the route's own middleware — so an auth gate on the
 * page also gates its action. Then:
 *
 *  - enhanced (`X-Zero-Action: 1`, sent by `<Form>` under JS) → JSON;
 *  - `redirect()` → `303 See Other` (POST/Redirect/GET);
 *  - otherwise → the page is re-rendered as a GET with the result
 *    available to `useSubmission(action)`, under the result's status.
 *
 * @internal
 */
import { _registerFrameworkLocal, _withRequestCookies } from '@pyreon/server/internal'
import type { RouteRecord } from '@pyreon/router'
import { safeRedirectLocation } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { useRequestLocals } from '@pyreon/server'
import { actionAnswerResponse, ENHANCED_ACTION_HEADER } from './action-wire'
import type { Action, ActionOutcome, ResolvedActionOptions } from './actions-core'
import {
  _resolveAction,
  actionNotFoundResponse,
  checkActionOrigin,
  enhancedActionResponse,
  readActionPayload,
  runActionHandler,
} from './actions-core'
import type { ActionSnapshot } from './form'
import { _setActionSnapshotReader, ACTION_QUERY_PARAM, postedForEcho } from './form'
import { warmRouteModules } from './server-islands-middleware'
import { _linkVisitorRequest } from './visitor-request'

/** `ctx.locals` key the generated route-middleware sets to the matched route's `action`. */
export const ROUTE_ACTION_LOCAL = 'zero:routeAction'
// A routing flag, no visitor data: never makes a page per-visitor (#5012).
_registerFrameworkLocal(ROUTE_ACTION_LOCAL)
const SNAPSHOT_LOCAL = 'zero:actionSnapshot'

/** What a re-render carries over from the POST it answers. */
interface CarriedRequestState {
  snapshot: ActionSnapshot
  /** The POST's `ctx.locals` after every middleware ran (auth user, CSP nonce, …). */
  locals: Record<string, unknown>
  /** Response headers the POST's middleware set (security headers, cookies). */
  headers: Headers
}

/**
 * State for a re-render request, keyed by the synthetic GET `Request` this
 * module builds. Weak: the entry dies with the request.
 */
const carried = new WeakMap<Request, CarriedRequestState>()

_setActionSnapshotReader(() => useRequestLocals()[SNAPSHOT_LOCAL] as ActionSnapshot | undefined)

/**
 * What a page re-render must restore for `req` (a synthetic re-render GET
 * built by the form-action middleware): the POST's `locals` — with the
 * action snapshot added — and the response headers its middleware set.
 * `undefined` for any other request. Used by every page renderer that
 * answers a re-render, so dev and production restore the same state.
 */
export function readCarriedActionState(
  req: Request,
): { locals: Record<string, unknown>; headers: Headers } | undefined {
  const state = carried.get(req)
  if (!state) return undefined
  return { locals: { ...state.locals, [SNAPSHOT_LOCAL]: state.snapshot }, headers: state.headers }
}

/**
 * The ONLY middleware of the production re-render handler: it restores
 * what the app and route middleware already produced for this request
 * instead of running them a second time.
 */
export function createActionRerenderMiddleware(): Middleware {
  return (ctx) => {
    const state = readCarriedActionState(ctx.req)
    if (!state) return
    Object.assign(ctx.locals, state.locals)
    // Every `Set-Cookie` value: `set` per entry kept only the last one.
    state.headers.forEach((value, key) => {
      if (key.toLowerCase() !== 'set-cookie') ctx.headers.set(key, value)
    })
    ctx.headers.delete('set-cookie')
    for (const cookie of state.headers.getSetCookie()) ctx.headers.append('set-cookie', cookie)
  }
}

export interface FormActionMiddlewareOptions {
  routes: RouteRecord[]
  /**
   * Renders a page for the re-render. Must NOT run the app/route middleware
   * again (they already ran for this POST) — see createActionRerenderMiddleware.
   */
  render?: (req: Request) => Promise<Response>
  options: ResolvedActionOptions
  /** zero's `base` without a trailing slash (`''` for `/`). */
  base: string
}

function isAction(value: unknown): value is Action {
  return typeof value === 'function' && typeof (value as { actionId?: unknown }).actionId === 'string'
}

function withBase(base: string, to: string): string {
  if (!base || !to.startsWith('/') || to.startsWith('//')) return to
  if (to === base || to.startsWith(`${base}/`) || to.startsWith(`${base}?`)) return to
  return `${base}${to}`
}

function text(status: number, body: string): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}

/**
 * A failed post keeps its string fields for echo — on this request's snapshot
 * only, read field by field by the re-render and never serialized whole (see
 * `Submission.echo`).
 */
function keepPostedForEcho(snapshot: ActionSnapshot, formData: FormData | null): void {
  if (snapshot.status < 400) return
  const posted = postedForEcho(formData)
  if (posted) snapshot.posted = posted
}

/** Handle action submissions POSTed to page URLs. */
export function createFormActionMiddleware(opts: FormActionMiddlewareOptions): Middleware {
  let warmed: Promise<void> | null = null
  const warmOnce = (): Promise<void> => (warmed ??= warmRouteModules(opts.routes))

  return async (ctx) => {
    if (ctx.req.method !== 'POST') return
    const pathname = ctx.url.pathname
    if (pathname.startsWith('/_zero/') || pathname.startsWith('/_pyreon/')) return

    const enhanced = ctx.req.headers.get(ENHANCED_ACTION_HEADER) === '1'
    const requestedId = ctx.url.searchParams.get(ACTION_QUERY_PARAM)

    let id: string
    if (requestedId !== null) {
      id = requestedId
    } else {
      const routeAction = ctx.locals[ROUTE_ACTION_LOCAL]
      if (routeAction === undefined) return // not an action POST — the handler answers 405
      if (!isAction(routeAction)) {
        console.error(
          `[Pyreon] The route for ${pathname} exports \`action\`, but it is not a defineAction() result. ` +
            'Wrap it: `export const action = defineAction(async (ctx) => { … })` — that is also what keeps ' +
            'its handler out of the client bundle.',
        )

        return text(500, 'Internal Server Error')
      }
      id = routeAction.actionId
    }

    // The build-time manifest loads the defining module on demand. Warming
    // every route module stays as the fallback for an embedding that did not
    // register one (no zero plugin-generated route-middleware module).
    let registered = await _resolveAction(id)
    if (!registered) {
      await warmOnce()
      registered = await _resolveAction(id)
    }
    if (!registered) {
      return enhanced ? actionNotFoundResponse(id) : text(404, 'Action not found')
    }

    const rejectedOrigin = checkActionOrigin(ctx.req, opts.options.corsOrigins)
    if (rejectedOrigin !== null) {
      const message = 'Server action rejected: Origin not allowed. Add it to `actions.corsOrigins` to opt in.'
      return enhanced
        ? actionAnswerResponse({ kind: 'error', message }, 403)
        : text(403, message)
    }

    const payload = await readActionPayload(ctx.req, opts.options.bodyLimit, enhanced)
    if (payload instanceof Response) return payload

    const outcome: ActionOutcome = await runActionHandler(registered.handler, ctx.req, payload, ctx)

    if (enhanced) return enhancedActionResponse(outcome)

    if (outcome.kind === 'redirect') {
      // 303 regardless of the redirect()'s own status: after a POST the
      // browser must follow with a GET (a 307 would re-POST the form).
      return new Response(null, {
        status: 303,
        headers: { Location: withBase(opts.base, safeRedirectLocation(outcome.to)) },
      })
    }

    const snapshot: ActionSnapshot =
      outcome.kind === 'error'
        ? { id, status: 500, error: outcome.message }
        : { id, status: outcome.status, data: outcome.data }
    keepPostedForEcho(snapshot, payload.formData)

    if (!opts.render) {
      // No page renderer wired (a custom embedding): the action ran, so fall
      // back to POST/Redirect/GET to the page itself. The result is lost.
      const back = new URL(ctx.req.url)
      back.searchParams.delete(ACTION_QUERY_PARAM)
      return new Response(null, { status: 303, headers: { Location: back.pathname + back.search } })
    }

    const getUrl = new URL(ctx.req.url)
    getUrl.searchParams.delete(ACTION_QUERY_PARAM)
    const headers = new Headers(ctx.req.headers)
    headers.delete('content-type')
    headers.delete('content-length')
    const getReq = new Request(getUrl, { method: 'GET', headers })
    // The same visitor: the page's loaders find the session and the preview
    // mark the POST's middleware keyed by `ctx.req` (#5173).
    _linkVisitorRequest(getReq, ctx.req)
    const carriedHeaders = new Headers(ctx.headers)
    carried.set(getReq, { snapshot, locals: { ...ctx.locals }, headers: carriedHeaders })

    const page = await opts.render(getReq)
    const outHeaders = new Headers(page.headers)
    // Cookies written WHILE the page rendered (a loader's `session.set()`)
    // land on the POST's headers, after the copy the re-render started from.
    // The answer keeps only the cookies the re-render added itself; the
    // POST's final ones are added once by the server (#5176), and an added
    // one wins for its name, domain and path.
    const before = new Set(carriedHeaders.getSetCookie())
    const added = page.headers.getSetCookie().filter((cookie) => !before.has(cookie))
    outHeaders.delete('set-cookie')
    for (const cookie of added) outHeaders.append('set-cookie', cookie)
    // A result page is per-submission and per-visitor (it can show what this
    // visitor typed): never stored, and never by a shared cache.
    outHeaders.set('Cache-Control', 'private, no-store')

    return _withRequestCookies(
      new Response(page.body, {
        status: page.status === 200 ? snapshot.status : page.status,
        headers: outHeaders,
      }),
      ctx.headers,
    )
  }
}
