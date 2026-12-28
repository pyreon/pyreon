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
 *    available to `useSubmission(action)`, under the result's status. A
 *    redirect of that render (a loader's, a guard's) is a `303` too.
 *
 * @internal
 */
import { _bringsOwnPageGates, _canonicalUrl, _withRequestCookies } from '@pyreon/server/internal'
import { _registerFrameworkLocal } from '@pyreon/server/internal-shared'
import type { RouteRecord } from '@pyreon/router'
import { safeRedirectLocation } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { useRequestLocals } from '@pyreon/server'
import { actionAnswerResponse, ENHANCED_ACTION_HEADER } from './action-wire'
import type { Action, ActionOutcome, ResolvedActionOptions } from './actions-core'
import {
  _getAction,
  _resolveAction,
  actionNotFoundResponse,
  checkActionOrigin,
  enhancedActionResponse,
  readActionPayload,
  runActionHandler,
} from './actions-core'
import type { ActionSnapshot } from './form'
import { warnSecretOnce } from './action-secrets'
import { type EchoFields, followEchoFields } from './echo-fields'
import { _setActionSnapshotReader, _setServerEcho, ACTION_QUERY_PARAM } from './form'
import { redirectStatus } from './redirect-status'
import { REDIRECT_STATUSES } from './data-endpoint-middleware'
import { coveringSecret, isSecretField, looksLikeSecret } from './secret-names'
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
  return _bringsOwnPageGates((ctx) => {
    const state = readCarriedActionState(ctx.req)
    if (!state) return
    Object.assign(ctx.locals, state.locals)
    // Every `Set-Cookie` value: `set` per entry kept only the last one.
    state.headers.forEach((value, key) => {
      if (key.toLowerCase() !== 'set-cookie') ctx.headers.set(key, value)
    })
    ctx.headers.delete('set-cookie')
    for (const cookie of state.headers.getSetCookie()) ctx.headers.append('set-cookie', cookie)
  })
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

function text(status: number, body: string): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}

/**
 * Cap on the posted values a failed no-JS submission keeps for echo, in
 * UTF-16 code units of names plus values (≈ bytes for ASCII). A field that
 * would cross it is not kept — and neither is any later field — so an
 * oversized post never inflates the re-rendered page.
 */
export const ECHO_LIMIT_BYTES = 64 * 1024

/**
 * The string fields of a posted form, for echo: files and secrets (declared, or
 * named like one) skipped, the first value per name, at most {@link ECHO_LIMIT_BYTES}
 * in total.
 */
export function postedForEcho(
  formData: FormData | null,
  secrets: readonly string[],
): ReadonlyMap<string, string> | undefined {
  if (!formData) return undefined
  const kept = new Map<string, string>()
  let size = 0
  for (const [name, value] of formData) {
    if (typeof value !== 'string' || kept.has(name) || isSecretField(secrets, name)) continue
    size += name.length + value.length
    if (size > ECHO_LIMIT_BYTES) break
    kept.set(name, value)
  }

  return kept.size > 0 ? kept : undefined
}

/**
 * A failed post keeps its string fields for echo — on this request's snapshot
 * only, read field by field by the re-render and never serialized whole (see
 * `Submission.echo`). Secrets are dropped HERE, before anything renders: no
 * component, second form or render order can reach a value that is gone.
 */
function keepPostedForEcho(snapshot: ActionSnapshot, formData: FormData | null, secrets: readonly string[]): void {
  if (snapshot.status < 400) return
  const posted = postedForEcho(formData, secrets)
  if (posted) snapshot.posted = posted
}

/**
 * The server half of `Submission.echo(name)`: the posted value, RECORDED into
 * the snapshot's `echo` (the per-request ledger the hydration template is made
 * from). A secret reads as `undefined`, like in the browser: its value is gone.
 */
function echoOnServer(id: string, snapshot: ActionSnapshot | undefined, name: string): string | undefined {
  if (!snapshot || snapshot.status < 400) return undefined
  if (process.env.NODE_ENV !== 'production' && looksLikeSecret(name) && coveringSecret(_getAction(id)?.secrets ?? [], name) === undefined) {
    ;(snapshot.unkept ??= new Set()).add(name)
  }
  const value = snapshot.posted?.get(name)
  if (value === undefined) return undefined
  ;(snapshot.echo ??= Object.create(null) as Record<string, string>)[name] = value

  return value
}

_setServerEcho(echoOnServer)

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }

/**
 * The echo values the browser gets: only of a field that is on the page and
 * takes no secret. Every other value read while rendering stays here, so what
 * the page did with it does not have to be known.
 */
function echoForPage(echo: ActionSnapshot['echo'], fields: EchoFields): ActionSnapshot['echo'] {
  const names = Object.keys(echo ?? {}).filter((name) => fields.isShown(name))

  return names.length > 0 ? Object.fromEntries(names.map((name) => [name, echo![name]!])) : undefined
}

