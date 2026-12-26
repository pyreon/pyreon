---
'@pyreon/core': patch
'@pyreon/runtime-dom': patch
---

`redirect()` and `notFound()` from `@pyreon/router` no longer go to the handlers of `registerErrorHandler`. They are answers of a page and not errors, but in the browser a handler got each one that a component, a lifecycle hook, an effect or the `chunk` of a `<Defer>` threw, also when a `NotFoundBoundary` showed its page. On the server they were already left out. One that nothing takes is still printed in the console.

When a page hydrates, a `notFound()` that a `NotFoundBoundary` shows is no longer printed as an error either.
