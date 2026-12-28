# @pyreon/http

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

The transport layer under `@pyreon/query`.

`@pyreon/http` owns **how a request is made** — URL building, headers, body
encoding, cancellation, typed errors, and optional response validation. It
owns **no cache, no dedup-by-key, and no reactive container**; those already
have owners (`@pyreon/query`, `useFetch`, `createResource`).

That split is not a new opinion — the native runtime already made it:

> `PyreonFetch` is the reactive RESULT container with an injected fetcher;
> `PyreonHttp` is the request/response layer that fetcher uses.

`@pyreon/http` is the web sibling of `PyreonHttp`.

## Everything is optional

The core has **zero runtime dependencies** — no `@pyreon/reactivity`, no
`@pyreon/query`, and no runtime import of `@pyreon/validation`; its one
dependency is `@pyreon/validation`, for the Standard Schema types only, erased at build. Each capability is a separately
imported entry, so an unused one costs nothing.

| Layer | Entry | Cost when unused |
| --- | --- | --- |
| client, errors, endpoints | `@pyreon/http` | — |
| retry / dedupe / auth / logging | `@pyreon/http/middleware` | not imported |
| Standard Schema validation | `@pyreon/http/schema` | not imported |
| TanStack adapters | `@pyreon/http/query` | not imported |
| network-free mocking | `@pyreon/http/mock` | not imported |
| per-request SSR context | `@pyreon/http/server` | not imported |

`/server` is the only entry that touches `node:async_hooks`, so it stays out
of every browser bundle by construction.

## Validation is three tiers

Only the third costs a dependency.

```ts
await api.get('users/1').json<User>()          // 0 — unchecked cast, zero cost
await api.get('users/1').json(isUser)          // 1 — any (raw: unknown) => T
await api.get('users/1').json(UserSchema)      // 2 — needs `schema: standardSchema`
```

Tier 1 already covers a lot: a hand-written type guard, a `superstruct`
assert, or a detached `zodSchema.parse` all fit `(raw: unknown) => T`.

Tier 2 accepts any Standard Schema — zod, valibot, arktype,
`@pyreon/validate`'s `s` — and is enabled per client:

```ts
import { standardSchema } from '@pyreon/http/schema'
const api = createHttp({ schema: standardSchema })
```

A failure throws `ResponseValidationError` by default. `validate: 'warn'`
logs and passes the raw body through instead (useful when a backend drifts
and you would rather degrade than white-screen); `validate: 'off'` skips
validation — safe only for **non-transforming** schemas, since a coercing
schema does real work and skipping it changes the value.
The mode can also be set per endpoint (`api.endpoint(spec, { validate: 'off' })`)
or per request (`api.get(path, { validate: 'warn' })`); the more specific wins.

## Quick start

```ts
import { createHttp } from '@pyreon/http'
import { bearer, retry } from '@pyreon/http/middleware'
import { standardSchema } from '@pyreon/http/schema'

export const api = createHttp({
  baseUrl: '/api',
  schema: standardSchema,
  use: [bearer(() => session().token), retry({ limit: 2 })],
})

const user = await api.get('/users/:id', { params: { id: '1' } }).json(UserSchema)
```

## Endpoints

The biggest real pain with `axios` + TanStack Query is that the `queryKey`
and the URL drift apart, and the response type is a cast. An endpoint
derives both from one declaration:

```ts
export const listUsers  = api.endpoint('GET /users',      { response: UserSchema.array() })
export const getUser    = api.endpoint('GET /users/:id',  { response: UserSchema })
export const createUser = api.endpoint('POST /users',     { response: UserSchema })

await getUser({ params: { id: '1' } })                    // typed + validated
useQuery(() => getUser.query({ params: { id: id() } }))   // key + fn + signal
useMutation(createUser.mutation({ invalidates: [listUsers] }))
```

`params` is **required by the type system exactly when the path declares
`:placeholders`**, and its keys come from the path literal — so
`{ params: { userId } }` against `/users/:id` is a compile error.

