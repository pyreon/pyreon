/**
 * `<Form>` + `useSubmission()` — progressive-enhancement forms over
 * server actions (`defineAction` from `@pyreon/zero/actions`).
 *
 * The contract, in both directions:
 *
 *  - **No JavaScript.** `<Form>` renders a real `<form method="post">`
 *    whose `action` is the query-only URL `?_action=<id>`. A query-only
 *    URL resolves against the CURRENT document, so the POST goes to the
 *    page itself — base path and i18n prefix included, with nothing to
 *    compute on the server or the client (and therefore no hydration
 *    mismatch). The server runs the action, then either answers `303 See
 *    Other` for a `redirect()` (POST/Redirect/GET) or re-renders the page
 *    with the result available to `useSubmission(action).result()`.
 *  - **JavaScript.** The submit is intercepted and sent with `fetch` to the
 *    same URL; the server answers JSON instead of HTML. `useSubmission`
 *    exposes `pending` / `input` (the optimistic FormData) while it runs,
 *    then `result` / `error` / `status`; on success the current route's
 *    loaders re-run in place (`router.revalidate()`), or a `redirect()`
 *    navigates client-side.
 *
 * The action URL keeps the page's own query (`/posts?page=2` posts to
 * `/posts?page=2&_action=…`), so loaders see it on the POST and re-render.
 */
import type { Props, VNodeChild } from '@pyreon/core'
import { h, mergeProps, splitProps } from '@pyreon/core'
import { batch, isServer, signal } from '@pyreon/reactivity'
import type { Signal } from '@pyreon/reactivity'
import { useRouter } from '@pyreon/router'
import type { ActionAnswer } from './action-wire'
import { ENHANCED_ACTION_HEADER, followActionRedirect, readPagePostAnswer } from './action-wire'
import type { Action, ActionData } from './actions-core'

export { ENHANCED_ACTION_HEADER } from './action-wire'
export type { EnhancedActionResponse } from './action-wire'

/**
 * Query parameter that names the action a page form post targets.
 *
 * @internal
 */
export const ACTION_QUERY_PARAM = '_action'

/**
 * What the server hands a page about the action that produced it.
 *
 * @internal
 */
export interface ActionSnapshot {
  id: string
  status: number
  data?: unknown
  error?: string
  /**
   * The posted values that were READ through `Submission.echo(name)` while the
   * page re-rendered — the only posted values that reach the HTML (the
   * hydration template), so the browser hydrates the same field values the
   * server rendered. Null-prototype record.
   */
  echo?: Record<string, string>
  /**
   * SERVER ONLY, never serialized: the posted string fields of a failed no-JS
   * submission (files skipped, capped at {@link ECHO_LIMIT_BYTES}). Read field
   * by field through `Submission.echo(name)`, which records each read into
   * `echo`.
   */
  posted?: ReadonlyMap<string, string>
}

/**
 * Cap on the posted values a failed no-JS submission keeps for echo, in
 * UTF-16 code units of names plus values (≈ bytes for ASCII). A field that
 * would cross it is not kept — and neither is any later field — so an
 * oversized post never inflates the re-rendered page.
 *
 * @internal
 */
export const ECHO_LIMIT_BYTES = 64 * 1024

/**
 * The string fields of a posted form, for echo: files skipped, the first value
 * per name, at most {@link ECHO_LIMIT_BYTES} in total.
 *
 * @internal
 */
export function postedForEcho(formData: FormData | null): ReadonlyMap<string, string> | undefined {
  if (!formData) return undefined
  const kept = new Map<string, string>()
  let size = 0
  for (const [name, value] of formData) {
    if (typeof value !== 'string' || kept.has(name)) continue
    size += name.length + value.length
    if (size > ECHO_LIMIT_BYTES) break
    kept.set(name, value)
  }

  return kept.size > 0 ? kept : undefined
}

