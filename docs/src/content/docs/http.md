---
title: HTTP
description: The transport layer under @pyreon/query — onion middleware, typed errors, and optional schema-validated responses.
---

<ProductPitch id="http" />

<LiveDemo id="http" />

`@pyreon/http` owns **how a request is made**: URL building, path params, query encoding, headers, body, cancellation, typed errors, and optional response validation.

It deliberately owns **no cache, no dedup-by-key, and no reactive container** — `@pyreon/query`, `useFetch` and `createResource` already do. That split mirrors the one the native runtime already made, where `PyreonFetch` is the reactive result container and `PyreonHttp` the request/response layer beneath it.

<PackageBadge name="@pyreon/http" href="/docs/http" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/http
```

```bash [bun]
bun add @pyreon/http
```

```bash [pnpm]
pnpm add @pyreon/http
```

```bash [yarn]
yarn add @pyreon/http
```

:::

## Quick start

```ts
// @check
import { createHttp } from '@pyreon/http'

interface User {
  id: string
  name: string
}

export const api = createHttp({ baseUrl: '/api' })

const user = await api.get('/users/:id', { params: { id: '1' } }).json<User>()
```

Every verb returns a promise you can either **await for the response**, or ask directly for a decoded body:

```ts
const res  = await api.get('/users/1')        // HttpResponse — status, headers, raw
const user = await api.get('/users/1').json() // decoded body
```

`.text()`, `.blob()`, `.arrayBuffer()`, `.formData()` and `.void()` work the same way. The request fires eagerly, so `.json()` never re-issues it.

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
```

`form` follows OpenAPI's Encoding Object per field: the default `form` + `explode` repeats an array's key, `deepObject` writes brackets (`items[0][price]=…`, what Stripe declares), `spaceDelimited` / `pipeDelimited` join arrays. `null` / `undefined` fields are dropped, never sent as text. `encodeForm`, `encodeMultipart` and `encodeCookies` are exported for transports that need the same bytes.

A header record may carry numbers, booleans and `undefined` — an `undefined` header is omitted rather than sent as `"undefined"`. `cookies: { session }` writes a `Cookie` header; a browser drops that header silently (it is forbidden from script), so there use `credentials: 'include'`. On an endpoint, declared `headers` and per-call `headers` MERGE, and `formEncoding` is declared once:

```ts
const createCustomer = api.endpoint('POST /v1/customers', {
  formEncoding: { metadata: { style: 'deepObject', explode: true } },
})
await createCustomer({ form: { metadata: { plan: 'pro' } }, headers: { 'idempotency-key': key } })
```

## Everything is optional

The core has **zero runtime dependencies** (its one dependency, `@standard-schema/spec`, is types-only). Each capability is a separate entry, so an unused one costs nothing.

| Layer | Entry |
| --- | --- |
| client, errors, endpoints | `@pyreon/http` |
| retry / dedupe / auth / logging / header forwarding | `@pyreon/http/middleware` |
| Standard Schema validation | `@pyreon/http/schema` |
| TanStack adapters | `@pyreon/http/query` |
| network-free mocking | `@pyreon/http/mock` |
| per-request SSR context | `@pyreon/http/server` |
| lossless 64-bit JSON codec | `@pyreon/http/json` |
| SSE / NDJSON streaming | `@pyreon/http/stream` |

`/server` is the only entry that touches `node:async_hooks`, so it stays out of every browser bundle by construction.

## Always use `params` — never interpolate

```ts
api.get(`/users/${id}`)                   // ✗ no encoding
api.get('/users/:id', { params: { id } }) // ✓ encoded
```

Interpolating skips URL encoding. An id of `1/../admin` escapes its segment and the request silently reaches `/admin` — the URL-shaped sibling of SQL string concatenation. `params` runs every value through `encodeURIComponent`.

The `pyreon/no-unencoded-path-interpolation` lint rule catches this.

## Validation is three tiers

Only the third costs a dependency.

