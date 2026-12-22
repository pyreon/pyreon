/**
 * A gate's answer to a framework caller's action request, translated in the
 * request pipeline's gate phase — the action twin of `dataRequestAnswer`
 * (#5084). Server only.
 *
 * The direct call, `useSubmission` and `<Form>` send the action with `fetch`.
 * A gate in front of it (`requireUser`, an app-wide auth check) answers as it
 * would a page load, and `fetch` cannot use that answer:
 *
 * - it FOLLOWS a raw 3xx, so a same-origin sign-in page came back as HTML,
 *   with `next=` naming `/_zero/actions/<id>`, not the page the visitor was
 *   on; and a cross-origin sign-in (Auth0, Okta) is a CORS failure the caller
 *   sees as "Failed to fetch";
 * - a 401/403 page is not an action's answer.
 *
 * So a redirect becomes `{ kind: 'redirect', to, document: true }` (the
 * caller loads the target as a page, as a browser without JavaScript does),
 * with any `next=` that names the action request rewritten to the PAGE; any
 * other answer becomes `{ kind: 'error' }` keeping its error status. A
 * 307/308 back to the same action request is left alone: `fetch` repeats the
 * POST with its body, the action runs, and its own answer comes back.
 */
import type { MiddlewareContext } from '@pyreon/server'
import { _canonicalUrl } from '@pyreon/server/internal'
import { ACTION_PAGE_HEADER, actionAnswerResponse, ENHANCED_ACTION_HEADER } from './action-wire'
import { _actionDeclaringRoute } from './actions-core'
import type { InternalUrlPage } from './data-endpoint-middleware'
import { dropEnvelopeHeaders, gateRedirectTarget, REDIRECT_STATUSES } from './data-endpoint-middleware'
import { safeRedirectLocation } from '@pyreon/router'
import { ACTION_QUERY_PARAM } from './form'

const ACTION_ENDPOINT_PREFIX = '/_zero/actions/'

/** What the gate phase needs to translate an action request's gate answer. */
export interface ActionGateRequest {
  /** The action id requested. */
  id: string
  /** The page the visitor is on (what a gate's `next=` should name). */
  page: URL
}

/** `pathname` without `base` (`''` for none). */
function withoutBase(pathname: string, base: string): string {
  if (base === '') return pathname
  if (pathname === base) return '/'
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname
}

/** The action id `url` requests, or `null` when it is not an action request URL. */
function actionIdOf(url: URL, base: string): string | null {
  const pathname = withoutBase(url.pathname, base)
  if (pathname.startsWith(ACTION_ENDPOINT_PREFIX)) return pathname.slice(ACTION_ENDPOINT_PREFIX.length)

  return url.searchParams.get(ACTION_QUERY_PARAM)
}

/** `url` without the `_action` parameter and the fragment. */
function pageOf(url: URL): URL {
  const page = new URL(url.href)
  page.searchParams.delete(ACTION_QUERY_PARAM)
  page.hash = ''

  return page
}

/** The page the same-origin `Referer` names, under `base`, or `null` when it names none. */
export function refererPage(ctx: MiddlewareContext, base: string): URL | null {
  const referer = ctx.req.headers.get('referer')
  if (referer === null) return null
  try {
    const from = new URL(referer)
    const inBase = base === '' || from.pathname === base || from.pathname.startsWith(`${base}/`)

    return from.origin === ctx.url.origin && inBase && actionIdOf(from, base) === null ? _canonicalUrl(pageOf(from)) : null
  } catch {
    // An unparseable Referer names no page.
    return null
  }
}

/**
 * The page a direct call says it was sent from: {@link ACTION_PAGE_HEADER},
 * read as a path of this origin under `base`, with the query the `Referer`
 * has when it is the same page; without the header, the `Referer`'s page.
 */
export function callerPage(ctx: MiddlewareContext, base: string): URL | null {
  const referer = refererPage(ctx, base)
  const path = ctx.req.headers.get(ACTION_PAGE_HEADER)
  if (path === null || !path.startsWith('/')) return referer
  let page = new URL(ctx.url.origin)
  // A path only: it cannot choose the origin, and `?` and `#` are part of it.
  page.pathname = path
  page = _canonicalUrl(page)
  if (withoutBase(page.pathname, base) === page.pathname && base !== '') return referer
  if (actionIdOf(page, base) !== null || referer?.pathname === page.pathname) return referer

  return page
}

