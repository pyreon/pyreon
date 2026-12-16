---
'@pyreon/core': minor
'@pyreon/runtime-server': patch
'@pyreon/runtime-dom': patch
'@pyreon/router': patch
'@pyreon/head': patch
'@pyreon/server': patch
---

`<ErrorBoundary>` now works while the server renders (#5185). A child that throws during `renderToString` or `renderToStream` renders the boundary's fallback in its place: the page answers 200 with the rest intact instead of 500, the error goes to `registerErrorHandler`, and what the failed children rendered or registered (`useHead`, `provide`) is dropped. A stream holds a boundary's children back until they finish, so a child that fails after the shell was sent leaves no partial markup. In production the server fallback receives a generic error, so no error detail reaches the HTML. Hydration adopts the server's fallback with no mismatch and without re-running the failed children; `reset()` renders them in the browser.

Breaking: `redirect()` and `notFound()` are no longer caught by a plain `<ErrorBoundary>`, in the browser or on the server. They pass to the boundary outside, so a `notFound()` reaches its `NotFoundBoundary` through plain boundaries between them, and a `redirect()` thrown while a component renders in string mode is answered as a redirect.

Also fixed: a shell component that threw while a late Suspense boundary was resolving errored the whole stream instead of writing its error marker.