Placeholders are read in the **path** only — after `scheme://authority` and
before the first `?` or `#`. A port, an IPv6 literal (`http://[::1]:8080`) or
`user:password@` is never a placeholder either. A colon in a query string or fragment you write out yourself
(`/search?tag=a:b`, `/search?at=10:30`, `/doc#x:y`) is sent as written and
declares no parameter, on the web and in the native lowering alike; structured
query values belong in the `query` option. Inside the path, `\\:` writes a
literal colon (`/v1/:name\\:cancel`). In development, a `:name` after the `?`
whose name you ALSO passed in `params` logs a warning, since that value goes nowhere.
A `query` option is merged into the written query and placed before any
`#fragment`: `api.get('/doc?v=2#x', { query: { a: 1 } })` requests
`/doc?v=2&a=1#x`.

## Request bodies

One option per encoding; they are mutually exclusive, and passing two throws.

```ts
api.post('/users', { json: { name: 'Ada' } })               // application/json
api.post('/v1/customers', {                                  // x-www-form-urlencoded
  form: { email: 'a@b.c', metadata: { plan: 'pro' } },
  formEncoding: { metadata: { style: 'deepObject', explode: true } },
})                                                           // email=a%40b.c&metadata%5Bplan%5D=pro
api.post('/files', { multipart: { file, purpose: 'x' } })   // FormData; Blob/File = file part
api.post('/raw', { body: bytes, headers: { 'content-type': 'application/octet-stream' } })
// ReadableStream bodies use fetch half-duplex automatically on supporting runtimes.
api.post('/upload', { body: uploadStream })
```

`form` follows OpenAPI's Encoding Object per field: the default `form` + `explode` repeats an array's key, `deepObject` writes brackets (`items[0][price]=…`, what Stripe declares), `spaceDelimited` / `pipeDelimited` join arrays. `null` / `undefined` fields are dropped, never sent as text. `encodeForm`, `encodeMultipart` and `encodeCookies` are exported for transports that need the same bytes.

A header record may carry numbers, booleans and `undefined` — an `undefined` header is omitted rather than sent as `"undefined"`. `cookies: { session }` writes a `Cookie` header; a browser drops that header silently (it is forbidden from script), so there use `credentials: 'include'`. On an endpoint, declared `headers` and per-call `headers` MERGE, and `formEncoding` is declared once:

```ts
const createCustomer = api.endpoint('POST /v1/customers', {
  formEncoding: { metadata: { style: 'deepObject', explode: true } },
})
await createCustomer({ form: { metadata: { plan: 'pro' } }, headers: { 'idempotency-key': key } })
```

## Streaming (SSE, NDJSON)

`@pyreon/http/stream` parses Server-Sent Events and NDJSON from any
`ReadableStream`, so a stream can be a POST with auth headers and go through
your middleware — `EventSource` can do neither.

```ts
import { openEventStream } from '@pyreon/http/stream'

const tail = api.endpoint('GET /logs/tail', { responseType: 'stream' })

for await (const ev of openEventStream((ctx) => tail({ signal: ctx.signal, headers: ctx.headers }), {
  parse: (v) => LogLine.parse(v),
})) {
  if (ev.data.level === 'fatal') break // closes the connection
}
```

A dropped connection, 408, 429 or 5xx reconnects with backoff, resuming with
`Last-Event-ID` (a server `retry:` sets the delay, including a block without
`data`; other 4xx are final). A blank-line-terminated `id:` commits even without
`data`, and an empty id clears the resume header. Filtered valid events reset
the retry budget. A no-body response (204) ends the stream even with
`reconnect: { onEnd: true }`.

`close()` and `options.signal` settle pending iteration even if `connect` or an
async payload parser ignores cancellation. The owned body reader is cancelled,
a late connection's body is discarded, and an external signal listener is
released even when the stream was never iterated. Closing is idempotent.
Large rows split across chunks are scanned once per chunk and joined once per
line; existing CR/LF, UTF-8 and BOM behavior is preserved.
`openNdjsonStream` yields one value per line and never reconnects.
`readEventStream` / `readNdjson` are the bare parsers (WHATWG grammar: line
ends split across chunks, multi-line `data`, comments, BOM). Zero dependencies.

