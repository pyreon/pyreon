---
'@pyreon/http': minor
'@pyreon/upload': patch
---

A middleware can now tell a client timeout from a cancellation (#4936). The timeout aborts the request signal with the request's own `TimeoutError`, the transport rejects with that same object, and the caller receives it, so a middleware sees `req.signal.reason` and the error as a `TimeoutError` and can map it to the app's own error. A caller's `abort(reason)` keeps `reason` on the signal unchanged and still settles as an `AbortError`.

What changes for existing code: a middleware's `catch` now receives a `TimeoutError` (not an `AbortError`) when the request times out, and `req.signal.reason` is that `TimeoutError` instead of a `DOMException` named `AbortError`. A custom middleware that used `isAbortError(e)` to detect "the request's own signal ended it" should also check `e instanceof TimeoutError` (or `req.signal.aborted`). What callers receive is unchanged for timeouts.

Fixed with it, the same class in the other layers:
- the `fetch` transport classifies a rejection by the signal, not its shape: a cancellation with a custom reason, or a caller signal from `AbortSignal.timeout()`, is an `AbortError` instead of a `NetworkError`;
- `retry()` reports a timeout that fires during the backoff as the `TimeoutError` (it reported the earlier network error) and never replays a request whose signal aborted, whatever the reason;
- `dedupe()` aborts its shared request with an `AbortError` reason, and a caller whose timeout fired leaves with its `TimeoutError`;
- a mock route's `delay` rejects like the transport does; an error body cut off by the timeout reports the timeout, not an unreadable body;
- a stream's `ctx.signal` aborts with an `AbortError` on `close()` / `break` and with the external signal's own reason when `options.signal` aborts;
- `@pyreon/upload`'s XHR http transport rejects with the signal's reason on abort, as `fetch` does.
