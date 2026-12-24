---
'@pyreon/core': patch
'@pyreon/runtime-dom': patch
'@pyreon/solid-compat': patch
---

`<Suspense>` waits only for components that are on the page. When a `lazy()` component, an async component or one that calls `use(promise)` leaves before it is ready (a route, a `<Show>`, a sign-out), the boundary shows its content as soon as nobody else waits in it. So does a component of the React or Preact layer whose body no longer asks for the promise. `SuspenseBoundary.register()` takes the scope that waits, and returns a function that ends the wait.