/** What the hydration template carries: never `posted`, only the read `echo`. */
function serializeSnapshot(snapshot: ActionSnapshot): string {
  const out: ActionSnapshot = { id: snapshot.id, status: snapshot.status }
  if (snapshot.data !== undefined) out.data = snapshot.data
  if (snapshot.error !== undefined) out.error = snapshot.error
  if (snapshot.echo !== undefined && Object.keys(snapshot.echo).length > 0) out.echo = snapshot.echo
  return JSON.stringify(out)
}

// ─── Server seam ────────────────────────────────────────────────────────────
//
// On the server the snapshot lives in the per-request `locals` the SSR
// handler provides. Reading them needs `@pyreon/server`, whose barrel is not
// client-safe, so the server module registers a reader here at load time
// (a cross-module setter). Nothing registered → no snapshot.

let serverSnapshotReader: (() => ActionSnapshot | undefined) | null = null

/** @internal Called by `@pyreon/zero/server` at module load. */
export function _setActionSnapshotReader(reader: () => ActionSnapshot | undefined): void {
  serverSnapshotReader = reader
}

// ─── Submission state ───────────────────────────────────────────────────────

/** Options for a submission. */
export interface SubmitOptions {
  /**
   * What to refresh after a SUCCESSFUL submission (status < 400, no
   * redirect):
   *  - `true` (default) — re-run the current route's loaders in place;
   *  - `false` — nothing;
   *  - a list of loader cache keys (`loaderKey` values) — invalidate only
   *    those entries; they re-run on the next navigation that needs them,
   *    and the current page is left as is.
   */
  revalidate?: boolean | readonly string[]
}

/** Reactive state of one action's submissions. */
export interface Submission<T> {
  /** `true` while a submission is in flight. */
  pending: () => boolean
  /**
   * The FormData being submitted, while `pending()` — render it
   * optimistically. `undefined` otherwise.
   */
  input: () => FormData | undefined
  /** The last settled result: the handler's return value, or a `fail()`'s data. */
  result: () => ActionData<T> | undefined
  /** HTTP status of the last settled submission (`fail()` → its status). */
  status: () => number | undefined
  /** Message of the last unexpected error (a thrown, non-redirect error). */
  error: () => string | undefined
  /**
   * Submit programmatically — the same request `<Form>` sends. Resolves
   * when the submission settled (and, on success, after revalidation).
   */
  submit: (data: FormData | Record<string, string | Blob>, options?: SubmitOptions & { url?: string }) => Promise<void>
  /** Clear `result`, `status` and `error`. */
  reset: () => void
  /**
   * The value the user posted for field `name` in a FAILED submission made
   * without JavaScript, while the page re-renders with the failure — so the
   * form can show what was typed instead of an empty field. `undefined` in
   * every other case (no failed no-JS post, a file field, a field over the
   * size cap, after the next submission or `reset()`).
   *
   * Echo is opt-in per field: `formEcho(form, submission)` (`@pyreon/form/echo`)
   * reads it only for fields bound through its binder, and NEVER for a field
   * bound with `registerSensitive`. Only the values read here reach the page's
   * HTML. Reading a secret through it by hand puts that secret in the page —
   * do not.
   */
  echo: (name: string) => string | undefined
}

interface SubmissionCell {
  pending: Signal<boolean>
  input: Signal<FormData | undefined>
  result: Signal<unknown>
  status: Signal<number | undefined>
  error: Signal<string | undefined>
  /** The snapshot this cell started from — the source of `echo` until the next submission or reset. */
  snapshot: ActionSnapshot | undefined
  /** Version counter: a slower, older submission must not clobber a newer one. */
  version: number
}

/**
 * Client-side cells, one per action id — shared by every `<Form>` and
 * `useSubmission` of the same action. Bounded by the number of
 * `defineAction` call sites (ids are build-time constants). NEVER used on
 * the server, where state is per request.
 */
const clientCells = new Map<string, SubmissionCell>()

/**
 * Drop every client submission state. Test isolation.
 *
 * @internal
 */
export function _resetSubmissions(): void {
  clientCells.clear()
}

function readHydratedSnapshot(id: string): ActionSnapshot | undefined {
  if (isServer) return undefined
  const el = document.querySelector(`template[data-zero-action-result="${CSS.escape(id)}"]`)
  const raw = el?.getAttribute('data-value')
  if (!raw) return undefined
  try {
    return JSON.parse(raw) as ActionSnapshot
  } catch {
    return undefined
  }
}

