---
'@pyreon/solid-compat': minor
'@pyreon/core': patch
'@pyreon/runtime-server': patch
---

`createResource` works with `<Suspense>`. The docs list what still differs from Solid.

- **Breaking:** a resource that is still loading is `undefined` when you read it. It threw its promise before. Write `user()?.name`, not `user().name`.
- Inside `<Suspense>` the boundary shows its fallback until the data is there. Without a boundary the content shows without the value and updates when the data arrives.
- When a resource asks again, the boundary shows its fallback again, unless you read `user.latest` or ask inside `startTransition`.
- A memo that reads a resource makes the boundary wait too. An effect or `onMount` does not.
- What reads a memo gets the error of that memo, so an `<ErrorBoundary>` can show it. It was only reported before.
- The source of `createResource` may give `false`, `null` or `undefined`, also in its type.
- On a server the content of a `<Suspense>` waits for its data, in `renderToString` and in a stream.
- While a page is hydrated, the content the server sent stays until the browser has the data. The browser asks for it again: the page does not carry the data. Solid's does. Until then the content reacts to no click or key.
- An error in a later render of a component goes to the nearest `<ErrorBoundary>`.
- `@pyreon/runtime-server`: a component in a streamed `<Suspense>` finds the boundary with `useContext(SuspenseBoundaryContext)`, as it does in `renderToString`.
