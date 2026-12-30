// Server-action implementation behind the `@pyreon/zero/actions` entry.
// `actions.ts` re-exports the public names; the `_`-prefixed internals
// (plugin-generated-code helpers, the action registry, test resets) are
// reachable only through `@pyreon/zero/internal`.
import { _logFailure } from '@pyreon/core/internal'
import { isServer } from '@pyreon/reactivity'
import { getActiveRouter, getRedirectInfo, redirect } from '@pyreon/router'
import { _redirectForRouter } from '@pyreon/router/internal'
import type { MiddlewareContext } from '@pyreon/server'
import type { FieldIssue, StandardSchemaV1 } from '@pyreon/validation'
import { MAX_FIELD_ISSUES, MAX_ISSUE_MESSAGE, toFieldIssues } from '@pyreon/validation/issues'
import { collectInvalidations } from './action-invalidate'
import type { ActionRouter, EnhancedActionResponse } from './action-wire'
import {
  ACTION_PAGE_HEADER,
  actionAnswerResponse,
  actionBase,
  ENHANCED_ACTION_HEADER,
  followActionRedirect,
  readActionAnswer,
  untilSignOut,
} from './action-wire'
import { withoutSecrets } from './action-answer'
import { collectSecrets, NEUTRAL_MESSAGE, type PostedSecrets, quotedFields, quoteTest, warnSecretOnce } from './action-secrets'
import { _resetSubmissions } from './form'
import { loadOutsideRequest } from './load-outside-request'
import { readBodyWithin } from './read-body'
import { nameParts, normalizeSecrets } from './secret-names'
import { afterSignOut } from './signed-out'
import { isStandardSchema } from './standard-schema'

/** `false` in an app without `@pyreon/zero/session` (client-flags-plugin.ts). */
declare const __ZERO_SESSION__: boolean | undefined

// ─── Types ───────────────────────────────────────────────────────────────────

/** Context passed to server action handlers. */
export interface ActionContext {
  /** The original request. */
  request: Request
  /** Parsed form data (for form submissions). */
  formData: FormData | null
  /** Parsed JSON body (for JSON submissions). */
  json: unknown
  /** Request headers. */
  headers: Headers
  /**
   * Name the queries this action made stale, one array per key. The browser
   * that called the action marks every query starting with that key as stale
   * and fetches the ones on screen again (`invalidateQueries` on each client
   * under a mounted `<QueryClientProvider>`), before it follows a `redirect()`
   * or re-runs the route's loaders. It hears about it however the action ends:
   * a value, a `fail()`, a `redirect()` or an error.
   *
   * The keys travel to the browser: put nothing private in one. JSON values
   * only (an object field that is `undefined` counts as absent): any other key
   * is skipped and logged. It never throws, so call it after the write. With a call that is not from the browser's
   * action client (a plain form post, which loads a new page, or a direct call
   * on the server) there is nobody to tell, and it does nothing.
   *
   * @example
   * defineAction(schema, async (input, ctx) => {
   *   await db.posts.insert(input)
   *   ctx.invalidate(['posts'], ['stats'])
   * })
   */
  invalidate: (...queryKeys: (readonly unknown[])[]) => void
}

/** A server action handler function. */
export type ActionHandler<T = unknown> = (ctx: ActionContext) => T | Promise<T>

/** A registered action with its ID and handler. */
interface RegisteredAction {
  id: string
  handler: ActionHandler
  /** The action's declared secrets, normalized (see `secret-names.ts`). The one owner of the declaration. */
  secrets: readonly string[]
}

/** Options of {@link defineAction}. */
export interface ActionOptions {
  /**
   * The posted fields that are secrets and cannot be recognised as such. A
   * field is one without being declared here when its name says so (`password`,
   * `newPassword`, `pin`, `otp`, `token`, `card_number`, `heslo`) or when the page
   * writes it as an `<input type="password">`.
   * After a failed post made without JavaScript the server drops their values
   * BEFORE the page renders, so no form, component or `useSubmission(action).echo()`
   * can put them back into the page: a declared name reads as `undefined`.
   *
   * Use the name the field is posted under; it does not have to be in the schema
   * (`confirmPassword`). A name covers everything nested under it, in both
   * spellings: `'account'` covers `account.password` and `account[password]`.
   * Positions do not count: `'members.password'` covers `members[0][password]`.
   *
   * An issue of a failure keeps its message ("At least 12 characters") unless
   * the message contains a secret, or four or more characters of one in a row
   * (more of a long one; six when only letters and digits are
   * compared, for a regrouped value; of a file, its whole name). Then it says `Invalid
   * value`. That is a safety net: do not write the typed value into a check's
   * message, nor into an issue's `path`, `code` or `key`, which are not compared.
   *
   * The handler still receives the values. When it returns one of them in the
   * data of a `fail()`, under whatever key, it is left out of what the page gets;
   * a successful result is shown as is.
   */
  secrets?: readonly string[] | undefined
}

/** Client-side callable action returned by defineAction. */
export interface Action<T = unknown, TInput = unknown> {
  /** Call the action with JSON data. */
  (data?: TInput): Promise<T>
  /** The action's unique ID. */
  actionId: string
}

// ─── Registry ────────────────────────────────────────────────────────────────

/**
 * Module-level registry of every server action, keyed by the id the client
 * sends in `POST /_zero/actions/<id>`.
 *
 * Ids are DETERMINISTIC: zero's Vite plugin derives each one at build time
 * from the defining module's path + binding name (see
 * `actions-transform.ts`), so the client bundle and the server bundle agree
 * on it, and an HMR re-run of the same module overwrites its own entry
 * instead of adding a new one. Bounded by the number of `defineAction()`
 * call sites in the app.
 */
/**
 * Response header carrying an action's `redirect()` target.
 *
 * @internal
 */
export const ACTION_REDIRECT_HEADER = 'X-Zero-Redirect'

const actionRegistry = new Map<string, RegisteredAction>()

let warnedPluginless = false