function makeCell(snapshot: ActionSnapshot | undefined): SubmissionCell {
  return {
    pending: signal(false),
    input: signal<FormData | undefined>(undefined),
    result: signal<unknown>(snapshot?.data),
    status: signal<number | undefined>(snapshot?.status),
    error: signal<string | undefined>(snapshot?.error),
    snapshot,
    version: 0,
  }
}

/**
 * `echo(name)` of a cell. On the server it reads the posted value and RECORDS
 * the read into the snapshot's `echo` (the per-request ledger the hydration
 * template serializes); in the browser it reads the hydrated `echo`.
 */
function echoOf(id: string, cell: SubmissionCell, name: string): string | undefined {
  const snapshot = cell.snapshot
  if (!snapshot || snapshot.status < 400) return undefined
  if (!isServer) {
    // From the server's template still in the document — so a later client
    // navigation back to the page (no template) starts empty again.
    const echo = readHydratedSnapshot(id)?.echo
    const value = echo !== null && typeof echo === 'object' && Object.hasOwn(echo, name) ? echo[name] : undefined
    return typeof value === 'string' ? value : undefined
  }
  const value = snapshot.posted?.get(name)
  if (value === undefined) return undefined
  ;(snapshot.echo ??= Object.create(null) as Record<string, string>)[name] = value
  return value
}

function cellFor(id: string): SubmissionCell {
  if (isServer) {
    const snap = serverSnapshotReader?.()
    return makeCell(snap?.id === id ? snap : undefined)
  }
  let cell = clientCells.get(id)
  if (!cell) {
    cell = makeCell(readHydratedSnapshot(id))
    clientCells.set(id, cell)
  }

  return cell
}

/**
 * The query-only form `action` for `id`, KEEPING the page's own query:
 * `search` `?page=2` → `?page=2&_action=<id>`. Works on the RAW search
 * string (no decode/re-encode), dropping only a previous `_action` pair, so
 * the server and the client — each passing its router's current path —
 * produce the identical attribute string, and loaders on the POST and its
 * re-render see the original query.
 *
 * @internal
 */
export function formActionSearch(id: string, pathOrSearch: string): string {
  const hashAt = pathOrSearch.indexOf('#')
  const noHash = hashAt === -1 ? pathOrSearch : pathOrSearch.slice(0, hashAt)
  const q = noHash.indexOf('?')
  const own =
    q === -1
      ? []
      : noHash
          .slice(q + 1)
          .split('&')
          .filter((pair) => pair !== '' && pair.split('=')[0] !== ACTION_QUERY_PARAM)
  own.push(`${ACTION_QUERY_PARAM}=${encodeURIComponent(id)}`)

  return `?${own.join('&')}`
}

function actionUrl(id: string, explicit: string | undefined): string {
  if (explicit) return explicit
  const url = new URL(globalThis.location.href)
  url.search = formActionSearch(id, url.search)
  url.hash = ''

  return url.href
}

function toFormData(data: FormData | Record<string, string | Blob>): FormData {
  if (data instanceof FormData) return data
  const fd = new FormData()
  for (const [k, v] of Object.entries(data)) fd.append(k, v)

  return fd
}

/**
 * Reactive submission state for an action — `pending`, the optimistic
 * `input`, and the settled `result` / `status` / `error`. Every call for the
 * same action shares one state on the client, so a `<Form>` in one
 * component and a spinner in another agree. After a no-JS form post the
 * server-rendered result is picked up on hydration.
 *
 * @example
 * import { defineAction, fail, Form, useSubmission } from '@pyreon/zero/actions'
 *
 * export const action = defineAction(async ({ formData }) => {
 *   const title = String(formData?.get('title') ?? '')
 *   if (!title) return fail(422, { error: 'Title is required' })
 *   await db.posts.insert({ title })
 *   return { created: title }
 * })
 *
 * export default function NewPost() {
 *   const sub = useSubmission(action)
 *   return (
 *     <Form action={action}>
 *       <input name="title" />
 *       <button disabled={sub.pending()}>Create</button>
 *       <p>{() => sub.result()?.error ?? ''}</p>
 *     </Form>
 *   )
 * }
 */
