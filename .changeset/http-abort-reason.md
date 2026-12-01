---
'@pyreon/http': minor
'@pyreon/upload': patch
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
---

A middleware can now tell a client timeout from a cancellation (#4936). The client's `timeout` aborts the request signal with the request's own `TimeoutError`, the default transport rejects with that same object, and the caller receives it, so a middleware sees `req.signal.reason` and the error as a `TimeoutError` and can map it to the app's own error. A caller's `abort(reason)` keeps `reason` on the signal unchanged and settles as an `AbortError`.

A timeout on the caller's own signal is now a timeout too: an abort whose reason is named `TimeoutError` (what `AbortSignal.timeout(ms)` produces) settles as a `TimeoutError` with `timeout: undefined` and the reason as `cause`. Through the default transport it used to end as a `NetworkError` (`fetch` rejects with the reason itself, which was read as a network failure). Through a mock route or a custom transport that rejects with an abort-shaped error it ended as an `AbortError`, which consumers are told never to report, so there the platform timeout went silent.

What changes for existing code:
- a middleware's `catch` receives a `TimeoutError` (not an `AbortError`) when the request times out, and `req.signal.reason` is that `TimeoutError` instead of a `DOMException` named `AbortError`. A custom middleware that used `isAbortError(e)` to detect "the request's own signal ended it" should also check `e instanceof TimeoutError`;
- a request ended by the caller's `AbortSignal.timeout()` rejects with a `TimeoutError`, not a `NetworkError` (default transport) or an `AbortError` (mock or custom transport);
- `TimeoutError.timeout` is typed `number | undefined` (`undefined` for a timeout on the caller's signal), and the constructor takes an optional `{ cause }`.

The rule every layer follows: decide by the signal, but re-label only the failure the abort itself caused (the signal's reason, or an abort-shaped rejection). An error a middleware mapped the abort to passes through unchanged, and so does a custom transport's own error.
- `createFetchTransport` classifies a rejection by the signal, not its shape: it never reports an abort as a `NetworkError` (a cancellation with a custom reason used to become one). A custom transport that rejects with its own error while the signal is aborted is passed through unchanged;
- `retry()` never replays a cancellation or a timeout, reports a timeout that fires during the backoff as the `TimeoutError` (it reported the earlier network error), and rethrows an error a middleware below it mapped the abort to, unchanged;
- `dedupe()` aborts its shared request with an `AbortError` reason, and a caller whose timeout fired leaves with a `TimeoutError`. A mapper must sit above `dedupe()`: dedupe settles each caller itself, so a mapper below it never sees a caller's timeout or cancellation (documented);
- a mock route's `delay` rejects like the transport does; an error body cut off by an abort reports the abort, not an unreadable body;
- a stream's `ctx.signal` aborts with an `AbortError` on `close()` / `break` and with the external signal's own reason when `options.signal` aborts; an `options.signal` that times out ends the stream in `error` with a `TimeoutError` instead of closing it quietly, also when it fires while the consumer is still inside its loop body (the next pull throws);
- the native `retry` (Swift and Kotlin runtimes) no longer replays a timeout: `URLError.timedOut` on iOS, and on Android any `InterruptedIOException`, which is OkHttp's call deadline and also its connect and read timeouts (`SocketTimeoutException`). A connect or read timeout was retried before. The native deadline still applies per attempt, not to the whole call.

`@pyreon/upload`:
- `xhrHttpTransport` classifies an abort the way the fetch transport does: a timeout rejects with its reason, so a middleware above sees a timeout as a timeout; any other reason, the upload queue's own cancel included, rejects with a `DOMException` named `AbortError`, so `isAbortError(e)` holds and a user cancel is never reported as a failure;
- `toUploadError` maps a `TimeoutError` (from `@pyreon/http` or `AbortSignal.timeout()`) to a retryable `timeout` error, as the `xhrTransport` docs promise; it was a non-retryable `network` error.
