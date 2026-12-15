---
'@pyreon/core': patch
'@pyreon/reactivity': patch
---

`registerErrorHandler` called during a server request (in a component, middleware or a loader) is now removed when that request ends (#5070). Each such call used to add a handler to one process-wide list that was never shrunk, so the list grew with every request and every later error ran every earlier visitor's handler. A registration made outside any request (at startup, or in the browser) stays until its unregister function is called, as before.

The effect-error bridge between `@pyreon/reactivity` and `@pyreon/core` (`__pyreon_report_error__`) is now recognised by type, not truthiness. In a browser, an element with `id="__pyreon_report_error__"` in the page markup is a truthy named global. Because of it, `registerErrorHandler` never installed the bridge, and every effect error then threw "not a function" out of the error path, also in production.