/**
 * The action request a framework caller sent, or `null`. `page` is the page
 * it was sent from: the page itself for a page post (`?_action=`); for the
 * endpoint, the page the caller says it is on ({@link callerPage}), else the
 * page that declares the action (when its pattern has no parameter), else the
 * app root.
 */
export function actionGateRequest(ctx: MiddlewareContext, base: string, id: string | null): ActionGateRequest | null {
  if (id === null || id === '') return null
  if (ctx.req.headers.get(ENHANCED_ACTION_HEADER) !== '1') return null
  const url = ctx.url
  if (!withoutBase(url.pathname, base).startsWith(ACTION_ENDPOINT_PREFIX)) return { id, page: pageOf(url) }
  const from = callerPage(ctx, base)
  if (from !== null) return { id, page: from }
  const declaring = _actionDeclaringRoute(id)
  const path = declaring !== null && !/[:*]/.test(declaring) ? declaring : '/'

  return { id, page: new URL(base + path, url.origin) }
}

/** The page the gates saw (`shown`) for an action request sent from `page`, and action request URLs, stand for `page`. */
const standingFor =
  (page: URL, shown: URL, base: string): InternalUrlPage =>
  (url) =>
    actionIdOf(url, base) !== null || (url.pathname === shown.pathname && url.search === shown.search)
      ? new URL(page.pathname + page.search, url.origin)
      : null

/**
 * A gate's redirect of a plain form post (no JavaScript), answered for the
 * page that declares the action: its `next=` names the page posted to, where
 * the visitor is. Anything else is `answer` itself.
 */
export function formGateRedirect(answer: Response, sent: URL, base: string, shown: URL): Response {
  const location = answer.headers.get('location')
  if (!REDIRECT_STATUSES.has(answer.status) || location === null) return answer
  const page = pageOf(sent)
  const to = gateRedirectTarget(location, page, base, standingFor(page, shown, base))
  if (to === null) return answer
  const headers = new Headers(answer.headers)
  headers.set('Location', to.startsWith('/') ? safeRedirectLocation(base + to) : to)

  return new Response(null, { status: answer.status, headers })
}

/**
 * A gate's `answer` to `request` as the envelope every framework caller
 * reads, or `answer` unchanged for a 307/308 that repeats the same action
 * request (method and body kept, so the action runs on the next hop). `shown`
 * is the page the gates saw in `ctx.url` (the one that declares the action).
 */
export function actionGateAnswer(
  answer: Response,
  request: ActionGateRequest,
  requestUrl: URL,
  base: string,
  shown: URL,
): Response {
  const location = answer.headers.get('location')
  if (REDIRECT_STATUSES.has(answer.status) && location !== null) {
    let target: URL | null = null
    try {
      target = new URL(location, requestUrl)
    } catch {
      target = null
    }
    const repeats =
      (answer.status === 307 || answer.status === 308) &&
      target !== null &&
      target.origin === requestUrl.origin &&
      actionIdOf(target, base) === request.id
    if (repeats) return answer
  }
  const to =
    REDIRECT_STATUSES.has(answer.status) && location !== null
      ? gateRedirectTarget(location, request.page, base, standingFor(request.page, shown, base))
      : null
  const headers = dropEnvelopeHeaders(new Headers(answer.headers))
  void answer.body?.cancel().catch(() => {})
  if (to !== null) return actionAnswerResponse({ kind: 'redirect', to, document: true }, 200, headers)
  const status = answer.status >= 400 && answer.status <= 599 ? answer.status : 502
  const message = REDIRECT_STATUSES.has(answer.status)
    ? `[Pyreon] Server action ${request.id} did not run: middleware in front of it redirected to a URL that cannot be followed.`
    : `[Pyreon] Server action ${request.id} did not run: middleware in front of it answered HTTP ${answer.status}.`

  return actionAnswerResponse({ kind: 'error', message }, status, headers)
}
