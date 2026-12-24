---
title: "Two middlewares that did nothing, and how we found out"
description: "Our compression middleware compressed nothing, and our request logger logged before any response existed. Both had tests, both shipped, and both did what their code said instead of what their names promised. How a feature passes its tests and does nothing, the one curl command that caught it, and the test shape that would have: assert on the wire, not on the recorded intent."
date: 2027-01-05
slug: two-middlewares-that-did-nothing
tags: [webdev, testing, nodejs, javascript]
cover: /blog/covers/two-middlewares-that-did-nothing.png
---

Here is the reproduction from a bug report we filed against ourselves on 1 December 2026:

```sh
curl -s -D - -o /dev/null -H 'Accept-Encoding: br, gzip' http://localhost:41500/
# HTTP/1.1 200 OK
# Vary: Accept-Encoding          ← but no Content-Encoding
```

That server had `compressionMiddleware()` enabled. The response said it varied by encoding, and was not encoded. The middleware was in the package, it had a documented purpose, and it compressed nothing.

Fixing it turned up a second one of the same kind in the request logger. This post is about how a feature can pass its tests and do nothing, and the test shape that catches it in any framework.

## Bug one: a decision nobody applied

A middleware in Pyreon Zero runs before the route handler or the render. It can read the request, set headers, answer early, or put something on the request's context for later. What it cannot do is see the response, because the response does not exist yet.

`compressionMiddleware` did what a middleware can do. It read `Accept-Encoding`, picked an encoding, stored the choice in `ctx.locals.__compressionEncoding`, and appended `Vary: Accept-Encoding`. Then the request went on, the page rendered, and the response went out as it was. Nothing in `@pyreon/zero` or `@pyreon/server` ever read `__compressionEncoding`. The helper that could compress a response, `compressResponse()`, was exported right next to it and had no caller.

On top of that, the built server served `/assets/*` from disk before the middleware chain ran, so even a working middleware could not have reached the largest responses, the JavaScript bundles.

## Bug two: logging before there was anything to log

`loggerMiddleware` promises each request's status and duration. Its code was honest about its intent. The code read (shortened):

```ts
// Use queueMicrotask to log after the middleware chain completes
queueMicrotask(() => {
  entry.duration = performance.now() - start
  console.log(defaultFormat(entry, colors))
})
```

"After the middleware chain completes" is not "after the response exists". The microtask ran long before the route handler finished, so the log entry never had a status, and the duration was the time to the next microtask: about zero. A failed request was logged as if it were fine, before it failed.

We found this one while fixing the first ([#4997](https://github.com/pyreon/pyreon/issues/4997)): once you see that a middleware cannot see the response, you look at every middleware that claims to report on it.

## Why the tests passed

Both features had tests, and the tests were not wrong. They tested the wrong thing.

The compression tests exercised `compressResponse`, the helper: give it a response and an encoding, check that `Content-Encoding` comes back as `gzip`. Every one of those assertions was true. Nothing tested `compressionMiddleware` inside a server, so nothing noticed that the helper was never called from it.

The logger's tests called the middleware with a hand-built context, waited a moment, and checked what it printed: the method and the path. They never put a real response behind it, so they never noticed the status was missing or that the duration did not depend on the handler at all.

This is a pattern worth naming: **testing the recorded intent instead of the outcome.** The middleware "decided" to compress; the test checked the decision, or the helper that would carry it out, and stopped there. The part that connects the decision to the user, the server applying it to the bytes it sends, had no test, because each piece looked tested.

## The test shape that catches it

Assert on the wire. Start the real server (or the real request pipeline), send a real request, and check what comes back.

For compression, outside any framework, that is the curl line at the top, or in a test:

```ts
import { type IncomingMessage, request } from 'node:http'

const res = await new Promise<IncomingMessage>((resolve) =>
  request('http://localhost:3000/', { headers: { 'accept-encoding': 'br, gzip' } }, resolve).end(),
)
expect(res.headers['content-encoding']).toBe('br')
```

Use a raw client like `node:http` here: some higher-level clients decode the body for you, which is convenient everywhere except in this test.

For a logger, put a handler behind it whose outcome you control:

- a route that answers `404`, and assert the log line says `404`;
- a route that throws, and assert the line carries the error status and the error;
- a route that waits a known time before answering, and assert the logged duration is at least that long.

Each of those fails against a logger that logs too early, which is the point.

Three questions find this class in an existing codebase, whatever it is built with:

1. **Does this middleware's promise depend on the response?** Status, duration, size, encoding, caching headers computed from the body: if yes, a "before" hook alone cannot keep it.
2. **Is there a value written to the request context that nothing reads?** Search for the key. A write with no reader is a decision nobody applies.
3. **Is there an exported helper with no caller in the package?** It may be fine as public API. It may also be the half of a feature that was never wired up.

## What we changed

The fix for both is the same piece of plumbing: **response hooks** ([#4995](https://github.com/pyreon/pyreon/pull/4995), [#5033](https://github.com/pyreon/pyreon/pull/5033)). A middleware can now register a hook that runs on the final response of its request: after the render, after ISR and the other response hooks, on string and streamed pages, API routes and error pages. `createServer`, `zero dev` and `@pyreon/server`'s plain `createHandler` all run them, and the outermost layer claims the request so the hooks run once.

- **`compressionMiddleware` compresses.** It picks `br`, `zstd` or `gzip` by the client's `Accept-Encoding` q-values, merges `Vary`, drops `Content-Length`, weakens a strong `ETag`, and leaves alone what should not be compressed (`HEAD`, 204 and 304, already-encoded bodies, `no-transform`, non-text types, small bodies). It stands down on Vercel, Netlify, Cloudflare and Deno, whose platforms compress. The node and bun adapters also compress static files at build time.
- **`loggerMiddleware` logs from the response.** The line now has the status, for example `  GET     /about 200 12ms`; a failed request is logged with its error status and the error, and the duration ends when the response is produced.

Since 0.60 you do not list the first one at all: a Zero server compresses its answers without configuration, and `zero({ compression })` changes how or turns it off. `compressionMiddleware()` stays for a plain `createHandler`.

Both fixes came with tests of the new shape, and both were checked by putting the old code back: run against the old logger, nine of the first eleven new logger tests fail. The compression tests run real node and bun servers and read the raw bytes.

One more thing we found on the way, and fixed: a plain `createHandler` with the logger logged nothing at all at first, because only Zero's server ran the hooks. Moving the hooks into `@pyreon/server` fixed that, and as a side effect compression works under a plain `createHandler` too.

## What upgrading changes

If your app enabled `compressionMiddleware`, its responses are compressed from 0.56 on. From 0.60 on, take it out of the `middleware` list of `createServer`: compression is a setting there, and the server says so with an error in development. If you call `loggerMiddleware` by hand, outside `createServer`, `zero dev` or `createHandler`, it logs nothing now, because there is no response to report. And if you parsed the old default log line, it now has the status between the path and the duration.

The middleware reference is on the [Zero docs page](https://pyreon.dev/docs/zero). Start a server that does what its config says: `npm create @pyreon/zero@latest`.
