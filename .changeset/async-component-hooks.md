---
'@pyreon/runtime-dom': patch
'@pyreon/core': patch
---

`onMount` and `onUnmount` of an async component run when it is mounted in the browser, for example after a client navigation. They ran only after hydration, and there `onMount` ran before the content was ready, so a ref was still `null`. The tags of `useHead` now go when you leave a content page or a blog post, and a timer or a listener that the component stops in `onUnmount` stops.

`onMount` runs when the promise has answered and the elements exist. When the component is removed before that, only `onUnmount` runs. Call hooks before the first `await`; the warning for a hook that is called later says so now.

An async component that fails in the browser, in its body or while its content is built, now goes to the handlers of `registerErrorHandler` once, with the name and the props of the component, also when an `<ErrorBoundary>` takes the error. When nothing took it, a production app showed no trace of the failure: no report and nothing in the console. Now it is reported, and the console shows it with the same text as for other components, `[Pyreon] <Name> threw during setup:`. In development this text replaces `async render rejected`. All this holds for hydration too.

A page that is gone is no longer kept in memory by an async component whose promise never settles, or while the page hydrates by a `lazy()` component whose chunk never arrives. An `onMount` that throws while the page hydrates is now shown in the console, as it is after a mount.
