---
'@pyreon/runtime-server': patch
---

`renderToStream` writes a `<Suspense>` with a function as its content (`<Suspense>{() => …}</Suspense>`) as `renderToString` does. It wrote the function's range twice.