```ts
await api.get('/users/1').json<User>()     // 0 — unchecked cast, zero cost
await api.get('/users/1').json(isUser)     // 1 — any (raw: unknown) => T
await api.get('/users/1').json(UserSchema) // 2 — needs a schema resolver
```

Tier 1 already covers a lot: a hand-written type guard, a `superstruct` assert, or a detached `zodSchema.parse` all fit `(raw: unknown) => T`.

Tier 2 accepts **any Standard Schema** — zod, valibot, arktype, `@pyreon/validate`'s `s`, and `@pyreon/validation`'s typed adapters — and is enabled per client:

```ts
import { standardSchema } from '@pyreon/http/schema'

export const api = createHttp({ baseUrl: '/api', schema: standardSchema })
```

A mismatch throws `ResponseValidationError`. Two other modes:

- `validate: 'warn'` — log and pass the raw body through. Useful when a backend drifts and you would rather degrade than white-screen. It fires in **production** too; that is the point.
- `validate: 'off'` — skip validation. Safe only for **non-transforming** schemas: a coercing schema (`z.coerce.number()`, a `.transform()`) does real work, so skipping it changes the *value* and the declared type then lies.

The mode is set on the client and can be overridden for one endpoint or one call — the more specific setting wins:

```ts
const events = api.endpoint('GET /events', { response: EventList, validate: 'off' }) // this endpoint only
await api.get('/users/1', { validate: 'warn' }).json(User)                          // this request only
```

## Lossless JSON

`JSON.parse` turns every number into a double, so an integer past 2^53 − 1
(9007199254740991) is rounded before any schema sees it — `9007199254740993`
arrives as `9007199254740992`. For a 64-bit id that is a different record.

```ts
import { losslessJson } from '@pyreon/http/json'

const api = createHttp({ baseUrl: '/api', json: losslessJson })
const order = await api.get('/orders/1').json<{ id: bigint | number }>()
await api.post('/orders', { json: { id: 9007199254740993n } }) // sent as the number 9007199254740993
```

`losslessJson` decodes an integer that a double cannot hold exactly as a
`bigint`, and encodes a `bigint` back as JSON **number** text (`JSON.stringify`
throws on one). Everything else is exactly `JSON.parse` / `JSON.stringify`: a
safe integer stays a `number`, and so does a fraction or an exponent form — the
server wrote a double. Response bodies, error bodies (`HttpError.body`) and
request `json` bodies all go through the client's codec; an extended client
inherits it. Streams take the decoder as `parseJson: parseJsonLossless`, and
`@pyreon/http/mock` writes a `bigint` fixture as a number.

The digits are recovered from the source text, portably: plain `JSON.parse`
when no 16-digit run is present (the common body — no unsafe integer is
possible), the reviver's `context.source` where the engine passes it
(detected at first use; verified on Node 26 and Bun 1.4), and an own strict
parser everywhere else (older engines, Hermes) — which rejects exactly what `JSON.parse` rejects. Because only an unsafe
integer becomes a `bigint`, a field that is ALWAYS a bigint needs a schema
that widens the rest; `@pyreon/lathe`'s `int64: 'bigint'` generates exactly
that.

`createHttp({ json })` takes any `{ parse, stringify }` codec.

## Endpoints

The biggest real pain with `axios` + TanStack Query is that the `queryKey` and the URL drift apart, and the response type is a cast. An endpoint derives all three from one declaration:

```ts
export const listUsers  = api.endpoint('GET /users',     { response: UserSchema.array() })
export const getUser    = api.endpoint('GET /users/:id', { response: UserSchema })
export const createUser = api.endpoint('POST /users',    { response: UserSchema })

await getUser({ params: { id: '1' } })                    // typed + validated
useQuery(() => getUser.query({ params: { id: id() } }))   // key + fn + signal
useMutation(createUser.mutation({ invalidates: [listUsers] }))
```

`params` is **required by the type system exactly when the path declares `:placeholders`**, and its keys come from the path literal — so `{ params: { userId } }` against `/users/:id` is a compile error.

<Example file="./examples/http/mocked-crud-endpoints" title="Endpoints — mocked GET + POST, schema-validated" />

