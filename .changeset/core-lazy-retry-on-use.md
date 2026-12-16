---
'@pyreon/core': minor
---

`lazy()` retries a failed load and starts loading on first use.

- **A failed load is retried.** The render that meets the failure still throws it, so an `ErrorBoundary` shows its fallback. The next use (the boundary's `reset()`, a later mount, the next server request) calls the loader again. Before, the first rejection was kept forever and the component stayed broken until a full reload, or on the server until a restart.
- **Behaviour change: the loader is no longer called by `lazy()` itself.** The chunk is requested on first use: the first render, a `Suspense` or SSR/hydration loading check, or the new `preload()` method. A module-level `lazy()` for a component that never renders no longer downloads its chunk. To start a download early, call `Component.preload()`.
- The API reference no longer shows an `options` parameter. `lazy` never took one; `@pyreon/router`'s route `lazy(loader, { loading, error })` is a different function.
