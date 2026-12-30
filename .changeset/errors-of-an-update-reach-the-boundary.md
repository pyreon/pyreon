---
"@pyreon/core": minor
"@pyreon/reactivity": minor
"@pyreon/runtime-dom": minor
"@pyreon/kinetic": patch
"@pyreon/vue-compat": patch
"@pyreon/compiler": patch
---

An `<ErrorBoundary>` shows its `fallback` for an error in an update, too, and not only when a component below it fails while it is created. The same holds for the `errorComponent` of a route.

```tsx
<ErrorBoundary fallback={(error, reset) => <button onClick={reset}>Try again</button>}>
  <h1>{user().name}</h1>
</ErrorBoundary>
```

When `user()` becomes `null` here, the button appears. Before, the old name stayed on the page and only the error handler heard of it.

- It holds for expressions in JSX, also a condition (`{isAdmin() ? <Tools /> : null}`) and what a component got as a prop, attributes, a binding of `createSelector()`, the condition of a `<Show>` or `<Match>`, lists, an `effect()` of a component, and `onMount`.
- A `computed()` that fails is shown by every boundary around something that reads it at that time. Content that is built after that, also with `reset`, gets the last value of a `computed()` that was made outside of it, until something it reads changes.
- Several parts that fail in one update give one fallback, with the first error, and the page around the boundary stays. A further error of a `computed()` goes to the error handler; only when nothing reads that `computed()` any more, it can stay silent.
- An error of a fallback goes to the next boundary outside. A `computed()` that has already failed in the content can give the fallback its last value instead: then the page outside stays, and the error handler hears of the error. When it runs again for the fallback, and fails, that is an error of the fallback.
- When a `computed()` fails while a spread reads it for the first time (`<p {...{ title: name() }}>`), only the error handler hears of it, as before.
- Not for a boundary, as before: event handlers, `subscribe()` listeners, `onUnmount` and other cleanups, an `effect()` that no component made, `redirect()` and `notFound()`.
- Nor what a store or another scope of its own made: whichever part of the page used it first, its errors go to the error handler.
- In React, Preact and Vue mode, a class component with `getDerivedStateFromError`, `useErrorBoundary()` and `onErrorCaptured()` hear of these errors as well.
- A thrown `undefined` or `null` comes to the fallback as an error with that word as its message.
- When the row that `createSelector()` leaves fails, the row that it chooses instead still hears of it.
- While a page hydrates, too: the fallback takes the place of all that the server wrote for the boundary, also when a row of a list or one of several elements fails. Not yet for every `computed()` that fails at its first read there: its error can go to the error handler alone, as before.
- In Solid mode, an error of a resource that a function reads (`{() => user()}`) reaches the `<ErrorBoundary>` as well.
- What fails in content that is out of view does not replace the page: a hidden `<KeepAlive>`, or kinetic content that was hidden at the start. The error handler hears of it.
- Without a boundary nothing changes: the page keeps what it showed, and the error handler gets the error.
- While `resetScope()` runs, an error still makes the reset fail.

Upgrade: manual — a part of the page that failed quietly in an update now shows the `fallback` of the boundary around it, or the error page of the route. Look at what your error monitoring lists with the phase `effect`: these are the places. Ask first there, `{user()?.name}` or `<Show when={() => user()}>`, or put a smaller `<ErrorBoundary>` around the part. The handler of `setErrorHandler()` does not get an error that a boundary shows; `registerErrorHandler()` still gets it, with the component `ErrorBoundary` and the phase `render`.
