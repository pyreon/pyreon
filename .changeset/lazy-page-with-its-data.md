---
'@pyreon/router': minor
---

feat(router): a `lazy()` page and its data arrive together

On the first visit to a `lazy()` page, a navigation used to load the data first, then change the address and leave the page's place empty while the code loaded. Now the code loads beside the data, and the page you are on stays until both are there. The address, the title and the page change together, `await router.push(…)` resolves when the page is in the document, and `useTransition()` is true until then.

- A lazy layout and its lazy page load at the same time.
- With `lazy(load, { loading })` the navigation ends when the data is there and `loading` shows until the code arrives, as before. Its code starts earlier.
- When the code does not load after three retries, the page shows the `error` of `lazy()`, else the nearest `errorComponent`, else a short text. The component gets `error` and `reset`, and `reset()` loads the code again. The router's `onError` is called, and `false` from it stays on the old page. The next visit tries again.

Upgrade: manual — an app that showed something of its own while the view was empty passes `loading` to `lazy()`, or uses `useTransition()` in its layout.
