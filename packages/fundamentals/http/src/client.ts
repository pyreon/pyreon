/**
 * `createHttp` — the client factory.
 *
 * ## Immutable by design
 *
 * There is deliberately NO `client.defaults.headers.common.X = …`. Mutable
 * shared defaults are axios's worst property under SSR: one request
 * mutating the module-level default leaks into every concurrent request in
 * the same process. `extend()` returns a NEW client instead, which is the
 * same discipline `pyreon/prefer-request-context` enforces elsewhere.
 */

import { encodeCookies, encodeForm, encodeMultipart } from './body'
import { jsonEncoders } from './body-key'
import { compose } from './chain'
import {
  defineEndpoint,
  type BodyOf,
  type Endpoint,
  type EndpointConfig,
  type EndpointInput,
  type EndpointSpec,
  type ResponseKind,
} from './endpoint'
import { AbortError, HttpError, TimeoutError, abortErrorFor, isAbortError, isTimeoutReason } from './errors'
import {
  buildHttpError,
  createResponsePromise,
  type BodyLink,
  type HttpResponsePromise,
  type ParseContext,
} from './response'
import { resolveAgainstAmbientOrigin } from './request-context'
import { linkSignals, type LinkedSignal } from './signal'
import { fetchTransport } from './transport'
import type {
  ErrorSchemas,
  HeaderValues,
  HttpClientConfig,
  HttpMethod,
  HttpMiddleware,
  HttpRequest,
  HttpResponse,
  RequestOptions,
  Transport,
  ValidateMode,
  Validator,
} from './types'
import { buildUrl } from './url'

/** Remover for a body read with no abort link (nothing to watch). */
const noopRemover = (): void => {}

type HeaderSource = HeadersInit | (() => HeadersInit)

/** Config after `extend()` folding — header/middleware sources accumulate. */
interface ResolvedConfig {
  baseUrl: string | (() => string | undefined) | undefined
  headerSources: readonly HeaderSource[]
  middleware: readonly HttpMiddleware[]
  transport: Transport
  timeout: number | false
  credentials: RequestCredentials | undefined
  throwHttpErrors: boolean
  meta: Record<string, unknown>
  parse: ParseContext
  /** The request-body JSON encoder — `JSON.stringify` unless a codec was configured. */
  stringifyJson: ((value: unknown) => string) | undefined
  /** Set when `validate` is an accessor — read per request instead of once. */
  validateSource: (() => ValidateMode) | undefined
  keyScope: string | undefined
}

/** A configured HTTP client. Immutable — use {@link HttpClient.extend}. */
export interface HttpClient {
  get(path: string, options?: RequestOptions): HttpResponsePromise
  post(path: string, options?: RequestOptions): HttpResponsePromise
  put(path: string, options?: RequestOptions): HttpResponsePromise
  patch(path: string, options?: RequestOptions): HttpResponsePromise
  delete(path: string, options?: RequestOptions): HttpResponsePromise
  head(path: string, options?: RequestOptions): HttpResponsePromise
  options(path: string, options?: RequestOptions): HttpResponsePromise
  request(method: HttpMethod, path: string, options?: RequestOptions): HttpResponsePromise
  /** Derive a new client. Headers and middleware ACCUMULATE; scalars override. */
  extend(config: HttpClientConfig): HttpClient
  /** Declare a reusable endpoint — see {@link defineEndpoint}. */
  endpoint<
    S extends EndpointSpec,
    V extends Validator<unknown> | undefined = undefined,
    I extends EndpointInput<PathOfSpec<S>> = EndpointInput<PathOfSpec<S>>,
    K extends ResponseKind = 'json',
    E extends ErrorSchemas | undefined = undefined,
  >(
    spec: S,
    options?: EndpointConfig<V, K, E>,
  ): Endpoint<S, BodyOf<K, V>, I, E>
}

const DEFAULT_TIMEOUT = 30_000

type PathOfSpec<S extends string> = S extends `${string} ${infer P}` ? P : never

// Shared empties for a client that sets no middleware / meta — both are only
// ever read (a request copies meta before adding to it), so one frozen value
// serves every client instead of a fresh array and object per creation.
const NO_MIDDLEWARE: readonly HttpMiddleware[] = Object.freeze([])
const NO_META: Record<string, unknown> = Object.freeze({})

