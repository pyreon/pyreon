---
'@pyreon/react-compat': minor
'@pyreon/preact-compat': minor
'@pyreon/runtime-dom': patch
---

`use(promise)` works. The nearest `<Suspense>` shows its fallback until the promise is done, then the component shows the value, and an error goes to the nearest error boundary. The page showed an error box, or nothing. A server render waits for the value. `preact/compat` has `use` too.