The live example above uses `@pyreon/http/mock` (see "Testing" below) so the page never makes a real network call — the endpoint declaration, the schema validation, and the `<For>`-rendered list are all real.

`invalidates` takes **endpoints**, not stringly-typed keys.

### What the key is made of

`endpoint.query(args)` makes the key from the method, the path, `params`, `query` and, since 0.62, the body. So two searches with different bodies are two queries, and a body that reads a signal is sent again when the signal changes:

```ts
const search = api.endpoint('POST /search', { response: Results })

useQuery(() => search.query({ json: { text: text(), page: page() } }))
```

The order of the fields in a `json` object makes no difference. `search.key({ json })` is the key of one search. `invalidateQueries` with it also reaches searches whose body has more fields, as with `params` and `query`. `search.key.prefix` matches all of them.

The body is in the key as it is, and a key goes where the answer goes: into the devtools, a persisted cache and the HTML of a page from the server. Send secrets with a mutation, not with a query, or give the key yourself. Do the same for a very large body.

A value that is new each time, such as the time or a random id, gives a new key each time. No stored answer is found then, and the data of a page from the server is loaded once more in the browser. Send such a value as a header, or give the key yourself:

```ts
useQuery(() =>
  search.query(
    { json: { text: text(), sentAt: Date.now() } },
    { key: () => [...search.key.prefix, { text: text() }] },
  ),
)
```

Headers and cookies are not in the key, and neither is a file, a stream or bytes. When one of them changes the answer, add what makes it different:

```ts
useQuery(() =>
  listArticles.query(
    { headers: { 'accept-language': locale() } },
    { key: (base) => [...base, { language: locale() }] },
  ),
)
```

