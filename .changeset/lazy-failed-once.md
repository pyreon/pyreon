---
'@pyreon/core': patch
'@pyreon/runtime-dom': patch
'@pyreon/vue-compat': patch
'@pyreon/solid-compat': patch
'@pyreon/svelte-compat': patch
---

A `lazy()` component that fails to load shows its error in every place that renders it, and is loaded again only when one of them asks for it: an `<ErrorBoundary>` reset, a later mount or `preload()`. This also holds while a page hydrates, for `defineAsyncComponent` in `@pyreon/vue-compat`, and for a core `lazy()` used through the Solid and Svelte layers.
