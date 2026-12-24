---
'@pyreon/core': patch
'@pyreon/runtime-dom': patch
---

An error that an `<ErrorBoundary>` takes reaches `registerErrorHandler()` once: before, an error in a first render came twice, and so did one that the fallback threw on to the boundary above.
