---
'@pyreon/react-compat': minor
'@pyreon/preact-compat': minor
'@pyreon/runtime-dom': patch
---

`use(promise)` works. The nearest `<Suspense>` shows its fallback until the promise is done, then the component shows the value, and an error goes to the nearest error boundary. The page showed an error box, or nothing. A server render waits for the value, and what it sent stays on the page until the browser has its own answer: the component takes the same elements over then. The component may also make the promise in its body: while it waits, the first one counts, on the server and in the browser. `preact/compat` has `use` too.
