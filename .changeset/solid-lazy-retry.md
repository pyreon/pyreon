---
'@pyreon/solid-compat': patch
---

A `lazy()` component whose chunk did not load is loaded again on its next use, as in Solid: a later mount, an `ErrorBoundary` reset, `preload()`, or the next request on a server. The error stayed until a reload before.
