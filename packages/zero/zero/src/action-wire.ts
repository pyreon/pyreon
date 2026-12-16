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
import { classifyRedirectTarget } from '@pyreon/router'

/** Request header marking a framework caller: the server answers {@link EnhancedActionResponse} JSON. */
export const ENHANCED_ACTION_HEADER = 'X-Zero-Action'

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
 */
export type EnhancedActionResponse =
  | { kind: 'data'; status: number; data?: unknown }
  | { kind: 'redirect'; to: string; document?: boolean }
  | { kind: 'error'; message: string }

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

/** Read any answer to an action request sent with {@link ENHANCED_ACTION_HEADER}. */
export async function readActionAnswer(response: Response): Promise<ActionAnswer> {
  // The server's own answer first, even when `fetch` followed a redirect to
  // reach it (a 307/308 in front of the action keeps the method and body,
  // so the action ran and this is its result).
  if (response.headers.get(ACTION_ANSWER_HEADER) === '1') {
    const body = (await response.json().catch(() => null)) as Partial<EnhancedActionResponse> | null
    const status = response.ok ? 500 : response.status
    if (body?.kind === 'data' && typeof body.status === 'number') return body as ActionAnswer
    if (body?.kind === 'redirect' && typeof body.to === 'string') {
      return body.document === true ? { kind: 'redirect', to: body.to, document: true } : { kind: 'redirect', to: body.to }
    }
    if (body?.kind === 'error') return { kind: 'error', status, message: String(body.message) }

    return { kind: 'error', status, message: `[Pyreon] Action request failed: unreadable answer (HTTP ${response.status}).` }
  }
  void response.body?.cancel().catch(() => {})
  // `fetch` followed a redirect nothing translated (a proxy in front of the
  // app): the browser is meant to show where it ended.
  if (response.redirected) return { kind: 'redirect', to: response.url, document: true }
  if (!response.ok) {
    return {
      kind: 'error',
      status: response.status,
      message: `[Pyreon] Action request failed: HTTP ${response.status} ${response.statusText}`.trim(),
    }
  }

  return {
    kind: 'error',
    status: response.status,
    message:
      `[Pyreon] Action answer (HTTP ${response.status}) did not come from the action endpoint: check that ` +
      '<base>/_zero/actions/* and page POSTs reach the zero server, not a static host or SPA fallback.',
  }
}

/** The router a redirect may use (the active one, or the component's). */
export interface ActionRouter {
  push: (to: string) => Promise<unknown>
  _base?: string
}

/** What {@link followActionRedirect} did. */
export type FollowedRedirect =
  /** An in-app navigation through the router; settles when it does. */
  | { kind: 'router'; done: Promise<unknown> }
  /** A document load (`location.assign`): this page is going away. */
  | { kind: 'document' }
  /** The target is not navigable (`javascript:`, `//host`): nothing happened. */
  | { kind: 'blocked'; error: Error }

/**
 * Follow a redirect answer — the ONE rule for the direct call,
 * `useSubmission` and `<Form>`. The target is classified once
 * (`classifyRedirectTarget`): an `http(s)` URL loads as a document; a
 * same-origin path goes through `router` unless the answer asks for a
 * document load (or there is no router), then it loads under the router's
 * base; anything else (`javascript:`, `//host`) is never navigated.
 */
export function followActionRedirect(
  answer: { to: string; document?: boolean },
  router: ActionRouter | null | undefined,
): FollowedRedirect {
  const target = classifyRedirectTarget(answer.to)
  if (target.kind === 'block') {
    return {
      kind: 'blocked',
      error: new Error(
        `[Pyreon] Action redirect to ${JSON.stringify(answer.to)} refused: it is not navigable (only http(s) URLs and same-origin paths are).`,
      ),
    }
  }
  if (target.kind === 'external') {
    globalThis.location.assign(target.url)
    return { kind: 'document' }
  }
  if (router && answer.document !== true) return { kind: 'router', done: router.push(target.url) }
  globalThis.location.assign(`${router?._base ?? ''}${target.url}`)

  return { kind: 'document' }
}
