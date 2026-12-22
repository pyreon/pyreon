---
'@pyreon/core': patch
'@pyreon/runtime-dom': patch
'@pyreon/vue-compat': patch
'@pyreon/solid-compat': patch
'@pyreon/svelte-compat': patch
---

A `lazy()` component whose import fails is loaded once for every place on the page that waits for it. With the same lazy in two `<Suspense>` boundaries, the second boundary took the failure that the first had shown for one to retry, and the import was requested again without end. Now each boundary shows the failure, and a new load starts only with an `<ErrorBoundary>` reset, a later mount or `preload()`.

The same holds for a page that is hydrated while the import fails (the second place stayed empty), for `defineAsyncComponent` in `@pyreon/vue-compat`, and for a core `lazy()` used through the Solid and Svelte layers.