A cookie that changes the answer, such as the one of the signed-in user, needs this too. Or call `resetScope('user')` when the user changes: it [empties the cache](/docs/query#signing-out-with-a-mutation).

## Streaming — Server-Sent Events and NDJSON

`@pyreon/http/stream` reads the wire format from any `ReadableStream<Uint8Array>`
— an endpoint declared with `responseType: 'stream'`, a raw `fetch`, a
generated axios or ky client — so a stream can be a POST, carry auth headers,
and go through your middleware and mock transport. `EventSource` can do none
of that.

```ts
import { openEventStream, openNdjsonStream } from '@pyreon/http/stream'

const tail = api.endpoint('GET /logs/tail', { responseType: 'stream' })

const stream = openEventStream((ctx) => tail({ signal: ctx.signal, headers: ctx.headers }), {
  parse: (v) => LogLine.parse(v),      // validate each event's JSON `data`
  events: ['line'],                    // only these `event:` types
})
for await (const ev of stream) {
  console.log(ev.type, ev.data, ev.id)
  if (ev.data.done) break              // closes the connection
}
stream.lastEventId()                   // persist it to resume later
```

- **`connect(ctx)`** is called for every (re)connection with an `AbortSignal`,
  the headers the stream needs (`accept`, and `last-event-id` when resuming)
  and the attempt number. Merge `ctx.headers` into the request —
  `streamHeaders(callHeaders, ctx.headers)` does that for any header shape.
- **Reconnection (SSE)**: a dropped connection, a 408 / 429 or a 5xx is retried
  with exponential backoff (`reconnect: { attempts: 5, delayMs: 1000, maxDelayMs: 30000 }`),
  resuming with `Last-Event-ID`; a server `retry:` sets the delay, any other
  4xx is final, and the attempt budget resets once an event arrives. A clean
  end finishes the stream unless `reconnect: { onEnd: true }` (what
  `EventSource` does — wrong for a request/response stream like an LLM
  completion). `reconnect: false` turns it off.
- **NDJSON** yields one parsed value per line; blank lines are skipped, a final
  line without a newline still counts, and a bad line throws a
  `StreamParseError` naming its line number. It never reconnects — there is no
  resume id, so a retry would replay.
- **A `POST` goes out once** for each connection that the stream opens, on
  Android too: when a connection breaks, only `reconnect` decides about another
  one. A browser can still repeat it by itself: Chromium may send the `POST` a
  second time when a connection that was used before breaks. What must not happen
  twice carries an id that the server checks.
- **Cancellation**: `break`, `stream.close()` or `options.signal` abort the
  request and cancel the body, so the server sees the socket close. `ctx.signal`
  aborts with an `AbortError` on `break` / `close()`, and with the external
  signal's own reason when `options.signal` aborts. An `options.signal` that
  times out (`AbortSignal.timeout()`) is not a close: the stream ends in
  `error` and iteration throws a `TimeoutError`.
- **`data: 'text'`** keeps each SSE event's `data` as a string instead of JSON.
- `readEventStream(body)` / `readNdjson(body)` are the bare parsers, for a
  stream you manage yourself. They follow the WHATWG grammar: CR / LF / CRLF
  split anywhere across chunks, multi-byte characters split across chunks,
  multi-line `data`, comments, a leading BOM, and an unterminated final event
  discarded.

To mock a stream, `@pyreon/http/mock` routes take `accept` (match only a
request whose `Accept` names that media type — one URL answering JSON to a
plain call and a stream to a streaming one) and a computed `body`:

```ts
createMock([
  {
    path: '/chat',
    accept: 'text/event-stream',
    headers: { 'content-type': 'text/event-stream' },
    // resume after the id the client sends, like a real server
    body: (call) => events.slice(Number(call.headers['last-event-id'] ?? 0)).join(''),
  },
  { path: '/chat', json: { text: 'whole' } },   // the non-stream call
])
```

For a component, `useStream` from `@pyreon/query` turns any of these into
signals, and a [Lathe](/docs/lathe) client generates typed `<op>Stream` /
`use<Op>Stream` pairs for every streaming operation in a spec.

## Middleware

```ts
type HttpMiddleware = (request: HttpRequest, next: Next) => Promise<HttpResponse>
```

Onion middleware rather than axios-style interceptor arrays, because it is the only shape that expresses what people actually need:

- **retry** — call `next()` in a loop. An interceptor pair cannot re-enter the chain, which is why axios users end up hanging `config.__isRetry` flags off the request.
- **refresh** — inspect the response, refresh, re-issue.
- **short-circuit** — return *without* calling `next` (mock, cache, offline).

Order is lexical (the `use: [...]` array), so there is no registration registry and no `eject()` handle to leak.

```ts
import { bearer, retry } from '@pyreon/http/middleware'

const api = createHttp({
  baseUrl: '/api',
  use: [bearer(() => session().token), retry({ limit: 2 })],
})
```

Put `bearer()` after every middleware that changes `request.url`, in most clients last: it compares the URL it is given with `baseUrl`, so the token goes along when a later middleware rewrites the URL.

## Defaults, and why

| Concern | Default | Why |
| --- | --- | --- |
| timeout | **on**, 30s | `fetch` has none — a server that accepts and never responds wedges the promise forever |
| retry | **off** | `@pyreon/query` already retries 3×; a client default of 3 makes one logical query up to **16** requests (4 query attempts × 4 client attempts) |
| dedupe | off | query already dedupes by key |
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

`AbortError` is kept deliberately distinct: "the user navigated away" and "the API is down" demand opposite handling.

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

An `HttpError` carries its decoded `body` (JSON when it parses, the text otherwise; read from a clone, so `response.raw` stays readable). Declare `errors` on an endpoint to validate and TYPE it by status:

```ts
import type { EndpointError } from '@pyreon/http'

const getUser = api.endpoint('GET /users/:id', {
  response: User,
  errors: { 404: NotFound, '5XX': Outage, default: Problem },
})

getUser({ params: { id } }).catch((err: EndpointError<typeof getUser>) => {
  if (err.matched === '404') console.log(err.body.message) // NotFound
})
```

The most specific key wins (exact, then range, then `default`), under the client's `validate` mode. A body that fails its schema is still the same `HttpError`, with `matched` undefined and the raw body — the HTTP failure is what the caller needs to see. Network failures and timeouts have no `matched`, so the union narrows cleanly.

```ts
import { HttpError } from '@pyreon/http'

try {
  await getUser({ params: { id: '404' } })
} catch (error) {
  if (error instanceof HttpError && error.status === 404) {
    // error.response.raw is the real Response — the body is still readable
  }
}
```

## Clients are immutable

There is deliberately no `api.defaults.headers.common.X = …`. A mutable shared default leaks across concurrent SSR requests — one request's mutation reaching another user's render. Derive instead:

```ts
const authed = api.extend({ headers: { Authorization: `Bearer ${token}` } })
```

`extend()` **accumulates** headers and middleware and **overrides** scalars, leaving the parent untouched.

## SSR

On the server a relative URL has no origin and `fetch` rejects, and forwarding auth needs the inbound headers. Wire it once per request:

```ts
import { runWithRequest } from '@pyreon/http/server'
import { forwardHeaders } from '@pyreon/http/middleware'

export const api = createHttp({ baseUrl: '/api', use: [forwardHeaders(['cookie'])] })

// in your handler / middleware
runWithRequest(ctx.req, () => render(ctx))
```

Backed by `AsyncLocalStorage`, not a module-level variable — concurrent renders each see only their own request. (A shared slot forwards one user's session cookie into another user's render.) Outside a render of `@pyreon/runtime-server`, a module-level `computed` over the ambient request is evaluated on every read; inside one it has one value per request.

A relative URL resolves against the **inbound request's origin**. Set `ORIGIN` to your app's own address (`ORIGIN=https://example.com`). Relative URLs on the server go to that host. Zero's node, bun and deno runners read it. With a server of your own, pass `runWithRequest` a request whose URL you built from your configured address.

`forwardHeaders` requires an **explicit allowlist** and **stops at the origin boundary by default**, so pointing `baseUrl` at a third party cannot leak cookies there. Pass `{ crossOrigin: true }` only when the other origin is yours.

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

Because middleware can short-circuit, mocking needs no MSW and no `globalThis.fetch` patch — so it cannot leak between test files:

```ts
import { createMock } from '@pyreon/http/mock'

const handle = createMock([{ path: '/users/1', json: { id: '1' } }])
const api = createHttp({ use: [handle.middleware] })

await api.get('/users/1').json()
expect(handle.calls).toHaveLength(1)
```

A request matching no route falls through to the next layer, so you can stub a couple of endpoints and let the rest hit a real transport.

## Lower-level exports

The client covers the common path; these are the building blocks underneath it.

| Export | Entry | Description |
| --- | --- | --- |
| `defineEndpoint(client, spec, options?)` | `@pyreon/http` | Standalone form of `api.endpoint(spec, options)`. |
| `compose(middleware, transport)` | `@pyreon/http` | Fold a middleware list over a transport into one `Transport`. |
| `createFetchTransport(fetchImpl?)` / `fetchTransport` / `toHttpResponse(raw, request)` | `@pyreon/http` | The default `fetch`-backed transport, a factory for a custom `fetch`, and the `Response` → `HttpResponse` adapter. |
| `buildUrl(baseUrl, path, params, query)` / `joinUrl` / `applyPathParams` / `buildQuery` / `isAbsoluteUrl` | `@pyreon/http` | The URL helpers the client uses (encoding included). |
| `isAbortError(value)` | `@pyreon/http` | True for the client's `AbortError` and for the platform `DOMException` named `AbortError` that `fetch` rejects with. |
| `getAmbientRequest()` / `resolveAgainstAmbientOrigin(url)` | `@pyreon/http` | Read the in-scope SSR request, and resolve a relative URL against its origin. |
| `bearer` / `refresh` / `dedupe` / `logger` / `retry` / `forwardHeaders` | `@pyreon/http/middleware` | The shipped middleware (see Middleware above). |
| `toQueryOptions(client, path, options?)` | `@pyreon/http/query` | `{ queryKey, queryFn }` for an ad-hoc GET without declaring an endpoint. |
| `runWithRequest(request, fn)` | `@pyreon/http/server` | Run code with an ambient request; `getAmbientRequest()` reads it. |
| `isRetryableStreamError(error)` | `@pyreon/http/stream` | The default `shouldRetry` of a stream's reconnect policy. |

## Multiplatform

The client itself is web/Node only — the transport and middleware run on `fetch`. On iOS and Android (PMTC), same-file endpoint calls lower to the native networking runtime instead: `useFetch<T>(getUser({ params: { id: '1' } }))` becomes a `PyreonFetch`, `useQuery<T>(() => getUser.query({ params: { id: '1' } }))` a cached `PyreonQuery`, and `useStream` over `openEventStream` / `openNdjsonStream` with a same-file endpoint a `PyreonStream`. A computed `baseUrl` stays web.

Errors and empty answers behave as the client defines them, on both targets:

- **A non-2xx rejects with `HttpError`.** Every lowered request runs through the client's `throwHttpErrors` check as the outermost layer, after any `use` middleware, so `error.message` is the web's `[Pyreon] <METHOD> <url> — HTTP <status>`, the URL redacted (no query string, fragment or userinfo), and the error is named `ClientError` (4xx), `ServerError` (5xx) or `HttpError`.
- **A query is stored under its method and URL, without its body.** On the web the body is in the key too. So two searches at one URL that differ only in the body share an answer natively, and a body that reads a signal is not sent again when the signal changes.
- **An answer without JSON is `undefined`.** A `204`, `205` or `304`, or an empty body: `useFetch` settles with no data, a `useMutation` succeeds with none, and a `useQuery` fails with TanStack's `<queryHash> data is undefined`, the hash written from the web key (`["GET","/users/:id",{"params":{"id":"1"}}]`, including a literal `keyScope`).

The client's middleware crosses too, when the `use` array is a literal the compiler can read:

```ts
const useSession = defineStore('session', () => ({ token: signal('') }))

const api = createHttp({
  baseUrl: 'https://api.example.com',
  use: [bearer(() => useSession().store.token()), retry({ limit: 3 }), logger()],
})
```

`bearer`, `retry` and `logger` lower to the native `PyreonHttpMiddleware` onion that the `useFetch` and `useQuery` harnesses apply around every request, in array order, with the web semantics: the same backoff (exponential, equal jitter — a delay drawn from half to all of the step — capped at 20 s, then `maxDelayMs`), `Retry-After` in seconds or as an HTTP date, the idempotent-methods default, a nil or empty token sending no header, the `baseUrl` origin boundary, and a `logger` line that is silent outside a debug build unless `production: true`. A differential test runs the web middleware and both native runtimes on the same inputs and requires identical attempts, headers, waits and log lines. `forwardHeaders` lowers to nothing — on a client there is no inbound request to forward from, exactly as in a browser.

What keeps a client's calls on the web, each with a warning naming the entry: `refresh`, `dedupe`, a custom middleware function, a `backoff` or `log` callback, a non-literal option, a `use` that is not an array literal, and a `bearer` token that reads a file-scope `signal()` (which does not exist natively — keep the token in a store). `useStream`, an awaited endpoint call (`PyreonHttp.call`) and `useMutation` refuse a client with middleware by name rather than sending a request without it. Two native differences are disclosed: on Android, `logger()` cannot see the app's `BuildConfig`, so it logs unless you set `PyreonHttpPipelineEnv.debugBuild = BuildConfig.DEBUG` at startup; and a request body is always replayable natively, so the web's one-shot-stream exception to retry does not arise.

### Sending what the user entered

A request can carry runtime values, and they are read at the moment the web reads them:

```tsx
const api = createHttp({ baseUrl: 'https://example.com/api' })
const signIn = api.endpoint('POST /session')
const saveProfile = api.endpoint('PUT /profile/:id')

function SignIn() {
  const email = signal('')
  const save = useMutation(saveProfile.mutation())

  const submit = async () => {
    // Lowers to PyreonHttp.call: a non-2xx rejects with HttpError and ends the handler here.
    await signIn({ json: { email: email() }, headers: { 'x-client': 'app' } })
    save.mutate({ params: { id: 'me' }, json: { email: email() } })
  }
  // …
}
```

- **`json`** is serialized by the web-identical `JSON.stringify` lowering (key order, number and string formatting all match), and `content-type: application/json` is added unless you set one.
- **Runtime header and query values** go out as the web would send them — the query through `PyreonURL.query`, which mirrors `buildQuery` byte for byte (form-encoding, an array repeating its key, `null` / `undefined` dropped). Header values must be strings; a nullable one is refused with the fix.
- **An awaited endpoint call** in an `async` event handler lowers to `PyreonHttp.call`; a failure ends the handler and is reported (logged), never crashing the app. An un-awaited call is sent fire-and-forget. Reading the awaited value (`const user = await signIn(…)`) has no decode type natively and is refused by name — use `useMutation<T>(ep.mutation())` and `await save.mutateAsync(…)`.
- **`useMutation`** builds each request at the `mutate` / `mutateAsync` call site. The latest call owns `data` / `error` / `status`; `onSuccess` / `onError` / `onSettled` run in TanStack's order at both layers. When the view goes away nothing is written and no callback runs, but the request itself is not aborted (a write the server may already have committed is never torn mid-flight). `invalidates`, `onMutate` and `retry` are named in a warning rather than lowered.
- **Known divergence:** natively an awaited call does not decode the response, so a 2xx whose body is not JSON resolves; the web's `.json()` rejects it.

### Uploading a picked file

A picker or the camera hands back a URI — a handle, not the file. `fileFromUri` from `@pyreon/hooks` is the step in between, and the same source sends the same bytes on every platform:

```tsx
import { fileFromUri, useImagePicker } from '@pyreon/hooks'

const uploadAvatar = api.endpoint('POST /me/avatar')

function AvatarButton() {
  const picker = useImagePicker()
  const caption = signal('')

  const change = async () => {
    const uri = await picker.pick()
    if (uri === null) return
    await uploadAvatar({
      multipart: { avatar: await fileFromUri(uri, { name: 'avatar.jpg' }), caption: caption() },
    })
  }
  // …
}
```

- **`multipart`** becomes `PyreonMultipartBody` natively — parts in source order, a struct value as a `JSON.stringify` text part, an array repeating its field, `null` / `undefined` dropped, names and text normalized and escaped as the WHATWG `FormData` serialization does. An executed differential test holds the runtime writer to the bytes the web's `FormData` produces.
- **Files stream from disk.** A `file://` copy (iOS) or a `content://` document (Android) is read in chunks when the request is sent and never held whole in memory; a `data:` URI is decoded the way `fetch` decodes it.
- **`body: file`** sends the file's bytes as the whole body, typed by the file (or by a `content-type` you set). A string `body` is a text body.
- **`form`** is serialized by the web's own `encodeForm` at compile time when every value is a literal, and by `PyreonURL.query` at request time when one is not — both produce the `URLSearchParams` bytes the web sends.
- `fileFromUri` must be awaited (a Promise in a body is sent as text, so the unawaited call is named). On Android it reads through the app's `ContentResolver`; a URI that names nothing readable rejects, ending the handler.
- **Not lowered, each named in a warning:** a `multipart` field holding a runtime array of objects (send one field per object or a single `JSON.stringify` value), a nested object in `form`, and passing two body encodings at once (the web throws).

## Relationship to the rest of the framework

- **`@pyreon/query`** — owns caching, dedup-by-key and invalidation. Use `endpoint.query()` so the key and the URL cannot drift, and so TanStack's `AbortSignal` is forwarded.
- **`useFetch`** (`@pyreon/hooks`) — the tiny reactive container, and the multiplatform hook PMTC lowers to native. Reach for it when you want `{ data, error, isPending }` and nothing else.
- **`@pyreon/feature`** — builds on this client, so its generated CRUD hooks cancel correctly.
- **`@pyreon/validation`** — owns the Standard Schema contract this package validates against.

<BenchCallout id="http" />

<ComingFrom id="http" />

<InlineSell id="query" />

<CrossSell id="http" />