export function useSubmission<T, TInput = unknown>(action: Action<T, TInput>): Submission<T> {
  return submissionFor(action).submission
}

/**
 * `useSubmission` plus `run`: `submit` that resolves with how THIS submission
 * ended, so `<Form>` decides `onSuccess` and its reset from its own answer,
 * never from state a previous or a newer submission left in the shared cell.
 * Only the cell is guarded against a stale write: a superseded submission
 * (two forms of one action, one per product) still gets its answer, but
 * leaves the cell, the navigation and the revalidation to the newer one.
 */
function submissionFor<T, TInput>(
  action: Action<T, TInput>,
): {
  submission: Submission<T>
  run: (data: FormData | Record<string, string | Blob>, options?: SubmitOptions & { url?: string }) => Promise<ActionAnswer>
} {
  const id = action.actionId
  const cell = cellFor(id)
  // Resolved at setup (a hook), used later inside event handlers.
  let router: ReturnType<typeof useRouter> | undefined
  try {
    router = useRouter()
  } catch {
    router = undefined
  }

  const run = async (
    data: FormData | Record<string, string | Blob>,
    options?: SubmitOptions & { url?: string },
  ): Promise<ActionAnswer> => {
    if (isServer) {
      throw new Error(
        '[Pyreon] useSubmission().submit() was called during server rendering. Submit from an event handler.',
      )
    }
    const formData = toFormData(data)
    const version = ++cell.version
    cell.snapshot = undefined
    batch(() => {
      cell.pending.set(true)
      cell.input.set(formData)
      cell.error.set(undefined)
    })
    let answer: ActionAnswer
    try {
      const response = await fetch(actionUrl(id, options?.url), {
        method: 'POST',
        body: formData,
        headers: { [ENHANCED_ACTION_HEADER]: '1', Accept: 'application/json' },
      })
      answer = await readPagePostAnswer(response)
    } catch (err) {
      // The request never reached the action (offline, DNS, CORS).
      answer = { kind: 'error', status: 500, message: err instanceof Error ? err.message : 'Network error' }
    }
    // A newer submission of the same action owns the shared cell (and any
    // navigation or revalidation); this one still answers its own caller.
    if (version !== cell.version) return answer

    if (answer.kind === 'redirect') {
      const followed = followActionRedirect(answer, router)
      if (followed instanceof Error) answer = { kind: 'error', status: 500, message: followed.message }
      else {
        batch(() => {
          cell.pending.set(false)
          cell.input.set(undefined)
        })
        await followed
        return answer
      }
    }

    const settled = answer
    batch(() => {
      cell.pending.set(false)
      cell.input.set(undefined)
      if (settled.kind === 'error') {
        cell.error.set(settled.message)
        cell.status.set(settled.status)
      } else if (settled.kind === 'data') {
        cell.result.set(settled.data)
        cell.status.set(settled.status)
      }
    })

    if (settled.kind === 'data' && settled.status < 400 && router) {
      const revalidate = options?.revalidate ?? true
      // A failed revalidate() reported itself (`onError`) and keeps the data on screen.
      if (revalidate === true) await router.revalidate().catch(() => {})
      else if (revalidate !== false) {
        const keys = new Set(revalidate)
        router.invalidateLoader((key) => keys.has(key))
      }
    }

    return settled
  }

  const submission: Submission<T> = {
    pending: () => cell.pending(),
    input: () => cell.input(),
    result: () => cell.result() as ActionData<T> | undefined,
    status: () => cell.status(),
    error: () => cell.error(),
    submit: async (data, options) => {
      await run(data, options)
    },
    reset: () => {
      cell.snapshot = undefined
      batch(() => {
        cell.result.set(undefined)
        cell.status.set(undefined)
        cell.error.set(undefined)
      })
    },
    echo: (name) => echoOf(id, cell, name),
  }

  return { submission, run }
}

