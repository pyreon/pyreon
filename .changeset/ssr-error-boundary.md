---
'@pyreon/core': minor
'@pyreon/runtime-server': patch
'@pyreon/runtime-dom': patch
'@pyreon/router': patch
'@pyreon/head': patch
'@pyreon/server': patch
'@pyreon/zero': patch
'@pyreon/compiler': patch
---

`<ErrorBoundary>` now works while the server renders (#5185). A child that throws during `renderToString` or `renderToStream` renders the boundary's fallback in its place with the rest of the page intact, and what the failed children rendered or registered (`useHead`, `provide`) is dropped. The error is reported once per request with the error thrown: to `registerErrorHandler`, to the handler's `onError` and to the server log (in production too); a fallback that rethrows it is not reported twice. Errors the stream contains without a fallback (a component left out in place, a late `<Suspense>` keeping its fallback) now reach `registerErrorHandler` and `onError` too.

Status: a route's own error page (`errorComponent`) standing in for the page answers 500, a `NotFoundBoundary` that caught a component's `notFound()` answers 404 (#5210), and any other boundary keeps the page's status (200), in string mode and in stream mode before the headers go out. `renderPage`'s `status` is now a `number`. `createErrorBoundary` (`@pyreon/core/internal`) takes an options object `{ accepts?, status? }`.

A stream holds a boundary's children back only until the shell's next real wait (an awaited async component, a loading `lazy()`) or until it holds one 4 KB flush batch: a failure before that renders the fallback; then the boundary is released and its content streams at once, so a large synchronous page streams as early and in as many chunks as without a boundary. A failure after the release is left out in place as without a boundary (replacing content already sent is a follow-up). In production the server fallback receives a generic error, so no error detail reaches the HTML. Hydration adopts the server's fallback of an `<ErrorBoundary>`, a `NotFoundBoundary` or a route's error page with no mismatch and without re-running the failed children, so what the visitor typed into it and its focus survive; `reset()` renders them in the browser.

Breaking: `redirect()` and `notFound()` are no longer caught by a plain `<ErrorBoundary>`, in the browser or on the server. They pass to the boundary outside, so a `notFound()` reaches its `NotFoundBoundary` through plain boundaries between them, and a `redirect()` thrown while a component renders in string mode is answered as a redirect.

Also fixed: a shell component that threw while a late Suspense boundary was resolving errored the whole stream instead of writing its error marker.

A page that showed a fallback, or that the stream left a failing component out of, is never kept as the page: zero's ISR does not store it (a revalidation keeps the good stored page) and prerendering (zero's SSG and `@pyreon/server`'s `prerender()`) fails that path into its errors instead of writing it. A `notFound()` a `NotFoundBoundary` takes, or a `redirect()`, is flow control and is never reported as an error. `renderPage` results carry `showedFallback`. Its response answers `Cache-Control: no-store` (shared-cache headers removed, the per-visitor rule's list) when the fallback was shown before the headers went out: always in string mode, and in stream mode for a failure in the shell, which the stream response now renders before it builds its headers; a later stream failure cannot change headers already sent.

Also fixed in zero: a code-split page's own `error` export was emitted as a router `lazy()` descriptor, which rendered as an element whose tag was the descriptor, so the error page failed in the browser and on the server. It is now an error-page component whose chunk loads when it is first shown, and a server render waits for it.
