/**
 * The wire between a server action and the framework's own callers — the
 * direct call (`await createPost(input)`), `useSubmission` and the enhanced
 * `<Form>`. Client-safe.
 *
 * Every framework caller sends {@link ENHANCED_ACTION_HEADER}, and both action
 * endpoints (`/_zero/actions/<id>` and a page post with `?_action=<id>`) answer
 * it with an {@link EnhancedActionResponse}. Everything a caller receives is
 * read by ONE function, {@link readActionAnswer}, which also classifies the
 * answers the action never produced: a refusal or redirect from middleware in
 * front of it, a proxy's error page. The callers differ only in what they do
 * with the {@link ActionAnswer}; before this, each read the response its own
 * way, and the direct call threw on every non-2xx answer, so a `fail()` (a
 * schema's 422 included) lost its data.
 *
 * @internal
 */

/** Request header marking a framework caller: the server answers {@link EnhancedActionResponse} JSON. */
export const ENHANCED_ACTION_HEADER = 'X-Zero-Action'

/**
 * JSON body of an action's answer to a framework caller. `data` with a status
 * of 400 or more is a `fail(status, data)` the handler returned; `data` is
 * absent when the handler returned nothing.
 */
export type EnhancedActionResponse =
  | { kind: 'data'; status: number; data?: unknown }
  | { kind: 'redirect'; to: string }
  | { kind: 'error'; message: string }

/** How an action request ended, as a caller sees it. */
export type ActionAnswer =
  /** The handler's value (`status` < 400) or a `fail()` it returned (`status` ≥ 400). */
  | { kind: 'data'; status: number; data?: unknown }
  /**
   * Navigate. Without `document` — the action's `redirect()`, a router path.
   * `document: true` — something in front of the action redirected and
   * `fetch` followed it (`to` is the absolute URL it ended on): load it as a
   * page, as a browser without JavaScript would have.
   */
  | { kind: 'redirect'; to: string; document?: boolean }
  /** The action threw, or never ran (refused, not found, an error page). */
  | { kind: 'error'; status: number; message: string }

/** Read any answer to an action request sent with {@link ENHANCED_ACTION_HEADER}. */
export async function readActionAnswer(response: Response): Promise<ActionAnswer> {
  if (response.redirected) return { kind: 'redirect', to: response.url, document: true }
  // Any JSON value, or `null` for a body that is not JSON (an error page).
  const body = (await response.json().catch(() => null)) as
    | (Partial<EnhancedActionResponse> & { error?: unknown })
    | null
  const status = response.ok ? 500 : response.status
  // The envelope's own kinds; the action endpoints are the only senders.
  if (body?.kind === 'data' || body?.kind === 'redirect') return body as ActionAnswer
  if (body?.kind === 'error') return { kind: 'error', status, message: String(body.message) }
  // Not an action's answer: middleware, the gate or a proxy answered instead.
  const reason = typeof body?.error === 'string' ? body.error : response.statusText

  return { kind: 'error', status, message: `[Pyreon] Action request failed: HTTP ${response.status} ${reason}`.trim() }
}
