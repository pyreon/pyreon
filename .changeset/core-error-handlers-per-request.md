---
'@pyreon/compiler': patch
'@pyreon/core': patch
'@pyreon/reactivity': patch
'@pyreon/router': patch
'@pyreon/runtime-server': patch
'@pyreon/server': patch
'@pyreon/zero': patch
---

`registerErrorHandler` called during a server request (in a component, middleware or a loader) now belongs to that request: it receives only that request's errors and is removed when the request ends (#5070). Each registration is its own record, so the same function registered at startup and again during a request keeps its startup registration. Each such call used to add a handler to one process-wide list that was never shrunk, so the list grew with every request and every later error ran every earlier visitor's handler. A registration made outside any request (at startup, or in the browser) stays until its unregister function is called, as before.

The effect-error bridge between `@pyreon/reactivity` and `@pyreon/core` (`__pyreon_report_error__`) is now recognised by type, not truthiness. In a browser, an element with `id="__pyreon_report_error__"` in the page markup is a truthy named global. Because of it, `registerErrorHandler` never installed the bridge, and every effect error then threw "not a function" out of the error path, also in production.

A module's top-level code now always runs outside any server request, also when a request is what first loads it (a lazy route component, a server island, an OG image, a server action, zero's dev SSR loader). On Node a module first imported during a request used to evaluate in that request's async context, so a top-level `registerErrorHandler` or `setSSRThemeDefault` in a lazily loaded layout was tied to the first request that reached it. `@pyreon/runtime-server` publishes the seam (`__PYREON_LOAD_OUTSIDE_REQUEST__`) that `@pyreon/router`, `@pyreon/server` and `@pyreon/zero` load modules through.

The compiler diagnose catalog now explains the new [Pyreon SSR] request-end callback log line.