## Middleware

```ts
type HttpMiddleware = (request: HttpRequest, next: Next) => Promise<HttpResponse>
```

Onion middleware rather than axios-style interceptor arrays, because it is
the only shape that expresses what people actually need:

- **retry** — call `next()` in a loop. An interceptor pair cannot re-enter
  the chain, which is why axios users end up hanging `config.__isRetry`
  flags off the request.
- **refresh** — inspect the response, refresh, re-issue.
- **short-circuit** — return *without* calling `next` (mock, cache, offline).

Order is lexical (the `use: [...]` array), so there is no registration
registry and no `eject()` handle to leak.

Place `dedupe()` after middleware that sets request headers, credentials or
URLs. If later middleware changes the effective request, waiting callers send
their own request. Body-bearing requests are shared only with an explicit
`key` that accounts for the body's meaning; streams are never read to build a
key. Keys remain private to the in-flight map and are never logged.

Endpoint `.key()` / `.query()` cache keys include the endpoint scope, method,
path, params, query and a digest of the body, so two searches with different
bodies are two queries. They do not include headers, cookies, or a body that
cannot be compared (a file, a stream, bytes; development warns about it). When
one of these alters the result, extend the key with a non-secret discriminator
(for example, locale), and use a separate `keyScope` or QueryClient for
distinct APIs/users. Credentials do not belong in dehydrated or logged query
keys:

```ts
useQuery(() => {
  const language = locale()

  return getArticles.query(
    { headers: { 'accept-language': language } },
    { key: (base) => [...base, { language }] },
  )
})
```


## Defaults

| Concern | Default | Why |
| --- | --- | --- |
| timeout | **on**, 30s — covers the body read too (`.json()` / `.text()`) | `fetch` has none — a hung request otherwise hangs forever |
| retry | **off** | query already retries 3×; a client default of 3 makes one logical query **nine** requests |
| dedupe | off | query already dedupes by key. When on, method, URL, all normalized headers and credentials mode form the private in-flight key; bodies require an explicit custom key |
| `bearer` scope | the `baseUrl` origin | a path that names another origin (an absolute URL, or `//host` under a root `baseUrl`) leaves `baseUrl`; the token does not follow it, and `fetch` drops it on a redirect to another origin (`bearer(token, { crossOrigin: true })` opts in). Put it after every middleware that changes `request.url`: the token goes along when a later one rewrites the URL |
| throw on non-2xx | on | query needs a *rejected* promise to enter its error state |
| credentials | `same-origin` | — |

## Errors

```text
RequestError                  base — catch this to cover everything
├── HttpError                 non-2xx (carries .status, .response, the decoded .body, .matched)
│   ├── ClientError           4xx
│   └── ServerError           5xx
├── TimeoutError              exceeded `timeoutMs`
├── AbortError                cancelled — never retry, never report
├── NetworkError              failed before a response
├── ParseError                body did not decode
└── ResponseValidationError   body did not match the schema
```

`AbortError` is kept deliberately distinct: "the user navigated away" and
"the API is down" demand opposite handling.

