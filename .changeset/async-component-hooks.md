---
'@pyreon/runtime-dom': patch
'@pyreon/core': patch
---

`onMount` and `onUnmount` of an async component run when it is mounted in the browser, for example after a client navigation. They ran only after hydration. The tags of `useHead` now go when you leave a content page or a blog post, and a timer or a listener that the component stops in `onUnmount` stops.

`onMount` runs when the promise has answered and the elements exist. When the component is removed before that, only `onUnmount` runs. Call hooks before the first `await`; the warning for a hook that is called later says so now.