function toResolved(config: HttpClientConfig, base?: ResolvedConfig): ResolvedConfig {
  // Called through the codec object, so a codec written as a class keeps `this`.
  const codec = config.json
  // No `[...(base?.headerSources ?? [])]`: for a root client that spread
  // allocates a throwaway `[]` and runs the iterator protocol on it, which
  // measured as most of `createHttp`'s cost. `slice()` keeps the copy (an
  // `extend()` must never share its parent's array) without either.
  const headerSources: HeaderSource[] = base ? base.headerSources.slice() : []
  if (config.headers) headerSources.push(config.headers)

  return {
    baseUrl: config.baseUrl ?? base?.baseUrl,
    headerSources,
    middleware: config.use?.length
      ? [...(base?.middleware ?? []), ...config.use]
      : (base?.middleware ?? NO_MIDDLEWARE),
    transport: config.transport ?? base?.transport ?? fetchTransport,
    timeout: config.timeoutMs ?? base?.timeout ?? DEFAULT_TIMEOUT,
    credentials: config.credentials ?? base?.credentials ?? 'same-origin',
    throwHttpErrors: config.throwHttpErrors ?? base?.throwHttpErrors ?? true,
    meta: config.meta ? { ...base?.meta, ...config.meta } : (base?.meta ?? NO_META),
    keyScope: config.keyScope ?? base?.keyScope,
    parse: {
      validate:
        typeof config.validate === 'string' ? config.validate : (base?.parse.validate ?? 'strict'),
      schema: config.schema ?? base?.parse.schema,
      parseJson: codec ? (text: string) => codec.parse(text) : base?.parse.parseJson,
    },
    stringifyJson: codec ? (value: unknown) => codec.stringify(value) : base?.stringifyJson,
    validateSource:
      typeof config.validate === 'function'
        ? config.validate
        : config.validate === undefined
          ? base?.validateSource
          : undefined,
  }
}

function applyHeaderSource(target: Headers, source: HeadersInit | HeaderValues): void {
  if (source instanceof Headers) {
    source.forEach((value, key) => {
      target.set(key, value)
    })
    return
  }
  if (Array.isArray(source)) {
    // Keep the Headers-constructor round-trip for the pair-array form: the
    // constructor COMBINES duplicate keys (append semantics), which a naive
    // per-pair `set` loop would collapse to last-wins.
    new Headers(source).forEach((value, key) => {
      target.set(key, value)
    })
    return
  }
  // Plain-record fast path — the dominant shape. `Headers.set` performs the
  // same name/value validation + normalization the constructor would, so
  // this skips only the intermediate `Headers` allocation, not any check.
  for (const key of Object.keys(source)) {
    const value = (source as HeaderValues)[key]
    // An optional header left `undefined` is OMITTED. `Headers.set` would
    // otherwise stringify it and send the literal text "undefined".
    if (value === undefined || value === null) continue
    target.set(key, typeof value === 'string' ? value : String(value))
  }
}

