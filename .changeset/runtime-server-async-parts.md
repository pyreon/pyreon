---
'@pyreon/runtime-server': patch
'@pyreon/server': patch
---

When several async parts of a page fail, the render reports the first error and handles the parts it already holds when it has to wait: `registerErrorHandler` and the `onError` of `createHandler` get each of their errors once. On a compiled page, the components behind one that throws at once now run too, as they already did behind an async one; the answer stays the same.