/** The router's current `pathname + search` (internal signal), or `''` without a router. */
function currentPathOf(router: ReturnType<typeof useRouter> | undefined): string {
  const path = (router as { _currentPath?: () => string } | undefined)?._currentPath
  return typeof path === 'function' ? path() : ''
}

// ─── <Form> ─────────────────────────────────────────────────────────────────

/** Props for {@link Form}. */
export interface FormProps<T, TInput = unknown> extends SubmitOptions {
  /**
   * The action to run — a `defineAction()` result (often the route's own `action` export).
   * A schema-validated action (`defineAction(schema, handler)`) carries its input type as
   * `TInput`; the form submits its fields, so any input type is accepted here.
   */
  action: Action<T, TInput>
  /**
   * Reset the form's fields after a successful enhanced submission.
   * Default `true` (the no-JS path reloads the page, which resets it too).
   */
  resetOnSuccess?: boolean
  /** Called after a successful enhanced submission settles. */
  onSuccess?: (data: ActionData<T>) => void
  children?: VNodeChild
  [attr: string]: unknown
}

/**
 * A `<form method="post">` bound to a server action that works WITHOUT
 * JavaScript and is enhanced to `fetch` when JavaScript runs. See the
 * module docs for the protocol; pair it with {@link useSubmission} for
 * pending and result state.
 *
 * @example
 * <Form action={action} class="new-post">
 *   <input name="title" required />
 *   <button type="submit">Create</button>
 * </Form>
 */
export function Form<T, TInput = unknown>(props: FormProps<T, TInput>): VNodeChild {
  const [own, rest] = splitProps(props, [
    'action',
    'revalidate',
    'resetOnSuccess',
    'onSuccess',
    'children',
  ])
  const id = own.action.actionId
  const { run } = submissionFor(own.action)
  let router: ReturnType<typeof useRouter> | undefined
  try {
    router = useRouter()
  } catch {
    router = undefined
  }
  const snapshot = isServer ? serverSnapshotReader?.() : readHydratedSnapshot(id)
  const hydrated = snapshot && snapshot.id === id ? snapshot : undefined

  const onSubmit = async (e: SubmitEvent): Promise<void> => {
    if (e.defaultPrevented) return
    const form = e.currentTarget as HTMLFormElement
    e.preventDefault()
    const submitter = e.submitter
    const formData = submitter ? new FormData(form, submitter) : new FormData(form)
    const answer = await run(formData, {
      url: form.action,
      ...(own.revalidate !== undefined ? { revalidate: own.revalidate } : {}),
    })
    // Success is THIS submission's own answer (even when a newer one of the
    // same action owns the shared state): a redirect, a failure or an error
    // is not one.
    if (answer.kind === 'data' && answer.status < 400) {
      if (own.resetOnSuccess !== false) form.reset()
      own.onSuccess?.(answer.data as ActionData<T>)
    }
  }

  // `mergeProps`, not an object spread: a spread reads every getter on
  // `rest` once, freezing any reactive attribute (`class={cls()}`) at its
  // first value. Descriptors are copied, so those attributes stay live.
  const formProps: Props = mergeProps(rest as Props, {
    method: 'post',
    // Reactive: a client-side query change updates the attribute. The
    // router's current path is `pathname + search` on both server (the
    // request URL) and client, so SSR and hydration agree.
    action: () => formActionSearch(id, currentPathOf(router)),
    onSubmit,
  })
  // `h()` rather than `<form {...formProps}>`: a JSX spread is an object
  // spread under a plain JSX runtime (tests, other bundlers), which would read
  // the getters and freeze the reactive attributes `mergeProps` preserved.
  return h(
    'form',
    formProps,
    own.children,
    // The server's result, for hydration. An ATTRIBUTE, not an inline
    // script: attribute escaping is the renderer's job, so no raw-HTML
    // sink; and a <template> is inert and never submitted. AFTER the
    // children and built lazily, so it serializes every `echo(name)` the
    // fields inside the form read while they rendered (and nothing else).
    hydrated ? () => h('template', { 'data-zero-action-result': id, 'data-value': serializeSnapshot(hydrated) }) : null,
  )
}
