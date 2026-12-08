---
title: "Timeout or cancellation? Let the AbortSignal's reason decide"
description: "A request that ended because the server never answered and a request the user cancelled look the same if you only check the error's name. They need opposite handling: one is a failure to report, the other is not a failure at all. The pattern with plain fetch and AbortSignal, the mistake that turns timeouts into silence, and how Pyreon 0.56's @pyreon/http applies the rule in every layer."
date: 2027-01-07
slug: timeout-or-cancellation
tags: [javascript, webdev, http, typescript]
cover: /blog/covers/timeout-or-cancellation.png
---

A request fails with an `AbortError`. Should you show the user an error?

If the user navigated away and the request was cancelled: no. Nothing went wrong, and an error toast on a page they already left is noise. If the server never answered and your own timeout gave up: yes. That is the API being down, and it should reach your error reporting.

Both arrive through the same `AbortSignal`, and in a lot of code both look like an `AbortError`. This post shows how to tell them apart with plain `fetch`, the common mistake that turns timeouts into silence, and how Pyreon 0.56's HTTP client applies the rule everywhere ([#4947](https://github.com/pyreon/pyreon/pull/4947)).

## The platform already has the answer

Every `AbortSignal` carries a **reason**: whatever was passed to `abort(reason)`, or a default. The platform's own timeout sets a specific one. `AbortSignal.timeout(ms)` aborts with a `DOMException` whose name is `TimeoutError`, and a plain `controller.abort()` aborts with a `DOMException` named `AbortError`. And `fetch`, when its signal aborts, rejects with the signal's reason.

So with plain `fetch`, combine the user's cancel with a timeout and decide by the signal:

```ts
const cancel = new AbortController() // wired to the user's Cancel button or route change
const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(10_000)])

try {
  const res = await fetch(url, { signal })
  // …
} catch (err) {
  if (signal.aborted && signal.reason?.name === 'TimeoutError') {
    report(new Error('The server did not answer in time', { cause: err }))
  } else if (signal.aborted) {
    // cancelled: not an error, report nothing
  } else {
    report(err) // a network failure or a bug
  }
}
```

`AbortSignal.any` aborts with the reason of whichever source aborted first, so the reason tells you which one it was. You never have to guess from the error's shape.

## The mistake: a timeout that forgets to say so

Here is the shape that loses the information. A hand-rolled timeout:

```ts
const controller = new AbortController()
const timer = setTimeout(() => controller.abort(), 10_000) // no reason
```

`abort()` with no reason produces an `AbortError`. Now a timeout and a user cancel are indistinguishable at the place where they fail. And most code has a rule, often a good one, that says "never report an `AbortError`". So the timeout falls into the cancellation branch and disappears: no error, no report, an API outage that looks like users changing their minds.

The fix is one argument. Give the timeout its own reason:

```ts
const timer = setTimeout(
  () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
  10_000,
)
```

Then clear the timer when the request settles, on every path, or a long-lived page collects timers it never needed.

Two more rules make this hold up across layers:

- **Decide by the signal, not by the error's shape.** A transport that sees its signal aborted should report the abort's reason, not "network error". Some transports reject with a generic error when aborted; the signal still knows why.
- **Re-label only what the abort itself caused.** If a layer between you and the network already turned the abort into something meaningful (an app-level "service unavailable" error, say), leave it alone. Re-labelling every error that happens while the signal is aborted throws that work away.

And one rule for retries: **never retry a cancellation or a timeout.** A cancelled request was not wanted. A timed-out request has already spent the time the caller allowed for the whole call.

## Our own version of the bug

`@pyreon/http` had exactly the hand-rolled shape until 0.56 ([#4936](https://github.com/pyreon/pyreon/issues/4936)). Its timeout called `controller.abort()` with no reason. The client turned the result into a `TimeoutError` in its own `catch`, but only after the middleware chain had returned. So a middleware, the place where an app maps failures to its own errors, saw a plain `AbortError`, and `req.signal.reason` said "aborted", not "timed out".

There was a second path to the same silence: a caller who passed their own `AbortSignal.timeout(ms)`. Through the default transport, `fetch` rejected with the reason itself and the client read that as a network failure. Through a mock route or a custom transport that rejected with an abort-shaped error, it ended as an `AbortError`, which consumers are told never to report.

## What @pyreon/http does in 0.56

The rule every layer follows now: decide by the signal, and re-label only the failure the abort itself caused.

- **The client's timeout aborts the request signal with the request's own `TimeoutError`.** The default transport rejects with that same object, and the caller receives it. A middleware sees `req.signal.reason` and the error as a `TimeoutError`.
- **A timeout on the caller's own signal is a timeout too.** An abort reason named `TimeoutError`, such as `AbortSignal.timeout(ms)` produces, settles as a `TimeoutError` with the reason as its `cause`.
- **A cancellation stays a cancellation.** Any other `abort(reason)` keeps `reason` on the signal unchanged, and the request settles as an `AbortError`.
- **The transport never reports an abort as a network error.** An error a middleware mapped the abort to passes through unchanged, and so does a custom transport's own error.
- **`retry()` replays neither** a cancellation nor a timeout, and a timeout that fires during its backoff is reported as the timeout.

So a middleware that maps failures to your app's errors reads as you would hope:

```ts
import { createHttp, isAbortError, TimeoutError } from '@pyreon/http'
import type { HttpMiddleware } from '@pyreon/http'

const appErrors: HttpMiddleware = async (req, next) => {
  try {
    return await next(req)
  } catch (e) {
    if (e instanceof TimeoutError) throw new AppError('no-answer') // e.cause is the caller's reason, if it was theirs
    if (isAbortError(e)) throw e // a cancellation: never report it
    throw new AppError('failed', { cause: e })
  }
}

const api = createHttp({ baseUrl: '/api', use: [appErrors] })
```

`AppError` is your own error class. If you also use `dedupe()`, put mappers above it: `dedupe()` settles each caller itself, so a mapper below it never sees one caller's timeout or cancellation.

On iOS and Android, where requests lower to native networking, the native `retry` no longer replays a timeout either. One difference we document rather than hide: the native deadline applies per attempt, while on the web the timeout covers the whole call, backoff included.

## Upgrading

A custom middleware that used `isAbortError(e)` to mean "the request's own signal ended it" should also check `e instanceof TimeoutError`. A request ended by your own `AbortSignal.timeout()` now rejects with a `TimeoutError`, not a `NetworkError` or an `AbortError`. And `TimeoutError.timeout` is typed `number | undefined`: `undefined` when the timeout was your signal's.

The client and its error tree are documented on the [HTTP docs page](https://pyreon.dev/docs/http). To try it in a new app, start one with `npm create @pyreon/zero@latest` and add `@pyreon/http`.
