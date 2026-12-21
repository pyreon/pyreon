---
'@pyreon/runtime-server': minor
'@pyreon/server': patch
---

Stream mode answers a component's `redirect()` (#5209).

- **Before the response starts:** the redirect's 3xx with `Location`, as in string mode, and the render stops. This covers a component in the shell before its first flush point, including one inside an `<ErrorBoundary>`.
- **After the headers went out:** the document gets a client-side redirect: a `location.replace` script, with the CSP nonce, and a meta refresh. The target is checked as for a 3xx. The document then closes without the client entry.

Previously the component was left out and the page went on as if nothing had happened. In development a warning says to throw the redirect from the route's loader or a guard to answer an HTTP redirect.

`renderToStream` has a new `onFlowControl(thrown)` option. It is called with each `redirect()` or `notFound()` a component threw that the stream contained.