/** Encode the body and set `Content-Type` when the caller has not. */
function buildBody(
  options: RequestOptions,
  headers: Headers,
  stringifyJson: ((value: unknown) => string) | undefined,
): BodyInit | null {
  // Count the body kinds with plain booleans: the "more than one" check runs
  // on every request, and the message array is only worth building to throw.
  const hasJson = options.json !== undefined
  const hasForm = options.form !== undefined
  const hasMultipart = options.multipart !== undefined
  const hasBody = options.body !== undefined && options.body !== null
  if (+hasJson + +hasForm + +hasMultipart + +hasBody > 1) {
    const given = [hasJson && 'json', hasForm && 'form', hasMultipart && 'multipart', hasBody && 'body'].filter(
      (k): k is string => k !== false,
    )
    throw new Error(
      `[Pyreon] http: pass ONE of \`json\`, \`form\`, \`multipart\` or \`body\` — got ${given.map((k) => `\`${k}\``).join(' and ')}. Each is a different encoding of the same body.`,
    )
  }
  if (options.cookies) {
    const cookie = encodeCookies(options.cookies)
    if (cookie) headers.set('cookie', headers.has('cookie') ? `${headers.get('cookie')}; ${cookie}` : cookie)
  }
  if (options.json !== undefined) {
    if (!headers.has('content-type')) headers.set('content-type', 'application/json')
    return stringifyJson ? stringifyJson(options.json) : JSON.stringify(options.json)
  }
  if (options.form !== undefined) {
    if (!headers.has('content-type')) headers.set('content-type', 'application/x-www-form-urlencoded')
    return encodeForm(options.form, options.formEncoding).toString()
  }
  if (options.multipart !== undefined) {
    // No Content-Type: the platform writes it WITH the boundary it chose. A
    // caller-set `multipart/form-data` without a boundary breaks the body.
    return encodeMultipart(options.multipart)
  }
  return options.body ?? null
}

/**
 * What a request settles with when `cause` reached the client.
 *
 * The rejection the abort itself produced — a DOM-shaped abort from a custom
 * transport, or the signal's raw reason passed straight through
 * (`reject(signal.reason)`) — becomes the typed error for that abort: the
 * request's own TimeoutError (the SAME object the signal carries), a
 * TimeoutError for a timeout on the caller's signal (`AbortSignal.timeout()`),
 * or an AbortError — see `abortErrorFor`. "Timed out after 30000ms" and "the user navigated away" demand
 * opposite handling (retry vs. stay silent). Anything else a middleware threw
 * — its own mapped error for a timeout included — passes through untouched.
 */
function settledFailure(cause: unknown, link: LinkedSignal, req: HttpRequest): unknown {
  const signal = link.signal
  if (signal.aborted && (cause === signal.reason || isAbortError(cause))) {
    // A middleware's own AbortError stands for a cancellation; for a timeout
    // (the client's, or the caller's `AbortSignal.timeout()`) the request
    // settles as the TimeoutError instead.
    return cause instanceof AbortError && !isTimeoutReason(signal.reason) ? cause : abortErrorFor(signal, req)
  }
  if (isAbortError(cause) && !(cause instanceof AbortError)) return new AbortError(req)

  return cause
}

/** Create an HTTP client. Every option has a working default. */
export function createHttp(config: HttpClientConfig = {}): HttpClient {
  return fromResolved(toResolved(config))
}

function fromResolved(resolved: ResolvedConfig): HttpClient {
  const dispatch = compose(resolved.middleware, resolved.transport)

  // Fold the leading run of STATIC header sources ONCE — per request they
  // collapse to a single native `new Headers(folded)` clone (measured
  // ~360ns/request saved vs re-merging per call). Sources from the first
  // FUNCTION source onward stay dynamic so application order (later sources
  // override earlier keys) is preserved exactly. The fold is LAZY (first
  // request, memoized) so `createHttp`/`extend` stay allocation-lean for
  // clients that are configured but never used on a code path.
  //
  // OBSERVABLE CONSEQUENCE, and it is the intended one: a caller who passes a
  // MUTABLE record and mutates it later sees the value captured at the first
  // request, not the current one. That is this module's immutability rule
  // (see the file docblock) applied to header sources, and a function source
  // is the documented seam for a value that changes per request — it is
  // re-read every time. Because the fold is lazy, the capture point is the
  // FIRST REQUEST rather than `createHttp`; a mutation before any request has
  // gone out is still picked up. Do not "improve" that into an eager fold at
  // construction without reading `header-source-semantics.test.ts`, which
  // pins all three behaviours.
  interface FoldedState {
    base: Headers
    dynamic: readonly HeaderSource[]
    metaIsEmpty: boolean
  }
  let foldedState: FoldedState | null = null
  const fold = (): FoldedState => {
    let staticPrefix = 0
    while (
      staticPrefix < resolved.headerSources.length &&
      typeof resolved.headerSources[staticPrefix] !== 'function'
    ) {
      staticPrefix++
    }
    const base = new Headers()
    for (let i = 0; i < staticPrefix; i++) {
      applyHeaderSource(base, resolved.headerSources[i] as HeadersInit)
    }
    foldedState = {
      base,
      dynamic: resolved.headerSources.slice(staticPrefix),
      metaIsEmpty: Object.keys(resolved.meta).length === 0,
    }
    return foldedState
  }

  const request = (
    method: HttpMethod,
    path: string,
    options: RequestOptions = {},
  ): HttpResponsePromise => {
    const folded = foldedState ?? fold()
    const timeoutMs = options.timeoutMs ?? resolved.timeout
    // Built synchronously so a decoder called in the same tick
    // (`api.get(x).json()`) can CLAIM the body before the headers arrive —
    // see `BodyLink`. `link` itself is created inside `exec`.
    let link: LinkedSignal | undefined
    let httpRequest: HttpRequest | undefined
    let claims = 0
    let settled = false
    let released = false
    const releaseLink = (): void => {
      if (released) return
      released = true
      link?.cleanup()
    }
    const bodyLink: BodyLink = {
      get signal() {
        return link?.signal
      },
      claim() {
        claims++
      },
      release() {
        claims--
        if (claims <= 0 && settled) releaseLink()
      },
      onAbort(cb) {
        return link ? link.onAbort(cb) : noopRemover
      },
      abortError() {
        // The request's own TimeoutError (the signal's reason) when the
        // timeout fired, an AbortError for a cancellation — see `abortErrorFor`.
        return abortErrorFor(link?.signal, httpRequest)
      },
    }
    // An accessor `validate` is read per request (so a runtime switch between
    // 'strict' and 'warn' applies to the next call); the static form keeps
    // sharing the one context object. Resolved BEFORE dispatch because a
    // thrown HttpError validates its body against `errors` under it too.
    // A per-request `validate` wins over both.
    const parse =
      options.validate !== undefined
        ? { validate: options.validate, schema: resolved.parse.schema, parseJson: resolved.parse.parseJson }
        : resolved.validateSource
          ? { validate: resolved.validateSource(), schema: resolved.parse.schema, parseJson: resolved.parse.parseJson }
          : resolved.parse
    const exec = (async (): Promise<HttpResponse> => {
      const headers = new Headers(folded.base)
      for (const source of folded.dynamic) {
        applyHeaderSource(headers, typeof source === 'function' ? source() : source)
      }
      if (options.headers) applyHeaderSource(headers, options.headers)
      const body = buildBody(options, headers, resolved.stringifyJson)
      // On the server a root-relative URL has no origin and `fetch`
      // rejects; resolve it against the inbound request when one is in
      // scope. A no-op in the browser, where the document supplies it.
      // An accessor `baseUrl` is read ONCE per request, so the URL and the
      // origin boundary `bearer()` enforces (`req.baseUrl`) always agree.
      const baseUrl =
        typeof resolved.baseUrl === 'function' ? resolved.baseUrl() : resolved.baseUrl
      const url = resolveAgainstAmbientOrigin(
        buildUrl(
          baseUrl,
          path,
          options.params,
          options.query,
          options.queryStyle,
        ),
      )

      // The timeout aborts with THIS request's TimeoutError (a middleware sees a
      // timeout as one, #4936); `httpRequest` is set before the timer can fire.
      link = linkSignals(options.signal, timeoutMs, () => new TimeoutError(timeoutMs || 0, httpRequest))
      const req: HttpRequest = {
        method,
        url,
        baseUrl,
        headers,
        body,
        signal: link.signal,
        credentials: options.credentials ?? resolved.credentials,
        // Middleware may mutate `meta`, so every request gets a FRESH object —
        // but the dominant no-meta case gets a bare literal, not two spreads.
        meta: options.meta
          ? { ...resolved.meta, ...options.meta }
          : folded.metaIsEmpty
            ? {}
            : { ...resolved.meta },
      }
      httpRequest = req

      let ok = false
      try {
        // Never dispatch an already-cancelled request. `fetch` rejects
        // immediately on a pre-aborted signal, and a client that instead
        // performs the call would issue real traffic for work the caller
        // has already abandoned — the exact shape a rapidly-retyped
        // autocomplete produces.
        if (link.signal.aborted) throw abortErrorFor(link.signal, req)

        const response = await dispatch(req)
        // A transport that ignores the signal still answers: too late.
        if (link.signal.aborted) throw abortErrorFor(link.signal, req)
        const shouldThrow = options.throwHttpErrors ?? resolved.throwHttpErrors
        if (shouldThrow && !response.ok) throw await buildHttpError(response, options.errors, parse, link.signal)
        ok = true
        return response
      } catch (cause) {
        throw settledFailure(cause, link, req)
      } finally {
        // Leak classes I + D: the timeout timer AND the caller-signal
        // listener are released on every path. The ONE deferral: a decoder
        // has claimed the body, so the link must keep covering the body read
        // (abort + timeout) — the decoder releases it when the read settles.
        settled = true
        if (!ok || claims <= 0) releaseLink()
      }
    })()

    return createResponsePromise(exec, parse, bodyLink)
  }

  const client: HttpClient = {
    get: (path, options) => request('GET', path, options),
    post: (path, options) => request('POST', path, options),
    put: (path, options) => request('PUT', path, options),
    patch: (path, options) => request('PATCH', path, options),
    delete: (path, options) => request('DELETE', path, options),
    head: (path, options) => request('HEAD', path, options),
    options: (path, options) => request('OPTIONS', path, options),
    request,
    extend: (next) => fromResolved(toResolved(next, resolved)),
    // The client's `keyScope` is the endpoint's DEFAULT; an endpoint may set
    // its own. Copied only when there is something to copy, so the dominant
    // unscoped client passes the caller's options object through untouched.
    endpoint: (spec, endpointOptions) =>
      defineEndpoint(
        client,
        spec,
        resolved.keyScope !== undefined && endpointOptions?.keyScope === undefined
          ? { ...endpointOptions, keyScope: resolved.keyScope }
          : endpointOptions,
      ),
  }
  if (resolved.stringifyJson) jsonEncoders.set(client, resolved.stringifyJson)

  return client
}

export { HttpError }
