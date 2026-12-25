/**
 * The wire between a server action and the framework's own callers — the
 * direct call (`await createPost(input)`), `useSubmission` and the enhanced
 * `<Form>`. Client-safe.
 *
 * Every framework caller sends {@link ENHANCED_ACTION_HEADER}. Everything the
 * server answers such a request with — the action's outcome, an unknown
 * action, and a gate's answer (translated in the request pipeline's gate
 * phase) — is an {@link EnhancedActionResponse} marked with
 * {@link ACTION_ANSWER_HEADER}. Everything a caller receives is read by ONE
 * function, {@link readActionAnswer}, and every redirect is followed by ONE
 * function, {@link followActionRedirect}. The callers differ only in what they
 * do with the {@link ActionAnswer}.
 *
 * @internal
 */
import { resetSignal } from '@pyreon/reactivity'
import { _deliverTransfer } from '@pyreon/reactivity/internal'
import { classifyRedirectTarget } from '@pyreon/router'
import { reportNavigationFailure } from './navigation-failure'

/** `false` in an app that signs nobody out (client-flags-plugin.ts). */
declare const __ZERO_USERS__: boolean | undefined

/** Aborted when the user of this page signs out; `null` in an app that signs nobody out, which then carries nothing for it. */
export const untilSignOut = (): AbortSignal | null => (typeof __ZERO_USERS__ === 'undefined' || __ZERO_USERS__ ? resetSignal() : null)

/** Request header marking a framework caller: the server answers {@link EnhancedActionResponse} JSON. */
export const ENHANCED_ACTION_HEADER = 'X-Zero-Action'

/**
 * Request header of a direct call to the page's own origin: the path of the
 * page it is sent from (`location.pathname`). The `Referer` says the same, but an app's
 * `Referrer-Policy` may leave it out or cut it to the origin. Like it, it is
 * only what the caller says.
 */
export const ACTION_PAGE_HEADER = 'X-Zero-Action-Page'

/**
 * Response header on every {@link EnhancedActionResponse} the server sends.
 * A caller trusts a body's `kind` only under it: a JSON body from anything
 * else (a proxy, a static host's fallback page, a third-party API) is never
 * read as an action's answer.
 */
export const ACTION_ANSWER_HEADER = 'X-Zero-Action-Answer'

/**
 * JSON body of the server's answer to a framework caller. `data` with a status
 * of 400 or more is a `fail(status, data)` the handler returned; `data` is
 * absent when the handler returned nothing. A `redirect` is the action's
 * `redirect()` (a router path), or with `document: true` a gate's redirect
 * in front of the action (a sign-in page), which loads as a document.
 *
 * `invalidate`, on any outcome of an action that ran: the query keys it named
 * (`ctx.invalidate`). The one thing an answer can tell the browser's state
 * packages: it is not a way to write their state.
 */
export type EnhancedActionResponse = (
  | { kind: 'data'; status: number; data?: unknown }
  | { kind: 'redirect'; to: string; document?: boolean }
  | { kind: 'error'; message: string }
) & { invalidate?: unknown[][] | undefined }

/** How an action request ended, as a caller sees it. */
export type ActionAnswer =
  /** The handler's value (`status` < 400) or a `fail()` it returned (`status` ≥ 400). */
  | { kind: 'data'; status: number; data?: unknown }
  /**
   * Navigate. Without `document` — the action's `redirect()`, a router path.
   * With `document: true` — something in front of the action redirected:
   * load the target as a page, as a browser without JavaScript would have.
   */
  | { kind: 'redirect'; to: string; document?: boolean }
  /** The action threw, or never ran (refused, not found, an error page). */
  | { kind: 'error'; status: number; message: string }

/**
 * The server's answer to a framework caller: `body` as JSON, marked with
 * {@link ACTION_ANSWER_HEADER}, never cacheable. `headers` (a gate's
 * `Set-Cookie`, `WWW-Authenticate`) are kept.
 *
 * @internal
 */
export function actionAnswerResponse(body: EnhancedActionResponse, status: number, headers?: Headers): Response {
  const out = headers ?? new Headers()
  out.set('Content-Type', 'application/json')
  out.set('Cache-Control', 'private, no-store')
  out.set(ACTION_ANSWER_HEADER, '1')

  return new Response(JSON.stringify(body), { status, headers: out })
}

/**
 * Read any answer to an action request sent with {@link ENHANCED_ACTION_HEADER}.
 *
 * A request that ended without the action's own outcome is an `error` answer
 * whose production message is `[Pyreon] Action failed: HTTP <status>`;
 * development adds what happened and how to fix it (`pyreon doctor` and the
 * MCP `diagnose` tool explain the short form).
 */