/** Development only: a field that comes back empty because of its name, and a value read for no field at all. */
function warnUnkept({ id, echo, unkept }: ActionSnapshot, fields: EchoFields): void {
  for (const name of unkept ?? []) {
    // A password field is empty on purpose.
    if (!fields.isShown(name)) continue
    warnSecretOnce(
      'echo',
      id,
      name,
      `[Pyreon] "${name}" isn't kept because of its name: after a failed post the field comes back empty, since the name ` +
        `reads like a secret. If it is harmless, rename the field. If it is a secret, declare it, ` +
        `defineAction(…, { secrets: ["${name}"] }), and this message goes away.`,
    )
  }
  for (const name of Object.keys(echo ?? {})) {
    if (fields.isShown(name) || fields.isSecret(name)) continue
    warnSecretOnce(
      'field',
      id,
      name,
      `[Pyreon] useSubmission(action).echo("${name}") was read, but the page has no input, textarea or select named ` +
        `"${name}", so the browser does not get the value and hydrates without it. Bind the field with formEcho, ` +
        `or give it name="${name}".`,
    )
  }
}

/**
 * The submission's result for hydration, as an inert `<template>` whose
 * attribute holds the JSON: never `posted`, only the `echo` values the page
 * shows ({@link echoForPage}). Empty when nothing on the page asked for this
 * action's submission, and when JSON cannot hold the result (reported).
 */
function resultTemplate(snapshot: ActionSnapshot, fields: EchoFields, reportError: MiddlewareContext['reportError']): string {
  const { id, status, data, error, echo, read } = snapshot
  if (!read) return ''
  if (process.env.NODE_ENV !== 'production') warnUnkept(snapshot, fields)
  let json: string
  try {
    // `JSON.stringify` leaves out what is undefined.
    json = JSON.stringify({ id, status, data, error, echo: echoForPage(echo, fields) })
  } catch (err) {
    // The page is sent already, and it is whole without the result.
    console.error(
      `[Pyreon] The result of the action ${id} cannot be sent to the browser: JSON cannot hold a BigInt or a value that ` +
        'contains itself. The page shows it, but hydrates without it. Return plain data, for example `String(id)`.',
      err,
    )
    reportError?.(err, 'action')

    return ''
  }
  const attr = (value: string) => value.replace(/[&"<>]/g, (char) => HTML_ESCAPES[char]!)

  return `<template data-zero-action-result="${attr(id)}" data-value="${attr(json)}"></template>`
}

/**
 * The page with {@link resultTemplate} after its last byte, and without a
 * posted value in a password field ({@link followEchoFields}). Written once the
 * whole page has rendered, so it has every value read anywhere on it: a field
 * outside the form, a second form, a plain `<form method="post">`, a component
 * that streamed in late. The parser puts it at the end of `<body>`, outside the
 * app's root, and module scripts run after that, so hydration finds it.
 */
function withResult(
  body: ReadableStream<Uint8Array>,
  snapshot: ActionSnapshot,
  reportError: MiddlewareContext['reportError'],
): ReadableStream<Uint8Array> {
  const fields = followEchoFields(() => snapshot.echo)
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
  const encoder = new TextEncoder()

  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const html = fields.write(decoder.decode(chunk, { stream: true }))
        if (html !== '') controller.enqueue(encoder.encode(html))
      },
      flush(controller) {
        const html = fields.write(decoder.decode()) + fields.end() + resultTemplate(snapshot, fields, reportError)
        if (html !== '') controller.enqueue(encoder.encode(html))
      },
    }),
  )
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

    const rejected = checkActionOrigin(ctx.req, opts.options)
    if (rejected !== null) {
      return enhanced
        ? actionAnswerResponse({ kind: 'error', message: rejected.message }, 403)
        : text(403, rejected.message)
    }

    const payload = await readActionPayload(ctx.req, opts.options.bodyLimit, enhanced)
    if (payload instanceof Response) return payload

    const outcome: ActionOutcome = await runActionHandler(registered.handler, ctx.req, payload, ctx)

    if (enhanced) return enhancedActionResponse(outcome, opts.base)

    if (outcome.kind === 'redirect') {
      return new Response(null, {
        status: redirectStatus(ctx.req.method, outcome.status),
        headers: { Location: safeRedirectLocation(outcome.to, opts.base) },
      })
    }

    const snapshot: ActionSnapshot =
      outcome.kind === 'error'
        ? { id, status: 500, error: outcome.message }
        : { id, status: outcome.status, data: outcome.data }
    keepPostedForEcho(snapshot, payload.formData, registered.secrets)

    // The page posted to, at the path its middleware saw (`ctx.req.url` is
    // the path as sent, `ctx.url` has the base removed).
    const getUrl = new URL(_canonicalUrl(new URL(ctx.req.url)))
    getUrl.searchParams.delete(ACTION_QUERY_PARAM)
    if (!opts.render) {
      // No page renderer wired (a custom embedding): the action ran, so fall
      // back to POST/Redirect/GET to the page itself. The result is lost.
      return new Response(null, { status: 303, headers: { Location: safeRedirectLocation(getUrl.pathname + getUrl.search) } })
    }

    const headers = new Headers(ctx.req.headers)
    headers.delete('content-type')
    headers.delete('content-length')
    const getReq = new Request(getUrl, { method: 'GET', headers, signal: ctx.req.signal })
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
    // The render was a GET, but its redirect answers the post.
    const status = REDIRECT_STATUSES.has(page.status) ? redirectStatus(ctx.req.method, page.status) : page.status

    const isHtml = outHeaders.get('content-type')?.startsWith('text/html') === true
    if (isHtml) outHeaders.delete('content-length')

    return _withRequestCookies(
      new Response(isHtml && page.body ? withResult(page.body, snapshot, ctx.reportError) : page.body, {
        status: status === 200 ? snapshot.status : status,
        headers: outHeaders,
      }),
      ctx.headers,
    )
  }
}