/**
 * Define a server action. Returns a callable function that:
 * - On the **client**: sends a POST request to `/_zero/actions/<id>`
 * - On the **server** (SSR): executes the handler directly (no fetch)
 *
 * Requires zero's Vite plugin (`zero()` in `vite.config.ts`), which gives
 * each action an id that is identical in the client and server bundles and
 * removes the handler body from the client bundle. Without the plugin the
 * id is random per bundle, so a client call can never reach the server's
 * handler: in a browser that is an error in production and a warning in
 * development. Server-only use (tests, scripts) works without the plugin.
 *
 * @example
 * // In a route file or module:
 * export const createPost = defineAction(async (ctx) => {
 *   const data = ctx.json as { title: string; body: string }
 *   // ... save to database
 *   return { success: true, id: 123 }
 * })
 *
 * // In a component:
 * const result = await createPost({ title: 'Hello', body: '...' })
 *
 * @example
 * // Secrets never come back into the page after a failed no-JavaScript post:
 * export const signUp = defineAction(handler, { secrets: ['password'] })
 */
export function defineAction<T = unknown>(handler: ActionHandler<T>, options?: ActionOptions): Action<T>
/**
 * Define a server action whose input is validated by a Standard Schema
 * (zod, valibot, arktype, `@pyreon/validate`'s `s`) BEFORE the handler runs.
 * The handler receives the schema's parsed OUTPUT; an invalid input never
 * reaches it and the action returns `fail(422, { error, issues })` —
 * so a `<Form>` page reads `useSubmission(action).result()?.issues` (`FieldIssue`s).
 *
 * The input is the JSON body, or — for a form post — the form fields as an
 * object (a repeated name becomes an array; values stay strings / `File`s, so
 * use coercing schemas for numbers and booleans).
 *
 * @example
 * export const createPost = defineAction(
 *   z.object({ title: z.string().min(1), body: z.string() }),
 *   async (input, ctx) => db.posts.insert(input), // input: { title: string; body: string }
 * )
 */
export function defineAction<S extends StandardSchemaV1, T = unknown>(
  input: S,
  handler: (input: StandardSchemaV1.InferOutput<S>, ctx: ActionContext) => T | Promise<T>,
  options?: ActionOptions,
): Action<T | ActionFailure<ActionInputError>, StandardSchemaV1.InferInput<S>>
export function defineAction(
  schemaOrHandler: StandardSchemaV1 | ActionHandler,
  handlerOrOptions?: ((input: unknown, ctx: ActionContext) => unknown) | ActionOptions,
  options?: ActionOptions,
): Action<unknown> {
  // Reaching this function means the plugin did NOT rewrite the call.
  if (typeof globalThis.window !== 'undefined') {
    const message =
      '[Pyreon] defineAction() ran in the browser without zero\'s Vite plugin, so its action id ' +
      'is random and cannot match the server bundle — every call would 404. Add `zero()` to ' +
      'the `plugins` of your vite.config.ts, and import defineAction from "@pyreon/zero/actions".'
    if (process.env.NODE_ENV === 'production') throw new Error(message)
    if (!warnedPluginless) {
      warnedPluginless = true
      console.warn(message)
    }
  }

  return _defineActionWithId(`action_${crypto.randomUUID()}`, schemaOrHandler as never, handlerOrOptions as never, options)
}

/**
 * `defineAction` with the id supplied — the SERVER-side form zero's Vite
 * plugin rewrites `defineAction(handler)` into.
 *
 * @internal
 */