export async function readActionAnswer(response: Response): Promise<ActionAnswer> {
  const { status, ok } = response
  const marked = response.headers.get(ACTION_ANSWER_HEADER) === '1'
  let message = `[Pyreon] Action failed: HTTP ${status}`
  if (marked) {
    // The server's own answer, even when `fetch` followed a redirect to reach
    // it (a 307/308 in front of the action keeps the method and body, so the
    // action ran and this is its result).
    const body = (await response.json().catch(() => null)) as EnhancedActionResponse | null
    // Before the caller acts on the outcome: a redirect or a revalidation
    // that follows must already see the invalidated queries.
    if (body?.invalidate) _deliverTransfer('invalidate', body.invalidate)
    // The header is the server's own mark: its envelope is read as sent.
    if (body?.kind === 'data' || body?.kind === 'redirect') return body
    if (body?.kind === 'error') message = body.message
    else if (process.env.NODE_ENV !== 'production') message += ' (the action endpoint\'s answer is unreadable)'
  } else {
    void response.body?.cancel().catch(() => {})
    // `fetch` followed a redirect nothing translated (a proxy in front of the
    // app): the browser is meant to show where it ended.
    if (response.redirected) return { kind: 'redirect', to: response.url, document: true }
    if (process.env.NODE_ENV !== 'production') {
      message += ok
        ? ': the answer did not come from the action endpoint. Check that <base>/_zero/actions/* and page POSTs ' +
          'reach the zero server, not a static host or SPA fallback.'
        : ` ${response.statusText}`.trimEnd()
    }
  }

  return { kind: 'error', status: marked && ok ? 500 : status, message }
}

/**
 * The answer to a page post (`<Form>`, `useSubmission`): everything
 * {@link readActionAnswer} reads, plus the envelope a zero server from
 * before {@link ACTION_ANSWER_HEADER} sends (a rolling deploy: a new page
 * posting to a server still on the old version). Accepted only when nothing
 * else could have produced it: no redirect was followed, the body is JSON,
 * and it is exactly that envelope with the status the old server sent with it
 * (data: the envelope's status; redirect: 200; error: a 4xx/5xx). A redirect
 * read this way still goes through {@link followActionRedirect}'s one rule.
 * Not used for the direct call: the old endpoint answered it with raw JSON,
 * which cannot be told apart from a foreign answer.
 */
export async function readPagePostAnswer(response: Response): Promise<ActionAnswer> {
  const { status } = response
  if (
    response.headers.get(ACTION_ANSWER_HEADER) !== '1' &&
    !response.redirected &&
    /^application\/json\b/i.test(response.headers.get('Content-Type') ?? '')
  ) {
    const b = (await response.json().catch(() => null)) as Record<string, unknown> | null
    // Exactly the old envelope: its keys and nothing else, at its status.
    const keys = typeof b === 'object' && b !== null ? Object.keys(b).sort().join() : ''
    if (
      (/^(data,)?kind,status$/.test(keys) && b!.kind === 'data' && b!.status === status) ||
      (keys === 'kind,to' && b!.kind === 'redirect' && typeof b!.to === 'string' && status === 200)
    ) {
      return b as ActionAnswer
    }
    if (keys === 'kind,message' && b!.kind === 'error' && typeof b!.message === 'string' && status >= 400) {
      return { kind: 'error', status, message: b!.message }
    }
  }

  return readActionAnswer(response)
}

/** The router a redirect may use (the active one, or the component's). */
export interface ActionRouter {
  push: (to: string) => Promise<unknown>
  _base?: string
}

// Vite-injected route base (`zero({ base })`), from zero's plugin.
declare const __ZERO_BASE__: string

/**
 * The route base action URLs live under: the router's, or — with no router
 * (a direct call outside any app) — the base zero's plugin compiled in.
 */
export function actionBase(router: ActionRouter | null | undefined): string {
  return router?._base ?? (typeof __ZERO_BASE__ !== 'undefined' ? __ZERO_BASE__.replace(/\/$/, '') : '')
}

/**
 * Follow a redirect answer — the ONE rule for the direct call,
 * `useSubmission` and `<Form>`. The target is classified once by the
 * router's `classifyRedirectTarget` (which also explains a blocked target in
 * development): an `http(s)` URL loads as a document; a same-origin path
 * goes through `router` unless the answer asks for a document load (or there
 * is no router), then it loads under {@link actionBase}; anything else
 * (`javascript:`, `//host`) is never navigated.
 *
 * Returns the router navigation (settles when it does, and never rejects: a
 * navigation that fails is reported once through the router's `onError`, as
 * for every navigation zero starts), `undefined` for a document load (this
 * page is going away), or an `Error` when nothing happened because the
 * target is not navigable.
 */
export function followActionRedirect(
  answer: { to: string; document?: boolean },
  router: ActionRouter | null | undefined,
): Promise<unknown> | Error | undefined {
  const target = classifyRedirectTarget(
    answer.to,
    process.env.NODE_ENV !== 'production' ? 'The action redirect is not followed: nothing navigates, and the caller gets an error.' : undefined,
  )
  if (target.kind === 'block') return new Error(`[Pyreon] Action redirect to ${JSON.stringify(answer.to)} is not navigable`)
  if (target.kind === 'internal' && router && answer.document !== true) {
    const to = target.url

    return router.push(to).catch((err: unknown) => reportNavigationFailure(router, err, to))
  }
  globalThis.location.assign(target.kind === 'external' ? target.url : actionBase(router) + target.url)

  return undefined
}