`NetworkError` is only for a transport failure: a `TypeError` whose constructor is exactly `TypeError` (what `fetch` rejects with), an error named `FetchError` or `NetworkError`, a Node network `code` (`ECONNRESET`, `ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT`, `EAI_AGAIN`, `EPIPE`, `UND_ERR_*`), a `DOMException` named `NetworkError` or `TimeoutError`, a plain `Error` whose message is a platform transport message (case-insensitive: "network connection lost", "fetch failed", "failed to fetch", "load failed", "NetworkError…", "socket hang up", "terminated"), `status: 0`, or a thrown non-object. The original is its `cause`, and `retry()` replays it. Every other error, a plain `Error('name_taken')` included, passes through unchanged and is never retried. The rule never reads other own properties, so it decides the same on every engine (V8 and JSC list an `Error`'s own properties differently). To mark an error as a transport failure yourself, throw `new NetworkError(cause)`.

### Timeout vs cancellation inside a middleware

The request's signal says which one happened, the way `AbortSignal.timeout()` does.

- **Timeout.** The client's `timeoutMs` aborts `req.signal` with the request's own `TimeoutError`. The default transport rejects with that same object and the caller receives it, so a middleware can map a timeout to the app's own error before the caller sees it. A timeout on the caller's own signal (`AbortSignal.timeout(ms)`, or any abort reason named `TimeoutError`) is a timeout too: the request settles with a `TimeoutError` whose `timeoutMs` is `undefined` and whose `cause` is that reason. A timeout never ends as a silent `AbortError`.
- **Cancellation.** Any other `controller.abort(reason)` leaves `reason` on `req.signal.reason` unchanged, and the request settles with an `AbortError`.
- **Which errors are re-labelled.** The default transport (`createFetchTransport`) never reports an abort as a `NetworkError`. The client re-labels only the failure the abort itself produced: the signal's reason, or an abort-shaped rejection. A custom transport that rejects with its own error while the signal is aborted (its own `NetworkError`, say) is passed through unchanged, and so is an error a middleware mapped the abort to.
- **`retry()`** replays neither, because the timeout covers the whole call, backoff included. A mapper below `retry()` works too: retry rethrows the mapped error without a replay.
- **`dedupe()`** settles each caller itself, on that caller's own signal, and aborts the shared request with an `AbortError` once every caller has left. A mapper **below** `dedupe()` never sees a caller's timeout or cancellation, so put error mappers first in `use`, above `dedupe()`.
- **On iOS and Android** the timeout covers the whole call too, as here: one deadline around the whole middleware chain, so every attempt `retry` makes and every backoff wait count against it, and when it passes the attempt in flight is cancelled and the call fails with a `TimeoutError` (the native `PyreonHttpTimeoutError`, with this message and name). The native `retry` never replays it. The default is the web's, 30 seconds, also for an endpoint that never sets `timeoutMs`: on iOS that value used to be Apple's IDLE timeout (a long upload or download that kept transferring went on past it), and is now a hard deadline for the whole call. Give a long transfer a longer `timeoutMs` (`timeoutMs: 300_000`), or `timeoutMs: false` for none. Android already cut each attempt at the deadline (OkHttp's `callTimeout`).

```ts
const appErrors: HttpMiddleware = async (req, next) => {
  try {
    return await next(req)
  } catch (e) {
    if (e instanceof TimeoutError) throw new AppError('no-answer') // e.cause is the caller's reason, if it was theirs
    if (isAbortError(e)) throw e // a cancellation: never report it
    throw new AppError('failed', { cause: e })
  }
}

const api = createHttp({ use: [appErrors, dedupe(), retry()] })
```

An `HttpError` carries its decoded `body` (JSON when it parses, the text
otherwise; read from a clone, so `response.raw` stays readable). Declare
`errors` on an endpoint to validate and TYPE it by status:

```ts
const getUser = api.endpoint('GET /users/:id', {
  response: User,
  errors: { 404: NotFound, '5XX': Outage, default: Problem },
})

getUser({ params: { id } }).catch((err: EndpointError<typeof getUser>) => {
  if (err.matched === '404') console.log(err.body.message) // NotFound
})
```

The most specific key wins (exact, then range, then `default`), under the
client's `validate` mode. A body that fails its schema is still the same
`HttpError`, with `matched` undefined and the raw body — the HTTP failure is
what the caller needs to see. Network failures and timeouts have no `matched`,
so the union narrows cleanly.

### Field issues (opt-in)

A server that answers a 400 or 422 with `{ issues: [...] }` (zero's actions do)
can have those issues land on a form's fields. Call `carryFieldIssues()` once at
startup: from then on such a `ClientError` is a carrier, and
`fieldIssuesOf(err)` from `@pyreon/validation/issues` returns the issues checked
and bounded. A 401 / 403 / 404 / 409, a 5xx or any other body carries none.
Without the call the protocol is not in your bundle.

```ts
import { carryFieldIssues } from '@pyreon/http/schema'

carryFieldIssues()
```

Error **messages** carry the URL without its query string, fragment or
userinfo — they end up in reporters and logs, and a query string is where
signed-URL signatures and tokens live. The full URL is still on
`error.request.url`.

## Sign-out

`resetScope('user')` (from `@pyreon/reactivity`) aborts every request in flight, on every client: the promise rejects with an `AbortError`, and nothing is retried. That includes writes, so send the sign-out request first and await it. The body of a `raw` response you read yourself is not covered; pass `resetSignal()`. `refresh({ refresh: async (signal) => … })` hands your token request a signal of its own that ends with the others.

## SSR

On the server a relative URL has no origin and `fetch` rejects, and
forwarding auth needs the inbound headers. Wire it once per request:

```ts
import { runWithRequest } from '@pyreon/http/server'
import { forwardHeaders } from '@pyreon/http/middleware'

export const api = createHttp({ baseUrl: '/api', use: [forwardHeaders(['cookie'])] })

// in your handler / middleware
runWithRequest(ctx.req, () => render(ctx))
```

Backed by `AsyncLocalStorage`, not a module-level `let` — concurrent
renders each see only their own request. (The naive shared slot forwards
one user's session cookie into another user's render; there is a bisect-
verified test for exactly that.)

A relative URL resolves against the **inbound request's origin**. Set `ORIGIN` to your app's own address (`ORIGIN=https://example.com`). Relative URLs on the server go to that host. Zero's node, bun and deno runners read it. With a server of your own, pass `runWithRequest` a request whose URL you built from your configured address.

`forwardHeaders` requires an explicit allowlist and **stops at the origin
boundary by default**, so pointing `baseUrl` at a third party cannot leak
cookies there.

On a redirect to another origin `fetch` drops `authorization` and `cookie`, but not a header of your own such as `x-api-key`. Forward one only to an API you trust, or do not follow redirects:

```ts
import { createFetchTransport, createHttp } from '@pyreon/http'

const api = createHttp({
  baseUrl: '/api',
  use: [forwardHeaders(['x-api-key'])],
  // A redirect is now an `HttpError`: status 302 on the server, 0 in a browser.
  transport: createFetchTransport((url, init) => fetch(url, { ...init, redirect: 'manual' })),
})
```

## Testing

Because middleware can short-circuit, mocking needs no MSW and no
`globalThis.fetch` patch — so it cannot leak between test files:

```ts
import { createMock } from '@pyreon/http/mock'

const handle = createMock([{ path: '/users/1', json: { id: '1' } }])
const api = createHttp({ use: [handle.middleware] })

await api.get('/users/1').json()
expect(handle.calls).toHaveLength(1)
```

## Native (iOS / Android)

The compile-time half of the endpoint DSL ships in this package (`src/native-plugin/`, declared in `package.json` as `pyreon.native.plugin` and discovered by `pyreon-native`), not in `@pyreon/native-compiler`: a same-file `createHttp({ baseUrl })` + `client.endpoint('GET /users/:id')` is scanned as metadata that emits nothing, and a call of an endpoint resolves to a concrete request (URL templated and percent-encoded, query serialised, literal headers and json body baked, a runtime `:param` rendered as native string interpolation). `useFetch` (`@pyreon/hooks`) and `useQuery` / `useStream` (`@pyreon/query`) read it through the compiler's request-source seam. `--no-plugins` builds treat the package like any unclaimed library.

Every lowered request (`useFetch`, `useQuery`, `useMutation`, an awaited or fired endpoint call) runs through the client's `throwHttpErrors` check as its outermost middleware layer, so a non-2xx rejects with this package's `HttpError` message — `[Pyreon] <METHOD> <url> — HTTP <status>`, the URL redacted — named `ClientError` / `ServerError`. An answer without JSON (204 / 205 / 304 / empty) is `undefined`, as `.json()` makes it: `useFetch` settles with no data, a mutation succeeds with none, and a `useQuery` fails with TanStack's `<queryHash> data is undefined`.

## License

MIT