export function _defineActionWithId<T = unknown>(
  id: string,
  schemaOrHandler: ActionHandler<T> | StandardSchemaV1,
  handlerOrOptions?: ((input: unknown, ctx: ActionContext) => T | Promise<T>) | ActionOptions,
  schemaOptions?: ActionOptions,
): Action<T> {
  // `(handler, options?)` or `(schema, handler, options?)`.
  const inputHandler = typeof handlerOrOptions === 'function' ? handlerOrOptions : undefined
  const options = isStandardSchema(schemaOrHandler) ? schemaOptions : (handlerOrOptions as ActionOptions | undefined)
  // With a schema the handler can also return the 422 failure — part of the
  // public overload's result type, so the cast only widens what `T` names.
  const secrets = normalizeSecrets(id, options?.secrets)
  const answer = resolveHandler<T>(id, schemaOrHandler, inputHandler) as ActionHandler<T>
  // Every caller gets the handler with this around it: a page, a direct call, code on the server.
  const handler: ActionHandler<T> = async (ctx) => {
    // Before the handler, which may take a field out or write its hash over it.
    const fields = ctx.formData ? [...ctx.formData] : jsonFields(ctx.json)
    const result = await answer(ctx)
    if (!isActionFailure(result)) return result

    return clientFailure(id, result, collectSecrets(secrets, fields)) as T
  }
  actionRegistry.set(id, { id, handler: handler as ActionHandler, secrets })

  const callable = async (data?: unknown): Promise<T> => {
    // Server-side: execute handler directly (no network round-trip)
    if (isServer) {
      return callOnServer(handler, {
        request: new Request(`http://localhost/_zero/actions/${id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data ?? null),
        }),
        formData: null,
        json: data ?? null,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        // Checks the keys as the endpoint does; there is no browser to tell.
        invalidate: collectInvalidations().invalidate,
      })
    }

    return postAction<T>(id, data)
  }

  callable.actionId = id

  return callable as Action<T>
}

/**
 * The CLIENT-side form zero's Vite plugin rewrites `defineAction(handler)`
 * into: only the id survives, so the handler body (and whatever it
 * closes over) never ships to the browser.
 *
 * @internal
 */
export function _actionStub<T = unknown>(id: string): Action<T> {
  const callable = (data?: unknown): Promise<T> => postAction<T>(id, data)
  callable.actionId = id
  return callable as Action<T>
}

/**
 * An action handler may answer with data, `fail(status, data)` or a thrown
 * `redirect()` — never a `Response`, which no caller can receive as its
 * declared result.
 */
function responseMisuse(how: 'returned' | 'threw'): Error {
  return new Error(
    `[Pyreon] A server action ${how} a Response. Actions answer with data, fail(status, data) for an ` +
      'expected failure (its status and data reach every caller), or throw redirect(to). Use an API route ' +
      'for a hand-built Response.',
  )
}

/**
 * A direct call on the server: the handler's result as is — a `fail()` is
 * returned, a `redirect()` or an error propagates to the loader or render that
 * made the call. A `Response` is refused as on the endpoint.
 */
async function callOnServer<T>(handler: ActionHandler<T>, ctx: ActionContext): Promise<T> {
  let result: T
  try {
    result = await handler(ctx)
  } catch (err) {
    throw err instanceof Response ? responseMisuse('threw') : err
  }
  if (result instanceof Response) throw responseMisuse('returned')

  return result
}

/**
 * A direct call in the browser. Ends the way the same call ends on the server:
 * the handler's value; a `fail()` it returned as an {@link ActionFailure}
 * (status and data intact); a rejection when it threw, or when the action
 * never ran (refused, not found, network failure).
 *
 * A redirect is followed by {@link followActionRedirect}: an in-app one
 * starts the router navigation and then REJECTS with the redirect error, as
 * the server call throws `redirect()` (tell it apart with
 * `isRedirectError(err)`), so the caller's `finally` runs. A document load
 * (a sign-in page, an external URL) leaves the call pending: the page is
 * going away. A target that is not navigable rejects.
 *
 * `resetScope()` ends a call in flight with an `AbortError`. The call whose
 * answer signs the user out (`session.destroy()`) goes on once everything is
 * cleared: its redirect is followed, or its value returned.
 */
function postAction<T>(id: string, data: unknown): Promise<T> {
  const signal = untilSignOut()
  // The promise the caller gets. An in-app redirect rejects it with the
  // redirect error, but a fire-and-forget call (`onClick={() => save()}`)
  // must not report that as an unhandled rejection: the no-op catch is
  // attached to THIS promise, for that rejection only (and the one of a
  // reset). A real failure is left unhandled, so it is still reported when
  // nobody awaits it.
  const expected = (): void => void call.catch(() => {})
  const call: Promise<T> = new Promise<T>((resolve, reject) => {
    sendAction<T>(id, data, signal, expected).then(resolve, (err: unknown) => {
      if (signal?.aborted && err === signal.reason) expected()
      reject(err)
    })
  })

  return call
}

/**
 * The header that says which page a call to `url` is sent from. Not for a call
 * to another origin (a `<base href>` there): that one's CORS list would have
 * to name it, and a page of this origin is no page of that app.
 */
function callerPageHeader(url: string): Record<string, string> {
  if (isServer || new URL(url, document.baseURI).origin !== new URL(document.URL).origin) return {}

  return { [ACTION_PAGE_HEADER]: location.pathname }
}

async function sendAction<T>(id: string, data: unknown, signal: AbortSignal | null, redirecting: () => void): Promise<T> {
  // A File, Blob or FormData anywhere in `data` would reach the handler as
  // `{}`: refuse it before sending, from the serialisation itself.
  const body = JSON.stringify(data ?? null, (_key, value: unknown) => {
    if (value instanceof Blob || value instanceof FormData) {
      throw new Error(
        process.env.NODE_ENV !== 'production'
          ? `[Pyreon] Server action ${id} was called directly with ${value instanceof FormData ? 'FormData' : value instanceof File ? 'a File' : 'a Blob'}, ` +
              'which JSON sends as {}. Submit files with <Form> or useSubmission(action).submit(formData).'
          : `[Pyreon] Server action ${id} was called directly with a binary argument`,
      )
    }

    return value
  })
  const router = getActiveRouter() as ActionRouter | null
  const url = `${actionBase(router)}/_zero/actions/${id}`
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      [ENHANCED_ACTION_HEADER]: '1',
      ...callerPageHeader(url),
    },
    body,
    signal,
  })
  let answer = await readActionAnswer(response)
  const goOn = typeof __ZERO_SESSION__ === 'undefined' || __ZERO_SESSION__ ? await afterSignOut(answer, response) : null
  if (goOn) answer = goOn
  else signal?.throwIfAborted()
  // A `fail()` the handler returned — built here without `fail()`'s own
  // argument check, which the server already passed.
  if (answer.kind === 'data') return (answer.status < 400 ? answer.data : failure(answer.status, answer.data)) as T
  if (answer.kind === 'error') throw new Error(answer.message)
  const followed = followActionRedirect(answer, router)
  if (followed instanceof Error) throw followed
  // A document load: the page is going away, there is no value of type `T`.
  if (!followed) return new Promise<T>(() => {})
  await followed
  redirecting()

  return redirect(answer.to, 303)
}

/** Get all registered actions. Useful for testing. */
export function getRegisteredActions(): Map<string, RegisteredAction> {
  return actionRegistry
}

/**
 * Reset the action registry. Useful for testing.
 * @internal
 */
export function _resetActions(): void {
  actionRegistry.clear()
  actionModuleLoaders = new Map()
  actionDeclaringRoutes = new Map()
  _resetSubmissions()
  warnedPluginless = false
}

// ─── Input validation (Standard Schema) ─────────────────────────────────────

/**
 * The Standard Schema contract (https://standardschema.dev) that zod,
 * valibot, arktype and `@pyreon/validate` implement — the type
 * @pyreon/validation owns (types only), re-exported so zero depends on no
 * validation library.
 */
export type { StandardSchemaV1 }

/** The `fail(422, …)` data an action returns when its input schema rejects the input. */
export interface ActionInputError {
  /** Always `'Invalid input'`. */
  error: string
  /**
   * What went wrong with which field, as `@pyreon/validation`'s {@link FieldIssue}
   * (the one issue shape of the stack): a dotted `path` (`''` at the root), the
   * schema's `message`, and its `code` / `key` / `params` when the schema set
   * them, so a client can translate them (`setIssues` from `@pyreon/form/issues` routes them). Everything in these issues is
   * visible to the client: `params` carries only what the schema declared
   * itself (`min`, `max`, `length`, `expected`, a pattern, …), never the
   * submitted value or anything computed from it; a custom check's params are
   * sent only when it is marked `publicParams: true`.
   */
  issues: FieldIssue[]
}

function resolveHandler<T>(
  id: string,
  schemaOrHandler: ActionHandler<T> | StandardSchemaV1,
  inputHandler: ((input: unknown, ctx: ActionContext) => T | Promise<T>) | undefined,
): ActionHandler<T | ActionFailure<ActionInputError>> {
  if (!isStandardSchema(schemaOrHandler)) {
    if (typeof schemaOrHandler !== 'function') {
      throw new Error(
        `[Pyreon] defineAction() for ${id}: the first argument must be a handler function or a Standard Schema ` +
          '(zod, valibot, arktype, @pyreon/validate) followed by the handler.',
      )
    }

    return schemaOrHandler
  }
  if (typeof inputHandler !== 'function') {
    throw new Error(
      `[Pyreon] defineAction(schema, handler) for ${id}: the handler is missing. ` +
        'Pass it as the second argument: `defineAction(schema, async (input, ctx) => { … })`.',
    )
  }
  const schema = schemaOrHandler

  return async (ctx) => {
    const result = await schema['~standard'].validate(postedInput(ctx))
    if (result.issues) return fail(422, toInputError(result.issues))

    return inputHandler(result.value, ctx)
  }
}

/** What was posted: the JSON body, or the form fields as an object. */
function postedInput(ctx: ActionContext): unknown {
  return ctx.formData ? formDataToObject(ctx.formData) : ctx.json
}

/** Form fields as an object: a repeated name becomes an array of its values. */
function formDataToObject(formData: FormData): Record<string, FormDataEntryValue | FormDataEntryValue[]> {
  const out: Record<string, FormDataEntryValue | FormDataEntryValue[]> = Object.create(null)
  // One pass over the entries, in the order they were posted.
  for (const [name, value] of formData) {
    const seen = out[name]
    if (seen === undefined) out[name] = value
    else if (Array.isArray(seen)) seen.push(value)
    else out[name] = [seen, value]
  }

  return out
}

/**
 * Param names a schema declares itself — bounds, expected literals and types,
 * patterns. None is computed from the submitted value, so an action's 422
 * sends them. Every other param (`actual`, `received`, `input`, `value`, a
 * length of the input, a custom check's data) stays on the server unless the
 * issue is marked `publicParams: true`.
 */
const DECLARED_PARAMS: ReadonlySet<string> = new Set([
  'min',
  'max',
  'length',
  'expected',
  'divisor',
  'pattern',
  'prefix',
  'suffix',
  'substring',
  'protocol',
  'discriminant',
  'class',
])

/** The schema's issues as the client may see them: at most as many as `fieldIssuesOf` accepts there. */
function toInputError(issues: ReadonlyArray<StandardSchemaV1.Issue>): ActionInputError {
  const flat: FieldIssue[] = []
  for (const raw of issues) {
    if (flat.length === MAX_FIELD_ISSUES) break
    const issue = toFieldIssues([raw])[0]
    if (issue !== undefined) flat.push(clientIssue(issue, (raw as { publicParams?: unknown }).publicParams === true))
  }

  return { error: 'Invalid input', issues: flat }
}

/** The issue with only its {@link DECLARED_PARAMS}, or with every param when the check marked them public. */
function clientIssue(issue: FieldIssue, publicParams: boolean): FieldIssue {
  const { params, ...next } = issue
  if (params === undefined) return next
  const kept = Object.entries(params).filter(([name]) => publicParams || DECLARED_PARAMS.has(name))

  return kept.length === 0 ? next : { ...next, params: Object.fromEntries(kept) }
}

/** The entries of a JSON body; a list has no names of its own. */
function jsonFields(json: unknown): [string, unknown][] {
  return typeof json === 'object' && json !== null && !Array.isArray(json) ? Object.entries(json) : [['', json]]
}

/**
 * A `fail()` result as the page may see it, whoever validated: the action's
 * schema, or the handler itself.
 *
 * 1. No posted secret is in the data, declared or named like one, under
 *    whatever key ({@link withoutSecrets}).
 * 2. An entry of `data.issues` has only the five fields the browser reads: a
 *    raw issue of a schema library also holds the input. Its `path` keeps the
 *    form the handler gave it, a text or a list, because the page's code (and
 *    its types) read it that way.
 * 3. No issue quotes a secret. A library's message may hold the input (valibot:
 *    `Expected /\d{9}/ but received "hunter2"`), on the secret's own issue, on
 *    a parent object's or on another field's, so one rule holds for all.
 * 4. There are not more issues, nor longer messages, than the browser reads.
 */
function clientFailure(id: string, result: ActionFailure, secrets: PostedSecrets): ActionFailure {
  const issues = typeof result.data === 'object' && result.data !== null ? (result.data as { issues?: unknown }).issues : undefined
  if (!Array.isArray(issues)) {
    const { data, ...places } = withoutSecrets(result.data, secrets)
    if (process.env.NODE_ENV !== 'production') warnSecretsInData(id, places)

    return data === result.data ? result : failure(result.status, data)
  }
  const { issues: _issues, ...rest } = result.data as { issues: unknown }
  const { data, ...places } = withoutSecrets(rest, secrets)
  const quotesSecret = quoteTest(secrets)
  const read = issues.slice(0, MAX_FIELD_ISSUES).map((raw: unknown) => {
    const issue = toFieldIssues([raw as StandardSchemaV1.Issue])[0]

    if (issue === undefined) return withoutSecrets(raw, secrets).data

    return { ...withoutQuotes(issue, quotesSecret), ...pathOf(raw as StandardSchemaV1.Issue) }
  })
  if (process.env.NODE_ENV !== 'production') {
    warnSecretsInData(id, places)
    warnQuotedSecrets(id, issues.slice(0, MAX_FIELD_ISSUES), secrets)
  }

  return failure(result.status, { ...(data as object), issues: read })
}

/** The `path` as the handler gave it, but for what valibot adds to each part: the input and the value. */
function pathOf({ path }: StandardSchemaV1.Issue): { path?: unknown } {
  return Array.isArray(path) ? { path: Array.from(path, (part: unknown) => (typeof part === 'object' && part !== null ? { key: (part as { key: unknown }).key } : part)) } : {}
}

/** The issue with no secret in its message and params, and no longer message than the browser reads. */
function withoutQuotes({ message, params, ...rest }: FieldIssue, quotesSecret: (text: string, key?: string) => boolean): FieldIssue {
  const key = nameParts(rest.path).at(-1)
  const issue = { ...rest, message: quotesSecret(message, key) ? NEUTRAL_MESSAGE : message.slice(0, MAX_ISSUE_MESSAGE) }
  const kept = Object.entries(params ?? {}).filter(([, value]) => !quotesSecret(String(value), key))

  return kept.length === 0 ? issue : { ...issue, params: Object.fromEntries(kept) }
}

/** Development only: `fail()` data holds a posted secret. */
function warnSecretsInData(id: string, { dropped, quoted, copiedClass }: Omit<ReturnType<typeof withoutSecrets>, 'data'>): void {
  const copied = copiedClass ? ' Objects of a class in the data were copied for it, so a getter that reads a private #field throws on the page: return plain data.' : ''
  for (const name of dropped) {
    warnSecretOnce(
      'data',
      id,
      name,
      `[Pyreon] The action ${id} returns the posted value of a secret as "${name}" in its fail() data. ` +
        'It is left out of what the page gets: do not return it. If the value is harmless, rename the field it was posted under.' +
        copied,
    )
  }
  for (const name of quoted) {
    warnSecretOnce(
      'data',
      id,
      name,
      `[Pyreon] The text "${name}" in the fail() data of the action ${id} holds the posted value of a secret, ` +
        'so the page says "Invalid value" instead. Do not put the typed value into the text.' +
        copied,
    )
  }
}

/** Development only: an issue quotes a field named like a secret, so the visitor sees `Invalid value` instead of its message. */
function warnQuotedSecrets(id: string, issues: readonly unknown[], secrets: PostedSecrets): void {
  const messages = issues.map((issue) => String((issue as { message?: unknown } | null | undefined)?.message))
  for (const name of quotedFields(secrets, messages)) {
    warnSecretOnce(
      'message',
      id,
      name,
      `[Pyreon] An input error of the action ${id} contains what was typed into "${name}", and the ` +
        `name looks like a secret, so the page says "Invalid value" instead. Do not put the typed value into the message.`,
    )
  }
}

// ─── Results: fail() ────────────────────────────────────────────────────────

const FAIL = Symbol.for('pyreon.zero.actionFailure')

/**
 * An expected, user-facing failure returned from an action handler — a
 * validation error, a conflict. Build it with {@link fail}.
 */
export interface ActionFailure<D = unknown> {
  readonly [FAIL]: true
  /** HTTP status of the response (4xx). */
  readonly status: number
  /** Data handed to the page (`useSubmission(action).result()`). */
  readonly data: D
}

/**
 * The data a page sees for an action whose handler returns `T`: a
 * {@link fail} result is unwrapped to its `data`.
 */
export type ActionData<T> = T extends ActionFailure<infer D> ? D : T

/**
 * Return an expected failure from an action handler. The page re-renders
 * (no-JS form post) or the submission settles (enhanced `<Form>`) with
 * `data` as the result and `status` as the HTTP status — unlike a thrown
 * error, which is a 500 and never exposes its message in production.
 *
 * @example
 * export const action = defineAction(async ({ formData }) => {
 *   const title = String(formData?.get('title') ?? '')
 *   if (!title) return fail(422, { error: 'Title is required', title })
 *   await db.posts.insert({ title })
 *   throw redirect('/posts')
 * })
 */
export function fail<D>(status: number, data: D): ActionFailure<D> {
  if (!Number.isInteger(status) || status < 400 || status > 599) {
    throw new Error(
      `[Pyreon] fail(${status}, …): the status must be an HTTP error status (400-599). ` +
        'Return plain data for a success, or throw redirect() to navigate.',
    )
  }

  return failure(status, data)
}

/**
 * Build an {@link ActionFailure}. It is a field-issue carrier
 * (`@pyreon/validation`'s protocol, the global `Symbol.for('pyreon.fieldIssues')`
 * key, so zero's client imports nothing for it): when `data` is `{ issues }`
 * (the schema's 422 is), `fieldIssuesOf(failure)` returns them — on the server
 * and for the browser's direct-call result alike.
 */
function failure<D>(status: number, data: D): ActionFailure<D> {
  return {
    [FAIL]: true,
    status,
    data,
    [Symbol.for('pyreon.fieldIssues')]() {
      return typeof data === 'object' && data !== null ? (data as { issues?: unknown }).issues : undefined
    },
  }
}

/** Is `value` a {@link fail} result? */
export function isActionFailure(value: unknown): value is ActionFailure {
  return typeof value === 'object' && value !== null && (value as Record<symbol, unknown>)[FAIL] === true
}

// ─── Server handler ──────────────────────────────────────────────────────────

/** Default request-body cap for action requests: 1 MiB. */
export const DEFAULT_ACTION_BODY_LIMIT = 1024 * 1024

export interface CreateActionMiddlewareOptions {
  /**
   * Origins (scheme + host + optional port) allowed to POST to actions
   * cross-origin. Default: same-origin only.
   *
   * Each entry is an ORIGIN and is matched by EXACT EQUALITY against the
   * origin the request's `Origin` header carries (a `Referer` is first
   * reduced to its own origin). Example: `['https://admin.example.com']`
   * allows POSTs from any URL under that origin — and ONLY that origin.
   * A prefix match would accept `https://admin.example.com.evil.net`,
   * so it is deliberately not used; write the full scheme + host (+ port).
   * Entries are normalized to their origin at construction, so a trailing
   * slash or an explicit default port is fine; an entry that is not a
   * parseable absolute URL is dropped with a warning.
   *
   * Without this opt-in, any cross-origin POST is rejected with HTTP 403.
   * This is the CSRF baseline: a malicious origin that a logged-in user
   * visits can otherwise POST to any defined action (action IDs are in
   * the client bundle and trivially discoverable). The same check guards
   * both `/_zero/actions/*` and page form posts.
   */
  corsOrigins?: readonly string[]
  /**
   * Accept a form post that has no `Sec-Fetch-Site`, `Origin` and `Referer`
   * header. Default `false`: it is answered with HTTP 403, because nothing
   * shows that it came from one of the app's own pages.
   *
   * Current browsers always send one of the three, so only other clients need this (a
   * webhook or a script that posts a form). Prefer to send an `Origin` header
   * or a JSON body from that client: `true` removes the protection for every
   * action. JSON requests are never affected.
   */
  allowMissingOrigin?: boolean
  /**
   * Maximum request-body size in bytes for an action request (JSON, form
   * or multipart). Larger bodies are rejected with HTTP 413 before the
   * handler runs — checked against `Content-Length` AND enforced while
   * reading, so a missing or lying header cannot bypass it.
   * Default {@link DEFAULT_ACTION_BODY_LIMIT} (1 MiB); raise it for uploads.
   */
  bodyLimit?: number
}

/**
 * Normalized options shared by the JSON endpoint and page form posts.
 *
 * @internal
 */
export interface ResolvedActionOptions {
  corsOrigins: readonly string[]
  allowMissingOrigin: boolean
  bodyLimit: number
}

/** @internal */
export function resolveActionOptions(options?: CreateActionMiddlewareOptions): ResolvedActionOptions {
  // Normalize the allowlist ONCE, at construction. Entries are written by
  // hand, so `https://admin.example.com/` (trailing slash) and a default
  // port are both plausible spellings of the same origin — and since the
  // match below is equality, an unnormalized entry would silently never
  // fire. An entry that is not a parseable absolute URL is dropped with a
  // warning rather than sitting in the list matching nothing.
  const corsOrigins = (options?.corsOrigins ?? []).flatMap((entry) => {
    const origin = originOf(entry)
    if (origin === null || origin === 'null') {
      console.warn(
        `[Pyreon] createActionMiddleware: ignoring corsOrigins entry ${JSON.stringify(entry)} — ` +
          'not a parseable origin. Write the full scheme + host (+ port), e.g. "https://admin.example.com".',
      )

      return []
    }

    return [origin]
  })
  const limit = options?.bodyLimit
  if (limit !== undefined && (!Number.isFinite(limit) || limit < 0)) {
    throw new Error(
      `[Pyreon] actions.bodyLimit must be a non-negative number of bytes, got ${String(limit)}.`,
    )
  }

  return {
    corsOrigins,
    allowMissingOrigin: options?.allowMissingOrigin === true,
    bodyLimit: limit ?? DEFAULT_ACTION_BODY_LIMIT,
  }
}

/**
 * Why an action request was refused: what the answer says, and the origin it
 * came from (`null` when the request names none).
 *
 * @internal
 */
export interface ActionOriginRejection {
  readonly message: string
  readonly origin: string | null
}

/** What a page can send to another origin without asking it first (no CORS preflight). */
const FORM_CONTENT_TYPES: readonly string[] = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain']

function isFormPost(req: Request): boolean {
  const type = (req.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()

  return type === '' || FORM_CONTENT_TYPES.includes(type)
}

/**
 * CSRF baseline: did this action request come from the app's own pages?
 * Returns why it must be refused, `null` when it may proceed.
 *
 *   - `Sec-Fetch-Site: same-origin` or `none` (the visitor's own doing) is the
 *     browser's word that it did → allowed. `same-site` and `cross-site` say
 *     it did not → only an origin in `corsOrigins` is allowed. A page cannot
 *     set the header; browsers send it over https and on localhost.
 *   - Without it, `Origin` (else `Referer`) is PARSED and must equal the
 *     request's own origin or be a `corsOrigins` entry. Equality, never a
 *     prefix: `startsWith` accepts `https://app.example.com.evil.net` and
 *     `https://app.example.com@evil.net`. An unparseable header (including the
 *     literal `null` a sandboxed iframe sends) yields no origin → refused.
 *   - With none of the three, a form post is refused, because it does not say
 *     where it comes from. `allowMissingOrigin` turns that off. A JSON call →
 *     allowed.
 *
 * @internal
 */
export function checkActionOrigin(
  req: Request,
  options: Pick<ResolvedActionOptions, 'corsOrigins' | 'allowMissingOrigin'>,
): ActionOriginRejection | null {
  const site = req.headers.get('sec-fetch-site')
  if (site === 'same-origin' || site === 'none') return null
  const named = req.headers.get('origin') || req.headers.get('referer') || null
  const origin = named === null ? null : originOf(named)
  if (origin !== null && options.corsOrigins.includes(origin)) return null
  const elsewhere = site === 'same-site' || site === 'cross-site'
  if (!elsewhere && origin !== null && origin === new URL(req.url).origin) return null
  if (elsewhere || named !== null) {
    return {
      message: 'Server action rejected: Origin not allowed. Add it to `actions.corsOrigins` to opt in.',
      origin: named,
    }
  }
  if (options.allowMissingOrigin || !isFormPost(req)) return null
  if (process.env.NODE_ENV !== 'production') {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] refused a form post to ${new URL(req.url).pathname}: it has no \`Sec-Fetch-Site\`, \`Origin\` or \`Referer\` header. ` +
        "Browsers send one. In another client, send `Origin` with the app's own origin, or send JSON. " +
        '`actions: { allowMissingOrigin: true }` accepts such posts from anyone.',
    )
  }

  return { message: 'Server action rejected: the form post names no origin (`Origin` or `Referer`).', origin: null }
}

/**
 * Parsed action request payload.
 *
 * @internal
 */
export interface ActionPayload {
  formData: FormData | null
  json: unknown
}

/**
 * Read the request body under `limit` bytes and parse it. Returns an error
 * `Response` (413 / 400) instead of a payload when the body is refused.
 *
 * The limit covers a missing or wrong `Content-Length` too
 * (see `readBodyWithin`).
 *
 * @internal
 */
export async function readActionPayload(
  req: Request,
  limit: number,
  asJsonError = true,
): Promise<ActionPayload | Response> {
  const bytes = await readBodyWithin(req, limit)
  if (bytes === null) {
    return asJsonError
      ? Response.json({ error: 'Request body too large' }, { status: 413 })
      : new Response('Payload Too Large', { status: 413, headers: { 'Content-Type': 'text/plain' } })
  }

  // Parse separately so a malformed body is a 400 (client problem), not a
  // 500. The parser's own message quotes the body, which can hold a password:
  // it is neither returned nor logged.
  const contentType = req.headers.get('content-type') ?? ''
  try {
    if (contentType.includes('application/json')) {
      return { formData: null, json: bytes.byteLength === 0 ? null : JSON.parse(new TextDecoder().decode(bytes)) }
    }
    if (contentType.includes('multipart/form-data') || contentType.includes('application/x-www-form-urlencoded')) {
      const formData = await new Response(bytes, { headers: { 'Content-Type': contentType } }).formData()
      return { formData, json: null }
    }

    return { formData: null, json: null }
  } catch {
    console.error(`[Pyreon Action] failed to parse a request body of ${bytes.byteLength} bytes (${contentType.split(';')[0]})`)
    return asJsonError
      ? Response.json({ error: 'Invalid request body' }, { status: 400 })
      : new Response('Bad Request', { status: 400, headers: { 'Content-Type': 'text/plain' } })
  }
}

/**
 * What running an action produced.
 *
 * @internal
 */
export type ActionOutcome = (
  | { kind: 'data'; status: number; data: unknown }
  | { kind: 'redirect'; status: number; to: string }
  | { kind: 'error'; message: string }
) & {
  /** The keys `ctx.invalidate` named, for the answer to a framework caller. */
  invalidate?: unknown[][] | undefined
}

/**
 * Run a handler and classify the result: plain data, a {@link fail}
 * result, a thrown or returned `redirect()`, or an unexpected error (logged;
 * its message kept only outside production — it routinely carries
 * connection strings and hostnames the client has no claim on).
 *
 * @internal
 */
export async function runActionHandler(
  handler: ActionHandler,
  req: Request,
  payload: ActionPayload,
  ctx?: Pick<MiddlewareContext, 'reportError'>,
): Promise<ActionOutcome> {
  const { invalidate, finish } = collectInvalidations()
  try {
    const result = await handler({
      request: req,
      formData: payload.formData,
      json: payload.json,
      headers: req.headers,
      invalidate,
    })
    if (isActionFailure(result)) return { kind: 'data', status: result.status, data: result.data, invalidate: finish() }
    const returned = getRedirectInfo(result)
    if (returned) return { kind: 'redirect', status: returned.status, to: returned.url, invalidate: finish() }
    if (result instanceof Response) throw responseMisuse('returned')

    // `undefined` stays `undefined` (absent from the JSON envelope), so a
    // handler that returns nothing resolves a direct call with `undefined`
    // in the browser too, not `null`.
    return { kind: 'data', status: 200, data: result, invalidate: finish() }
  } catch (thrown) {
    const info = getRedirectInfo(thrown)
    if (info) return { kind: 'redirect', status: info.status, to: info.url, invalidate: finish() }
    const err = thrown instanceof Response ? responseMisuse('threw') : thrown
    _logFailure('[Pyreon Action] handler failed:', err)
    // The server's `onError` hook (createServer / createHandler) — the error
    // is caught here, so the handler's own catch never sees it.
    ctx?.reportError?.(err, 'action')
    const isProduction = process.env.NODE_ENV === 'production'

    return {
      kind: 'error',
      message: isProduction || !(err instanceof Error) ? 'Internal server error' : err.message,
      // What it changed before it failed is still changed.
      invalidate: finish(),
    }
  }
}

/**
 * The answer to a framework caller ({@link ENHANCED_ACTION_HEADER}): the
 * outcome as an {@link EnhancedActionResponse}, under the status a plain
 * client would get. Shared by `/_zero/actions/*` and page form posts. The
 * router in the browser follows a redirect, and puts `base` in front of it.
 *
 * @internal
 */
export function enhancedActionResponse(outcome: ActionOutcome, base: string): Response {
  const { invalidate } = outcome
  const body: EnhancedActionResponse =
    outcome.kind === 'redirect'
      ? { kind: 'redirect', to: _redirectForRouter(outcome.to, base), invalidate }
      : outcome.kind === 'error'
        ? { kind: 'error', message: outcome.message, invalidate }
        : { kind: 'data', status: outcome.status, data: outcome.data, invalidate }
  const status = outcome.kind === 'data' ? outcome.status : outcome.kind === 'error' ? 500 : 200

  return actionAnswerResponse(body, status)
}

/**
 * The answer to a framework caller for an action id this server does not
 * know — after a deploy, a page built before it still names the old ids.
 *
 * @internal
 */
export function actionNotFoundResponse(id: string): Response {
  const message =
    `[Pyreon] Server action ${id} does not exist on this server. If the app was just deployed, this page was ` +
    'built before that deploy: reload it to load the current version.'

  return actionAnswerResponse({ kind: 'error', message }, 404)
}

/**
 * Create a middleware that handles action requests at `/_zero/actions/*`.
 * `createServer` mounts it for you; mount it manually only with
 * `actions: false`.
 *
 * **Security baseline**: every cross-origin POST is rejected with HTTP 403
 * by default (`corsOrigins` opts specific origins in), so is a form post that
 * names no origin at all, and bodies over `bodyLimit` (1 MiB) are rejected
 * with 413.
 *
 * For higher assurance:
 *   1. Set `SameSite=Strict` (or `Lax`) on your auth cookies
 *   2. Wire your auth middleware BEFORE this one so the handler can read
 *      authenticated user state.
 *   3. Per-session CSRF tokens + encrypted action IDs (Next.js-style)
 *      are tracked as follow-up work.
 */
export function createActionMiddleware(
  options?: CreateActionMiddlewareOptions,
): (
  ctx: MiddlewareContext,
) => Response | undefined | Promise<Response | undefined> {
  return _createActionEndpoint(resolveActionOptions(options), '')
}

/**
 * {@link createActionMiddleware} for the pipeline, which knows the app's `base`
 * (no trailing slash, `''` for the root).
 *
 * @internal
 */
export function _createActionEndpoint(
  resolved: ResolvedActionOptions,
  base: string,
): (ctx: MiddlewareContext) => Promise<Response | undefined> {
  return async (ctx: MiddlewareContext) => {
    // Pathname only — `ctx.path` carries the query string, which would be
    // glued onto the action id.
    const pathname = ctx.url.pathname
    if (!pathname.startsWith('/_zero/actions/')) return

    const actionId = pathname.slice('/_zero/actions/'.length)
    const action = await _resolveAction(actionId)
    // A framework caller (the direct call in the browser) gets the envelope;
    // any other client keeps the plain JSON answers below.
    const enhanced = ctx.req.headers.get(ENHANCED_ACTION_HEADER) === '1'

    if (!action) {
      return enhanced ? actionNotFoundResponse(actionId) : Response.json({ error: 'Action not found' }, { status: 404 })
    }

    if (ctx.req.method !== 'POST') {
      return Response.json({ error: 'Method not allowed' }, { status: 405 })
    }

    const rejected = checkActionOrigin(ctx.req, resolved)
    if (rejected !== null) return Response.json({ error: rejected.message, origin: rejected.origin }, { status: 403 })

    const payload = await readActionPayload(ctx.req, resolved.bodyLimit)
    if (payload instanceof Response) return payload

    const outcome = await runActionHandler(action.handler, ctx.req, payload, ctx)
    if (enhanced) return enhancedActionResponse(outcome, base)
    if (outcome.kind === 'error') return Response.json({ error: outcome.message }, { status: 500 })
    if (outcome.kind === 'redirect') {
      // A fetch() would silently FOLLOW a 3xx and hand the caller the target
      // page's HTML, so a redirect travels as a header the client acts on.
      return new Response('null', {
        status: 200,
        headers: { 'Content-Type': 'application/json', [ACTION_REDIRECT_HEADER]: _redirectForRouter(outcome.to, base) },
      })
    }

    return Response.json(outcome.data ?? null, { status: outcome.status })
  }
}

/** @internal Look up a registered action by id. */
export function _getAction(id: string): RegisteredAction | undefined {
  return actionRegistry.get(id)
}

/**
 * Build-time action manifest: action id → a loader for the module that
 * defines it. Registered by zero's generated `virtual:zero/route-middleware`
 * module (which every server entry, and the dev pipeline, imports), so a
 * FRESH server can answer an action whose module no render has loaded yet —
 * `defineAction` only registers when its module evaluates, and route
 * modules load lazily. Bounded by the build's action call sites.
 */
let actionModuleLoaders: ReadonlyMap<string, () => Promise<unknown>> = new Map()

/** @internal Called by the generated route-middleware module. */
export function _registerActionModules(loaders: Record<string, () => Promise<unknown>>): void {
  actionModuleLoaders = new Map(Object.entries(loaders))
}

/**
 * Build-time map: action id → URL pattern of the page that DECLARES it (the
 * page file, or its `.server.*` sibling, that calls `defineAction`). The
 * request gate runs that page's route middleware before the action body,
 * whichever URL the action was posted to. Replaced wholesale per
 * registration (bounded by the build's action call sites).
 */
let actionDeclaringRoutes: ReadonlyMap<string, string> = new Map()

/** @internal Called by the generated route-middleware module. */
export function _registerActionRoutes(routes: Record<string, string>): void {
  actionDeclaringRoutes = new Map(Object.entries(routes))
}

/**
 * The URL pattern of the page that declares action `id`, or `null` when no
 * page declares it (an action defined in a shared module).
 *
 * @internal
 */
export function _actionDeclaringRoute(id: string): string | null {
  return actionDeclaringRoutes.get(id) ?? null
}

/**
 * Whether `id` names an action this server can run — registered, or listed
 * in the build-time manifest. An unknown id is answered by the endpoint's
 * own not-found path, without running anything.
 *
 * @internal
 */
export function _isKnownAction(id: string): boolean {
  return actionRegistry.has(id) || actionModuleLoaders.has(id)
}

/**
 * Resolve an action by id, loading its defining module from the build-time
 * manifest when it has not registered yet. `undefined` for an unknown id.
 *
 * @internal
 */
export async function _resolveAction(id: string): Promise<RegisteredAction | undefined> {
  const registered = actionRegistry.get(id)
  if (registered) return registered
  const load = actionModuleLoaders.get(id)
  if (!load) return undefined
  try {
    await loadOutsideRequest(load)
  } catch (err) {
    _logFailure(`[Pyreon Action] failed to load the module defining ${id}:`, err)
    return undefined
  }

  return actionRegistry.get(id)
}

/**
 * Reduce an `Origin` or `Referer` header value to its ORIGIN
 * (scheme + host + port), or `null` when it is not a parseable absolute URL.
 *
 * The `null` return is load-bearing: a caller must treat "no origin" as
 * "not allowed", never as "same origin".
 */
function originOf(headerValue: string): string | null {
  try {
    return new URL(headerValue).origin
  } catch {
    return null
  }
}
